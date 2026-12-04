/**
 * calendario.js — A TEMPORADA INTEIRA: calendário do ano, simulação das competições e acesso/descenso (lógica pura).
 *
 * Uma "temporada" reúne as ligas A, B e C (pontos corridos, 38 rodadas), a Copa do Brasil, a Libertadores e a Sul-Americana.
 * O ano é uma lista ordenada de EVENTOS { sem, per ('M' meio de semana | 'W' fim de semana), comp, etapa, data | rodada }.
 * Um clube nunca joga duas competições no mesmo (sem, per): ligas ocupam os fins de semana; cada copa usa semanas de meio de semana
 * diferentes das outras copas (Libertadores e Sul-Americana podem coincidir porque os participantes são disjuntos).
 *
 * Fluxo para o jogo: o orquestrador (Carreira) percorre os eventos; no evento do usuário reserva a partida dele (`pular`), joga-a em campo e
 * registra hg/ag no objeto do jogo; depois chama concluirEvento(). Para simulação total (testes, "simular tudo") use jogarTudo().
 */
import { rng, semente, normal } from './potencial.js';
import { forcaDeElenco, calibrar, novaLiga, jogarRodadaLiga, tabelaDaLiga, jogosDaData, jogarData, datasDaEtapa, etapaCompleta } from './competicoes.js';
import { novaCopaDoBrasil, novaLibertadores, novaSulamericana, avancar, etapaAtual } from './copas.js';
import { mudarDivisao } from './mercado.js';
import { diaDoEvento, novoCansaco, entrarEmCampo, comPenalidade } from './descanso.js';
import { novaSaude, prepararClube, escalar, forcaDoXI, finalizarJogo } from './saude.js';

/** Semanas (1..52) de cada etapa; todas em meio de semana ('M'), exceto as finais continentais ('W'). */
export const AGENDA = {
  copa: { fase1: [3], '32avos': [8, 12], oitavas: [24, 26], quartas: [31, 33], semi: [37, 39], final: [43, 46] },
  lib: { f1: [4, 5], f2: [6, 7], f3: [9, 10], grupos: [13, 14, 15, 16, 17, 18], oitavas: [28, 29], quartas: [34, 35], semi: [40, 41], final: [47] },
  sul: { f1: [5], grupos: [14, 15, 16, 17, 18, 19], playoff: [22, 23], oitavas: [28, 29], quartas: [34, 35], semi: [40, 41], final: [45] },
};
const PERIODO_FINAL = { lib: 'W', sul: 'W' };
/**
 * Semanas (fim de semana) das 38 rodadas das ligas: 4 a 46, menos a semana 45 (final da Sul-Americana) e 4 semanas SEM rodada que dão folga aos
 * clubes de copa justamente quando a Libertadores/Sul-Americana (grupos) e as oitavas/quartas apertam o calendário (15, 17, 29 e 35).
 */
export const SEMANAS_SEM_LIGA = [15, 17, 29, 35, 45];
export const SEMANAS_LIGA = Array.from({ length: 43 }, (_, i) => i + 4).filter(s => !SEMANAS_SEM_LIGA.includes(s));
export const COMPS_LIGA = ['A', 'B', 'C'];
export const NOME_COMP = { A: 'Série A', B: 'Série B', C: 'Série C', copa: 'Copa do Brasil', lib: 'Libertadores', sul: 'Sul-Americana' };

/** Lista ordenada de eventos do ano (independe do sorteio: só do formato). */
export function eventosDoAno() {
  const ev = [];
  for (const c of COMPS_LIGA) SEMANAS_LIGA.forEach((sem, k) => ev.push({ sem, per: 'W', comp: c, rodada: k }));
  for (const [comp, etapas] of Object.entries(AGENDA)) for (const [etapa, semanas] of Object.entries(etapas))
    semanas.forEach((sem, data) => ev.push({ sem, per: etapa === 'final' && PERIODO_FINAL[comp] ? 'W' : 'M', comp, etapa, data }));
  const ordem = e => e.sem * 2 + (e.per === 'M' ? 0 : 1);
  return ev.sort((a, b) => ordem(a) - ordem(b) || String(a.comp).localeCompare(String(b.comp)) || (a.data || 0) - (b.data || 0));
}

