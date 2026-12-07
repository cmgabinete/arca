// Brilho de vidro em WebGL, só nas bordas dos elementos com data-vidro (cabeçalho e barra).
// Desenha uma vez por tamanho e por tema, sem animação, por isso não gasta bateria em repouso.
// Sem WebGL, fica só o efeito de CSS que já existe.

const VS = "attribute vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }";
const FS = `precision mediump float;
uniform vec2 res; uniform float raio, k, claro, baixo, forca; uniform vec3 cor;
float sdRR(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return min(max(q.x, q.y), 0.) + length(max(q, 0.)) - r; }
void main(){
  vec2 px = vec2(gl_FragCoord.x, res.y - gl_FragCoord.y);
  vec2 c = res * .5, p = px - c, b = c - k;
  float r = min(raio, min(b.x, b.y));
  float d = sdRR(p, b, r);
  float e = clamp(-d / (12. * k), 0., 1.);
  float fio = 1. - smoothstep(0., 1.6 * k, abs(d + .8 * k));
  vec2 g = vec2(sdRR(p + vec2(1., 0.), b, r) - d, sdRR(p + vec2(0., 1.), b, r) - d);
  float luz = max(dot(normalize(g + 1e-5), normalize(vec2(-1., -1.))), 0.);
  float brilho = pow(luz, 3.) * (1. - e) * .45 + fio * (.25 + .35 * luz);
  float veu = pow(1. - e, 3.) * .10;
  vec3 tom = mix(vec3(1.), cor, claro > .5 ? .35 : .55);
  // baixo: só a borda de baixo (cabeçalho), sem véu nem moldura; forca: intensidade do conjunto
  float m = baixo > .5 ? smoothstep(.2, 1., p.y / b.y) : 1.;
  float a = clamp((brilho * m + (baixo > .5 ? 0. : veu)) * forca, 0., 1.);
  gl_FragColor = vec4(tom * a, a);
}`;

const converterCor = (texto) => {
  const h = texto.trim();
  if (!/^#[0-9a-f]{6}$/i.test(h)) return [.133, .827, .933];
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
};
const claroMq = matchMedia("(prefers-color-scheme: light)");

function criar(el) {
  const c = document.createElement("canvas");
  c.className = "vidro";
  c.setAttribute("aria-hidden", "true");
  const gl = c.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false });
  if (!gl) return;
  const sh = (tipo, src) => { const s = gl.createShader(tipo); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  const pos = gl.getAttribLocation(prog, "p");
  gl.enableVertexAttribArray(pos);
  gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
  const U = {};
  for (const nome of ["res", "raio", "k", "claro", "cor", "baixo", "forca"]) U[nome] = gl.getUniformLocation(prog, nome);
  const modo = el.dataset.vidro;
  el.prepend(c);

  const desenhar = () => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return; // escondido: desenha quando aparecer (ResizeObserver)
    const k = Math.min(devicePixelRatio || 1, 2);
    c.width = Math.round(r.width * k);
    c.height = Math.round(r.height * k);
    gl.viewport(0, 0, c.width, c.height);
    gl.uniform2f(U.res, c.width, c.height);
    gl.uniform1f(U.raio, (parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0) * k);
    gl.uniform1f(U.k, k);
    gl.uniform1f(U.claro, claroMq.matches ? 1 : 0);
    gl.uniform1f(U.baixo, modo === "baixo" ? 1 : 0);
    gl.uniform1f(U.forca, modo === "leve" ? .6 : 1);
    const [R, G, B] = converterCor(getComputedStyle(document.documentElement).getPropertyValue("--destaque"));
    gl.uniform3f(U.cor, R, G, B);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  };
  new ResizeObserver(desenhar).observe(el);
  claroMq.addEventListener("change", desenhar);
}

document.querySelectorAll("[data-vidro]").forEach(criar);
