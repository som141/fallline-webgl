export const BOARD_COLS = 10;
export const BOARD_ROWS = 20;
export const LINE_SCORES = [0, 100, 300, 500, 800];

export function dropIntervalMs(level) {
  return Math.max(100, 800 - (level - 1) * 70);
}