/* ----------------------------- Classificação para o ano seguinte ----------------------------- */
/** Vagas do Brasil e cabeças da Copa do Brasil a partir de uma tabela da Série A (lista de nomes) e do campeão da Copa do Brasil (ou null). */
export function qualificacao(tabelaA, campeaoCopa = null) {
  const dir = tabelaA.slice(0, 5);
  if (campeaoCopa && !dir.includes(campeaoCopa)) dir.push(campeaoCopa); else dir.push(tabelaA.find(n => !dir.includes(n)));
  const usados = new Set(dir), pega = n => { const o = []; for (const x of tabelaA) if (o.length < n && !usados.has(x)) { o.push(x); usados.add(x); } return o; };
  const f2 = pega(2), sul = pega(6);
  return { cabecas: tabelaA.slice(0, 4), lib: { diretos: dir, f2 }, sul: { br: sul } };
}
/** Qualificação do primeiro ano: pela força dos elencos da Série A. */
export function qualificacaoInicial(mundo) {
  const a = mundo.clubes.filter(c => c.divisao === 'A').map(c => ({ n: c.nome, f: forcaDeElenco(c.elenco).ovr })).sort((x, y) => y.f - x.f).map(o => o.n);
  return qualificacao(a, null);
}

/**
 * Escolhe os clubes estrangeiros do ano. Em cada país (fora BR/AR) os 8 clubes do JSON são ordenados por força + sorteio do ano (rodízio):
 * 1º-2º vão direto aos grupos da Libertadores, 3º vai à Fase 2 (CHI e COL: 3º e 4º), 4º à Fase 1 (países da Fase 1: BOL, ECU, PAR, PER, URU, VEN);
 * os 4 restantes jogam a Fase 1 da Sul-Americana. A Argentina: 6 diretos + 1 na Fase 2 da Libertadores e 6 na Sul-Americana.
 */
export function escolherEstrangeiros(mundo, ano) {
  const por = {};
  for (const e of mundo.estrangeiros || []) (por[e.pais] = por[e.pais] || []).push(e);
  const ordena = lista => lista.map(e => ({ e, s: e.ovr + normal(rng(semente(`est|${ano}|${e.nome}`))) * 3.5 })).sort((a, b) => b.s - a.s).map(o => o.e.nome);
  const F1_PAISES = ['bolivia', 'ecuador', 'paraguay', 'peru', 'uruguay', 'venezuela'];
  const lib = { f1: [], f2: [], diretos: [] }, sul = { f1: [], ar: [] };
  for (const [pais, lista] of Object.entries(por)) {
    if (pais === 'brazil') continue;
    const o = ordena(lista);
    if (pais === 'argentina') { lib.diretos.push(...o.slice(0, 6)); lib.f2.push(o[6]); sul.ar.push(...o.slice(7, 13)); continue; }
    lib.diretos.push(o[0], o[1]);
    if (F1_PAISES.includes(pais)) { lib.f2.push(o[2]); lib.f1.push(o[3]); } else lib.f2.push(o[2], o[3]);
    const resto = o.slice(4, 8);                                                              // 4 clubes: confrontos nacionais da Fase 1 (1º x 4º, 2º x 3º; o melhor é mandante)
    if (resto.length === 4) sul.f1.push([resto[0], resto[3]], [resto[1], resto[2]]);
  }
  return { lib, sul };
}

/* ----------------------------- Montagem da temporada ----------------------------- */
/**
 * Cria a temporada `ano` para o mundo. `quali` = resultado de qualificacao() do ano anterior (padrão: força inicial).
 * Temporada = { ano, ligas, copa, lib, sul, forcas, ctx, paises, eventos, idx, quali }.
 */
