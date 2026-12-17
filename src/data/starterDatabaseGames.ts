import { ImportedPlayerGame } from '../types/chess';

export const STARTER_DATABASE_GAMES: ImportedPlayerGame[] = [
  {
    id: 'starter-950-italian',
    platform: 'chesscom',
    white: 'Новичок_950',
    black: 'Стартер_920',
    whiteElo: 950,
    blackElo: 920,
    result: '1-0',
    speed: 'rapid',
    opening: 'Итальянская партия (Детский мат / защита)',
    pgn: `[Event "Rapid 10+0"]
[White "Новичок_950"]
[Black "Стартер_920"]
[WhiteElo "950"]
[BlackElo "920"]
[Result "1-0"]

1. e4 e5 2. Bc4 Nc6 3. Qh5 g6 4. Qf3 Nf6 5. d3 Nd4 6. Qd1 d5 7. exd5 Nxd5 8. c3 Nc6 9. Qf3 Be6 10. Nh3 Be7 11. O-O O-O 12. Bh6 Re8 13. Nd2 1-0`,
  },
  {
    id: 'starter-1050-scandinavian',
    platform: 'chesscom',
    white: 'Тактик_1050',
    black: 'Сканди_1080',
    whiteElo: 1050,
    blackElo: 1080,
    result: '0-1',
    speed: 'blitz',
    opening: 'Скандинавская защита',
    pgn: `[Event "Blitz 5+0"]
[White "Тактик_1050"]
[Black "Сканди_1080"]
[WhiteElo "1050"]
[BlackElo "1080"]
[Result "0-1"]

1. e4 d5 2. exd5 Qxd5 3. Nc3 Qa5 4. d4 Nf6 5. Nf3 Bg4 6. Be2 Nc6 7. O-O O-O-O 8. Be3 e6 9. h3 Bxf3 10. Bxf3 Nxd4 11. Bxd4 e5 0-1`,
  },
  {
    id: 'starter-1220-london',
    platform: 'chesscom',
    white: 'Лондон_1220',
    black: 'Симметрия_1190',
    whiteElo: 1220,
    blackElo: 1190,
    result: '1-0',
    speed: 'rapid',
    opening: 'Лондонская система',
    pgn: `[Event "Rapid 15+10"]
[White "Лондон_1220"]
[Black "Симметрия_1190"]
[WhiteElo "1220"]
[BlackElo "1190"]
[Result "1-0"]

1. d4 d5 2. Bf4 Nf6 3. e3 e6 4. Nf3 Bd6 5. Bg3 O-O 6. Bd3 c5 7. c3 Nc6 8. Nbd2 b6 9. Ne5 Bb7 10. f4 Ne7 11. Qf3 Nf5 12. Bf2 Be7 13. g4 1-0`,
  },
  {
    id: 'starter-1350-french',
    platform: 'chesscom',
    white: 'Пушер_1350',
    black: 'Француз_1380',
    whiteElo: 1350,
    blackElo: 1380,
    result: '1/2-1/2',
    speed: 'blitz',
    opening: 'Французская защита (вариант продвижения)',
    pgn: `[Event "Blitz 3+2"]
[White "Пушер_1350"]
[Black "Француз_1380"]
[WhiteElo "1350"]
[BlackElo "1380"]
[Result "1/2-1/2"]

1. e4 e6 2. d4 d5 3. e5 c5 4. c3 Nc6 5. Nf3 Qb6 6. a3 c4 7. Nbd2 Na5 8. Be2 Bd7 9. O-O Ne7 10. Rb1 Qc7 11. b4 cxb3 12. Nxb3 Ba4 1/2-1/2`,
  },
  {
    id: 'starter-1480-carokann',
    platform: 'chesscom',
    white: 'Центр_1480',
    black: 'Каро_1460',
    whiteElo: 1480,
    blackElo: 1460,
    result: '1-0',
    speed: 'rapid',
    opening: 'Защита Каро-Канн (Классический вариант)',
    pgn: `[Event "Rapid 10+5"]
[White "Центр_1480"]
[Black "Каро_1460"]
[WhiteElo "1480"]
[BlackElo "1460"]
[Result "1-0"]

1. e4 c6 2. d4 d5 3. Nc3 dxe4 4. Nxe4 Bf5 5. Ng3 Bg6 6. h4 h6 7. Nf3 Nd7 8. h5 Bh7 9. Bd3 Bxd3 10. Qxd3 e6 11. Bf4 Qa5+ 12. Bd2 Bb4 13. c3 Be7 1-0`,
  },
  {
    id: 'starter-1550-queensgambit',
    platform: 'chesscom',
    white: 'Гамбит_1550',
    black: 'Ортодокс_1530',
    whiteElo: 1550,
    blackElo: 1530,
    result: '1-0',
    speed: 'classical',
    opening: 'Отказанный ферзевый гамбит',
    pgn: `[Event "Classical 30+0"]
[White "Гамбит_1550"]
[Black "Ортодокс_1530"]
[WhiteElo "1550"]
[BlackElo "1530"]
[Result "1-0"]

1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7 5. e3 O-O 6. Nf3 h6 7. Bh4 b6 8. cxd5 Nxd5 9. Bxe7 Qxe7 10. Nxd5 exd5 11. Rc1 Be6 12. Qa4 c5 1-0`,
  },
  {
    id: 'starter-1680-ruy',
    platform: 'chesscom',
    white: 'Испанец_1680',
    black: 'Морфи_1690',
    whiteElo: 1680,
    blackElo: 1690,
    result: '1-0',
    speed: 'blitz',
    opening: 'Испанская партия (Закрытый вариант)',
    pgn: `[Event "Blitz 5+0"]
[White "Испанец_1680"]
[Black "Морфи_1690"]
[WhiteElo "1680"]
[BlackElo "1690"]
[Result "1-0"]

1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Na5 10. Bc2 c5 11. d4 Qc7 12. Nbd2 Nc6 1-0`,
  },
  {
    id: 'starter-1740-sicilian-dragon',
    platform: 'chesscom',
    white: 'Югослав_1740',
    black: 'Дракон_1760',
    whiteElo: 1740,
    blackElo: 1760,
    result: '0-1',
    speed: 'blitz',
    opening: 'Сицилианская защита (Вариант Дракона)',
    pgn: `[Event "Blitz 3+0"]
[White "Югослав_1740"]
[Black "Дракон_1760"]
[WhiteElo "1740"]
[BlackElo "1760"]
[Result "0-1"]

1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 g6 6. Be3 Bg7 7. f3 O-O 8. Qd2 Nc6 9. Bc4 Bd7 10. O-O-O Rc8 11. Bb3 Ne5 12. h4 Nc4 0-1`,
  },
  {
    id: 'starter-1850-najdorf',
    platform: 'chesscom',
    white: 'Клуб_1850',
    black: 'Найдорф_1870',
    whiteElo: 1850,
    blackElo: 1870,
    result: '1-0',
    speed: 'rapid',
    opening: 'Сицилианская защита (Найдорф 6.Bg5)',
    pgn: `[Event "Rapid 10+0"]
[White "Клуб_1850"]
[Black "Найдорф_1870"]
[WhiteElo "1850"]
[BlackElo "1870"]
[Result "1-0"]

1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Bg5 e6 7. f4 Be7 8. Qf3 Qc7 9. O-O-O Nbd7 10. g4 b5 11. Bxf6 Nxf6 12. g5 Nd7 1-0`,
  },
  {
    id: 'starter-1920-kid',
    platform: 'chesscom',
    white: 'Классик_1920',
    black: 'КИД_1940',
    whiteElo: 1920,
    blackElo: 1940,
    result: '0-1',
    speed: 'classical',
    opening: 'Староиндийская защита',
    pgn: `[Event "Classical 15+10"]
[White "Классик_1920"]
[Black "КИД_1940"]
[WhiteElo "1920"]
[BlackElo "1940"]
[Result "0-1"]

1. d4 Nf6 2. c4 g6 3. Nc3 Bg7 4. e4 d6 5. Nf3 O-O 6. Be2 e5 7. O-O Nc6 8. d5 Ne7 9. Ne1 Nd7 10. Be3 f5 11. f3 f4 12. Bf2 g5 0-1`,
  },
  {
    id: 'starter-2050-nimzo',
    platform: 'chesscom',
    white: 'Позиция_2050',
    black: 'Нимцо_2070',
    whiteElo: 2050,
    blackElo: 2070,
    result: '1/2-1/2',
    speed: 'rapid',
    opening: 'Защита Нимцовича',
    pgn: `[Event "Rapid 15+10"]
[White "Позиция_2050"]
[Black "Нимцо_2070"]
[WhiteElo "2050"]
[BlackElo "2070"]
[Result "1/2-1/2"]

1. d4 Nf6 2. c4 e6 3. Nc3 Bb4 4. e3 O-O 5. Bd3 d5 6. Nf3 c5 7. O-O dxc4 8. Bxc4 cxd4 9. exd4 b6 10. Bg5 Bb7 11. Rc1 Nbd7 1/2-1/2`,
  },
  {
    id: 'starter-2140-english',
    platform: 'chesscom',
    white: 'Фланг_2140',
    black: 'Ботвинник_2110',
    whiteElo: 2140,
    blackElo: 2110,
    result: '1-0',
    speed: 'blitz',
    opening: 'Английское начало',
    pgn: `[Event "Blitz 3+2"]
[White "Фланг_2140"]
[Black "Ботвинник_2110"]
[WhiteElo "2140"]
[BlackElo "2110"]
[Result "1-0"]

1. c4 e5 2. Nc3 Nf6 3. Nf3 Nc6 4. g3 d5 5. cxd5 Nxd5 6. Bg2 Nb6 7. O-O Be7 8. a3 O-O 9. b4 Be6 10. d3 f6 11. Ne4 Qe8 1-0`,
  },
  {
    id: 'starter-2250-grunfeld',
    platform: 'chesscom',
    white: 'Мастер_2250',
    black: 'Грюнфельд_2260',
    whiteElo: 2250,
    blackElo: 2260,
    result: '1/2-1/2',
    speed: 'classical',
    opening: 'Защита Грюнфельда',
    pgn: `[Event "Classical 30+0"]
[White "Мастер_2250"]
[Black "Грюнфельд_2260"]
[WhiteElo "2250"]
[BlackElo "2260"]
[Result "1/2-1/2"]

1. d4 Nf6 2. c4 g6 3. Nc3 d5 4. cxd5 Nxd5 5. e4 Nxc3 6. bxc3 Bg7 7. Bc4 c5 8. Ne2 Nc6 9. Be3 O-O 10. O-O Bg4 11. f3 Na5 1/2-1/2`,
  },
  {
    id: 'starter-1300-giuoco',
    platform: 'chesscom',
    white: 'Пиано_1300',
    black: 'Защита_1320',
    whiteElo: 1300,
    blackElo: 1320,
    result: '1-0',
    speed: 'bullet',
    opening: 'Итальянская партия (Тишайшая игра)',
    pgn: `[Event "Bullet 1+0"]
[White "Пиано_1300"]
[Black "Защита_1320"]
[WhiteElo "1300"]
[BlackElo "1320"]
[Result "1-0"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d3 d6 6. O-O O-O 7. Re1 a6 8. Bb3 Ba7 9. Nbd2 Ne7 10. Nf1 Ng6 11. Ng3 1-0`,
  },
  {
    id: 'starter-1620-kingsgambit',
    platform: 'chesscom',
    white: 'Романтик_1620',
    black: 'Фалькбеер_1600',
    whiteElo: 1620,
    blackElo: 1600,
    result: '1-0',
    speed: 'bullet',
    opening: 'Королевский гамбит',
    pgn: `[Event "Bullet 2+1"]
[White "Романтик_1620"]
[Black "Фалькбеер_1600"]
[WhiteElo "1620"]
[BlackElo "1600"]
[Result "1-0"]

1. e4 e5 2. f4 exf4 3. Nf3 g5 4. Bc4 g4 5. O-O gxf3 6. Qxf3 Qf6 7. e5 Qxe5 8. d3 Bh6 9. Nc3 Ne7 10. Bd2 Nbc6 1-0`,
  },
  {
    id: 'starter-1800-slav',
    platform: 'chesscom',
    white: 'Ферзь_1800',
    black: 'Славян_1810',
    whiteElo: 1800,
    blackElo: 1810,
    result: '1-0',
    speed: 'rapid',
    opening: 'Славянская защита',
    pgn: `[Event "Rapid 10+0"]
[White "Ферзь_1800"]
[Black "Славян_1810"]
[WhiteElo "1800"]
[BlackElo "1810"]
[Result "1-0"]

1. d4 d5 2. c4 c6 3. Nf3 Nf6 4. Nc3 dxc4 5. a4 Bf5 6. e3 e6 7. Bxc4 Bb4 8. O-O O-O 9. Qe2 Nbd7 10. e4 Bg6 1-0`,
  },
  {
    id: 'starter-2350-berlin',
    platform: 'chesscom',
    white: 'Эксперт_2350',
    black: 'Берлин_2340',
    whiteElo: 2350,
    blackElo: 2340,
    result: '1/2-1/2',
    speed: 'classical',
    opening: 'Испанская партия (Берлинский эндшпиль)',
    pgn: `[Event "Classical 45+15"]
[White "Эксперт_2350"]
[Black "Берлин_2340"]
[WhiteElo "2350"]
[BlackElo "2340"]
[Result "1/2-1/2"]

1. e4 e5 2. Nf3 Nc6 3. Bb5 Nf6 4. O-O Nxe4 5. d4 Nd6 6. Bxc6 dxc6 7. dxe5 Nf5 8. Qxd8+ Kxd8 9. Nc3 Ke8 10. h3 h5 1/2-1/2`,
  },
  {
    id: 'starter-1120-petrov',
    platform: 'chesscom',
    white: 'Любитель_1120',
    black: 'Петров_1150',
    whiteElo: 1120,
    blackElo: 1150,
    result: '1-0',
    speed: 'blitz',
    opening: 'Русская партия',
    pgn: `[Event "Blitz 5+0"]
[White "Любитель_1120"]
[Black "Петров_1150"]
[WhiteElo "1120"]
[BlackElo "1150"]
[Result "1-0"]

1. e4 e5 2. Nf3 Nf6 3. Nxe5 d6 4. Nf3 Nxe4 5. d4 d5 6. Bd3 Nc6 7. O-O Be7 8. c4 Nb4 9. Be2 O-O 10. Nc3 1-0`,
  },
];
