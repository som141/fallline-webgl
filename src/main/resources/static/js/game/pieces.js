const definitions = {
  I: [4, 3, -1, '#22D3EE', [[0, 1], [1, 1], [2, 1], [3, 1]]],
  O: [2, 4, 0, '#FACC15', [[0, 0], [1, 0], [0, 1], [1, 1]]],
  T: [3, 3, 0, '#C084FC', [[1, 0], [0, 1], [1, 1], [2, 1]]],
  S: [3, 3, 0, '#4ADE80', [[1, 0], [2, 0], [0, 1], [1, 1]]],
  Z: [3, 3, 0, '#FB7185', [[0, 0], [1, 0], [1, 1], [2, 1]]],
  J: [3, 3, 0, '#60A5FA', [[0, 0], [0, 1], [1, 1], [2, 1]]],
  L: [3, 3, 0, '#FB923C', [[2, 0], [0, 1], [1, 1], [2, 1]]],
};

export const PIECE_TYPES = Object.keys(definitions);
export const PIECES = Object.fromEntries(Object.entries(definitions).map(
  ([type, [size, x, y, color, initial]]) => {
    const rotations = [initial];
    for (let turn = 1; turn < 4; turn++) {
      rotations.push(rotations[turn - 1].map(([lx, ly]) => [size - 1 - ly, lx]));
    }
    return [type, { x, y, color, rotations }];
  },
));

export function createSpawnPiece(type) {
  const { x, y } = PIECES[type];
  return { type, x, y, rotation: 0 };
}

export function worldCells(piece) {
  return PIECES[piece.type].rotations[piece.rotation].map(
    ([x, y]) => [piece.x + x, piece.y + y, piece.type],
  );
}