export function novaTemporada(mundo, quali = null) {
  const ano = mundo.ano, q = quali || qualificacaoInicial(mundo), r = rng(semente(`temporada|${ano}`));
  const forcas = {}, paises = {};
  for (const c of mundo.clubes) { forcas[c.nome] = forcaDeElenco(c.elenco); paises[c.nome] = 'brazil'; }
  for (const e of mundo.estrangeiros || []) { forcas[e.nome] = { atk: e.atk, def: e.def, ovr: e.ovr }; paises[e.nome] = e.pais; }
  const ctx = calibrar(Object.fromEntries(mundo.clubes.map(c => [c.nome, forcas[c.nome]])));
  const ligas = {};
  for (const d of COMPS_LIGA) ligas[d] = novaLiga(mundo.clubes.filter(c => c.divisao === d).map(c => c.nome), r);
  const copa = novaCopaDoBrasil(ano, mundo.clubes.map(c => ({ nome: c.nome, divisao: c.divisao })), q.cabecas, r);
  const est = escolherEstrangeiros(mundo, ano);
  const lib = novaLibertadores(ano, { f1: est.lib.f1, f2: [...q.lib.f2, ...est.lib.f2], diretos: [...q.lib.diretos, ...est.lib.diretos] }, paises, forcas, r);
  const sul = novaSulamericana(ano, { f1: est.sul.f1, br: q.sul.br, ar: est.sul.ar }, paises, forcas, r);
  const cansaco = Object.fromEntries(mundo.clubes.map(c => [c.nome, novoCansaco()]));                // energia média dos titulares de cada clube brasileiro (rodízio e dias de descanso)
  for (const e of mundo.estrangeiros || []) cansaco[e.nome] = novoCansaco();
  mundo.saude = novaSaude();                                                                                   // nova temporada: todos curados, sem cartões e descansados
  const temp = { ano, ligas, copa, lib, sul, forcas, ctx, paises, cansaco, estCansaco: { jogos: 0, soma: 0, cansados: 0, max: 0 }, eventos: eventosDoAno(), idx: 0, quali: q, seed: semente(`jogos|${ano}`) };
  return ligarTemporada(temp, mundo);
}

/* ----------------------------- Execução dos eventos ----------------------------- */
const torneioDe = (temp, comp) => temp[comp];
const media = a => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
/** Clube do mundo (com elenco) pelo nome, ou null para clube de fora do Brasil. */
const clubeDe = (temp, nome) => temp._idx.get(nome) || null;
/** Importância do jogo para o rodízio dos técnicos: 1 = decisão (final), 0 = jogo de menor peso. */
export function pesoDoEvento(ev) {
  if (ev.rodada !== undefined) return 0.3;
  if (ev.etapa === 'final') return 1;
  if (ev.etapa === 'semi') return 0.8;
  if (['quartas', 'oitavas', 'playoff'].includes(ev.etapa)) return 0.6;
  return 0.4;
}
/** Liga a temporada ao mundo (referência NÃO serializada). Chamar de novo depois de carregar um save. */
export function ligarTemporada(temp, mundo) {
  Object.defineProperty(temp, '_mundo', { value: mundo, enumerable: false, writable: true, configurable: true });
  Object.defineProperty(temp, '_idx', { value: new Map(mundo.clubes.map(c => [c.nome, c])), enumerable: false, writable: true, configurable: true });
  return temp;
}

/** Os jogos do evento (objetos { h, a, hg, ag }); lista vazia se a etapa ainda não existe. */
export function jogosDoEvento(temp, ev) {
  if (ev.rodada !== undefined) return temp.ligas[ev.comp].fx[ev.rodada];
  const t = torneioDe(temp, ev.comp), e = t.etapas.find(x => x.id === ev.etapa);
  return e ? jogosDaData(e, ev.data) : [];
}
/** O evento tem jogos para jogar? (Ex.: a etapa não foi criada porque o clube foi eliminado antes: não existe; aqui a etapa é do torneio inteiro.) */
export const eventoValido = (temp, ev) => ev.rodada !== undefined || !!torneioDe(temp, ev.comp).etapas.find(x => x.id === ev.etapa);

