import "./vidro.js";
import "./lente.js";
import { extrairUrl, lerEtiquetas, fonte, plataforma, tema, TEMAS, compararTemas, agrupar, aplicar, filtrar, tempoDe, prepararImportacao, ics, youtubeId, ordenar, eCaptura, CAPTURA, NOTA, eNota, tituloDaNota, deHoje, FILME, eFilme, filmeUrl, filmeDe } from "./logica.js";

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...filhos) => { const e = Object.assign(document.createElement(tag), props); e.append(...filhos); return e; };
const cfg = window.ARCA ?? {};
const bd = cfg.url && window.supabase ? window.supabase.createClient(cfg.url, cfg.chave) : null;
const aqui = location.href.split(/[?#]/)[0];

// Relido sempre do localStorage, para dois separadores abertos não apagarem a fila um do outro.
// shortcut: cabe em ~5 MB (uns milhares de links); passar para IndexedDB se lá chegar.
const ler = (k, v) => { try { return JSON.parse(localStorage.getItem("arca:" + k)) ?? v; } catch { return v; } };
const gravar = (k, v) => localStorage.setItem("arca:" + k, JSON.stringify(v));

const assinadas = new Map(); // capturas: id → endereço da imagem ("" = não existe)
let aAssinar = false;
let aSolta = false; // o formulário está a tratar uma nota solta (sem link)
let aVer = null, saiu = 0; // depois de ver: link aberto e hora a que se saiu da app
let selecao = null; // null = fora do modo de seleção; Set de ids quando está ligado
let utilizador = null, filtro = { q: "", tema: null, plataforma: null, etiqueta: null, estado: null }, aEditar = null, semPrevia = false;
const todos = () => aplicar(ler("links", []), ler("fila", []));

// ---------- sincronizar ----------
function juntar(...ops) {
  gravar("fila", [...ler("fila", []), ...ops.map(op => ({ ...op, n: crypto.randomUUID() }))]);
  mostrar();
  sincronizar();
}

async function enviar(op) {
  const t = bd.from("links");
  // lote = importação: o que já existir (noutro aparelho, por exemplo) é ignorado.
  const { error } = await (op.t === "lote" ? t.upsert(op.dados, { onConflict: "user_id,url", ignoreDuplicates: true }) : op.t === "ins" ? t.insert(op.dados) : op.t === "upd" ? t.update(op.dados).eq("id", op.id) : t.delete().eq("id", op.id));
  if (error && error.code !== "23505") throw error; // 23505: esse link já estava guardado
  if (op.t === "del") await Promise.all(["capas", "capturas"].map(p => bd.storage.from(p).remove([`${utilizador}/${op.id}`]))); // a imagem fica numa das duas
}

async function buscar() {
  const tudo = [];
  for (;;) {
    const { data, error } = await bd.from("links").select("*").order("criado_em", { ascending: false }).order("id").range(tudo.length, tudo.length + 499);
    if (error) throw error;
    tudo.push(...data);
    if (data.length < 500) return tudo;
  }
}

let pedido = false, aCorrer = false;
async function sincronizar() {
  if (!bd || !utilizador) return;
  pedido = true;
  if (aCorrer) return;
  aCorrer = true;
  try {
    await navigator.locks.request("arca", async () => {
      while (pedido) {
        pedido = false;
        for (let f; (f = ler("fila", [])).length;) {
          await enviar(f[0]);
          gravar("fila", ler("fila", []).filter(o => o.n !== f[0].n));
        }
        gravar("links", await buscar());
        if (/^(Sem ligação|Não deu para sincronizar)/.test($("estado").textContent)) $("estado").textContent = ""; // as outras mensagens ficam
        mostrar();
      }
      previas();
      const fila = ler("fila", []), velhos = ler("links", []).filter(l => l.apagado_em && Date.now() - new Date(l.apagado_em) > 30 * 864e5 && !fila.some(o => o.id === l.id));
      if (velhos.length) setTimeout(() => juntar(...velhos.map(l => ({ t: "del", id: l.id })))); // passaram os 30 dias nos Apagados
    });
  } catch (e) {
    const n = ler("fila", []).length;
    const falta = n ? ` ${n === 1 ? "1 alteração" : n + " alterações"} por enviar.` : "";
    const rede = !navigator.onLine || /fetch|network|load failed/i.test(e.message ?? "");
    $("estado").textContent = (rede ? "Sem ligação." : "Não deu para sincronizar: " + e.message + ".") + falta;
  } finally { aCorrer = false; }
}

let aProcurar = false;
async function previas() {
  if (aProcurar || semPrevia) return;
  aProcurar = true;
  try {
    const vistos = new Set();
    for (let l; (l = ler("links", []).find(l => !l.previa_em && !vistos.has(l.id)));) {
      vistos.add(l.id);
      const { data, error } = await bd.functions.invoke("previa", { body: { id: l.id } });
      if (error && error.context?.status === 404 && (await error.context.json?.().catch(() => ({})))?.erro) continue; // apagado entretanto
      if (error) { semPrevia = true; break; } // função indisponível: volta a tentar na próxima abertura
      gravar("links", ler("links", []).map(x => x.id === l.id ? { ...x, ...data } : x));
      mostrar();
    }
  } finally { aProcurar = false; }
}

// ---------- ecrã ----------
// ---------- calendário (ecrã inicial) ----------
let mesAg = new Date(), diaAg = new Date();
const diaChave = d => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
function agendaRender(links) {
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  const porDia = new Map();
  links.filter(l => l.lembrete_em).forEach(l => { const k = diaChave(new Date(l.lembrete_em)); porDia.set(k, [...(porDia.get(k) ?? []), l]); });
  const ano = mesAg.getFullYear(), mes = mesAg.getMonth();
  const offset = new Date(ano, mes, 1).getDay(); // a semana começa ao domingo, como no calendário do iPhone
  $("agenda-mes").replaceChildren(el("span", { textContent: new Date(ano, mes, 1).toLocaleString("pt-PT", { month: "long" }) }), " " + ano);
  // 6 semanas completas: os dias do mês anterior e do seguinte aparecem apagados.
  const celulas = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(ano, mes, i - offset + 1), k = diaChave(d);
    const classes = ["dia", d.getMonth() !== mes && "fora", d < hoje && "passado", +d === +hoje && "hoje", porDia.has(k) && "tem", k === diaChave(diaAg) && "sel"].filter(Boolean).join(" ");
    return el("button", { type: "button", className: classes, textContent: d.getDate(), onclick: () => { diaAg = d; if (d.getMonth() !== mes) mesAg = new Date(d.getFullYear(), d.getMonth(), 1); mostrar(); } });
  });
  $("agenda-dias").replaceChildren(...celulas);
  const dia = porDia.get(diaChave(diaAg)) ?? [];
  $("agenda-lista").replaceChildren(...dia.sort((a, b) => a.lembrete_em.localeCompare(b.lembrete_em)).map(l => el("li", {}, el("span", { className: "hora", textContent: new Date(l.lembrete_em).toLocaleString("pt-PT", { hour: "2-digit", minute: "2-digit" }) }), eNota(l.url) ? el("span", { className: "evento", textContent: l.titulo || "Evento" }) : el("a", { href: l.url, target: "_blank", rel: "noopener noreferrer", textContent: l.titulo || fonte(l.url) }))));
  $("agenda-vazia").textContent = dia.length ? "" : `Sem lembretes em ${diaAg.toLocaleDateString("pt-PT", { day: "numeric", month: "long" })}.`;
  $("agenda-vazia").hidden = dia.length > 0;
}
// ---------- tamanho dos cartões do ecrã inicial ----------
// O browser põe width/height no style quando se arrasta o canto; ao largar, guarda-se. Só no PC (o iPhone não tem a pega).
const cartoes = () => document.querySelectorAll("#painel > [data-cartao]");
cartoes().forEach(w => { const t = ler("tamanhos", {})[w.dataset.cartao]; if (t) Object.assign(w.style, t); });
addEventListener("pointerup", () => {
  const t = {};
  cartoes().forEach(w => { if (w.style.width || w.style.height) t[w.dataset.cartao] = { width: w.style.width, height: w.style.height }; });
  if (JSON.stringify(t) !== JSON.stringify(ler("tamanhos", {}))) gravar("tamanhos", t);
});
$("b-tamanhos").onclick = () => { gravar("tamanhos", {}); cartoes().forEach(w => w.style.width = w.style.height = ""); };
$("c-descarregar").checked = ler("descarregar", false); // guardado só neste aparelho
$("c-descarregar").onchange = ev => { gravar("descarregar", ev.target.checked); mostrar(); };

