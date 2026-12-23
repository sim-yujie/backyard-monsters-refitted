// Static, Z-up meshes. Only repaint on input, with the same camera as the posters.
const vertex = `
attribute vec3 position, normal;
attribute vec4 tint;
attribute vec2 uv;
uniform float yaw;
varying vec4 colour;
varying vec2 atlas;
varying vec3 face;
vec3 view(vec3 v) {
  float c = cos(yaw), s = sin(yaw);
  vec2 ground = mat2(c,s,-s,c) * v.xy;
  return vec3(ground.x, 0.94*v.z + 0.342*ground.y, 0.94*ground.y - 0.342*v.z);
}
void main(){
  gl_Position=vec4(view(position),1.);
  face=view(normal);
  colour=tint;
  atlas=vec2(uv.x,1.-uv.y);
}`;
const fragment = `
precision mediump float;
uniform sampler2D paint;
varying vec4 colour;
varying vec2 atlas;
varying vec3 face;
void main(){
  vec3 n=normalize(face);
  vec3 base=mix(colour.rgb, texture2D(paint,atlas).rgb,colour.a);
  float light=dot(n,vec3(-.48,.64,-.6));
  float shine=pow(max(0., dot(n,vec3(-.26,.36,-.895))),16.);
  float gloss=mix(.24,.065,colour.a);
  gl_FragColor=vec4(base*(.87+.27*light) + gloss*shine,1.);
}`;

export async function turntable(canvas: HTMLCanvasElement, name: string) {
  const gl = canvas.getContext("webgl", { alpha: true, antialias: true });
  if (!gl) throw Error("No WebGL");
  const program = gl.createProgram()!;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw Error(gl.getProgramInfoLog(program) || "Shader failed");
  gl.useProgram(program);
  const response = await fetch("/models/" + name + ".bin");
  if (!response.ok) throw Error("Model unavailable");
  // Two little-endian counts, 18 bytes per vertex, triangle indices and optional WebP.
  const data = await response.arrayBuffer();
  const [vertices, count] = new Uint32Array(data, 0, 2);
  const end = 8 + vertices * 18;
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(data, 8, end - 8), gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(data, end, count), gl.STATIC_DRAW);
  function attribute(key: string, size: number, type: number, offset: number) {
    const location = gl!.getAttribLocation(program, key);
    gl!.enableVertexAttribArray(location);
    gl!.vertexAttribPointer(location, size, type, true, 18, offset);
  }
  attribute("position", 3, gl.SHORT, 0);
  attribute("normal", 3, gl.BYTE, 6);
  attribute("tint", 4, gl.UNSIGNED_BYTE, 10);
  attribute("uv", 2, gl.UNSIGNED_SHORT, 14);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  const imageStart = end + count * 2;
  if (data.byteLength > imageStart) {
    const bitmap = await createImageBitmap(new Blob([data.slice(imageStart)], { type: "image/webp" }));
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    bitmap.close();
  } else {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  }
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(gl.TEXTURE_2D, axis, gl.CLAMP_TO_EDGE);
  gl.enable(gl.DEPTH_TEST);
  const yaw = gl.getUniformLocation(program, "yaw");
  return (degrees: number) => {
    gl.uniform1f(yaw, (degrees * Math.PI) / 180);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
  };
}
