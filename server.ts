import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import { createServer as createViteServer } from 'vite';
import {
  LICHESS_CLIENT_ID,
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthStateWithPkce,
  deleteSession,
  getRedirectUri,
  getSession,
  isAllowedRequestOrigin,
  isHttpsAppUrl,
  renderOAuthCallbackHtml,
  saveSession,
} from './server/oauthHelpers.ts';
import {
  NativeStockfishCancelledError,
  nativeStockfish,
} from './server/nativeStockfish.ts';

const LICHESS_AUTHORIZE_URL = 'https://lichess.org/oauth';
const LICHESS_TOKEN_URL = 'https://lichess.org/api/token';
const LICHESS_ACCOUNT_URL = 'https://lichess.org/api/account';

const app = express();
app.set('trust proxy', 1);
app.use(express.json());
app.use(cookieParser());

const USE_HTTPS_COOKIES = isHttpsAppUrl();

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: USE_HTTPS_COOKIES,
  sameSite: (USE_HTTPS_COOKIES ? 'none' : 'lax') as 'none' | 'lax',
  path: '/',
};

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: USE_HTTPS_COOKIES,
  sameSite: (USE_HTTPS_COOKIES ? 'none' : 'lax') as 'none' | 'lax',
  path: '/auth/callback',
};

// 1. Return Lichess PKCE authorization URL and bind browser nonce cookie
app.get('/api/auth/url', (_req, res) => {
  const { state, nonce, codeChallenge } = createOAuthStateWithPkce();
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_BASE,
    maxAge: 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: LICHESS_CLIENT_ID,
    redirect_uri: getRedirectUri('/auth/callback'),
    code_challenge_method: 'S256',
    code_challenge: codeChallenge,
    state,
    scope: 'preference:read',
  });

  res.json({ url: `${LICHESS_AUTHORIZE_URL}?${params.toString()}` });
});

// 2. OAuth Callback handler (handles both /auth/callback and /auth/callback/)
app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
  const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const errorDesc =
    typeof req.query['error_description'] === 'string'
      ? req.query['error_description']
      : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

  const consumed = consumeOAuthState(state, stateNonce);
  if (error || !code || !consumed) {
    res
      .status(400)
      .type('html')
      .send(
        renderOAuthCallbackHtml(
          false,
          undefined,
          errorDesc || error || 'Проверка безопасности сессии (state/cookie) не пройдена. Разрешите сторонние cookie или повторите вход.'
        )
      );
    return;
  }

  try {
    const tokenResp = await fetch(LICHESS_TOKEN_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: LICHESS_CLIENT_ID,
        redirect_uri: getRedirectUri('/auth/callback'),
        code,
        code_verifier: consumed.codeVerifier,
      }),
    });

    const tokenData = (await tokenResp.json()) as {
      access_token?: string;
      error?: string;
      error_description?: string;
    };

    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(tokenData.error_description || tokenData.error || 'Token exchange failed');
    }

    let username = 'Игрок Lichess';
    try {
      const accRes = await fetch(LICHESS_ACCOUNT_URL, {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      if (accRes.ok) {
        const acc = (await accRes.json()) as { username?: string };
        if (acc.username) username = acc.username;
      }
    } catch {
      // non-fatal
    }

    const sessionId = crypto.randomBytes(32).toString('hex');
    saveSession(sessionId, tokenData.access_token, username);
    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    res.type('html').send(renderOAuthCallbackHtml(true, username));
  } catch (err) {
    console.error('Lichess OAuth callback error:', err);
    res
      .status(500)
      .type('html')
      .send(renderOAuthCallbackHtml(false, undefined, 'Не удалось обменять код авторизации Lichess.'));
  }
});

// 3. Session status endpoint (works even if COOP severed window.opener)
app.get('/api/auth/status', (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const session = getSession(sid);
  res.json({
    connected: Boolean(session),
    username: session?.username || null,
  });
});

