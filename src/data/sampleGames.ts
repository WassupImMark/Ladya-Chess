export interface SampleGamePreset {
  id: string;
  title: string;
  subtitle: string;
  pgn: string;
}

export const SAMPLE_GAMES: SampleGamePreset[] = [
  {
    id: 'opera-tactical',
    title: 'Оперная партия (Пол Морфи, 1858)',
    subtitle: 'Классика жертв и форсированных тактик',
    pgn: `[Event "Paris Opera"]
[Site "Paris FRA"]
[Date "1858.11.02"]
[White "Морфи, Пол"]
[Black "Герцог Карл / граф Исуар"]
[WhiteElo "2520"]
[BlackElo "1980"]
[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`,
  },
  {
    id: 'unfinished-sharp',
    title: 'Неоконченный миттельшпиль (Сицилианская)',
    subtitle: 'Острая позиция для режима «Доиграть ботами»',
    pgn: `[Event "Клубная тренировка"]
[White "Агрессор_RU"]
[Black "Защитник_99"]
[WhiteElo "1840"]
[BlackElo "1820"]
[Result "*"]

1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Bg5 e6 7. f4 Be7 8. Qf3 Qc7 9. O-O-O Nbd7 10. g4 b5 11. Bxf6 Nxf6 12. g5 Nd7 13. f5 Nc5 14. f6 gxf6 15. gxf6 Bf8 *`,
  },
  {
    id: 'endgame-positional',
    title: 'Позиционный штурм и эндшпиль',
    subtitle: 'Длинная партия с разменами и переходом в окончание',
    pgn: `[Event "Быстрый турнир"]
[White "Техник_2100"]
[Black "КонтрИгра"]
[WhiteElo "2110"]
[BlackElo "2065"]
[Result "1-0"]

1. d4 Nf6 2. c4 e6 3. Nf3 d5 4. Nc3 Be7 5. Bg5 O-O 6. e3 h6 7. Bh4 b6 8. cxd5 Nxd5 9. Bxe7 Qxe7 10. Nxd5 exd5 11. Rc1 Be6 12. Qa4 c5 13. Qa3 Rc8 14. Bb5 a6 15. dxc5 bxc5 16. O-O Ra7 17. Be2 Nd7 18. Nd4 Qf8 19. Nxe6 fxe6 20. e4 d4 21. f4 Qe7 22. e5 Nb6 23. Bd3 Nd5 24. f5 Ne3 25. f6 Qb7 26. Rf2 gxf6 27. exf6 c4 28. f7+ Qxf7 29. Rxf7 Rxf7 30. Bg6 Rf6 31. Qe7 Rcf8 32. Qh7# 1-0`,
  },
];