/**
 * Os clubes estrangeiros jogam a liga do país deles todo fim de semana de liga (não simulada). Para o cansaço ser justo com os brasileiros,
 * antes de cada evento eles "jogam" esses fins de semana implícitos (só o desgaste e a recuperação), a menos que seja o dia do próprio evento.
 */
function jogosDomesticosImplicitos(temp, st, diaEvento) {
  if (st.semDom === undefined) st.semDom = SEMANAS_LIGA[0];
  while (st.semDom <= SEMANAS_LIGA[SEMANAS_LIGA.length - 1]) {
    const s = st.semDom, d = (s - 1) * 7 + 6;
    if (d >= diaEvento) break;
    if (SEMANAS_LIGA.includes(s)) entrarEmCampo(st, d);
    st.semDom++;
  }
}

/** Mantém Libertadores e Sul-Americana conectadas (eliminados da Fase 3 e terceiros colocados) e destrava etapas que esperavam. */
function sincronizar(temp, r) {
  const { lib, sul, forcas, ctx } = temp;
  if (lib.ext.f3Perdedores && !sul.ext.f3Perdedores) sul.ext.f3Perdedores = lib.ext.f3Perdedores;
  if (lib.ext.terceiros && !sul.ext.terceiros) sul.ext.terceiros = lib.ext.terceiros;
  if (sul.aguardando) avancar(sul, forcas, r, ctx);
}
/**
 * Joga o evento: simula todos os jogos que `pular(jogo)` não reservar. Devolve a lista de jogos reservados e pendentes.
 * Só fecha a etapa/torneio (concluirEvento) quando tudo tiver placar.
 */
