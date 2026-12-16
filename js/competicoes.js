/**
 * competicoes.js — MOTOR DE COMPETIÇÕES (lógica pura: sem DOM, sem imports do jogo; só o PRNG de potencial.js).
 *
 * Tudo aqui é DADO simples (serializável em JSON) e funções que o alteram. Peças:
 *   - Força e partida: forcaDeElenco(), jogar() (Poisson ataque x defesa), penaltis().
 *   - Pontos corridos: calendarioBerger(), novaLiga(), jogarRodadaLiga(), tabelaLiga().
 *   - Confronto mata-mata: novoTie() (jogo único ou ida e volta, prorrogação e pênaltis), fecharTie().
 *   - Grupos: novoGrupo() (4 clubes, ida e volta), tabela do grupo = mesma tabelaLiga().
 *   - Etapa de torneio: etapaMata(), etapaGrupos(), jogosDaData(), jogarData(), etapaCompleta(), vencedoresDe().
 * Os formatos específicos (Copa do Brasil, Libertadores, Sul-Americana) ficam em copas.js; o calendário do ano, em calendario.js.
 *
 * Convenções:
 *   - Um "jogo" é { h, a, hg, ag } (nomes de clube; hg/ag = null enquanto não foi jogado). Quem joga a partida do usuário só preenche hg/ag.
 *   - forcas = { [nome do clube]: { atk, def } }; ctx = { mAtk, mDef } (médias de referência para o Poisson).
 *   - r = gerador () => [0,1) (potencial.js: rng(semente(...))): TODO sorteio é determinístico para a mesma semente.
 */

/* ----------------------------- Constantes ----------------------------- */
export const SIM = {
  K: 0.05,                         // cada ponto de vantagem muda ~5% a média de gols (mesmo valor do campeonato)
  BASE_CASA: 1.38, BASE_FORA: 1.12, BASE_NEUTRO: 1.25,
  FRACAO_PRORROGACAO: 0.33,        // 30 minutos = 1/3 de um jogo
  PEN_TILT: 0.002,                 // vantagem do mais forte nos pênaltis (por ponto de overall médio)
};
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const media = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0;

/* ----------------------------- Força e partida ----------------------------- */
/**
 * Força de um elenco: { atk, def, ovr }. Usa os melhores por grupo (1 GOL, 4 DEF, 3 MEI, 3 ATA) ignorando lesionados.
 * atk = 50% ATA + 35% MEI + 15% DEF;  def = 50% DEF + 30% GOL + 20% MEI;  ovr = média dos 11.
 */
export function forcaDeElenco(jogadores) {
  const livres = jogadores.filter(p => !p.lesionado), base = livres.length >= 11 ? livres : jogadores;
  const top = (g, n) => base.filter(p => p.posicao === g).map(p => p.ovr).sort((a, b) => b - a).slice(0, n);
  const gol = top('GOL', 1), def = top('DEF', 4), mei = top('MEI', 3), ata = top('ATA', 3);
  const m = (a, pad) => a.length ? media(a) : pad;
  const atk = 0.5 * m(ata, 50) + 0.35 * m(mei, 50) + 0.15 * m(def, 50);
  const dfs = 0.5 * m(def, 50) + 0.3 * m(gol, 50) + 0.2 * m(mei, 50);
  const onze = [...gol, ...def, ...mei, ...ata];
  return { atk, def: dfs, ovr: media(onze) };
}
/** Médias de referência do Poisson a partir de um conjunto de forças. */
export function calibrar(forcas) {
  const v = Object.values(forcas);
  return { mAtk: media(v.map(f => f.atk)) || 70, mDef: media(v.map(f => f.def)) || 70 };
}
/** Poisson por inversão (limitado a 9 gols para evitar placares absurdos). */
export function poisson(l, r) { const L = Math.exp(-l); let k = 0, p = 1; do { k++; p *= r(); } while (p > L && k < 10); return k - 1; }
/** Gols esperados de quem ataca (fa) contra quem defende (fd). base = BASE_CASA | BASE_FORA | BASE_NEUTRO. */
export function lambda(fa, fd, base, ctx) {
  return clamp(base * Math.exp(SIM.K * ((fa.atk - ctx.mAtk) - (fd.def - ctx.mDef))), 0.2, 4.5);
}
/** Joga uma partida de 90 minutos. neutro = campo neutro (final única). Devolve { hg, ag }. */
export function jogar(fh, fa, r, ctx, { neutro = false } = {}) {
  return { hg: poisson(lambda(fh, fa, neutro ? SIM.BASE_NEUTRO : SIM.BASE_CASA, ctx), r), ag: poisson(lambda(fa, fh, neutro ? SIM.BASE_NEUTRO : SIM.BASE_FORA, ctx), r) };
}
/** Disputa de pênaltis: 5 cobranças cada, depois alternadas. Devolve [golsA, golsB] (nunca empatado). */
export function penaltis(fa, fb, r) {
  const pa = clamp(0.76 + SIM.PEN_TILT * (fa.ovr - fb.ovr), 0.6, 0.9), pb = clamp(0.76 + SIM.PEN_TILT * (fb.ovr - fa.ovr), 0.6, 0.9);
  let a = 0, b = 0;
  for (let i = 0; i < 5; i++) { if (r() < pa) a++; if (r() < pb) b++; }
  while (a === b) { if (r() < pa) a++; if (r() < pb) b++; }
  return [a, b];
}

