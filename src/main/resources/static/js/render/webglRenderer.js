import { createOrthoMatrix, computeOrthoBounds } from './projection.js';
import { createProgram } from './shaders.js';

const vertices = new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1]);
const boardColor = [0.075, 0.114, 0.196];
const cellColor = [0.118, 0.161, 0.231];

export function createWebglRenderer(canvas, frame, { cols, rows, palette, onLost, onRestore }) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false });
  if (!gl) return null;
  let uniforms;
  let projection;

  function resize() {
    const { width, height } = frame.getBoundingClientRect();
    if (!width || !height || gl.isContextLost()) return false;
    const cell = Math.max(1, Math.floor(Math.min(width / cols, height / rows)));
    const dpr = window.devicePixelRatio || 1;
    const pixelWidth = Math.round(cols * cell * dpr);
    const pixelHeight = Math.round(rows * cell * dpr);
    if (projection && canvas.width === pixelWidth && canvas.height === pixelHeight &&
        canvas.dataset.cellPx === String(cell) && canvas.dataset.dpr === String(dpr)) return false;
    canvas.style.width = `${cols * cell}px`;
    canvas.style.height = `${rows * cell}px`;
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    canvas.dataset.cellPx = cell;
    canvas.dataset.dpr = dpr;
    gl.viewport(0, 0, pixelWidth, pixelHeight);
    const { left, right, bottom, top } = computeOrthoBounds(pixelWidth, pixelHeight, cols, rows);
    projection = createOrthoMatrix(left, right, bottom, top);
    gl.uniformMatrix4fv(uniforms.projection, false, projection);
    return true;
  }

  function initialize() {
    const program = createProgram(gl);
    gl.useProgram(program);
    const position = gl.getAttribLocation(program, 'a_position');
    uniforms = Object.fromEntries(['projection', 'offset', 'size', 'color', 'bevel'].map(
      name => [name, gl.getUniformLocation(program, `u_${name}`)],
    ));
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(position);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0.059, 0.09, 0.165, 1);
    projection = null;
    resize();
  }

  function quad(x, y, width, height, rgb, alpha = 1, bevel = 0) {
    gl.uniform2f(uniforms.offset, x, y);
    gl.uniform2f(uniforms.size, width, height);
    gl.uniform4f(uniforms.color, rgb[0], rgb[1], rgb[2], alpha);
    gl.uniform1f(uniforms.bevel, bevel);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  function tile(x, y, rgb, ghost = false) {
    const inset = ghost ? 0.08 : 0.04;
    const size = 1 - 2 * inset;
    quad(x + inset, y + inset, size, size, rgb, ghost ? 0.24 : 1, Number(!ghost));
  }

  function draw(board, active, ghost) {
    if (gl.isContextLost()) return;
    gl.clear(gl.COLOR_BUFFER_BIT);
    quad(0, 0, cols, rows, boardColor);
    board.forEach((row, y) => row.forEach((type, x) => {
      if (type) tile(x, y, palette[type]);
      else quad(x + 0.04, y + 0.04, 0.92, 0.92, cellColor);
    }));
    for (const [x, y, type] of ghost) tile(x, y, palette[type], true);
    for (const [x, y, type] of active) tile(x, y, palette[type]);
  }

  initialize();
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    onLost();
  });
  canvas.addEventListener('webglcontextrestored', () => {
    try {
      initialize();
      onRestore();
    } catch {
      onLost();
    }
  });
  return { resize, draw };
}