export function executarEvento(temp, ev, pular = null) {
  const r = rng(semente(`ev|${temp.ano}|${ev.comp}|${ev.etapa || ev.rodada}|${ev.data || 0}`));
  const mundo = temp._mundo, sa = mundo.saude, dia = diaDoEvento(ev), jogos = jogosDoEvento(temp, ev), ef = {}, xis = {};
  const novos = jogos.filter(j => j.hg === null && !(pular && pular(j))), peso = pesoDoEvento(ev);
  // Cada clube que joga: passam os dias desde o último jogo (energia e lesões) e o técnico escolhe os 11 (rodízio). A força do jogo sai desses 11.
  for (const j of novos) for (const n of [j.h, j.a]) {
    if (ef[n]) continue;
    const c = clubeDe(temp, n);
    if (c) {
      prepararClube(sa, c, dia, temp.ano);
      const xi = escalar(sa, c, { peso, ano: temp.ano }); xis[n] = xi; ef[n] = forcaDoXI(xi);
      const es = temp.estCansaco; es.jogos++; const perda = media(xi.map(p => p.ovr - p.ovrEf - (p.improvisado ? 6 : 0))); es.imp = (es.imp || 0) + xi.filter(p => p.improvisado).length; es.soma += perda; if (perda > 0.5) es.cansados++; if (perda > es.max) es.max = perda;   // estatística para conferir o calendário
    } else {                                                                                    // clube de fora: só a média do time (e as ligas nacionais dele, não simuladas, cansam)
      const st = temp.cansaco[n]; jogosDomesticosImplicitos(temp, st, dia);
      const { penal } = entrarEmCampo(st, dia); ef[n] = comPenalidade(temp.forcas[n], penal);
      const es = temp.estCansaco; es.jogos++; es.soma += penal; if (penal > 0.5) es.cansados++; if (penal > es.max) es.max = penal;
    }
  }
  let pend;
  if (ev.rodada !== undefined) pend = jogarRodadaLiga(temp.ligas[ev.comp], ev.rodada, ef, r, temp.ctx, pular);
  else { const e = torneioDe(temp, ev.comp).etapas.find(x => x.id === ev.etapa); pend = e ? jogarData(e, ev.data, ef, r, temp.ctx, pular) : []; }
  // Depois do jogo: desgaste, lesões, cartões e autores dos gols dos clubes brasileiros.
  const rel = { lesoes: [], cartoes: 0 };
  for (const j of novos) {
    const g = [];
    for (const [lado, n, gols] of [['h', j.h, j.hg], ['a', j.a, j.ag]]) {
      const c = clubeDe(temp, n); if (!c || !xis[n]) continue;
      const o = finalizarJogo(sa, c, xis[n], gols, r, dia, temp.ano);
      for (const l of o.lesoes) rel.lesoes.push({ clube: n, ...l }); rel.cartoes += o.cartoes.length;
      for (const nome of o.autores) g.push([1 + Math.floor(r() * 90), lado, nome]);
    }
    j.g = g.sort((x, y) => x[0] - y[0]);
  }
  rel.xis = Object.fromEntries(Object.entries(xis).map(([n, xi]) => [n, xi.map(p => p.id)]));           // quem jogou (para as telas e os testes)
  temp.relatorio = rel;
  return pend;
}
/** Depois que todos os jogos do evento têm placar: fecha a etapa se foi a última data, e avança o torneio. Devolve true se algo foi fechado. */
export function concluirEvento(temp, ev) {
  if (ev.rodada !== undefined) return false;
  const t = torneioDe(temp, ev.comp), e = t.etapas.find(x => x.id === ev.etapa);
  if (!e || ev.data !== datasDaEtapa(e) - 1 || !etapaCompleta(e) || e.fechada) return false;
  const r = rng(semente(`fecha|${temp.ano}|${ev.comp}|${ev.etapa}`));
  avancar(t, temp.forcas, r, temp.ctx); sincronizar(temp, r);
  return true;
}
/** Próximo evento ainda não executado (ou null no fim do ano). */
export const proximoEvento = temp => temp.eventos[temp.idx] || null;
/** Joga e conclui o evento atual por simulação e avança o ponteiro. */
export function simularProximo(temp) {
  const ev = temp.eventos[temp.idx]; if (!ev) return null;
  executarEvento(temp, ev); concluirEvento(temp, ev); temp.idx++;
  return ev;
}
/** Simula o ano inteiro (ou até `ateSemana`). */
export function jogarTudo(temp, ateSemana = 99) { while (temp.eventos[temp.idx] && temp.eventos[temp.idx].sem <= ateSemana) simularProximo(temp); return temp; }

/* ----------------------------- Resultado do ano ----------------------------- */
/** Classificação final das ligas, fases alcançadas nas copas (para premiarTemporada) e campeões. */
export function resultadoDaTemporada(temp) {
  const classificacao = {};
  for (const d of COMPS_LIGA) classificacao[d] = tabelaDaLiga(temp.ligas[d]).map(l => l.nome);
  return {
    classificacao,
    copas: { copaDoBrasil: temp.copa.res, libertadores: temp.lib.res, sulamericana: temp.sul.res },
    campeoes: { A: classificacao.A[0], B: classificacao.B[0], C: classificacao.C[0], copa: temp.copa.campeao, lib: temp.lib.campeao, sul: temp.sul.campeao },
  };
}
/** Subidas e descidas: 4 sobem e 4 descem entre A-B e B-C (a C não rebaixa: não há Série D). Muda a divisão dos clubes do mundo. */
export function acessoEDescenso(mundo, classificacao, n = 4) {
  const A = classificacao.A, B = classificacao.B, C = classificacao.C, up = {}, down = {};
  const sobemB = B.slice(0, n), caemA = A.slice(-n), caemB = B.slice(-n), sobemC = C.slice(0, n);
  const mover = (nomes, nova) => { for (const nome of nomes) mudarDivisao(mundo, mundo.clubes.find(c => c.nome === nome), nova); };
  mover(caemA, 'B'); mover(sobemB, 'A'); mover(caemB, 'C'); mover(sobemC, 'B');
  return { sobemParaA: sobemB, caemParaB: caemA, sobemParaB: sobemC, caemParaC: caemB };
}
