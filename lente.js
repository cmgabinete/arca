// Lente de vidro líquido no menu: segue o item por baixo do rato e dobra o que está por baixo nas bordas,
// com as cores a separarem-se um pouco (como uma lente de verdade). Só no PC, com rato.
// A refração usa um filtro SVG no backdrop-filter, que só o Chrome/Edge desenham; nos outros fica vidro desfocado.

const nav = document.getElementById("nav");
const pode = matchMedia("(hover: hover) and (pointer: fine)");
const NS = "http://www.w3.org/2000/svg";

const lente = document.createElement("div");
lente.className = "lente";
lente.setAttribute("aria-hidden", "true");
nav.prepend(lente);

const svg = document.createElementNS(NS, "svg");
svg.setAttribute("width", "0"); svg.setAttribute("height", "0");
svg.style.position = "absolute";
svg.setAttribute("aria-hidden", "true");
document.body.append(svg);
let tam = "";

// Mapa de deslocamento: perto da borda puxa para dentro (refração), no meio amplia um pouco.
function mapa(w, h) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d"), img = g.createImageData(w, h), d = img.data;
  const r = h / 2, faixa = Math.min(14, r);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const px = x + .5 - w / 2, py = y + .5 - h / 2;
    const qx = Math.abs(px) - (w / 2 - r), qy = Math.abs(py) - (h / 2 - r);
    const fora = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)), dist = r - (Math.min(Math.max(qx, qy), 0) + fora); // distância à borda
    let nx = 0, ny = 0;
    if (qx > 0 && qy > 0) { nx = Math.sign(px) * qx / fora; ny = Math.sign(py) * qy / fora; }
    else if (qx > qy) nx = Math.sign(px); else ny = Math.sign(py);
    const k = dist < faixa ? (1 - dist / faixa) ** 2 : 0;
    const dx = -nx * k - px / w * .5, dy = -ny * k - py / h * .5; // para dentro na borda, lupa leve no meio
    const o = (y * w + x) * 4;
    d[o] = 128 + dx * 127; d[o + 1] = 128 + dy * 127; d[o + 2] = 128; d[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c.toDataURL();
}

function filtro(w, h) {
  if (tam === w + "x" + h) return;
  tam = w + "x" + h;
  const canal = (nome, escala, m) => `<feDisplacementMap in="SourceGraphic" in2="m" scale="${escala}" xChannelSelector="R" yChannelSelector="G" result="d${nome}"/><feColorMatrix in="d${nome}" type="matrix" values="${m}" result="${nome}"/>`;
  svg.innerHTML = `<filter id="refrata" x="0" y="0" width="${w}" height="${h}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
    <feImage href="${mapa(w, h)}" x="0" y="0" width="${w}" height="${h}" result="m"/>
    ${canal("r", 16, "1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0")}
    ${canal("g", 14.5, "0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0")}
    ${canal("b", 13, "0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0")}
    <feBlend in="r" in2="g" mode="screen" result="rg"/><feBlend in="rg" in2="b" mode="screen"/>
  </filter>`;
}

let ativo = null;
nav.addEventListener("pointerover", ev => {
  if (!pode.matches || ev.pointerType !== "mouse") return;
  const b = ev.target.closest(".filtro");
  if (!lente.isConnected) { nav.prepend(lente); ativo = null; lente.classList.remove("vista"); } // o menu é redesenhado pela app e leva a lente
  if (!b || b === ativo) return;
  ativo = b;
  const w = b.offsetWidth, h = b.offsetHeight;
  filtro(w, h);
  const primeira = !lente.classList.contains("vista");
  if (primeira) lente.style.transition = "none"; // a primeira vez aparece no sítio, sem deslizar desde o topo
  Object.assign(lente.style, { width: w + "px", height: h + "px", transform: `translate(${b.offsetLeft}px, ${b.offsetTop}px)` });
  if (primeira) { lente.offsetWidth; lente.style.transition = ""; }
  lente.classList.add("vista");
});
nav.addEventListener("pointerleave", () => { ativo = null; lente.classList.remove("vista"); });