/* ----------------------------- Pontos corridos ----------------------------- */
/** Método do círculo, turno e returno, com mando alternado (nenhum clube joga mais de duas seguidas em casa ou fora). Índices 0..n-1. */
export function calendarioBerger(n, r) {
  const R = n - 1, emb = Array.from({ length: n }, (_, i) => i);
  for (let i = emb.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [emb[i], emb[j]] = [emb[j], emb[i]]; }
  const turno = [];
  for (let k = 0; k < R; k++) {
    const rod = [k % 2 === 0 ? { h: R, a: k } : { h: k, a: R }];
    for (let i = 1; i < n / 2; i++) { const x = (k + i) % R, y = (k - i + R) % R; rod.push(i % 2 === 1 ? { h: x, a: y } : { h: y, a: x }); }
    turno.push(rod.map(j => ({ h: emb[j.h], a: emb[j.a] })));
  }
  const returno = turno.map(rd => rd.map(j => ({ h: j.a, a: j.h })));
  return [...turno, ...returno.slice(1), returno[0]];
}
/** Liga de pontos corridos: { nomes, fx: [rodada][jogo] = {h,a,hg,ag} (h/a = NOMES), round }. */
export function novaLiga(nomes, r) {
  const fx = calendarioBerger(nomes.length, r).map(rd => rd.map(j => ({ h: nomes[j.h], a: nomes[j.a], hg: null, ag: null })));
  return { nomes: [...nomes], fx, round: 0 };
}
/** Simula a rodada k da liga (jogos já preenchidos e os que `pular(jogo)` aceitar ficam como estão). Devolve a lista de jogos que ficaram pendentes. */
export function jogarRodadaLiga(liga, k, forcas, r, ctx, pular = null) {
  const pend = [];
  for (const j of liga.fx[k]) {
    if (j.hg !== null) continue;
    if (pular && pular(j)) { pend.push(j); continue; }
    const s = jogar(forcas[j.h], forcas[j.a], r, ctx); j.hg = s.hg; j.ag = s.ag;
  }
  return pend;
}
/**
 * Tabela de uma lista de jogos (liga inteira ou grupo): pontos, vitórias, saldo, gols pró, confronto direto simples não usado, nome.
 * Devolve [{ nome, P, J, V, E, D, GP, GC, SG }] ordenado.
 */
export function tabelaLiga(nomes, jogos) {
  const t = new Map(nomes.map(n => [n, { nome: n, P: 0, J: 0, V: 0, E: 0, D: 0, GP: 0, GC: 0, SG: 0 }]));
  for (const j of jogos) {
    if (j.hg === null || j.hg === undefined) continue;
    const H = t.get(j.h), A = t.get(j.a); if (!H || !A) continue;
    H.J++; A.J++; H.GP += j.hg; H.GC += j.ag; A.GP += j.ag; A.GC += j.hg;
    if (j.hg > j.ag) { H.V++; H.P += 3; A.D++; } else if (j.hg < j.ag) { A.V++; A.P += 3; H.D++; } else { H.E++; A.E++; H.P++; A.P++; }
  }
  const out = [...t.values()]; for (const o of out) o.SG = o.GP - o.GC;
  return out.sort((u, v) => v.P - u.P || v.V - u.V || v.SG - u.SG || v.GP - u.GP || u.nome.localeCompare(v.nome, 'pt-BR'));
}
/** Atalho: tabela da liga inteira. */
export const tabelaDaLiga = liga => tabelaLiga(liga.nomes, liga.fx.flat());

