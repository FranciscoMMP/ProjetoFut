/**
 * copas.js — FORMATOS DAS COPAS (lógica pura, usa só competicoes.js).
 *
 *   Copa do Brasil  : 60 clubes (A, B e C). 4 cabeças entram direto nos 32 avos; 56 jogam a Fase 1 (jogo único, mando do clube da divisão
 *                     inferior); 32 avos, oitavas, quartas, semi e final em ida e volta (menor divisão joga a ida em casa).
 *   Libertadores    : Fase 1 (6 clubes -> 3), Fase 2 (3 + 13 = 16 -> 8), Fase 3 (8 -> 4; os 4 eliminados vão à Sul-Americana), grupos (28 diretos + 4
 *                     = 32, 8 grupos de 4 ida e volta; 1º e 2º avançam, 3º vai à Sul-Americana), oitavas/quartas/semi em ida e volta, final em jogo único
 *                     com prorrogação e pênaltis em campo neutro.
 *   Sul-Americana   : Fase 1 (32 clubes -> 16, jogo único, confrontos entre clubes do mesmo país), grupos (16 + 6 BR + 6 AR + 4 eliminados da Fase 3
 *                     da Libertadores = 32), 1º de cada grupo vai às oitavas; 2º joga PLAYOFF (ida e volta) contra um 3º da Libertadores; depois oitavas,
 *                     quartas e semi em ida e volta e final única.
 *
 * Um torneio é um objeto simples:
 *   { tipo: 'copa'|'lib'|'sul', ano, etapas: [etapa...], i (etapa atual), res: { clube: fase alcançada }, campeao, ext: {...dados ligando torneios},
 *     paises: { clube: país }, out: { [idEtapa]: { vencedores, perdedores, tabelas } }, aguardando }
 * `res` usa os nomes de fase do PREMIO_COPA de mercado.js (campeao, vice, semi, quartas, oitavas, grupos, preliminar | 16avos, fase1).
 */
import { etapaMata, etapaGrupos, etapaCompleta, vencedoresDe, tabelasDosGrupos, embaralhar, emPares, sortearPares, sortearGrupos } from './competicoes.js';

const ORD_DIV = { A: 0, B: 1, C: 2 };
const novo = (tipo, ano, paises = {}) => ({ tipo, ano, etapas: [], i: -1, res: {}, campeao: null, ext: {}, paises, out: {}, aguardando: null });

/** Ordena um par pelo mando: o menos forte joga a ida em casa; o mais forte decide em casa. */
const porForca = (par, forcas) => (forcas[par[0]].ovr <= forcas[par[1]].ovr ? par : [par[1], par[0]]);
/** Confrontos de mata-mata a partir de pares, com o mando da volta para o mais forte. */
const paresMata = (pares, forcas) => pares.map(p => porForca(p, forcas));

/* ================================ Copa do Brasil ================================ */
/**
 * @param clubes [{ nome, divisao }] todos os participantes (60)
 * @param cabecas nomes dos 4 clubes que entram direto nos 32 avos
 */
export function novaCopaDoBrasil(ano, clubes, cabecas, r) {
  const t = novo('copa', ano); t.ext.div = Object.fromEntries(clubes.map(c => [c.nome, c.divisao]));
  const byes = new Set(cabecas), disputa = embaralhar(clubes.map(c => c.nome).filter(n => !byes.has(n)), r);
  for (const c of clubes) t.res[c.nome] = byes.has(c.nome) ? '16avos' : 'fase1';
  t.ext.byes = [...byes];
  // Fase 1: jogo único; o clube da divisão inferior é o mandante (a = mandante no jogo único)
  const pares = emPares(disputa).map(([x, y]) => (ORD_DIV[t.ext.div[x]] >= ORD_DIV[t.ext.div[y]] ? [x, y] : [y, x]));
  t.etapas.push(etapaMata('fase1', pares, { dois: false })); t.i = 0;
  return t;
}
/** Menor divisão joga a ida em casa (a), a maior decide em casa (b). */
const paresCopa = (t, lista) => emPares(lista).map(([x, y]) => (ORD_DIV[t.ext.div[x]] >= ORD_DIV[t.ext.div[y]] ? [x, y] : [y, x]));

/* ================================ Libertadores ================================ */
/**
 * @param ent { f1: [6 nomes], f2: [13 nomes], diretos: [28 nomes] }
 * @param paises { nome: país } de todos os participantes
 */
