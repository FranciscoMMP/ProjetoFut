/**
 * armazem.js — SAVE DE CARREIRA (IndexedDB, com compressão e plano B).
 *
 * O save do mundo (3 divisões, ~1.800 jogadores) passa de vários MB: não cabe com folga no localStorage (~5 MB). Aqui:
 *   - IndexedDB: guarda o JSON comprimido (gzip via CompressionStream quando o navegador tem; senão, texto puro) por "slot".
 *   - Plano B: sem IndexedDB (modo privado antigo etc.), usa localStorage (sem compressão; avisa se estourar a cota).
 *   - Gravação atômica por slot (uma transação): falha no meio não corrompe o save anterior.
 * API assíncrona: Armazem.salvar(slot, obj), carregar(slot), apagar(slot), listar(), tamanho(slot).
 */
const BANCO = 'decisivo', LOJA = 'saves', PREFIXO_LS = 'nst_mundo_';

const temIDB = () => { try { return typeof indexedDB !== 'undefined' && !!indexedDB; } catch { return false; } };
const temGzip = () => typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined' && typeof Response !== 'undefined';

/** Comprime texto em gzip (devolve ArrayBuffer) ou null se não houver suporte. */
async function gzip(txt) {
  const s = new Blob([txt]).stream().pipeThrough(new CompressionStream('gzip'));
  return await new Response(s).arrayBuffer();
}
async function gunzip(buf) {
  const s = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return await new Response(s).text();
}

let _db = null;
/** Abre (ou cria) o banco. Reaproveita a conexão. */
function abrir() {
  if (_db) return Promise.resolve(_db);
  return new Promise((ok, erro) => {
    const rq = indexedDB.open(BANCO, 1);
    rq.onupgradeneeded = () => { if (!rq.result.objectStoreNames.contains(LOJA)) rq.result.createObjectStore(LOJA); };
    rq.onsuccess = () => { _db = rq.result; _db.onclose = () => { _db = null; }; ok(_db); };
    rq.onerror = () => erro(rq.error || new Error('IndexedDB indisponível'));
    rq.onblocked = () => erro(new Error('IndexedDB bloqueado'));
  });
}
const tx = (db, modo, f) => new Promise((ok, erro) => {
  const t = db.transaction(LOJA, modo), r = f(t.objectStore(LOJA));
  t.oncomplete = () => ok(r && r.result); t.onerror = () => erro(t.error); t.onabort = () => erro(t.error || new Error('transação abortada'));
});

export const Armazem = {
  /** Qual mecanismo está em uso: 'indexeddb' ou 'localstorage'. */
  motor() { return temIDB() ? 'indexeddb' : 'localstorage'; },

  /** Grava `obj` no slot. Devolve { bytes, comprimido, motor }. Lança erro se não couber/falhar. */
  async salvar(slot, obj) {
    const txt = JSON.stringify(obj);
    if (temIDB()) {
      let reg;
      if (temGzip()) { const buf = await gzip(txt); reg = { fmt: 'gzip', dados: buf, em: Date.now() }; }
      else reg = { fmt: 'json', dados: txt, em: Date.now() };
      const db = await abrir();
      await tx(db, 'readwrite', s => s.put(reg, slot));
      return { bytes: reg.fmt === 'gzip' ? reg.dados.byteLength : txt.length, comprimido: reg.fmt === 'gzip', motor: 'indexeddb' };
    }
    try { localStorage.setItem(PREFIXO_LS + slot, txt); }
    catch (e) { throw new Error('Sem espaço para salvar (localStorage cheio): ' + (e && e.message)); }
    return { bytes: txt.length, comprimido: false, motor: 'localstorage' };
  },

  /** Lê o slot. Devolve o objeto ou null se não houver / estiver corrompido. */
  async carregar(slot) {
    try {
      if (temIDB()) {
        const reg = await tx(await abrir(), 'readonly', s => s.get(slot));
        if (!reg) return null;
        const txt = reg.fmt === 'gzip' ? await gunzip(reg.dados) : reg.dados;
        return JSON.parse(txt);
      }
      const t = localStorage.getItem(PREFIXO_LS + slot); return t ? JSON.parse(t) : null;
    } catch (e) { console.warn('[Armazem] falha ao ler', slot, e); return null; }
  },

  async apagar(slot) {
    if (temIDB()) await tx(await abrir(), 'readwrite', s => s.delete(slot));
    else localStorage.removeItem(PREFIXO_LS + slot);
  },

  /** Lista os slots existentes: [{ slot, bytes, em }]. */
  async listar() {
    if (temIDB()) {
      const db = await abrir();
      return await new Promise((ok, erro) => {
        const out = [], t = db.transaction(LOJA, 'readonly'), rq = t.objectStore(LOJA).openCursor();
        rq.onsuccess = () => { const c = rq.result; if (c) { const v = c.value; out.push({ slot: c.key, bytes: v.fmt === 'gzip' ? v.dados.byteLength : (v.dados || '').length, em: v.em }); c.continue(); } else ok(out); };
        rq.onerror = () => erro(rq.error);
      });
    }
    const out = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(PREFIXO_LS)) out.push({ slot: k.slice(PREFIXO_LS.length), bytes: localStorage.getItem(k).length, em: 0 }); }
    return out;
  },
};