// "Abrir Calendário" abre a app Calendário; só existe no iPhone e no iPad.
$("ag-abrir").hidden = !(/iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
$("ag-ant").onclick = () => { mesAg = new Date(mesAg.getFullYear(), mesAg.getMonth() - 1, 1); mostrar(); };
$("ag-seg").onclick = () => { mesAg = new Date(mesAg.getFullYear(), mesAg.getMonth() + 1, 1); mostrar(); };

function mostrar() {
  const tudo = todos(), links = tudo.filter(l => !l.apagado_em), apagados = tudo.filter(l => l.apagado_em);
  const conta = (v, n) => v.forEach(x => n.set(x, (n.get(x) ?? 0) + 1));
  const temas = new Map(), plats = new Map(), ets = new Map();
  links.forEach(l => { conta([tema(l)], temas); conta([plataforma(l.url)], plats); conta(l.etiquetas, ets); });
  const ordem = m => [...m].sort((a, b) => a[0].localeCompare(b[0], "pt"));
  if (filtro.tema && !temas.has(filtro.tema)) filtro.tema = null;
  if (filtro.plataforma && !plats.has(filtro.plataforma)) filtro.plataforma = null;
  if (filtro.etiqueta && !ets.has(filtro.etiqueta)) filtro.etiqueta = null;

  // Número = quantos links dá clicar neste filtro com os outros que já estão ativos (o "Todos" só mantém a pesquisa).
  const contar = novo => filtrar(novo.estado === "apagados" ? apagados : links, Object.keys(novo).length ? { ...filtro, ...novo } : { q: filtro.q }).length;
  const item = (nome, novo) => {
    const [k, v] = Object.entries(novo)[0] ?? [];
    const ativo = k ? filtro[k] === v : ["tema", "plataforma", "etiqueta", "estado"].every(c => filtro[c] === null);
    const b = el("button", { className: "filtro" }, el("span", { textContent: nome }), el("span", { className: "n", textContent: contar(novo) }));
    if (ativo) b.setAttribute("aria-current", "true");
    // Cada grupo (tema, plataforma, etiqueta, estado) tem um valor; clicar de novo desliga, "Todos" limpa tudo. Grupos diferentes combinam-se.
    b.onclick = () => { selecao?.clear(); filtro = k ? { ...filtro, [k]: ativo ? null : v } : { q: filtro.q, tema: null, plataforma: null, etiqueta: null, estado: null }; mostrar(); };
    return b;
  };
  const grupo = (nome, itens) => itens.length ? [el("h2", { className: "grupo", textContent: nome }), ...itens] : [];
  const foco = document.activeElement?.closest?.("#nav button")?.firstChild.textContent;
  $("nav").replaceChildren(
    item("Início", {}),
    item("Todos", { estado: "todos" }),
    item("Por ver", { estado: "porVer" }),
    item("Acrescentados hoje", { estado: "hoje" }),
    ...(links.some(l => l.morto) ? [item("Já não abrem", { estado: "morto" })] : []),
    ...(apagados.length ? [item("Apagados", { estado: "apagados" })] : []),
    ...grupo("Temas", [...temas.keys()].sort((a, b) => compararTemas(a, b)).map(t => item(t, { tema: t }))),
    ...grupo("Plataformas", ordem(plats).filter(([p]) => p !== "Notas" && p !== "Filmes e séries").map(([p]) => item(p, { plataforma: p }))),
    ...grupo("Etiquetas", ordem(ets).map(([e]) => item("#" + e, { etiqueta: e }))));
  if (foco) [...$("nav").querySelectorAll("button")].find(b => b.firstChild.textContent === foco)?.focus();
  $("colecoes").replaceChildren(...[...new Set([...TEMAS, ...temas.keys()])].map(t => el("option", { value: t })));

  assinarFaltam(links.concat(apagados));
  const inicio = !(filtro.q || filtro.tema || filtro.plataforma || filtro.etiqueta || filtro.estado);
  document.body.classList.toggle("inicio", inicio);
  $("painel").hidden = !inicio;
  agendaRender(links);
  const visiveis = ordenar(filtrar(filtro.estado === "apagados" ? apagados : links, filtro), $("ordem").value);
  anel(visiveis);
  const editarFoco = document.activeElement?.dataset?.editar;
  const fixos = visiveis.filter(l => l.fixo);
  if (inicio) $("lista").replaceChildren(...blocos(links));
  else $("lista").replaceChildren(...[...(fixos.length ? [["Afixados", fixos]] : []), ...(($("ordem").value === "tema") ? agrupar(visiveis.filter(l => !l.fixo)) : [[$("ordem").selectedOptions[0].text, visiveis.filter(l => !l.fixo)]])].filter(([, ls]) => ls.length).map(([t, ls]) => secao(ls.length, el("h2", { textContent: t }), el("ul", {}, ...ls.map(linha)))));
  if (editarFoco) document.querySelector(`[data-editar="${editarFoco}"]`)?.focus();
  $("vazio").hidden = inicio ? links.length > 0 : visiveis.length > 0;
  barra();
  $("vazio").textContent = filtro.estado === "apagados" ? "Não há nada nos Apagados." : links.length ? "Nada encontrado com esta pesquisa." : "Ainda não há links. Cola o primeiro na barra de cima, ou abre as Definições para ligar o iPhone.";
}

const RECUPERAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 3-6.2M4 4v5h5"/></svg>';
const CRUZ = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const ESTRELA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/></svg>';
const PARTILHA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3M8 7l4-4 4 4M6 11H5v10h14V11h-1"/></svg>';
const DESCARREGAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></svg>';
const LAPIS ='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 20 1-5L16 4l4 4L9 19zM14 6l4 4"/></svg>';
const secao = (n, ...filhos) => { const s = el("section", {}, ...filhos); s.style.setProperty("--n", n); return s; };
function capaDe(l, texto) {
  const capa = el("span", { className: "capa" });
  const inicial = () => capa.replaceChildren(el("span", { textContent: texto }));
  capa.style.setProperty("--h", 180 + [...fonte(l.url)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 160, 7)); // só tons do néon: do ciano ao rosa
  if (eNota(l.url)) { capa.classList.add("papel"); inicial(); capa.firstChild.textContent = l.nota || l.titulo; } // a capa é o próprio texto
  else if (eCaptura(l.url)) { if (assinadas.get(l.id)) capa.append(el("img", { src: assinadas.get(l.id), alt: "", loading: "lazy", onerror: inicial })); else inicial(); }
  else if (/^https:\/\//.test(l.imagem)) capa.append(el("img", { src: l.imagem, alt: "", loading: "lazy", onerror: inicial })); else inicial();
  return capa;
}

// Página inicial: só os 3 mais recentes de cada; "Ver todos" abre o filtro com o resto.
function blocos(links) {
  const ver = (rotulo, novo) => el("button", { type: "button", className: "discreto ver-todos", textContent: rotulo + " ›",
    onclick: () => { filtro = { q: "", tema: null, plataforma: null, etiqueta: null, estado: null, ...novo }; mostrar(); scrollTo(0, 0); } });
  return [
    ["Filmes e séries", links.filter(l => eFilme(l.url) && !l.visto), ver("Ver todos", { tema: FILMES })],
    ["Notas", links.filter(l => eNota(l.url) && !l.lembrete_em), ver("Ver todas", { plataforma: "Notas" })],
    ["Recentes", links.filter(l => !eNota(l.url) && !eCaptura(l.url) && !eFilme(l.url)), ver("Ver todos", { estado: "todos" })],
  ].filter(([, ls]) => ls.length).map(([t, ls, b]) => {
    const roda = ls.length >= 2, top = ls.slice(0, 12);
    const faces = roda ? Array.from({ length: 12 }, (_, i) => top[i % top.length]) : top; // sempre 12 (repetidos se forem poucos): os anéis ficam iguais e giram em sintonia
    const ul = el("ul", {}, ...faces.map(linha));
    return secao(roda ? 3 : Math.min(3, ls.length), el("h2", {}, el("span", { textContent: t }), b), roda ? anel3d(ul, t) : ul);
  });
}

// Início: um bloco com 2 ou mais vira um anel 3D que gira devagar. Arrastar roda; com o rato ou o foco em cima, para.
// Só os cartões da frente ficam clicáveis e no teclado (inert nos de trás); "Ver todos" mostra a lista completa.
const aneis = new Set(), angulos = new Map();
let arrasto = null;
addEventListener("pointermove", ev => {
  if (!arrasto) return;
  const a = arrasto, g = a.g;
  if (Math.abs(ev.clientX - a.x0) > 6) a.moveu = g.drag = g.arrastou = true;
  if (!a.moveu) return;
  g.vel = (ev.clientX - a.ultimo) * .25; a.ultimo = ev.clientX;
  g.ang = a.ang0 + (ev.clientX - a.x0) * .25; g.por();
});
const largar = () => { if (arrasto) arrasto.g.drag = false; arrasto = null; };
addEventListener("pointerup", largar); addEventListener("pointercancel", largar);
function anel3d(ul, chave) {
  const lis = [...ul.children], n = lis.length, passo = 360 / n, raio = Math.max(260, Math.round(135 / Math.tan(Math.PI / n)));
  const palco = el("div", { className: "palco3d" }, ul), g = { ul, ang: angulos.get(chave) ?? 0, vel: 0 };
  ul.classList.add("anel3d");
  lis.forEach((li, i) => li.style.transform = `rotateY(${i * passo}deg) translateZ(${raio}px)`);
  g.por = () => {
    angulos.set(chave, g.ang);
    ul.style.transform = `translateZ(${-raio}px) rotateY(${g.ang}deg)`;
    lis.forEach((li, i) => { const c = Math.cos((i * passo + g.ang) * Math.PI / 180); li.style.opacity = .15 + .85 * Math.max(0, c); li.inert = c < .7; });
  };
  palco.onpointerenter = () => g.sobre = true;
  palco.onpointerleave = () => g.sobre = false;
  palco.addEventListener("focusin", () => g.foco = true);
  palco.addEventListener("focusout", () => g.foco = false);
  palco.addEventListener("dragstart", ev => ev.preventDefault()); // senão o browser arrasta o link em vez de rodar
  palco.onpointerdown = ev => { if (!ev.button) arrasto = { g, x0: ev.clientX, ultimo: ev.clientX, ang0: g.ang, moveu: false }; g.vel = 0; };
  palco.addEventListener("click", ev => { if (g.arrastou) { ev.preventDefault(); ev.stopPropagation(); g.arrastou = false; } }, true); // um arrasto não abre o cartão
  g.por();
  if (!aneis.size) requestAnimationFrame(girar);
  aneis.add(g);
  return palco;
}
let antes = 0;
function girar(t) {
  const quieto = matchMedia("(prefers-reduced-motion: reduce)").matches, dt = Math.min(50, t - antes || 16); // em ms; o teto evita saltos ao voltar à app
  antes = t;
  for (const g of aneis) {
    if (!g.ul.isConnected) { aneis.delete(g); continue; } // a lista foi refeita
    if (g.drag) continue;
    if (Math.abs(g.vel) > .05) { g.ang += g.vel; g.vel *= .93; g.por(); }
    else if (!g.sobre && !g.foco && !quieto && !document.hidden) { g.ang -= dt * .008; g.por(); } // 8° por segundo
  }
  if (aneis.size) requestAnimationFrame(girar);
}

// Anel 3D com as capturas (filtro Capturas) ou com as capas dos filmes (tema Filmes e séries): arrasta para rodar, toca para abrir.
// A lista por baixo tem os mesmos, por isso fica fora do teclado.
let angAnel = 0;
const FILMES = "Filmes e séries";
function anel(links) {
  const a = $("anel"), cil = a.firstChild, filmes = filtro.tema === FILMES && !filtro.plataforma;
  const itens = links.filter(l => filmes ? eFilme(l.url) && l.imagem : eCaptura(l.url) && assinadas.get(l.id)).slice(0, 24);
  a.hidden = (!filmes && filtro.plataforma !== "Capturas") || filtro.estado === "apagados" || itens.length < (filmes ? 1 : 3); // os filmes aparecem logo desde o primeiro
  a.classList.toggle("filmes", filmes);
  const chave = itens.map(l => l.id + l.visto).join();
  if (a.hidden || a.dataset.chave === chave) return;
  a.dataset.chave = chave;
  const n = itens.length, passo = 360 / n, raio = Math.max(220, Math.round((filmes ? 110 : 96) / Math.tan(Math.PI / n)));
  cil.replaceChildren(...itens.map((l, i) => {
    const f = filmes ? faceFilme(l) : el("div", { className: "face" }, el("img", { src: assinadas.get(l.id), alt: "", draggable: false }));
    f.style.transform = `rotateY(${i * passo}deg) translateZ(${raio}px)`;
    f.dataset.i = i;
    return f;
  }));
  const por = () => {
    cil.style.transform = `translateZ(${-raio}px) rotateY(${angAnel}deg)`;
    [...cil.children].forEach((f, i) => f.style.opacity = .15 + .85 * Math.max(0, Math.cos((i * passo + angAnel) * Math.PI / 180))); // as de trás ficam esbatidas
  };
  let x0, ang0, vel = 0, ultimo, arrastou;
  a.onpointerdown = ev => { x0 = ultimo = ev.clientX; ang0 = angAnel; vel = 0; arrastou = false; a.setPointerCapture(ev.pointerId); };
  a.onpointermove = ev => {
    if (x0 == null) return;
    if (Math.abs(ev.clientX - x0) > 6) arrastou = true;
    vel = (ev.clientX - ultimo) * .3; ultimo = ev.clientX;
    angAnel = ang0 + (ev.clientX - x0) * .3; por();
  };
  a.onpointercancel = () => x0 = null;
  a.onpointerup = ev => {
    x0 = null;
    if (!arrastou) {
      const alvo = document.elementFromPoint(ev.clientX, ev.clientY), l = itens[alvo?.closest(".face")?.dataset.i];
      if (!l) return;
      if (!filmes) return verCaptura(l, l.titulo);
      return alvo.closest(".ja-vi") ? juntar({ t: "upd", id: l.id, dados: { visto: !l.visto } }) : verFilme(l);
    }
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const inercia = () => { if (Math.abs(vel) < .05 || x0 != null) return; angAnel += vel; vel *= .93; por(); requestAnimationFrame(inercia); };
    requestAnimationFrame(inercia);
  };
  por();
}

// ---------- filmes e séries (TMDB, pela função "tmdb" do Supabase) ----------
const subtitulo = l => { const f = filmeDe(l.url); return [f.tipo === "tv" ? "Série" : "Filme", f.ano].filter(Boolean).join(" · "); };
function faceFilme(l) {
  const trailer = !!filmeDe(l.url).trailer;
  const f = el("div", { className: "face filme" }, el("img", { src: l.imagem, alt: "", draggable: false }),
    el("span", { className: "rotulo" }, el("strong", { textContent: l.titulo }), el("span", { className: "sub", textContent: subtitulo(l) }),
      el("span", { className: "acoes" }, el("button", { type: "button", className: "trailer", tabIndex: -1, textContent: trailer ? "▶ Trailer" : "Ver no TMDB" }),
        el("button", { type: "button", className: "ja-vi", tabIndex: -1, textContent: l.visto ? "✓ Já vi" : "Já vi" }))));
  f.classList.toggle("visto", !!l.visto);
  return f;
}
const paginaTmdb = l => { const f = filmeDe(l.url); return `https://www.themoviedb.org/${f.tipo}/${f.id}`; };
// Abre o trailer e vai buscar outra vez onde ver (as plataformas mudam; o que ficou na nota pode estar velho).
async function verFilme(l) {
  const f = filmeDe(l.url);
  verVideo(f.trailer, "https://www.youtube.com/watch?v=" + f.trailer, l.titulo);
  const onde = $("v-onde"), st = $("v-stremio");
  st.href = "https://web.stremio.com/#/search?search=" + encodeURIComponent(l.titulo); st.hidden = false; // sem o código do IMDb, procura pelo nome
  onde.hidden = false; onde.textContent = "A ver onde está disponível…";
  const { data: d, error } = bd && navigator.onLine ? await bd.functions.invoke("tmdb", { body: { tipo: f.tipo, id: Number(f.id) } }) : { error: true };
  if (!$("d-video").open) return;
  if (error || !d) return onde.textContent = "Sem internet para ver onde está disponível.";
  if (/^tt\d+$/.test(d.imdb ?? "")) st.href = f.tipo === "tv" ? `https://web.stremio.com/#/detail/series/${d.imdb}` : `https://web.stremio.com/#/detail/movie/${d.imdb}/${d.imdb}`;
  onde.textContent = textoOnde(d);
  const linha = d.onde.length ? "Onde ver: " + d.onde.join(", ") : "", antiga = (l.nota ?? "").match(/^Onde ver: .*$/m)?.[0] ?? "";
  if (linha && linha !== antiga) { // a nota fica certa para a próxima vez
    const nota = antiga ? l.nota.replace(antiga, linha) : [linha, l.nota].filter(Boolean).join("\n\n");
    juntar({ t: "upd", id: l.id, dados: { nota: nota.slice(0, 10000) } });
  }
}
function textoOnde(d) {
  if (d.onde.length) return "Onde ver em Portugal: " + d.onde.join(", ") + ".";
  const quando = d.estreia ? new Date(d.estreia + "T12:00") : null;
  if (quando > new Date()) return `Estreia a ${quando.toLocaleDateString("pt-PT", { day: "numeric", month: "long", year: "numeric" })}. Ainda não está em nenhuma plataforma.`;
  if (d.alugar?.length) return "Não está em nenhuma subscrição em Portugal. Para alugar ou comprar: " + d.alugar.join(", ") + ".";
  return "Ainda não está em nenhuma plataforma em Portugal (pode estar só no cinema).";
}

let procura = 0;
async function procurarFilmes() {
  const q = $("f-filme").elements.q.value.trim(), meu = ++procura;
  $("erro-filme").textContent = "";
  $("filmes-listas").hidden = !!q;
  if (!q) { $("filmes-res").replaceChildren(); return mostrarListas(); }
  if (!bd || !navigator.onLine) return $("erro-filme").textContent = "Precisa de internet.";
  const { data, error } = await bd.functions.invoke("tmdb", { body: { q } });
  if (meu !== procura) return; // já se escreveu outra coisa
  if (error) return $("erro-filme").textContent = "Não deu para procurar. Confirma a chave do TMDB na função tmdb.";
  $("filmes-res").replaceChildren(...data.map(r => el("li", {}, el("button", { type: "button", onclick: () => escolherFilme(r) },
    r.capa ? el("img", { src: r.capa.replace("/w500/", "/w92/"), alt: "", loading: "lazy" }) : el("span", { className: "sem-capa" }),
    el("span", {}, el("strong", { textContent: r.titulo }), el("span", { className: "meta", textContent: [r.tipo === "tv" ? "Série" : "Filme", r.ano].filter(Boolean).join(" · ") }))))));
  if (!data.length) $("erro-filme").textContent = "Não encontrei nada com esse nome.";
}
// Sem nada escrito: filas de capas (em destaque, no cinema, plataformas). Ficam em memória até fechar a app.
let listasFilmes = null, guardouFilme = false;
const chaveFilme = (tipo, id) => tipo + "/" + id;
async function mostrarListas() {
  const caixa = $("filmes-listas");
  if (!listasFilmes) {
    caixa.replaceChildren(el("p", { className: "meta", textContent: "A carregar sugestões…" }));
    const { data, error } = bd && navigator.onLine ? await bd.functions.invoke("tmdb", { body: { listas: true } }) : { error: true };
    if (error || !data?.length) return caixa.replaceChildren(el("p", { className: "meta", textContent: "Não deu para carregar as sugestões. Escreve o nome em cima." }));
    listasFilmes = data;
  }
  const guardados = new Set(todos().filter(l => eFilme(l.url) && !l.apagado_em).map(l => { const f = filmeDe(l.url); return chaveFilme(f.tipo, f.id); }));
  caixa.replaceChildren(...listasFilmes.map(g => el("section", { className: "fila-filmes" }, el("h3", { textContent: g.nome }),
    el("div", { className: "capas" }, ...g.itens.map(r => {
      const b = el("button", { type: "button", onclick: () => escolherFilme(r, b) },
        r.capa ? el("img", { src: r.capa.replace("/w500/", "/w185/"), alt: "", loading: "lazy" }) : el("span", { className: "sem-capa" }),
        el("span", { className: "nome", textContent: r.titulo }));
      b.setAttribute("aria-label", `${r.titulo}, ${r.tipo === "tv" ? "série" : "filme"}${r.ano ? " de " + r.ano : ""}`);
      b.classList.toggle("ja", guardados.has(chaveFilme(r.tipo, r.id)));
      return b;
    })))));
}
// botao = veio das filas: a janela fica aberta para escolher mais.
async function escolherFilme(r, botao = null) {
  const base = `${FILME}${r.tipo}/${r.id}?`, existe = todos().find(l => l.url.startsWith(base) && !l.apagado_em);
  if (existe) return $("erro-filme").textContent = `"${existe.titulo}" já está na Arca.`;
  if (botao?.disabled) return;
  if (botao) botao.disabled = true;
  $("erro-filme").textContent = "A buscar o trailer e onde ver…";
  const { data: d, error } = await bd.functions.invoke("tmdb", { body: { tipo: r.tipo, id: r.id } });
  if (botao) botao.disabled = false;
  if (error) return $("erro-filme").textContent = "Não deu para buscar os detalhes. Tenta outra vez.";
  const id = crypto.randomUUID(), agora = new Date().toISOString();
  const nota = [d.onde.length ? "Onde ver: " + d.onde.join(", ") : "", d.resumo].filter(Boolean).join("\n\n");
  juntar({ t: "ins", id, dados: { id, user_id: utilizador, url: filmeUrl({ tipo: r.tipo, id: r.id, ano: d.ano || r.ano, trailer: d.trailer }), titulo: (d.titulo || r.titulo).slice(0, 300),
    imagem: d.capa || r.capa, nota: nota.slice(0, 10000), colecao: FILMES, etiquetas: [], visto: false, criado_em: agora, previa_em: agora } });
  guardouFilme = true;
  if (botao) { botao.classList.add("ja"); $("erro-filme").textContent = `"${d.titulo || r.titulo}" guardado.`; return; }
  $("d-filme").close();
}
$("d-filme").onclose = () => {
  if (!guardouFilme) return;
  guardouFilme = false;
  filtro = { q: "", tema: FILMES, plataforma: null, etiqueta: null, estado: null }; $("q").value = ""; // mostrar o que se acabou de guardar
  mostrar();
};
let esperaFilme;
$("f-filme").onsubmit = ev => { ev.preventDefault(); clearTimeout(esperaFilme); procurarFilmes(); };
$("f-filme").elements.q.oninput = () => { clearTimeout(esperaFilme); esperaFilme = setTimeout(procurarFilmes, 400); };
$("b-filme").onclick = () => { $("f-filme").reset(); $("d-filme").showModal(); procurarFilmes(); };

function linha(l) {
  const nome = l.titulo || l.url.replace(/^https?:\/\/(www\.)?/, "");
  const capa = capaDe(l, fonte(l.url));
  const dia = new Date(l.criado_em);
  const data = dia.toLocaleDateString("pt-PT", { day: "numeric", month: "long", ...(dia.getFullYear() !== new Date().getFullYear() && { year: "numeric" }) });
  const extra = [eFilme(l.url) ? subtitulo(l) : fonte(l.url), data, ...l.etiquetas.map(e => "#" + e)].filter(Boolean).join(" · ");
  const corpo = el("span", { className: "corpo" }, el("strong", { textContent: nome }), el("span", { className: "meta", textContent: extra }));
  if (l.nota && !eNota(l.url)) corpo.append(el("span", { className: "nota", textContent: l.nota }));
  if (l.morto) corpo.prepend(el("span", { className: "aviso", textContent: "Já não abre" }));
  const abrir = el("a", { target: "_blank", rel: "noopener noreferrer", className: "abrir" }, capa, corpo);
  if (/^https?:\/\//i.test(l.url)) abrir.href = eFilme(l.url) ? paginaTmdb(l) : eCaptura(l.url) || eNota(l.url) ? "#" : l.url;
  abrir.onclick = ev => {
    if (selecao) { ev.preventDefault(); selecao.has(l.id) ? selecao.delete(l.id) : selecao.add(l.id); ev.currentTarget.closest("li").classList.toggle("sel", selecao.has(l.id)); return barra(); }
    if (eNota(l.url)) { ev.preventDefault(); return abrirLink(l); }
    if (eFilme(l.url) && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey) { ev.preventDefault(); return verFilme(l); } // ver o trailer não é ver o filme
    if (!l.visto) setTimeout(() => juntar({ t: "upd", id: l.id, dados: { visto: true } })); // depois do clique, para não refazer a lista a meio
    if (eCaptura(l.url)) { ev.preventDefault(); return verCaptura(l, nome); }
    aVer = l.id; // ao voltar, pergunta se fica ou vai para os Apagados
    const yt = youtubeId(l.url);
    if (yt && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey) { ev.preventDefault(); verVideo(yt, l.url, nome); }
  };
  if (l.apagado_em) {
    const fim = new Date(new Date(l.apagado_em).getTime() + 30 * 864e5).toLocaleDateString("pt-PT", { day: "numeric", month: "long" });
    corpo.append(el("span", { className: "aviso", textContent: `Apaga-se de vez a ${fim}` }));
    const rec = el("button", { className: "icone editar lembrar", title: "Recuperar", innerHTML: RECUPERAR, onclick: () => juntar({ t: "upd", id: l.id, dados: { apagado_em: null } }) });
    rec.setAttribute("aria-label", "Recuperar " + nome);
    const fora = el("button", { className: "icone editar", title: "Apagar para sempre", innerHTML: CRUZ, onclick: () => confirm("Apagar para sempre? Não dá para desfazer.") && juntar({ t: "del", id: l.id }) });
    fora.setAttribute("aria-label", "Apagar para sempre " + nome);
    const li = el("li", {}, abrir, rec, fora);
    li.classList.toggle("sel", !!selecao?.has(l.id));
    return li;
  }
  const editar = el("button", { className: "icone editar", title: "Editar", innerHTML: LAPIS, onclick: () => abrirLink(l) });
  editar.dataset.editar = l.id;
  editar.setAttribute("aria-label", "Editar " + nome);
  const fixar = el("button", { className: "icone editar fixar", title: l.fixo ? "Desafixar" : "Afixar no topo", innerHTML: ESTRELA, onclick: () => juntar({ t: "upd", id: l.id, dados: { fixo: !l.fixo } }) });
  fixar.setAttribute("aria-label", (l.fixo ? "Desafixar " : "Afixar ") + nome);
  fixar.setAttribute("aria-pressed", !!l.fixo);
  const part = el("button", { className: "icone editar partilha", title: "Partilhar", innerHTML: PARTILHA, onclick: () => partilhar(l) });
  part.setAttribute("aria-label", "Partilhar " + nome);
  const li = el("li", {}, abrir, part, fixar, editar);
  if (ler("descarregar", false) && ["YouTube", "Instagram", "Facebook", "X"].includes(plataforma(l.url))) {
    // O programa do PC (pasta pc\) responde a "arca-dl:"; o browser pergunta antes de o abrir.
    const desc = el("button", { className: "icone editar descarregar", title: "Descarregar vídeo", innerHTML: DESCARREGAR, onclick: () => location.href = "arca-dl:" + encodeURIComponent(l.url) });
    desc.setAttribute("aria-label", "Descarregar vídeo " + nome);
    li.insertBefore(desc, part);
  }
  li.classList.toggle("visto", !!l.visto && !eNota(l.url)); // numa nota, "visto" não quer dizer nada
  li.classList.toggle("fixo", !!l.fixo);
  li.classList.toggle("sel", !!selecao?.has(l.id));
  return li;
}

function abrirLink(l = null, inicial = {}, solta = !!l && eNota(l.url)) {
  aEditar = l; aSolta = solta;
  const f = $("f-link").elements, d = l ?? { ...inicial, colecao: TEMAS.includes(filtro.tema) ? "" : filtro.tema ?? "", etiquetas: filtro.etiqueta ? [filtro.etiqueta] : [] };
  $("t-link").textContent = solta ? (l ? "Editar nota" : "Nova nota") : l ? "Editar link" : "Guardar link";
  $("l-url").hidden = f.visto.closest("label").hidden = solta; f.url.required = !solta; f.nota.rows = solta ? 8 : 2;
  f.titulo.placeholder = solta ? "Em branco, usa a primeira linha" : "Em branco, é procurado na página";
  f.url.value = d.url ?? ""; f.url.readOnly = !!l;
  f.titulo.value = d.titulo ?? ""; f.colecao.value = d.colecao; f.etiquetas.value = d.etiquetas.join(", "); f.nota.value = d.nota ?? ""; f.visto.checked = !!d.visto;
  $("erro-link").textContent = "";
  $("b-apagar").hidden = $("b-lembrar").hidden = !l;
  $("d-link").showModal();
  if (d.url && !l) $("f-link").querySelector(".principal").focus();
  if (solta && !l) f.nota.focus();
}

$("f-link").onsubmit = ev => {
  ev.preventDefault();
  const f = ev.target.elements;
  const dados = { titulo: f.titulo.value.trim(), colecao: f.colecao.value.trim(), etiquetas: lerEtiquetas(f.etiquetas.value), nota: f.nota.value.trim(), visto: f.visto.checked };
  if (aSolta) {
    if (!dados.titulo && !dados.nota) { $("erro-link").textContent = "Escreve alguma coisa na nota."; return f.nota.focus(); }
    dados.titulo = tituloDaNota(dados.titulo, dados.nota);
  }
  if (aEditar) juntar({ t: "upd", id: aEditar.id, dados });
  else if (aSolta) {
    const id = crypto.randomUUID(), agora = new Date().toISOString();
    juntar({ t: "ins", id, dados: { id, user_id: utilizador, url: NOTA + id, imagem: "", criado_em: agora, previa_em: agora, ...dados, visto: true, colecao: dados.colecao || "Notas" } });
  }
  else {
    const url = extrairUrl(/^\S+\.\S+$/.test(f.url.value.trim()) && !/^[a-z]+:/i.test(f.url.value.trim()) ? "https://" + f.url.value.trim() : f.url.value);
    const erro = !url ? "Isto não parece um link. Cola o endereço completo, a começar por https://" : url.length > 2000 ? "O link é demasiado comprido (máximo 2000 caracteres)." : todos().some(l => l.url === url && !l.apagado_em) ? "Este link já está guardado." : "";
    $("erro-link").textContent = erro;
    if (erro) return f.url.focus();
    const lixo = todos().find(l => l.url === url);
    if (lixo) { juntar({ t: "upd", id: lixo.id, dados: { ...dados, apagado_em: null } }); $("estado").textContent = "Estava nos Apagados: foi recuperado."; return $("d-link").close(); }
    const id = crypto.randomUUID();
    juntar({ t: "ins", id, dados: { id, user_id: utilizador, url, imagem: "", criado_em: new Date().toISOString(), ...dados } });
  }
  $("d-link").close();
};
$("b-lembrar").onclick = () => {
  $("d-link").close();
  abrirLembrete(aEditar, aEditar.titulo || aEditar.url.replace(/^https?:\/\/(www\.)?/, ""));
};
$("b-apagar").onclick = () => {
  juntar({ t: "upd", id: aEditar.id, dados: { apagado_em: new Date().toISOString(), fixo: false } });
  $("d-link").close();
  $("estado").textContent = "Foi para os Apagados. Podes recuperá-lo durante 30 dias.";
};
// Link colado na pesquisa: abre logo a janela de guardar ou, se já existir, mostra-o.
function daPesquisa() {
  const url = extrairUrl($("q").value);
  if (!url) return false;
  const ja = todos().find(l => l.url === url);
  if (ja?.apagado_em) juntar({ t: "upd", id: ja.id, dados: { apagado_em: null } });
  const existe = !!ja;
  filtro = existe ? { q: url, tema: null, plataforma: null, etiqueta: null } : { ...filtro, q: "" };
  $("q").value = filtro.q;
  mostrar();
  if (existe) $("estado").textContent = ja.apagado_em ? "Estava nos Apagados: foi recuperado." : "Este link já está guardado."; else abrirLink(null, { url });
  return true;
}
$("b-novo").onclick = () => daPesquisa() || abrirLink();
$("q").oninput = ev => {
  if (/^insertFrom(Paste|Drop)/.test(ev.inputType) && daPesquisa()) return;
  filtro.q = ev.target.value;
  mostrar();
};
$("q").onkeydown = ev => { if (ev.key === "Enter" && daPesquisa()) ev.preventDefault(); };
document.querySelectorAll("[data-fechar]").forEach(b => b.onclick = () => b.closest("dialog").close());

// ---------- definições ----------
$("favorito").href = `javascript:void window.open(${JSON.stringify(aqui)}+'#guardar='+encodeURIComponent(location.href)+'&titulo='+encodeURIComponent(document.title),'arca','width=460,height=680')`;
$("favorito").onclick = ev => ev.preventDefault();
$("b-def").onclick = () => { $("erro-def").textContent = $("info-import").textContent = ""; $("d-def").showModal(); };
$("b-chave").onclick = async () => {
  const { data, error } = await bd.rpc("nova_chave");
  $("erro-def").textContent = error ? "Não deu para gerar a chave. Confirma a ligação e tenta outra vez." : "";
  if (error) return;
  const dados = { URL: cfg.url + "/rest/v1/rpc/guardar_link", apikey: cfg.chave, p_chave: data };
  $("dados-atalho").replaceChildren(...Object.entries(dados).flatMap(([k, v]) => {
    const b = el("button", { textContent: "Copiar" });
    b.setAttribute("aria-label", "Copiar " + k);
    b.onclick = async () => { try { await navigator.clipboard.writeText(v); b.textContent = "Copiado"; } catch { b.textContent = "Copia à mão"; } };
    return [el("dt", { textContent: k }), el("dd", {}, el("code", { textContent: v }), b)];
  }));
  $("dados-atalho").hidden = false;
};
$("b-sair").onclick = async () => {
  const n = ler("fila", []).length;
  if (n && !confirm(`Há ${n} alterações por enviar, que se perdem ao sair. Sair na mesma?`)) return;
  await bd.auth.signOut({ scope: "local" });
  ["links", "fila", "user"].forEach(k => localStorage.removeItem("arca:" + k));
  location.reload();
};

// ---------- arranque ----------
$("f-entrar").onsubmit = async ev => {
  ev.preventDefault();
  const f = ev.target.elements;
  $("erro-entrar").textContent = "";
  const { data, error } = await bd.auth.signInWithPassword({ email: f.email.value.trim(), password: f.senha.value });
  if (error) { $("erro-entrar").textContent = error.status === 400 ? "Email ou palavra-passe errados." : "Não deu para entrar. Confirma a ligação e tenta outra vez."; return; }
  f.senha.value = "";
  iniciar(data.user.id);
};

function iniciar(id) {
  if (ler("user", null) !== id) ["links", "fila"].forEach(k => localStorage.removeItem("arca:" + k));
  gravar("user", id);
  utilizador = id;
  $("entrar").hidden = true; $("app").hidden = false;
  mostrar();
  sincronizar();
  bd?.channel("links").on("postgres_changes", { event: "*", schema: "public", table: "links" }, sincronizar).subscribe();
  receber();
}

// Link vindo do botão da barra de favoritos. Pede confirmação, para nenhum site guardar coisas sozinho.
function receber() {
  const p = new URLSearchParams(location.hash.slice(1));
  const url = extrairUrl(p.get("guardar") ?? "");
  if (!url || !utilizador) return;
  history.replaceState(null, "", aqui);
  if (!$("d-link").open) abrirLink(null, { url, titulo: p.get("titulo") ?? "" });
}
addEventListener("hashchange", receber);
addEventListener("online", sincronizar);
document.addEventListener("visibilitychange", () => { if (!document.hidden) sincronizar(); });
addEventListener("storage", ev => { if (utilizador && ev.key?.startsWith("arca:")) mostrar(); });

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
const { data } = bd ? await bd.auth.getSession() : { data: {} };
const guardado = ler("user", null);
if (data.session) iniciar(data.session.user.id);
else if (guardado && !navigator.onLine) iniciar(guardado);
else {
  $("entrar").hidden = false;
  $("aviso-config").hidden = !!cfg.url;
  $("f-entrar").hidden = !bd;
}

// ---------- relógio e meteorologia (Open-Meteo: gratuita, sem chave) ----------
function relogio() {
  const d = new Date();
  $("hora").textContent = d.toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" });
  $("data").textContent = d.toLocaleDateString("pt-PT", { weekday: "long", day: "numeric", month: "long" });
}
relogio(); setInterval(relogio, 10e3);

// A localização pede-se uma vez e fica guardada, arredondada a ~1 km; recusada, usa Lisboa.
const sitio = () => JSON.parse(localStorage.getItem("arca-sitio") || "null") ?? new Promise(ok => {
  const guardar = s => { localStorage.setItem("arca-sitio", JSON.stringify(s)); ok(s); };
  const lisboa = () => guardar({ lat: 38.72, lon: -9.14, nome: "Lisboa" });
  if (!navigator.geolocation) return lisboa();
  navigator.geolocation.getCurrentPosition(p => guardar({ lat: +p.coords.latitude.toFixed(2), lon: +p.coords.longitude.toFixed(2), nome: "" }), lisboa, { timeout: 10e3, maximumAge: 864e5 });
});
const graus = v => Math.round(v) + "°";
function mostrarTempo({ d, nome }) {
  const c = d.current, dia = d.daily, agora = tempoDe(c.weather_code, c.is_day);
  $("t-orb").className = "orb " + agora.tipo;
  $("t-graus").textContent = graus(c.temperature_2m);
  $("t-desc").textContent = (nome ? nome + " · " : "") + agora.texto;
  $("t-extra").textContent = [`Máx. ${graus(dia.temperature_2m_max[0])}`, `Mín. ${graus(dia.temperature_2m_min[0])}`, `Sensação ${graus(c.apparent_temperature)}`, dia.precipitation_probability_max[0] != null && `Chuva ${dia.precipitation_probability_max[0]}%`].filter(Boolean).join(" · ");
  $("t-dias").replaceChildren(...dia.time.slice(1, 4).map((t, i) => el("li", {},
    el("span", { textContent: new Date(t + "T12:00").toLocaleDateString("pt-PT", { weekday: "short" }).replace(".", "") }),
    el("i", { className: "orb " + tempoDe(dia.weather_code[i + 1]).tipo, title: tempoDe(dia.weather_code[i + 1]).texto }),
    el("span", { textContent: `${graus(dia.temperature_2m_max[i + 1])} / ${graus(dia.temperature_2m_min[i + 1])}` }))));
  $("tempo").hidden = false;
}
async function tempo() {
  const guardado = JSON.parse(localStorage.getItem("arca-tempo") || "null");
  if (guardado) mostrarTempo(guardado);
  if (guardado && Date.now() - guardado.em < 30 * 60e3) return;
  try {
    const s = await sitio();
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${s.lat}&longitude=${s.lon}&current=temperature_2m,apparent_temperature,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=4`);
    if (!r.ok) return;
    const novo = { em: Date.now(), nome: s.nome, d: await r.json() };
    localStorage.removeItem("arca-tempo2"); // da versão com vento e horas do sol, que voltou atrás
    localStorage.setItem("arca-tempo", JSON.stringify(novo));
    mostrarTempo(novo);
  } catch {} // sem rede: fica o último guardado
}
tempo(); setInterval(tempo, 30 * 60e3);

// ---------- cópia de segurança e importação ----------
$("b-exportar").onclick = async () => {
  const links = todos().filter(l => !l.apagado_em && !eCaptura(l.url)).map(({ url, titulo, nota, colecao, etiquetas, visto, fixo, criado_em }) => ({ url, titulo, nota, colecao, etiquetas, visto: !!visto, fixo: !!fixo, criado_em }));
  const nome = `arca-${new Date().toISOString().slice(0, 10)}.json`;
  const f = new File([JSON.stringify({ app: "arca", versao: 1, exportado_em: new Date().toISOString(), links }, null, 1)], nome, { type: "application/json" });
  // No iPhone e no iPad abre a folha de partilha (Guardar em Ficheiros); no PC descarrega.
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [f] })) return navigator.share({ files: [f] }).catch(() => {});
  const a = el("a", { href: URL.createObjectURL(f), download: nome });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
};
$("b-importar").onclick = () => $("ficheiro").click();
$("ficheiro").onchange = async ev => {
  const ficheiro = ev.target.files[0];
  ev.target.value = "";
  if (!ficheiro) return;
  const info = $("info-import");
  let itens;
  try {
    const texto = await ficheiro.text();
    if (/^\s*[{[]/.test(texto)) { const j = JSON.parse(texto); itens = Array.isArray(j) ? j : j.links; }
    else itens = [...new DOMParser().parseFromString(texto, "text/html").querySelectorAll("a[href]")].map(a => ({
      url: a.getAttribute("href"), titulo: a.textContent, etiquetas: a.getAttribute("tags") ?? "", criado_em: +a.getAttribute("add_date") ? new Date(a.getAttribute("add_date") * 1000) : "" }));
    if (!Array.isArray(itens)) throw 0;
  } catch { info.textContent = "Não consegui ler este ficheiro. Usa uma cópia da Arca (.json) ou os favoritos exportados de um browser (.html)."; return; }
  const novos = prepararImportacao(itens, todos().map(l => l.url));
  const fora = itens.length - novos.length;
  if (!novos.length) { info.textContent = `Nada para importar: ${itens.length === 1 ? "o link já existia" : `os ${itens.length} links já existiam`} ou não eram links.`; return; }
  if (!confirm(`Importar ${novos.length === 1 ? "1 link" : novos.length + " links"}?${fora ? ` (${fora} ficam de fora: já existiam ou não eram links.)` : ""}`)) return;
  for (let i = 0; i < novos.length; i += 200)
    juntar({ t: "lote", dados: novos.slice(i, i + 200).map(l => ({ ...l, id: crypto.randomUUID(), user_id: utilizador, imagem: "" })) });
  info.textContent = `${novos.length === 1 ? "1 link importado" : novos.length + " links importados"}. Os títulos e as imagens vão aparecendo aos poucos.`;
};

// ---------- lembretes (evento no calendário do aparelho) ----------
let aLembrar = null;
function abrirLembrete(l, nome) {
  aLembrar = { l, nome };
  const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0);
  const dois = n => String(n).padStart(2, "0");
  $("quando").value = `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}T09:00`;
  $("lembrar-nome").textContent = nome;
  $("erro-lembrar").textContent = "";
  $("d-lembrar").showModal();
}
$("f-lembrar").onsubmit = ev => {
  ev.preventDefault();
  const inicio = new Date($("quando").value);
  if (isNaN(inicio)) return $("erro-lembrar").textContent = "Escolhe o dia e a hora.";
  const { l, nome } = aLembrar;
  juntar({ t: "upd", id: l.id, dados: { lembrete_em: inicio.toISOString() } }); // guarda a data para o calendário do ecrã inicial
  abrirIcs({ uid: l.id + "-" + inicio.getTime(), titulo: nome, url: l.url, nota: l.nota, inicio });
  $("d-lembrar").close();
};
// No iPhone e no iPad abrir o ficheiro mostra "Adicionar ao Calendário"; no PC descarrega e abre no calendário.
function abrirIcs(evento) {
  const href = URL.createObjectURL(new File([ics(evento)], "lembrete.ics", { type: "text/calendar" }));
  if (matchMedia("(pointer: coarse)").matches) location.href = href;
  else el("a", { href, download: "lembrete.ics" }).click();
  setTimeout(() => URL.revokeObjectURL(href), 60e3);
}

// ---------- adicionar ao calendário a partir do ecrã inicial ----------
// Com link: guarda o link (ou marca o que já existe). Sem link: fica como nota no tema "Agenda".
$("ag-novo").onclick = () => {
  const f = $("f-evento").elements, d = diaAg, dois = n => String(n).padStart(2, "0");
  $("f-evento").reset();
  f.dia.value = `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
  f.hora.value = "09:00";
  $("erro-evento").textContent = "";
  $("d-evento").showModal();
  f.titulo.focus();
};
$("f-evento").onsubmit = ev => {
  ev.preventDefault();
  const f = ev.target.elements, titulo = f.titulo.value.trim(), inicio = new Date(`${f.dia.value}T${f.hora.value}`);
  const erro = t => { $("erro-evento").textContent = t; };
  if (!titulo) return erro("Escreve um título.");
  if (isNaN(inicio)) return erro("Escolhe o dia e a hora.");
  const escrito = f.url.value.trim();
  const url = escrito ? extrairUrl(/^\S+\.\S+$/.test(escrito) && !/^[a-z]+:/i.test(escrito) ? "https://" + escrito : escrito) : "";
  if (escrito && (!url || url.length > 2000)) return erro("Isto não parece um link. Cola o endereço completo, a começar por https://, ou deixa em branco.");
  const lembrete_em = inicio.toISOString(), agora = new Date().toISOString();
  const existente = url && todos().find(l => l.url === url);
  const id = existente?.id ?? crypto.randomUUID();
  if (existente) juntar({ t: "upd", id, dados: { lembrete_em, apagado_em: null } });
  else if (url) juntar({ t: "ins", id, dados: { id, user_id: utilizador, url, imagem: "", criado_em: agora, titulo, colecao: "", etiquetas: [], nota: "", visto: false, lembrete_em } });
  else juntar({ t: "ins", id, dados: { id, user_id: utilizador, url: NOTA + id, imagem: "", criado_em: agora, previa_em: agora, titulo, colecao: "Agenda", etiquetas: [], nota: "", visto: true, lembrete_em } });
  diaAg = inicio; mesAg = new Date(inicio.getFullYear(), inicio.getMonth(), 1);
  $("d-evento").close();
  mostrar();
  if (f.aparelho.checked) abrirIcs({ uid: id + "-" + inicio.getTime(), titulo, url, inicio });
};

// ---------- vídeos do YouTube dentro da app ----------
function verVideo(id, url, nome) {
  $("v-onde").hidden = $("v-stremio").hidden = true; // só os filmes os mostram
  $("v-abrir").hidden = $("video").hidden = !id; // filme sem trailer: só o onde ver
  if (!id) return $("d-video").showModal();
  $("video").replaceChildren(el("iframe", { src: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1&rel=0`, title: nome,
    allow: "autoplay; encrypted-media; picture-in-picture; fullscreen", allowFullscreen: true, referrerPolicy: "strict-origin-when-cross-origin" })); // sem referrer, o YouTube recusa o vídeo
  $("video").classList.toggle("vertical", new URL(url).pathname.startsWith("/shorts/"));
  $("v-abrir").href = url;
  $("d-video").showModal();
}
$("d-video").onclose = () => { $("video").replaceChildren(); depoisDeVer(); }; // para o som ao fechar

// ---------- depois de ver: guardar ou apagar ----------
// Ao voltar à Arca (outra app, outro separador) ou ao fechar o vídeo. Apagar = Apagados, recuperável durante 30 dias.
function depoisDeVer() {
  if (!aVer || document.querySelector("dialog[open]")) return; // com outra janela aberta, espera
  const l = todos().find(x => x.id === aVer);
  aVer = null;
  if (!l || l.apagado_em) return;
  $("depois-nome").textContent = l.titulo || fonte(l.url);
  $("depois-guardar").onclick = () => $("d-depois").close();
  $("depois-apagar").onclick = () => {
    juntar({ t: "upd", id: l.id, dados: { apagado_em: new Date().toISOString(), fixo: false } });
    $("estado").textContent = "Foi para os Apagados. Podes recuperá-lo durante 30 dias.";
    $("d-depois").close();
  };
  $("d-depois").showModal();
}
document.addEventListener("visibilitychange", () => { if (document.hidden) saiu = Date.now(); else if (Date.now() - saiu > 3000) depoisDeVer(); }); // 3 s: não pergunta por um toque engano

// ---------- vista compacta ----------
const vista = c => { document.body.classList.toggle("compacto", c); $("b-vista").setAttribute("aria-pressed", c); gravar("compacto", c); };
vista(ler("compacto", false));
$("b-vista").onclick = () => vista(!document.body.classList.contains("compacto"));

// ---------- links que deixaram de abrir (a função previa marca-os) ----------
$("b-verificar").onclick = async () => {
  const b = $("b-verificar"), info = $("info-verificar"), links = ler("links", []).filter(l => !eCaptura(l.url) && !eNota(l.url));
  if (!bd || !navigator.onLine) return info.textContent = "Precisa de internet.";
  b.disabled = true;
  try {
    for (const [i, l] of links.entries()) {
      info.textContent = `A verificar ${i + 1} de ${links.length}…`;
      const { data, error } = await bd.functions.invoke("previa", { body: { id: l.id } });
      if (!error) gravar("links", ler("links", []).map(x => x.id === l.id ? { ...x, ...data } : x));
    }
  } finally { b.disabled = false; mostrar(); }
  const n = ler("links", []).filter(l => l.morto).length;
  info.textContent = n ? `${n === 1 ? "1 link já não abre" : n + " links já não abrem"}. Estão em "Já não abrem", no menu.` : "Todos os links abrem.";
};

// ---------- partilhar ----------
async function partilhar(l) {
  const url = l.url, titulo = l.titulo || url;
  if (eNota(url)) { // partilha o texto da nota
    const texto = l.nota?.trim() || titulo;
    if (navigator.share) return navigator.share({ title: titulo, text: texto }).catch(() => {});
    await navigator.clipboard.writeText(texto);
    return $("estado").textContent = "Nota copiada.";
  }
  if (eCaptura(url)) { // partilha a própria imagem
    const src = assinadas.get(l.id);
    if (!src) return $("estado").textContent = "A imagem ainda não carregou.";
    const f = new File([await (await fetch(src)).blob()], "captura.jpg", { type: "image/jpeg" });
    if (navigator.canShare?.({ files: [f] })) return navigator.share({ files: [f], title: titulo }).catch(() => {});
    return el("a", { href: src, download: "captura.jpg" }).click();
  }
  if (navigator.share) return navigator.share({ title: titulo, url }).catch(() => {});
  await navigator.clipboard.writeText(url);
  $("estado").textContent = "Link copiado.";
}

// ---------- ordem da lista ----------
$("ordem").value = ler("ordem", "tema");
$("ordem").onchange = () => { gravar("ordem", $("ordem").value); mostrar(); };

// ---------- ecrã de relógio (iPad pousado) ----------
let tranca = null;
async function ecra(ligar) {
  document.body.classList.toggle("ecra", ligar);
  if (ligar) {
    document.documentElement.requestFullscreen?.().catch(() => {});
    tranca = await navigator.wakeLock?.request("screen").catch(() => null); // não deixa o ecrã apagar
  } else {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    tranca?.release(); tranca = null;
  }
}
$("b-ecra").onclick = () => ecra(true);
$("b-sair-ecra").onclick = () => ecra(false);
document.addEventListener("keydown", ev => { if (ev.key === "Escape" && document.body.classList.contains("ecra")) ecra(false); });
// O iPad larga a tranca quando a app sai do ecrã; volta a pedi-la ao regressar.
document.addEventListener("visibilitychange", async () => { if (!document.hidden && document.body.classList.contains("ecra")) tranca = await navigator.wakeLock?.request("screen").catch(() => null); });

// ---------- cor de destaque ----------
const pintar = cor => { document.documentElement.style.setProperty("--destaque", cor); gravar("cor", cor); };
// Tema: Azul (o original, segue o sistema) ou Cinza (escuro com destaque laranja). Mudar de tema muda também a cor de destaque, que depois pode ser alterada.
const CORES_TEMA = { azul: "#22d3ee", cinza: "#ff7a1a" };
const aplicarTema = t => { if (t === "cinza") document.documentElement.dataset.tema = "cinza"; else delete document.documentElement.dataset.tema; };
const temaAtual = ler("tema", "azul");
aplicarTema(temaAtual);
pintar(ler("cor", CORES_TEMA[temaAtual]));
document.querySelectorAll("input[name=tema]").forEach(r => {
  r.checked = r.value === temaAtual;
  r.onchange = () => { gravar("tema", r.value); aplicarTema(r.value); pintar(CORES_TEMA[r.value]); document.querySelectorAll("input[name=cor]").forEach(c => c.checked = c.value === ler("cor", CORES_TEMA[r.value])); };
});
document.querySelectorAll("input[name=cor]").forEach(r => { r.checked = r.value === ler("cor", CORES_TEMA[temaAtual]); r.onchange = () => pintar(r.value); });
// ---------- selecionar vários ----------
function selecionar(ligar) {
  selecao = ligar ? new Set() : null;
  document.body.classList.toggle("a-selecionar", ligar);
  $("barra").hidden = !ligar;
  $("b-selecionar").hidden = ligar;
  mostrar();
}
function barra() {
  if (!selecao) return;
  const ap = filtro.estado === "apagados";
  $("n-sel").textContent = selecao.size === 1 ? "1 selecionado" : selecao.size + " selecionados";
  for (const b of $("barra").querySelectorAll("[data-acao]")) {
    b.hidden = ap ? !["recuperar", "apagar"].includes(b.dataset.acao) : b.dataset.acao === "recuperar";
    b.disabled = !selecao.size;
  }
  $("barra").querySelector("[data-acao=apagar]").textContent = ap ? "Apagar de vez" : "Apagar";
}
$("b-selecionar").onclick = () => selecionar(true);
$("b-fim-sel").onclick = () => selecionar(false);
$("barra").onclick = ev => {
  const a = ev.target.closest("[data-acao]")?.dataset.acao, ids = [...(selecao ?? [])];
  if (!a || !ids.length) return;
  const n = ids.length === 1 ? "1 link" : ids.length + " links";
  const mudar = dados => juntar(...ids.map(id => ({ t: "upd", id, dados })));
  if (a === "visto") mudar({ visto: true });
  else if (a === "fixar") mudar({ fixo: true });
  else if (a === "recuperar") mudar({ apagado_em: null });
  else if (a === "tema") { const t = prompt(`Tema para ${n} (em branco = automático):`); if (t === null) return; mudar({ colecao: t.trim().slice(0, 80) }); }
  else if (filtro.estado === "apagados") { if (!confirm(`Apagar ${n} para sempre? Não dá para desfazer.`)) return; juntar(...ids.map(id => ({ t: "del", id }))); }
  else { mudar({ apagado_em: new Date().toISOString(), fixo: false }); $("estado").textContent = `${n} foram para os Apagados. Podes recuperá-los durante 30 dias.`; }
  selecionar(false);
};

// ---------- guardar a partir do ecrã de relógio ----------
$("b-novo-ecra").onclick = () => abrirLink();

// ---------- capturas de ecrã ----------
// shortcut: os endereços assinados valem 6 h; uma app aberta mais tempo do que isso precisa de ser reaberta para as ver.
async function assinarFaltam(ls) {
  const ids = ls.filter(l => eCaptura(l.url) && !assinadas.has(l.id)).map(l => l.id);
  if (!ids.length || aAssinar || !bd || !utilizador || !navigator.onLine) return;
  aAssinar = true;
  try {
    const { data } = await bd.storage.from("capturas").createSignedUrls(ids.map(id => `${utilizador}/${id}`), 6 * 3600);
    ids.forEach((id, i) => assinadas.set(id, data?.[i]?.signedUrl ?? ""));
  } catch { return; } finally { aAssinar = false; }
  mostrar();
}
async function comprimir(f) {
  const img = await createImageBitmap(f), k = Math.min(1, 2400 / Math.max(img.width, img.height));
  const c = el("canvas", { width: Math.round(img.width * k), height: Math.round(img.height * k) });
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, falha) => c.toBlob(b => b ? ok(b) : falha(new Error("imagem ilegível")), "image/jpeg", .85));
}
async function guardarCapturas(ficheiros) {
  const imagens = [...ficheiros].filter(f => f.type.startsWith("image/"));
  if (!imagens.length) return;
  if (!bd || !utilizador || !navigator.onLine) return $("estado").textContent = "Para guardar capturas é preciso internet.";
  for (const [i, f] of imagens.entries()) {
    $("estado").textContent = `A guardar captura ${i + 1} de ${imagens.length}…`;
    try {
      const blob = await comprimir(f), id = crypto.randomUUID(), agora = new Date().toISOString();
      const { error } = await bd.storage.from("capturas").upload(`${utilizador}/${id}`, blob, { contentType: "image/jpeg" });
      if (error) throw error;
      assinadas.set(id, URL.createObjectURL(blob)); // mostra já, sem esperar pelo servidor
      const quando = new Date(f.lastModified || Date.now()).toLocaleString("pt-PT", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
      juntar({ t: "ins", id, dados: { id, user_id: utilizador, url: CAPTURA + id, titulo: "Captura de " + quando, imagem: "", colecao: "Capturas", etiquetas: [], nota: "", criado_em: agora, previa_em: agora } });
    } catch (e) { return $("estado").textContent = "Não deu para guardar a captura: " + (e.message ?? e) + "."; }
  }
  $("estado").textContent = imagens.length === 1 ? "Captura guardada." : `${imagens.length} capturas guardadas.`;
}
function verCaptura(l, nome) {
  const src = assinadas.get(l.id);
  if (!src) return;
  $("cap-img").src = $("cap-abrir").href = src;
  $("cap-img").alt = nome;
  $("d-captura").showModal();
}
$("b-capturas").onclick = () => $("f-capturas").click();
$("b-nota").onclick = () => abrirLink(null, {}, true);
$("f-capturas").onchange = ev => { guardarCapturas(ev.target.files); ev.target.value = ""; };
// No PC: colar (Win+Shift+S e depois Ctrl+V) ou arrastar imagens para a janela.
document.addEventListener("paste", ev => { if (utilizador && [...(ev.clipboardData?.files ?? [])].some(f => f.type.startsWith("image/"))) { ev.preventDefault(); guardarCapturas(ev.clipboardData.files); } });
addEventListener("dragover", ev => { if (utilizador && ev.dataTransfer?.types.includes("Files")) ev.preventDefault(); });
addEventListener("drop", ev => { if (utilizador && ev.dataTransfer?.files.length) { ev.preventDefault(); guardarCapturas(ev.dataTransfer.files); } });