export function novaLibertadores(ano, ent, paises, forcas, r) {
  const t = novo('lib', ano, paises); t.ext.diretos = [...ent.diretos]; t.ext.f2 = [...ent.f2];
  for (const n of [...ent.f1, ...ent.f2]) t.res[n] = 'preliminar';
  const pares = sortearPares(ent.f1.slice(0, ent.f1.length / 2), ent.f1.slice(ent.f1.length / 2), (x, y) => paises[x] === paises[y], r);
  t.etapas.push(etapaMata('f1', paresMata(pares, forcas))); t.i = 0;
  return t;
}
/** Cabeças (os mais fortes) contra os demais, sem confronto entre clubes do mesmo país; o cabeça decide em casa. */
function sorteioCabecas(nomes, forcas, paises, r) {
  const ord = [...nomes].sort((a, b) => forcas[b].ovr - forcas[a].ovr), n = ord.length / 2;
  const pares = sortearPares(ord.slice(n), ord.slice(0, n), (x, y) => paises[x] === paises[y], r);   // [fraco, cabeça]: o cabeça decide em casa
  return pares;
}
/** Potes de 8 por força, 8 grupos; evita o mesmo país no grupo. */
function sortearFaseDeGrupos(nomes, forcas, paises, r) {
  const ord = [...nomes].sort((a, b) => forcas[b].ovr - forcas[a].ovr), potes = [];
  for (let i = 0; i < 4; i++) potes.push(ord.slice(i * 8, i * 8 + 8));
  return sortearGrupos(potes, 8, n => paises[n], r);
}
/** Ordena os 3º (ou 2º) colocados de vários grupos do melhor para o pior (pontos, saldo, gols pró). */
const rankear = linhas => [...linhas].sort((u, v) => v.P - u.P || v.SG - u.SG || v.GP - u.GP || u.nome.localeCompare(v.nome, 'pt-BR'));

/* ================================ Sul-Americana ================================ */
/**
 * @param ent { f1: [[mandante, visitante] x16]  (confrontos nacionais, jogo único), br: [6 nomes], ar: [6 nomes] }
 */
export function novaSulamericana(ano, ent, paises, forcas, r) {
  const t = novo('sul', ano, paises); t.ext.br = [...ent.br]; t.ext.ar = [...ent.ar];
  for (const [a, b] of ent.f1) { t.res[a] = 'preliminar'; t.res[b] = 'preliminar'; }
  t.etapas.push(etapaMata('f1', ent.f1, { dois: false })); t.i = 0;
  return t;
}

/* ================================ Avanço genérico ================================ */
const ROTULO = {
  copa: { fase1: 'fase1', '32avos': '16avos', oitavas: 'oitavas', quartas: 'quartas', semi: 'semi', final: 'vice' },
  lib: { f1: 'preliminar', f2: 'preliminar', f3: 'preliminar', grupos: 'grupos', oitavas: 'oitavas', quartas: 'quartas', semi: 'semi', final: 'vice' },
  sul: { f1: 'preliminar', grupos: 'grupos', playoff: 'grupos', oitavas: 'oitavas', quartas: 'quartas', semi: 'semi', final: 'vice' },
};
/** Etapa em disputa (a última criada). */
export const etapaAtual = t => (t.i >= 0 ? t.etapas[t.i] : null);

/** Fecha a etapa: guarda vencedores/perdedores, atualiza `res` e define o campeão na final. */
function fechar(t, e, forcas, r, ctx) {
  if (e.tipo === 'mata') {
    const { vencedores, perdedores } = vencedoresDe(e, forcas, r, ctx);
    t.out[e.id] = { vencedores, perdedores };
    for (const n of perdedores) t.res[n] = ROTULO[t.tipo][e.id];
    if (e.id === 'final') { t.campeao = vencedores[0]; t.res[t.campeao] = 'campeao'; }
  } else {
    const tabs = tabelasDosGrupos(e); e.fechada = true;
    t.out[e.id] = { tabelas: tabs, vencedores: tabs.map(g => g[0].nome), segundos: tabs.map(g => g[1].nome), terceiros: tabs.map(g => g[2].nome), quartos: tabs.map(g => g[3].nome) };
    for (const g of tabs) for (const l of g) t.res[l.nome] = 'grupos';
    if (t.tipo === 'lib') t.ext.terceiros = rankear(tabs.map(g => g[2])).map(l => l.nome);    // melhor 3º -> pior 3º: vão aos playoffs da Sul-Americana
  }
}

