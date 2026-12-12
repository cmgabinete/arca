export const extrairUrl = texto => {
  try { return new URL((texto.match(/https?:\/\/[^\s<>"]+/i) ?? [""])[0]).href; } catch { return ""; }
};
export const lerEtiquetas = texto => [...new Set(texto.split(",").map(e => e.trim().replace(/^#/, "").toLowerCase()).filter(Boolean))];

const REDES = { "instagram.com": "Instagram", "facebook.com": "Facebook", "fb.watch": "Facebook", "youtube.com": "YouTube", "youtu.be": "YouTube", "x.com": "X", "twitter.com": "X", "captura.arca": "Capturas", "nota.arca": "Notas", "filme.arca": "Filmes e séries" };
export const fonte = url => {
  try { const h = new URL(url).hostname.replace(/^(www|m|mobile)\./, ""); return REDES[h] ?? h; } catch { return ""; }
};

export const plataforma = url => { const f = fonte(url); return Object.values(REDES).includes(f) ? f : "Outros sites"; };

// A lista que se vê = o que veio do servidor + o que ainda está por enviar.
export const aplicar = (links, fila) => {
  const m = new Map(links.map(l => [l.id, l]));
  for (const op of fila) {
    if (op.t === "ins") m.set(op.id, { ...op.dados });
    else if (op.t === "lote") op.dados.forEach(d => m.set(d.id, { ...d }));
    else if (op.t === "del") m.delete(op.id);
    else if (m.has(op.id)) m.set(op.id, { ...m.get(op.id), ...op.dados });
  }
  return [...m.values()].sort((a, b) => b.criado_em.localeCompare(a.criado_em));
};

const simples = s => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

// Inícios de palavra, sem acentos; "$" no fim = palavra inteira.
// shortcut: adivinha por palavras-chave em português e inglês; um modelo de IA acertava mais, mas é pago.
const PALAVRAS = {
  "Carros e motos": "carro$ carros$ automove automob motor$ motores$ mota$ motas$ motociclo tesla bmw mercedes formula car$ cars$ driving standvirtual",
  "Casa e bricolage": "bricolage bricolag diy decoracao decorar mobilia mobiliario ikea leroy jardim jardinagem horta remodel garden$ gardening woodwork furniture limpeza arrumacao",
  "Comida": "receita cozinha culinaria bolo bolos$ sobremesa jantar$ almoco$ bacalhau frango massa$ pao$ restaurante recipe cook$ cooking baking food$ foodie airfryer vegan dessert",
  "Compras": "comprar compras$ promocao promocoes desconto loja$ lojas$ amazon olx worten fnac aliexpress temu vinted deal$ deals$ kuantokusta",
  "Design": "design figma tipografia typography logotipo logo$ branding photoshop illustrator ilustracao interface$ ux$ ui$",
  "Desporto": "futebol benfica sporting$ liga$ golo football soccer basquet basket tenis$ tennis ciclismo surf nba$ uefa fifa$ desporto atletismo",
  "Dinheiro e negócios": "dinheiro investir investimento poupanca poupar bolsa$ acoes$ credito imposto irs$ negocio empreended vendas$ marketing money$ invest finance business bitcoin crypto startup",
  "Filmes e séries": "filme serie$ series$ netflix trailer cinema hbo disney movie film$ imdb anime episodio",
  "Jogos": "jogo$ jogos$ gameplay gaming game$ games$ playstation xbox nintendo steam$ ps5$ minecraft fortnite gta$",
  "Moda e beleza": "moda$ roupa vestido sapat maquilhagem makeup beleza beauty skincare cabelo fashion outfit perfume",
  "Música": "musica cancao album$ concerto$ spotify guitarra piano$ song$ music$ lyrics playlist remix dj$ official$ soundcloud",
  "Notícias": "noticia publico$ expresso$ observador$ jn$ cmjornal sicnoticias rtp$ news$ governo eleicoes politica guerra bbc$ cnn$",
  "Saúde e fitness": "saude treino ginasio exercicio dieta emagrec yoga pilates corrida$ medico nutricao fitness workout gym$ health sleep$ abdominais",
  "Tecnologia": "tecnologia android iphone ipad$ apple$ windows$ linux$ claude chatgpt openai gemini ia$ ai$ app$ apps$ software programa$ programacao codigo python javascript github computador portatil tech code$ coding robot smartphone telemovel internet gadget",
  "Viagens": "viagem viagens viajar ferias$ hotel hoteis voo$ voos$ praia roteiro turismo airbnb booking travel trip$ trips$ flight beach passeio",
  "Aprender": "wikipedia enciclopedia curso$ cursos$ aula$ aulas$ tutorial aprend explica historia$ ciencia livro livros$ learn lesson documentar documentary ted$",
};
const REGRAS = Object.entries(PALAVRAS).map(([tema, p]) => [tema, p.split(" ").map(w => new RegExp("(?<![a-z0-9])" + w.replace("$", "(?![a-z0-9])")))]);
export const TEMAS = [...Object.keys(PALAVRAS), "Outros"];

// O tema escrito à mão manda; sem ele, ganha o tema com mais palavras encontradas.
export const tema = l => {
  if (l.colecao) return l.colecao;
  let site = "";
  try { const u = new URL(l.url); site = plataforma(l.url) === "Outros sites" ? u.hostname + " " + decodeURIComponent(u.pathname) : ""; } catch { /* endereço estranho: fica só o texto */ }
  const texto = simples([l.titulo, l.nota, ...l.etiquetas, site].join(" "));
  let melhor = "Outros", pontos = 0;
  for (const [nome, rs] of REGRAS) { const n = rs.filter(r => r.test(texto)).length; if (n > pontos) [melhor, pontos] = [nome, n]; }
  return melhor;
};

// Por tema (Outros no fim), dentro do tema por plataforma; no resto mantém a ordem, do mais recente para o mais antigo.
export const compararTemas = (a, b) => (a === "Outros") - (b === "Outros") || a.localeCompare(b, "pt");
export const agrupar = links => [...links.reduce((m, l) => { const t = tema(l); return m.set(t, [...(m.get(t) ?? []), l]); }, new Map())]
  .sort((a, b) => compararTemas(a[0], b[0]))
  .map(([t, ls]) => [t, ls.sort((a, b) => (plataforma(a.url) === "Outros sites") - (plataforma(b.url) === "Outros sites") || plataforma(a.url).localeCompare(plataforma(b.url), "pt"))]);

export const deHoje = d => new Date(d).toDateString() === new Date().toDateString(); // dia local, não UTC

// null = sem filtro
export const filtrar = (links, { q = "", tema: t = null, plataforma: p = null, etiqueta = null, estado = null }) => {
  const palavras = simples(q).split(/\s+/).filter(Boolean);
  return links.filter(l => {
    if (t !== null && tema(l) !== t) return false;
    if (p !== null && plataforma(l.url) !== p) return false;
    if (etiqueta !== null && !l.etiquetas.includes(etiqueta)) return false;
    if ((estado === "porVer" && l.visto) || (estado === "morto" && !l.morto) || (estado === "hoje" && !deHoje(l.criado_em))) return false;
    const tudo = simples([l.titulo, l.url, l.nota, tema(l), fonte(l.url), ...l.etiquetas].join(" "));
    return palavras.every(p => tudo.includes(p));
  });
};

// Códigos WMO da Open-Meteo → texto e tipo do ícone. Cada par diz até que código vale.
const TEMPO = [[0, "Céu limpo", "sol"], [1, "Pouco nublado", "sol"], [2, "Parcialmente nublado", "nuvem"], [3, "Nublado", "nuvem"], [48, "Nevoeiro", "nuvem"], [57, "Chuvisco", "chuva"], [67, "Chuva", "chuva"], [77, "Neve", "neve"], [82, "Aguaceiros", "chuva"], [86, "Aguaceiros de neve", "neve"], [99, "Trovoada", "trovoada"]];
export const tempoDe = (codigo, dia = true) => {
  const [, texto, tipo] = TEMPO.find(([max]) => codigo <= max) ?? [0, "Sem dados", "nuvem"];
  return { texto, tipo: tipo === "sol" && !dia ? "lua" : tipo };
};

// Itens vindos de um ficheiro (cópia da Arca ou favoritos de um browser): só http(s), sem repetidos e dentro dos limites da base de dados.
export const prepararImportacao = (itens, existentes) => {
  const vistos = new Set(existentes), novos = [];
  for (const i of itens) {
    const url = String(i?.url ?? "").trim();
    if (!/^https?:\/\/\S+$/i.test(url) || url.length > 2000 || vistos.has(url)) continue;
    vistos.add(url);
    const data = new Date(i.criado_em || NaN), et = i.etiquetas;
    novos.push({ url, titulo: String(i.titulo ?? "").trim().slice(0, 500), nota: String(i.nota ?? "").slice(0, 10000), colecao: String(i.colecao ?? "").trim().slice(0, 80),
      etiquetas: lerEtiquetas(Array.isArray(et) ? et.join(",") : String(et ?? "")), visto: !!i.visto, fixo: !!i.fixo, criado_em: isNaN(data) ? new Date().toISOString() : data.toISOString() });
  }
  return novos;
};

// Evento de calendário (.ics) com aviso à hora marcada. A hora fica "flutuante": vale a hora local do aparelho.
export const ics = ({ uid, titulo, url, nota = "", inicio, agora = new Date() }) => {
  const txt = s => String(s).replace(/[\\;,]/g, c => "\\" + c).replace(/\r?\n/g, "\\n");
  const dois = n => String(n).padStart(2, "0");
  const local = d => `${d.getFullYear()}${dois(d.getMonth() + 1)}${dois(d.getDate())}T${dois(d.getHours())}${dois(d.getMinutes())}00`;
  const fim = new Date(inicio.getTime() + 15 * 60e3);
  const dobrar = l => l.match(/.{1,73}/gu).join("\r\n "); // linhas curtas, como pede o formato
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Arca//PT", "BEGIN:VEVENT", `UID:${uid}@arca`, `DTSTAMP:${agora.toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`,
    `DTSTART:${local(inicio)}`, `DTEND:${local(fim)}`, `SUMMARY:${txt("Arca: " + titulo)}`, ...(url ? [`URL:${url}`] : []), `DESCRIPTION:${txt([url, nota].filter(Boolean).join("\n\n"))}`,
    "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${txt(titulo)}`, "TRIGGER:PT0M", "END:VALARM", "END:VEVENT", "END:VCALENDAR"].map(dobrar).join("\r\n") + "\r\n";
};

// Id de um vídeo do YouTube (watch, youtu.be, shorts, live, embed), ou null.
export const youtubeId = url => {
  try {
    const u = new URL(url), h = u.hostname.replace(/^(www|m|music)[.]/, ""), partes = u.pathname.split("/");
    const id = h === "youtu.be" ? partes[1] : h === "youtube.com" ? (u.searchParams.get("v") ?? (["shorts", "live", "embed"].includes(partes[1]) ? partes[2] : null)) : null;
    return /^[A-Za-z0-9_-]{11}$/.test(id ?? "") ? id : null;
  } catch { return null; }
};

// Ordem da lista: recentes (por omissão), antigos ou A-Z pelo título (ou endereço, se não tiver título).
export const ordenar = (links, modo) => {
  const nome = l => (l.titulo || l.url.replace(/^https?:[/][/](www[.])?/, "")).toLocaleLowerCase("pt");
  const r = [...links];
  if (modo === "antigos") return r.sort((a, b) => a.criado_em.localeCompare(b.criado_em));
  if (modo === "az") return r.sort((a, b) => nome(a).localeCompare(nome(b), "pt"));
  return r.sort((a, b) => b.criado_em.localeCompare(a.criado_em));
};

// Capturas de ecrã: ficam na tabela como links com este endereço falso; a imagem está na pasta privada "capturas".
export const CAPTURA = "https://captura.arca/";
export const eCaptura = url => url.startsWith(CAPTURA);
// Notas soltas: texto sem link; o mesmo truque do endereço falso.
export const NOTA = "https://nota.arca/";
export const eNota = url => url.startsWith(NOTA);
export const tituloDaNota = (titulo, nota) => titulo || nota.split("\n").find(l => l.trim())?.trim().slice(0, 120) || "Nota";

// Filmes e séries: o mesmo truque. Endereço = FILME + tipo/id do TMDB, com o ano e o trailer (YouTube) no fim; a capa é o endereço da imagem do TMDB.
export const FILME = "https://filme.arca/";
export const eFilme = url => url.startsWith(FILME);
export const filmeUrl = ({ tipo, id, ano = "", trailer = "" }) => `${FILME}${tipo}/${id}?` + new URLSearchParams({ ano, t: trailer });
export const filmeDe = url => {
  const u = new URL(url), [, tipo, id] = u.pathname.split("/"), t = u.searchParams.get("t") ?? "";
  return { tipo, id, ano: u.searchParams.get("ano") ?? "", trailer: /^[A-Za-z0-9_-]{11}$/.test(t) ? t : "", base: `${FILME}${tipo}/${id}?` };
};
