export function createOrthoMatrix(left, right, bottom, top, near = -1, far = 1) {
  const width = right - left;
  const height = top - bottom;
  const depth = far - near;
  return new Float32Array([
    2 / width, 0, 0, 0,
    0, 2 / height, 0, 0,
    0, 0, -2 / depth, 0,
    -(right + left) / width, -(top + bottom) / height, -(far + near) / depth, 1,
  ]);
}

export function computeOrthoBounds(width, height, cols = 10, rows = 20) {
  const aspect = width / height;
  const padX = Math.max(0, (rows * aspect - cols) / 2);
  const padY = Math.max(0, (cols / aspect - rows) / 2);
  return { left: -padX, right: cols + padX, top: -padY, bottom: rows + padY };
}