/** Constrói a próxima etapa depois de `e` (já fechada). Devolve a etapa, ou null se falta algo externo (t.aguardando diz o quê). */
function construir(t, e, forcas, r) {
  const o = t.out[e.id], p = t.paises;
  const mataDe = (id, lista, opts) => etapaMata(id, paresMata(emPares(lista), forcas), opts);
  if (t.tipo === 'copa') {
    if (e.id === 'fase1') { const todos = embaralhar([...t.ext.byes, ...o.vencedores], r); return etapaMata('32avos', paresCopa(t, todos)); }
    const prox = { '32avos': 'oitavas', oitavas: 'quartas', quartas: 'semi', semi: 'final' }[e.id];
    return prox ? etapaMata(prox, paresCopa(t, o.vencedores)) : null;
  }
  if (t.tipo === 'lib') {
    if (e.id === 'f1') return etapaMata('f2', sorteioCabecas([...o.vencedores, ...t.ext.f2], forcas, p, r));
    if (e.id === 'f2') return etapaMata('f3', sorteioCabecas(o.vencedores, forcas, p, r));
    if (e.id === 'f3') { t.ext.f3Perdedores = [...o.perdedores]; const nomes = [...t.ext.diretos, ...o.vencedores]; for (const n of nomes) t.res[n] = 'grupos'; return etapaGrupos('grupos', sortearFaseDeGrupos(nomes, forcas, p, r), r); }
    if (e.id === 'grupos') {
      const gOf = {}; o.vencedores.forEach((n, g) => { gOf[n] = g; }); o.segundos.forEach((n, g) => { gOf[n] = g; });
      const pares = sortearPares(o.segundos, o.vencedores, (x, y) => gOf[x] === gOf[y] || p[x] === p[y], r);   // [2º, 1º]: o líder decide em casa
      return etapaMata('oitavas', pares);
    }
    if (e.id === 'oitavas') return mataDe('quartas', o.vencedores);
    if (e.id === 'quartas') return mataDe('semi', o.vencedores);
    if (e.id === 'semi') return etapaMata('final', [porForca(o.vencedores, forcas)], { dois: false, pro: true, neutro: true });
    return null;
  }
  // Sul-Americana
  if (e.id === 'f1') {
    if (!t.ext.f3Perdedores) { t.aguardando = 'f3Perdedores'; return null; }
    const nomes = [...o.vencedores, ...t.ext.br, ...t.ext.ar, ...t.ext.f3Perdedores];
    for (const n of nomes) t.res[n] = 'grupos';
    return etapaGrupos('grupos', sortearFaseDeGrupos(nomes, forcas, p, r), r);
  }
  if (e.id === 'grupos') {
    if (!t.ext.terceiros) { t.aguardando = 'terceiros'; return null; }
    const seg = rankear(o.tabelas.map(g => g[1])).map(l => l.nome);                       // melhor 2º ... pior 2º
    const ter = t.ext.terceiros;                                                           // melhor 3º ... pior 3º (da Libertadores)
    for (const n of ter) t.res[n] = 'grupos';
    const pares = seg.map((s, i) => [ter[ter.length - 1 - i], s]);                         // melhor 2º x pior 3º; o clube da Sul-Americana decide em casa
    return etapaMata('playoff', pares);
  }
  if (e.id === 'playoff') {
    const gOf = {}; t.out.grupos.vencedores.forEach((n, g) => { gOf[n] = g; }); t.out.grupos.segundos.forEach((n, g) => { gOf[n] = g; });
    const pares = sortearPares(o.vencedores, t.out.grupos.vencedores, (x, y) => (gOf[x] !== undefined && gOf[x] === gOf[y]) || p[x] === p[y], r);   // [vencedor do playoff, líder]
    return etapaMata('oitavas', pares);
  }
  if (e.id === 'oitavas') return mataDe('quartas', o.vencedores);
  if (e.id === 'quartas') return mataDe('semi', o.vencedores);
  if (e.id === 'semi') return etapaMata('final', [porForca(o.vencedores, forcas)], { dois: false, pro: true, neutro: true });
  return null;
}

/**
 * Avança o torneio: fecha a etapa atual (se completa) e cria a próxima. Pode ser chamada de novo sem efeito colateral.
 * Devolve { ok, etapa?, fim?, aguardando?, motivo? }.
 */
export function avancar(t, forcas, r, ctx) {
  if (t.campeao) return { ok: true, fim: true };
  const e = t.etapas[t.i];
  if (!e.fechada) {
    if (!etapaCompleta(e)) return { ok: false, motivo: 'etapa incompleta' };
    fechar(t, e, forcas, r, ctx);
  }
  if (t.campeao) return { ok: true, fim: true };
  if (t.i === t.etapas.length - 1) {
    t.aguardando = null;
    const nova = construir(t, e, forcas, r);
    if (!nova) return { ok: true, aguardando: t.aguardando };
    t.etapas.push(nova); t.i++;
    return { ok: true, etapa: nova.id };
  }
  return { ok: true };
}