// 4. Logout endpoint with Origin validation
app.post('/api/auth/logout', (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin, req.headers.host)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const session = getSession(sid);
  if (session?.accessToken) {
    fetch(LICHESS_TOKEN_URL, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${session.accessToken}` },
    }).catch(() => {});
  }
  deleteSession(sid);
  res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
  res.json({ ok: true });
});

// 5. Server-side proxy for Lichess Opening Explorer using HttpOnly session token
app.get('/api/lichess/explorer/:dbType', async (req, res) => {
  const dbType = req.params.dbType;
  if (dbType !== 'masters' && dbType !== 'lichess' && dbType !== 'player') {
    res.status(400).json({ error: 'Unsupported explorer dbType' });
    return;
  }

  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const session = getSession(sid);

  const searchIdx = req.originalUrl.indexOf('?');
  const qs = searchIdx >= 0 ? req.originalUrl.slice(searchIdx) : '';
  const targetUrl = `https://explorer.lichess.ovh/${dbType}${qs}`;

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (session?.accessToken) {
    headers['Authorization'] = `Bearer ${session.accessToken}`;
  }

  try {
    const upstream = await fetch(targetUrl, { headers });
    if (upstream.status === 401 && session) {
      deleteSession(sid);
      res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
    }
    const text = await upstream.text();
    res.status(upstream.status).type('application/json').send(text);
  } catch (err) {
    console.error('Explorer proxy error:', err);
    res.status(500).json({ error: 'Ошибка соединения с Lichess Explorer' });
  }
});

// 6. Native desktop Stockfish status, configuration, and UCI evaluation bridge
app.get('/api/engine/status', async (_req, res) => {
  try {
    const status = await nativeStockfish.getStatus();
    res.json(status);
  } catch {
    res.json({
      available: false,
      engineName: null,
      binaryPathConfigured: false,
      threads: 1,
      maxThreads: 1,
      hashMb: 256,
    });
  }
});

app.post('/api/engine/config', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin, req.headers.host)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const body = (req.body || {}) as { threads?: unknown; hashMb?: unknown };
  const threads =
    typeof body.threads === 'number' && Number.isFinite(body.threads)
      ? body.threads
      : undefined;
  const hashMb =
    typeof body.hashMb === 'number' && Number.isFinite(body.hashMb)
      ? body.hashMb
      : undefined;

  try {
    const status = await nativeStockfish.setConfig(threads, hashMb);
    res.json(status);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Ошибка настройки локального Stockfish',
    });
  }
});

app.post('/api/engine/evaluate', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin, req.headers.host)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }

  const body = (req.body || {}) as {
    fen?: unknown;
    depth?: unknown;
    multiPv?: unknown;
  };

  if (typeof body.fen !== 'string' || body.fen.length === 0 || body.fen.length > 200) {
    res.status(400).json({ error: 'Invalid FEN' });
    return;
  }

  const depth =
    typeof body.depth === 'number' && Number.isFinite(body.depth) ? body.depth : 14;
  const multiPv =
    typeof body.multiPv === 'number' && Number.isFinite(body.multiPv) ? body.multiPv : 4;

  try {
    const { requestId, promise } = nativeStockfish.evaluatePosition(body.fen, depth, multiPv);
    if (requestId > 0) {
      res.on('close', () => {
        if (!res.writableEnded) {
          nativeStockfish.cancelRequest(requestId);
        }
      });
    }
    const lines = await promise;
    if (!res.writableEnded) {
      res.json({ lines });
    }
  } catch (err) {
    if (err instanceof NativeStockfishCancelledError) {
      if (!res.writableEnded) {
        res.status(499).json({ error: 'Evaluation cancelled' });
      }
      return;
    }
    if (!res.writableEnded) {
      res.status(503).json({
        error: err instanceof Error ? err.message : 'Native Stockfish unavailable',
      });
    }
  }
});

app.post('/api/engine/cancel', (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin, req.headers.host)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  nativeStockfish.cancelAll();
  res.json({ ok: true });
});

async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  if (process.env['NODE_ENV'] !== 'production') {
    app.use('/pieces', express.static(path.resolve('public/pieces')));
    app.use('/stockfish', express.static(path.resolve('public/stockfish')));
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });

  const handleShutdown = () => {
    nativeStockfish.shutdown();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', handleShutdown);
  process.on('SIGTERM', handleShutdown);
}

startServer();
