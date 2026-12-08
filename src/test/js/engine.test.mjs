import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canPlace, createBoard, createGame, hardDrop, move, rotateCW, softDrop, tick, togglePause,
} from '../../main/resources/static/js/game/engine.js';
import { dropIntervalMs } from '../../main/resources/static/js/game/constants.js';
import { createSpawnPiece, PIECE_TYPES, worldCells } from '../../main/resources/static/js/game/pieces.js';
import { createPieceSource } from '../../main/resources/static/js/game/random.js';

const withQueue = (...queue) => createPieceSource({ queue });

test('each bag contains all seven pieces and preview is promoted', () => {
  const source = createPieceSource({ random: () => 0.25 });
  for (let bag = 0; bag < 3; bag++) {
    assert.deepEqual(Array.from({ length: 7 }, source).sort(), [...PIECE_TYPES].sort());
  }
  for (const type of PIECE_TYPES) {
    const game = createGame({ source: withQueue(type, 'J', 'L') });
    assert.equal(game.activePiece.type, type);
    assert.equal(Math.min(...worldCells(game.activePiece).map(([, y]) => y)), 0);
    assert.equal(game.nextPiece, 'J');
    hardDrop(game);
    assert.equal(game.activePiece.type, 'J');
    assert.equal(game.nextPiece, 'L');
    assert.equal(game.board.flat().filter(Boolean).length, 4);
  }
});

test('B1 rejects movement and rotation across occupied cells and board edges', () => {
  const board = createBoard();
  board[10][4] = 'T';
  const game = createGame({ board, source: withQueue('O', 'L') });
  const blocked = [
    ['O', 0, 5, 0, () => move(game, -1)],
    ['O', 8, 5, 0, () => move(game, 1)],
    ['O', 2, 9, 0, () => move(game, 1)],
    ['I', -2, 5, 1, () => rotateCW(game)],
    ['T', 3, 8, 0, () => rotateCW(game)],
    ['I', 3, -1, 0, () => rotateCW(game)],
    ['I', 3, 18, 0, () => rotateCW(game)],
  ];
  for (const [type, x, y, rotation, action] of blocked) {
    const piece = { type, x, y, rotation };
    game.activePiece = piece;
    assert.equal(canPlace(board, piece), true);
    assert.equal(action(), false);
    assert.equal(game.activePiece, piece);
  }
  game.activePiece = { ...createSpawnPiece('T'), y: 5 };
  assert.equal(rotateCW(game), true);
  assert.equal(move(game, -1), true);
  assert.deepEqual(worldCells(game.activePiece).map(cell => cell.slice(0, 2)).sort(),
    [[3, 5], [3, 6], [3, 7], [4, 6]]);
  game.activePiece = { ...createSpawnPiece('O'), y: 18 };
  softDrop(game);
  assert.deepEqual(board.slice(18).map(row => row.slice(4, 6)), [['O', 'O'], ['O', 'O']]);
  assert.equal(game.activePiece.type, 'L');
  assert.equal(game.score, 0);
});

const clearCases = [
  ['B2-1', 1, 0, 0, 100, 1, 1, 3],
  ['B2-2', 2, 0, 0, 300, 2, 1, 0],
  ['B2-3', 3, 12, 1200, 2200, 15, 2, 1],
  ['B2-4', 4, 20, 3000, 5400, 24, 3, 0],
  ['B2-5a', 1, 9, 900, 1000, 10, 2, 3],
  ['B2-5b', 2, 9, 900, 1200, 11, 2, 0],
];

for (const [id, rows, priorLines, priorScore, score, lines, level, remaining] of clearCases) {
  test(`${id} clears ${rows} row(s) and uses the pre-clear level multiplier`, () => {
    const board = createBoard();
    const type = rows === 2 ? 'O' : 'I';
    const filled = type === 'O' ? 8 : 9;
    for (const row of board.slice(-rows)) row.fill('J', 0, filled);
    const game = createGame({ board, linesCleared: priorLines, score: priorScore, source: withQueue(type, 'T') });
    game.activePiece = { type, x: type === 'O' ? 8 : 7, y: 0, rotation: type === 'O' ? 0 : 1 };
    hardDrop(game);
    assert.deepEqual([game.score, game.linesCleared, game.level, game.status], [score, lines, level, 'PLAYING']);
    assert.equal(game.board.length, 20);
    assert.equal(game.board.flat().filter(Boolean).length, remaining);
    assert.deepEqual(game.board.slice(20 - remaining).map(row => row[9]), Array(remaining).fill('I'));
    assert.equal(dropIntervalMs(game.level), [800, 730, 660][level - 1]);
  });
}

test('B2-6 spawn collision ends the game without overwriting fixed cells', () => {
  const board = createBoard();
  board[0][4] = 'J';
  const game = createGame({ source: withQueue('O', 'T', 'I'), score: 500, linesCleared: 5 });
  game.board = board;
  game.activePiece = { type: 'O', x: 0, y: 18, rotation: 0 };
  hardDrop(game);
  assert.equal(game.status, 'GAME_OVER');
  assert.equal(game.activePiece, null);
  assert.equal(game.board[0][4], 'J');
  assert.deepEqual(game.board.slice(-2).map(row => row.slice(0, 2)), [['O', 'O'], ['O', 'O']]);
  assert.equal(game.score, 500);
  assert.equal(hardDrop(game), false);
});

test('gravity uses elapsed time, clamps frames and preserves partial time across pauses', () => {
  const game = createGame({ source: withQueue('O', 'J', 'L') });
  for (let frame = 0; frame < 7; frame++) assert.equal(tick(game, 120), false);
  togglePause(game);
  assert.equal(tick(game, 100), false);
  assert.equal(move(game, -1), false);
  assert.equal(softDrop(game), false);
  assert.equal(game.activePiece.y, 0);
  togglePause(game);
  assert.equal(tick(game, 100), true);
  assert.equal(game.activePiece.y, 1);
  assert.equal(tick(game, -15), false);
  assert.equal(tick(game, 75), false);
  assert.equal(softDrop(game), true);
  assert.equal(game.activePiece.y, 2);
  assert.equal(game.dropAccumulator, 0);
  assert.equal(dropIntervalMs(100), 100);
});
