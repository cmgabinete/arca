export const extrairUrl = texto => {
  try { return new URL((texto.match(/https?:\/\/[^\s<>"]+/i) ?? [""])[0]).href; } catch { return ""; }
};
export const lerEtiquetas = texto => [...new Set(texto.split(",").map(e => e.trim().replace(/^#/, "").toLowerCase()).filter(Boolean))];

const REDES = { "instagram.com": "Instagram", "facebook.com": "Facebook", "fb.watch": "Facebook", "youtube.com": "YouTube", "youtu.be": "YouTube", "x.com": "X", "twitter.com": "X" };
export const fonte = url => {
  try { const h = new URL(url).hostname.replace(/^(www|m|mobile)\./, ""); return REDES[h] ?? h; } catch { return ""; }
};

// A lista que se vê = o que veio do servidor + o que ainda está por enviar.
export const aplicar = (links, fila) => {
  const m = new Map(links.map(l => [l.id, l]));
  for (const op of fila) {
    if (op.t === "ins") m.set(op.id, { ...op.dados });
    else if (op.t === "del") m.delete(op.id);
    else if (m.has(op.id)) m.set(op.id, { ...m.get(op.id), ...op.dados });
  }
  return [...m.values()].sort((a, b) => b.criado_em.localeCompare(a.criado_em));
};

const simples = s => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
// colecao: null = todas, "" = sem coleção
export const filtrar = (links, { q = "", colecao = null, etiqueta = null }) => {
  const palavras = simples(q).split(/\s+/).filter(Boolean);
  return links.filter(l => {
    if (colecao !== null && l.colecao !== colecao) return false;
    if (etiqueta !== null && !l.etiquetas.includes(etiqueta)) return false;
    const tudo = simples([l.titulo, l.url, l.nota, l.colecao, fonte(l.url), ...l.etiquetas].join(" "));
    return palavras.every(p => tudo.includes(p));
  });
};
