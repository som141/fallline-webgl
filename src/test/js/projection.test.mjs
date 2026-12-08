import assert from 'node:assert/strict';
import test from 'node:test';
import { computeOrthoBounds, createOrthoMatrix } from '../../main/resources/static/js/render/projection.js';

test('top-left and bottom-right board coordinates map to opposite NDC corners', () => {
  const matrix = createOrthoMatrix(0, 10, 20, 0);
  assert.deepEqual([matrix[12], matrix[13]], [-1, 1]);
  assert.ok(Math.abs(matrix[0] * 10 + matrix[12] - 1) < 1e-6);
  assert.ok(Math.abs(matrix[5] * 20 + matrix[13] + 1) < 1e-6);
});

test('projection preserves square physical pixels over both aspect and DPR changes', () => {
  for (const [width, height] of [[340, 680], [440, 880], [600, 600], [150, 620], [263, 525]]) {
    const { left, right, top, bottom } = computeOrthoBounds(width, height);
    assert.ok(Math.abs(width / (right - left) - height / (bottom - top)) < 1e-6);
    assert.ok(Math.abs((right + left) / 2 - 5) < 1e-6);
    assert.ok(Math.abs((bottom + top) / 2 - 10) < 1e-6);
  }
});