/* ----------------------------- Confronto mata-mata ----------------------------- */
/**
 * Confronto entre `a` e `b`. dois = ida e volta (a joga a ida em casa, b decide em casa); senão jogo único (a é o mandante).
 * pro = só na decisão em jogo único: prorrogação antes dos pênaltis. neutro = campo neutro (final). Nos dois jogos não há gol fora.
 */
export function novoTie(a, b, { dois = true, pro = false, neutro = false } = {}) {
  const jogos = dois ? [{ h: a, a: b, hg: null, ag: null }, { h: b, a: a, hg: null, ag: null }] : [{ h: a, a: b, hg: null, ag: null }];
  return { a, b, dois, pro, neutro, jogos, vencedor: null, perdedor: null, et: null, pen: null };
}
/** Gols totais de a e b nos jogos do confronto. */
export function placarTie(t) {
  let ga = 0, gb = 0;
  for (const j of t.jogos) { if (j.hg === null) continue; if (j.h === t.a) { ga += j.hg; gb += j.ag; } else { gb += j.hg; ga += j.ag; } }
  return [ga, gb];
}
/** Decide o confronto depois de todos os jogos: placar agregado, prorrogação (se pro) e pênaltis. Idempotente. Devolve o vencedor. */
export function fecharTie(t, forcas, r, ctx) {
  if (t.vencedor) return t.vencedor;
  if (t.jogos.some(j => j.hg === null)) throw new Error(`confronto incompleto: ${t.a} x ${t.b}`);
  let [ga, gb] = placarTie(t);
  if (ga === gb && t.pro && !t.pen) {                                         // prorrogação (decisão em jogo único); com t.pen ela já foi jogada em campo
    const fa = forcas[t.a], fb = forcas[t.b], base = t.neutro ? SIM.BASE_NEUTRO : SIM.BASE_CASA;
    const ea = poisson(lambda(fa, fb, base, ctx) * SIM.FRACAO_PRORROGACAO, r), eb = poisson(lambda(fb, fa, t.neutro ? base : SIM.BASE_FORA, ctx) * SIM.FRACAO_PRORROGACAO, r);
    t.et = [ea, eb]; ga += ea; gb += eb;
  }
  if (ga === gb) { if (!t.pen) t.pen = penaltis(forcas[t.a], forcas[t.b], r); t.vencedor = t.pen[0] > t.pen[1] ? t.a : t.b; }   // pênaltis já decididos em campo (t.pen) são respeitados
  else t.vencedor = ga > gb ? t.a : t.b;
  t.perdedor = t.vencedor === t.a ? t.b : t.a;
  return t.vencedor;
}

/* ----------------------------- Grupos ----------------------------- */
/** Grupo de 4 (ou n) clubes, ida e volta: { nomes, fx: [rodada][jogo] } (6 datas para 4 clubes). */
export function novoGrupo(nomes, r) { return novaLiga(nomes, r); }

