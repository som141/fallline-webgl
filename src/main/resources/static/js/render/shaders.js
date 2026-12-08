const vertexSource = `
  attribute vec2 a_position;
  uniform mat4 u_projection;
  uniform vec2 u_offset;
  uniform vec2 u_size;
  varying vec2 v_uv;

  void main() {
    v_uv = a_position;
    vec2 worldPos = u_offset + a_position * u_size;
    gl_Position = u_projection * vec4(worldPos, 0.0, 1.0);
  }
`;

const fragmentSource = `
  precision mediump float;
  uniform vec4 u_color;
  uniform float u_bevel;
  varying vec2 v_uv;

  void main() {
    vec3 rgb = u_color.rgb;
    if (u_bevel > 0.5) {
      float edge = min(min(v_uv.x, 1.0 - v_uv.x), min(v_uv.y, 1.0 - v_uv.y));
      if (edge < 0.09) {
        rgb *= 0.72;
      } else if (v_uv.y < 0.18 || v_uv.x < 0.14) {
        rgb = min(rgb * 1.15, vec3(1.0));
      }
    }
    gl_FragColor = vec4(rgb, u_color.a);
  }
`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(log);
  }
  return shader;
}

export function createProgram(gl) {
  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(log);
  }
  return program;
}