/* ----------------------------- Etapas de torneio ----------------------------- */
/** Etapa de mata-mata: { id, tipo:'mata', ties }. Cada confronto vira `dois` jogos (datas = 2) ou 1. */
export function etapaMata(id, pares, opts = {}) {
  return { id, tipo: 'mata', ties: pares.map(([a, b]) => novoTie(a, b, opts)), fechada: false };
}
/** Etapa de fase de grupos: { id, tipo:'grupos', grupos:[{ nomes, fx }] }. */
export function etapaGrupos(id, listaDeGrupos, r) {
  return { id, tipo: 'grupos', grupos: listaDeGrupos.map(nomes => novoGrupo(nomes, r)), fechada: false };
}
/** Quantas datas (dias de jogo) a etapa tem. */
export const datasDaEtapa = e => e.tipo === 'grupos' ? e.grupos[0].fx.length : (e.ties[0].dois ? 2 : 1);
/** Os jogos (objetos { h, a, hg, ag }) da data d da etapa. */
export function jogosDaData(e, d) {
  if (e.tipo === 'grupos') return e.grupos.flatMap(g => g.fx[d]);
  return e.ties.map(t => t.jogos[d]).filter(Boolean);
}
/** Simula os jogos da data que ainda não têm placar (menos os que `pular(jogo)` reservar, ex.: a partida do usuário). Devolve os pendentes. */
export function jogarData(e, d, forcas, r, ctx, pular = null) {
  const pend = [];
  const neutro = e.tipo === 'mata' && e.ties[0].neutro;
  for (const j of jogosDaData(e, d)) {
    if (j.hg !== null) continue;
    if (pular && pular(j)) { pend.push(j); continue; }
    const s = jogar(forcas[j.h], forcas[j.a], r, ctx, { neutro }); j.hg = s.hg; j.ag = s.ag;
  }
  return pend;
}
/** Todos os jogos da etapa já têm placar? */
export function etapaCompleta(e) { for (let d = 0; d < datasDaEtapa(e); d++) if (jogosDaData(e, d).some(j => j.hg === null)) return false; return true; }
/** Fecha uma etapa de mata-mata e devolve { vencedores, perdedores } na ORDEM dos confrontos (a chave se mantém). */
export function vencedoresDe(e, forcas, r, ctx) {
  const vencedores = [], perdedores = [];
  for (const t of e.ties) { fecharTie(t, forcas, r, ctx); vencedores.push(t.vencedor); perdedores.push(t.perdedor); }
  e.fechada = true; return { vencedores, perdedores };
}
/** Classificação final de cada grupo da etapa: [[{nome,P,...}x4] por grupo]. */
export const tabelasDosGrupos = e => e.grupos.map(g => tabelaLiga(g.nomes, g.fx.flat()));

/* ----------------------------- Sorteios ----------------------------- */
/** Embaralha (Fisher-Yates) uma cópia. */
export function embaralhar(lista, r) { const a = [...lista]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
/** Divide a lista em pares consecutivos [[x0,x1],[x2,x3],...]. */
export const emPares = lista => { const o = []; for (let i = 0; i + 1 < lista.length; i += 2) o.push([lista[i], lista[i + 1]]); return o; };
/**
 * Sorteia pares entre `esq` e `dir` (mesmo tamanho) sem que `proibido(x, y)` seja verdadeiro, com várias tentativas.
 * Se não achar, aceita o melhor (menos conflitos). Devolve [[esq_i, dir_j]...].
 */
export function sortearPares(esq, dir, proibido, r) {
  let melhor = null, nMelhor = Infinity;
  for (let t = 0; t < 300; t++) {
    const d = embaralhar(dir, r), conf = esq.reduce((s, x, i) => s + (proibido(x, d[i]) ? 1 : 0), 0);
    if (conf < nMelhor) { nMelhor = conf; melhor = d; if (!conf) break; }
  }
  return esq.map((x, i) => [x, melhor[i]]);
}
/**
 * Distribui clubes em `n` grupos por potes: `potes` = lista de listas (cada pote com n clubes). Um clube de cada pote por grupo; evita dois clubes
 * do mesmo país (paisDe(nome)) no mesmo grupo (várias tentativas; aceita o menor número de conflitos). Devolve [[nomes]x n].
 */
export function sortearGrupos(potes, n, paisDe, r) {
  const conflitos = gr => gr.reduce((s, g) => { const c = {}; for (const x of g) c[paisDe(x)] = (c[paisDe(x)] || 0) + 1; return s + Object.values(c).reduce((u, v) => u + (v - 1), 0); }, 0);
  let melhor = null, nMelhor = Infinity;
  for (let t = 0; t < 60 && nMelhor > 0; t++) {                                 // várias partidas aleatórias, cada uma refinada por busca local
    const gr = Array.from({ length: n }, () => []);
    for (const pote of potes) { const p = embaralhar(pote, r); p.forEach((c, i) => gr[i].push(c)); }
    let conf = conflitos(gr);
    // Busca local: troca clubes do MESMO pote entre dois grupos enquanto isso reduzir os conflitos.
    for (let volta = 0; volta < 8 && conf > 0; volta++) {
      let mudou = false;
      for (let p = 0; p < potes.length; p++) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        [gr[i][p], gr[j][p]] = [gr[j][p], gr[i][p]];
        const c = conflitos(gr);
        if (c < conf) { conf = c; mudou = true; } else [gr[i][p], gr[j][p]] = [gr[j][p], gr[i][p]];
      }
      if (!mudou) break;
    }
    if (conf < nMelhor) { nMelhor = conf; melhor = gr; }
  }
  return melhor;
}
