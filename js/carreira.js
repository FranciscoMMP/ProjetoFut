/**
 * carreira.js — ORQUESTRADOR DA CARREIRA (lógica pura, sem DOM; roda em Node e no navegador).
 *
 * Amarra o que já existe: o mundo (60 clubes, finanças, mercado), a temporada (calendário.js: ligas A/B/C, Copa do Brasil, Libertadores,
 * Sul-Americana), a saúde dos jogadores (saude.js) e a virada de ano (premiação, acesso/descenso, contratos, evolução, janelas).
 *
 * COMO FUNCIONA UMA TEMPORADA
 *   1. proximoJogo(c)          simula tudo o que vem antes (jogos dos outros 59 clubes e as datas em que o seu clube não joga) e PÁRA na
 *                              próxima partida do usuário, devolvendo a descrição dela (competição, fase, mando, ida/volta, agregado...).
 *   2a. simularJogoUsuario(c)  joga a partida por simulação (rodízio, lesões, cartões e gols com autores, como para qualquer bot); OU
 *   2b. prepararUsuario(c) + resolverJogoUsuario(c, resultado)   joga-se em campo e devolve-se o resultado (placar, gols, energia final...).
 *   3. repete até acabar o ano (proximoJogo devolve null e emFimDeAno(c) é true).
 *   4. encerrarTemporada(c)    premiação, acesso/descenso, contratos, virada de elencos, orçamento. Fase 'entretempo': o usuário negocia.
 *   5. iniciarTemporada(c)     janela dos bots e sorteio do ano seguinte. Volta ao passo 1.
 *
 * O ESTADO (c) é um objeto simples e se salva com exportar(c) / importar(obj) (o Armazem comprime). Quem tem tela (campeonato.js) liga o
 * campo à carreira por uma ponte (carreira-liga.js); a lógica daqui não conhece DOM.
 */
import { criarMundoJogo, serializar, desserializar } from './mundo.js';
import { novaTemporada, ligarTemporada, jogosDoEvento, executarEvento, concluirEvento, resultadoDaTemporada, acessoEDescenso, qualificacao, pesoDoEvento, NOME_COMP } from './calendario.js';
import { diaDoEvento, entrarEmCampo } from './descanso.js';
import { prepararClube, jogoContraUsuario, registrarCartoes } from './saude.js';
import { placarTie, tabelaDaLiga, datasDaEtapa } from './competicoes.js';
import * as MK from './mercado.js';
import { virarTemporada, paraElenco, nivel, V } from './virada.js';
import { gerarJovem, CFG as CFG_BASE } from './base.js';
import { rng, semente } from './potencial.js';
import * as Dir from './diretoria.js';

export const VERSAO_CARREIRA = 1;
/** Semana do ano em que os bots abrem a janela de meio de ano (o usuário também negocia nela). */
export const SEMANA_JANELA_MEIO = 24;
export { Dir };

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
/** Nome da fase para as telas. */
export const NOME_ETAPA = { fase1: 'Primeira fase', '32avos': '16 avos de final', f1: 'Fase 1', f2: 'Fase 2', f3: 'Fase 3', grupos: 'Fase de grupos', playoff: 'Playoff',
                            oitavas: 'Oitavas de final', quartas: 'Quartas de final', semi: 'Semifinal', final: 'Final' };

/* ----------------------------- Criação ----------------------------- */
/**
 * Começa uma carreira nova. `ligas` = [{ divisao, json }] (A, B e C); `conmebol` = JSONs da Libertadores e da Sul-Americana;
 * `usuario` = nome do clube que o usuário comanda (qualquer um dos 60).
 */
export function nova({ ligas, conmebol = [], usuario, ano = 2026 }) {
  const mundo = criarMundoJogo(ligas, ano, usuario, conmebol);
  if (!mundo.clubes.some(c => c.nome === usuario)) throw new Error(`clube desconhecido: ${usuario}`);
  return iniciar(mundo, usuario);
}
/** Carreira em cima de um mundo que já existe (o clube do usuário precisa estar como bot:false). */
export function iniciar(mundo, usuario) {
  mundo.usuario = usuario;
  const eu = mundo.clubes.find(x => x.nome === usuario);
  if (eu && !(eu.base || []).length) { eu.base = []; const r = rng(semente('base0|' + usuario)), usados = new Set(eu.elenco.map(p => p.nome));      // base inicial (a dos bots nasce no mundo)
    for (let i = 0; i < 9; i++) { const j = gerarJovem(r, usados, (nivel(eu) - 65) * 0.2, `i${usuario}-${i}`); j.idade += Math.floor(r() * 2); j.anos = j.idade - 15; eu.base.push(j); } }
  const c = { v: VERSAO_CARREIRA, mundo, temp: null, usuario, fase: 'jogando', pend: null, historico: [], quali: null, relatorio: null, extra: {} };
  c.temp = novaTemporada(mundo, null);
  Dir.iniciarDiretoria(c);                                                            // meta, confiança e reputação do técnico
  return c;
}

/* ----------------------------- Consultas ----------------------------- */
export const clubeDoMundo = (c, nome) => c.mundo.clubes.find(x => x.nome === nome) || null;
export const clubeUsuario = c => clubeDoMundo(c, c.usuario);
/** O usuário foi demitido e ainda não escolheu o novo clube (o jogo fica parado até ele escolher). */
export const desempregado = c => !!(c.extra && c.extra.demissao);
/** Divisão atual do clube do usuário ('A', 'B' ou 'C'). */
export const divisaoUsuario = c => clubeUsuario(c).divisao;
/** O ano de jogo acabou (todos os eventos jogados) e a temporada ainda não foi encerrada. */
export const emFimDeAno = c => c.fase === 'jogando' && !c.temp.eventos[c.temp.idx];
/** Tabela atual da divisão do usuário: [{ nome, P, J, V, E, D, GP, GC, SG }] já ordenada. */
export const tabelaUsuario = c => tabelaDaLiga(c.temp.ligas[divisaoUsuario(c)]);
export const posicaoUsuario = c => tabelaUsuario(c).findIndex(l => l.nome === c.usuario) + 1;
/** Fase atingida pelo usuário nas copas ('campeao', 'vice', 'semi'... ou null se não jogou/ainda disputa). */
export function faseNasCopas(c) {
  const t = c.temp, out = {};
  for (const [k, nome] of [['copa', 'copaDoBrasil'], ['lib', 'libertadores'], ['sul', 'sulamericana']]) {
    const nomes = new Set(t[k].etapas.flatMap(e => e.tipo === 'grupos' ? e.grupos.flatMap(g => g.nomes) : e.ties.flatMap(x => [x.a, x.b])));
    out[nome] = nomes.has(c.usuario) ? { fase: t[k].res[c.usuario] || (t[k].campeao === c.usuario ? 'campeao' : null), emDisputa: !t[k].res[c.usuario] && t[k].campeao !== c.usuario } : null;
  }
  return out;
}

/* ----------------------------- Jogos do usuário ----------------------------- */
/** Janela de meio de ano: roda uma vez, quando o calendário chega à semana SEMANA_JANELA_MEIO. */
function janelaDoMeio(c, ev) {
  const t = c.temp;
  if (t.janelaMeio || ev.sem < SEMANA_JANELA_MEIO) return;
  t.janelaMeio = true; c.relatorioJanelaMeio = MK.janelaBots(c.mundo, { nome: 'meio', maxCompras: 2 });
}
/** A partida pendente do usuário no evento atual (objeto do calendário) ou null. */
function jogoPendente(c) {
  if (!c.pend) return null;
  const ev = c.temp.eventos[c.pend.idx]; if (!ev) return null;
  return jogosDoEvento(c.temp, ev).find(j => j.hg === null && (j.h === c.usuario || j.a === c.usuario)) || null;
}
/** Confronto (mata-mata) a que o jogo pertence, ou null (liga/grupos). */
function tieDo(c, ev, jogo) {
  if (ev.rodada !== undefined) return null;
  const e = c.temp[ev.comp].etapas.find(x => x.id === ev.etapa);
  return e && e.tipo === 'mata' ? e.ties.find(t => t.jogos.includes(jogo)) || null : null;
}
/** Descrição da partida pendente, para as telas e para a ponte com o campo. */
function descrever(c, ev, jogo) {
  const t = c.temp, sa = c.mundo.saude, liga = ev.rodada !== undefined, casa = jogo.h === c.usuario, adversario = casa ? jogo.a : jogo.h, dia = diaDoEvento(ev);
  const tie = tieDo(c, ev, jogo), etapa = liga ? null : t[ev.comp].etapas.find(x => x.id === ev.etapa);
  let rotulo;
  if (liga) rotulo = `${NOME_COMP[ev.comp]} · Rodada ${ev.rodada + 1}`;
  else if (etapa.tipo === 'grupos') rotulo = `${NOME_COMP[ev.comp]} · ${NOME_ETAPA.grupos} · Rodada ${ev.data + 1}`;
  else rotulo = `${NOME_COMP[ev.comp]} · ${NOME_ETAPA[ev.etapa] || ev.etapa}${tie && tie.dois ? (tie.jogos.indexOf(jogo) === 0 ? ' · Ida' : ' · Volta') : ''}`;
  const perna = tie ? tie.jogos.indexOf(jogo) + 1 : 1, agg = tie ? placarTie(tie) : [0, 0], meuLado = tie && tie.a === c.usuario ? 0 : 1;
  const agregado = tie ? [agg[meuLado], agg[1 - meuLado]] : null;                  // gols do usuário e do adversário nas partidas já jogadas do confronto
  const ult = sa.ultimo[c.usuario];
  return { idx: t.idx, ev, comp: ev.comp, nomeComp: NOME_COMP[ev.comp], liga, rotulo, jogo, casa, adversario, dia, sem: ev.sem, neutro: !!(tie && tie.neutro),
    diasDesdeUltimo: ult === undefined ? null : dia - ult, peso: pesoDoEvento(ev), mata: !!tie, dois: !!(tie && tie.dois), perna, agregado,
    decisivo: !!(tie && (!tie.dois || perna === 2)),                                // o jogo decide a vaga (agregado empatado vai a pênaltis, e à prorrogação se `pro`)
    prorrogacao: !!(tie && tie.pro && !tie.dois), adversarioNoMundo: !!clubeDoMundo(c, adversario), etapa: ev.etapa || null, rodada: ev.rodada ?? null };
}
/**
 * Avança o calendário (simulando o que não é do usuário) até a próxima partida dele e a descreve. Idempotente: chamar de novo antes de
 * resolver devolve a mesma partida. Devolve null no fim do ano (veja emFimDeAno) ou fora da fase 'jogando'.
 */
export function proximoJogo(c) {
  if (c.fase !== 'jogando') return null;
  const t = c.temp;
  for (;;) {
    const ev = t.eventos[t.idx]; if (!ev) return null;
    janelaDoMeio(c, ev);
    if (c.pend && c.pend.idx === t.idx) { const j = jogoPendente(c); if (j) return descrever(c, ev, j); }
    const meu = jogosDoEvento(t, ev).find(j => j.hg === null && (j.h === c.usuario || j.a === c.usuario));
    if (!meu) { executarEvento(t, ev); concluirEvento(t, ev); t.idx++; continue; }      // nada do usuário: simula o evento inteiro
    // A posição do jogo do usuário na rodada varia (sorteio fixo por ano/evento): às vezes abre a rodada, às vezes fecha, e na maioria dos casos
    // alguns jogos já aconteceram e outros ainda faltam. Os que faltam são jogados depois da partida dele (fecharEvento).
    const outros = jogosDoEvento(t, ev).filter(j => j !== meu && j.hg === null), r = rng(semente(`ordem|${t.ano}|${t.idx}|${c.usuario}`));
    for (let i = outros.length - 1; i > 0; i--) { const k = Math.floor(r() * (i + 1)); [outros[i], outros[k]] = [outros[k], outros[i]]; }
    const antes = new Set(outros.slice(0, Math.floor(r() * (outros.length + 1))));
    if (antes.size) executarEvento(t, ev, j => !antes.has(j));
    c.pend = { idx: t.idx, prep: false };
    return descrever(c, ev, meu);
  }
}
/**
 * Passam os dias desde o último jogo do usuário (energia volta, lesões se aproximam da cura) e o estado dele fica em mundo.saude, pronto para
 * a ponte copiar para o campo. Idempotente. Devolve a descrição da partida.
 */
export function prepararUsuario(c) {
  const d = proximoJogo(c); if (!d) return null;
  prepararClube(c.mundo.saude, clubeUsuario(c), d.dia, c.temp.ano); c.pend.prep = true;
  return d;
}
/** Encerra o evento atual (a partida do usuário já tem placar): fecha a etapa se for a última data e avança o calendário. */
function fecharEvento(c, meu = null) {
  const t = c.temp, ev = t.eventos[c.pend.idx];
  if (meu) executarEvento(t, ev, j => j === meu);                                   // agora os outros jogos do dia (o do usuário já tem placar)
  concluirEvento(t, ev); t.idx++; c.pend = null;
  if (c.extra && c.extra.diaADia) { c.extra.hoje = diaDoEvento(ev); c.extra.hojeAno = t.ano; }      // o relógio para no dia do jogo
  return ev;
}
/** Joga a partida do usuário por SIMULAÇÃO (com rodízio, lesões, cartões e autores, como qualquer clube). Devolve { descricao, jogo, relatorio }. */
export function simularJogoUsuario(c) {
  const d = proximoJogo(c); if (!d) return null;
  const meu = d.jogo; executarEvento(c.temp, d.ev, j => j !== meu);                 // primeiro só o do usuário
  const relatorio = c.temp.relatorio; fecharEvento(c, meu);
  Dir.aposJogo(c, d, meu);                                                          // a diretoria avalia o resultado (pode demitir)
  return { descricao: d, jogo: meu, relatorio };
}
/**
 * Registra o resultado da partida do usuário jogada EM CAMPO.
 *   r = { hg, ag (gols do mandante e do visitante), g: [[min,'h'|'a',autor]], pen: { eu, ele } (pênaltis, se decidiu assim),
 *         energia: { id: 0..100 } (energia final do seu elenco), externo: true se lesões e cartões já foram registrados em mundo.saude pelo
 *         campeonato (Liga), ou cartoes: [{ id, am, verm }] para registrá-los aqui }
 * O adversário (se for um clube do mundo) passa os dias, escala e se desgasta como em qualquer jogo contra o usuário.
 */
export function resolverJogoUsuario(c, r) {
  const d = proximoJogo(c); if (!d) throw new Error('não há partida do usuário pendente');
  const { jogo, ev, dia } = d, t = c.temp, sa = c.mundo.saude;
  if (!c.pend.prep) prepararUsuario(c);
  jogo.hg = r.hg; jogo.ag = r.ag; jogo.g = (r.g || []).map(x => [...x]);
  if (r.energia) for (const [id, e] of Object.entries(r.energia)) sa.energia[id] = clamp(e, 0, 100);
  sa.ultimo[c.usuario] = dia;
  const co = clubeDoMundo(c, d.adversario);
  if (co) jogoContraUsuario(sa, co, dia, t.ano, d.peso); else if (t.cansaco[d.adversario]) entrarEmCampo(t.cansaco[d.adversario], dia);
  if (!r.externo) { const ids = new Set([...clubeUsuario(c).elenco, ...(co ? co.elenco : [])].map(p => p.id)); registrarCartoes(sa, r.cartoes || [], ids); }
  if (r.pen) { const tie = tieDo(c, ev, jogo); if (tie) tie.pen = tie.a === c.usuario ? [r.pen.eu, r.pen.ele] : [r.pen.ele, r.pen.eu]; }   // pênaltis decididos em campo
  fecharEvento(c, jogo);
  Dir.aposJogo(c, d, jogo);
  return { descricao: d, jogo };
}
/** Simula do jeito automático até o fim do ano (testes e "simular temporada"). Devolve quantas partidas do usuário foram jogadas. */
export function simularAno(c) {
  let n = 0; const aceitar = () => { if (c.extra.demissao) Dir.aceitarProposta(c, c.extra.demissao.propostas[0].clube); };   // (testes) demitido: aceita a 1ª proposta e segue
  while (proximoJogo(c)) { simularJogoUsuario(c); n++; aceitar(); }
  Dir.avaliarFimDeAno(c); aceitar();
  return n;
}

/* ----------------------------- Virada de ano ----------------------------- */
/**
 * Fim da temporada: premiação, acesso/descenso, contratos, evolução/aposentadoria, reposição e orçamento do ano seguinte. O mundo já está no
 * ano novo; os bots ainda NÃO fizeram transferências (fase 'entretempo': o usuário pode negociar primeiro).
 * `renovar` = Set de nomes de jogadores do usuário que renovam contrato ('todos' = todos os que vencem); `adiarAposentadoria` = Set de nomes.
 */
export function encerrarTemporada(c, { renovar = 'todos', adiarAposentadoria = new Set() } = {}) {
  if (c.fase !== 'jogando') throw new Error('a temporada já foi encerrada');
  if (!emFimDeAno(c)) throw new Error('ainda há jogos no calendário');
  if (desempregado(c)) throw new Error('escolha um novo clube antes de encerrar a temporada');
  Dir.avaliarFimDeAno(c);                                                              // (idempotente) a diretoria já avaliou o ano
  if (desempregado(c)) throw new Error('você foi demitido: escolha um novo clube antes de encerrar a temporada');
  const m = c.mundo, t = c.temp, eu = clubeUsuario(c), div = eu.divisao;
  const res = resultadoDaTemporada(t);
  const hist = { ano: t.ano, clube: c.usuario, divisao: div, posicao: res.classificacao[div].indexOf(c.usuario) + 1, campeoes: res.campeoes, copas: faseNasCopas(c), premio: null, movimento: null };
  const premio = MK.premiarTemporada(m, res); hist.premio = (premio.pagos[c.usuario] || { total: 0 }).total;
  const quali = qualificacao(res.classificacao.A, res.campeoes.copa);
  const ac = acessoEDescenso(m, res.classificacao);
  hist.movimento = [...ac.sobemParaA, ...ac.sobemParaB].includes(c.usuario) ? 'subiu' : [...ac.caemParaB, ...ac.caemParaC].includes(c.usuario) ? 'caiu' : null;
  MK.encerrarEmprestimos(m);
  const nomesRenovar = renovar === 'todos' ? new Set(eu.elenco.map(p => p.nome)) : renovar;
  const ctr = MK.virarContratos(m, nomesRenovar);
  const vir = virarTemporada(m, { renovar: adiarAposentadoria });
  MK.sanearEmprestimos(m); MK.completarContratos(m); MK.novoOrcamento(m);
  hist.base = safraUsuario(c);
  c.historico.push(hist); c.quali = quali; c.pend = null; c.fase = 'entretempo';
  c.relatorio = { ano: t.ano, classificacao: res.classificacao, campeoes: res.campeoes, premio, acessoEDescenso: ac, contratos: ctr, virada: vir };
  return c.relatorio;
}
/* ----------------------------- Base do usuário ----------------------------- */
/** Os jovens da base do clube do usuário (formato de base.js: uid, nome, idade, ovr, pot, anos...). */
export const baseDoUsuario = c => clubeUsuario(c).base || (clubeUsuario(c).base = []);
/**
 * Nova safra da base do usuário (chamada na virada): quem chegou ao limite de idade sem ser promovido vai para o mercado de livres, e entram
 * 5 a 8 garotos (até a capacidade). Devolve { liberados: [nome], chegaram }.
 */
function safraUsuario(c) {
  const m = c.mundo, cl = clubeUsuario(c), base = baseDoUsuario(c), liberados = [];
  for (const j of [...base]) if (j.idade >= CFG_BASE.LIMITE_IDADE) { base.splice(base.indexOf(j), 1); const p = paraElenco(j, m.ano); p.id = j.id || j.uid; p.daBase = false; m.livres.push(p); liberados.push(j.nome); }
  const r = rng(semente(`base|${m.ano - 1}|${cl.nome}`)), usados = new Set([...cl.elenco, ...base].map(p => p.nome));
  const vagas = Math.max(0, CFG_BASE.CAPACIDADE - base.length), quer = CFG_BASE.INGRESSO_MIN + Math.floor(r() * (CFG_BASE.INGRESSO_MAX - CFG_BASE.INGRESSO_MIN + 1)), n = Math.min(quer, vagas);
  for (let i = 0; i < n; i++) base.push(gerarJovem(r, usados, (nivel(cl) - 65) * 0.1, `b${m.ano}-${cl.nome}-${i}`));
  return { liberados, chegaram: n };
}
/** Sobe um garoto da base para o elenco principal (contrato novo, sem escalação). Devolve { ok, motivo?, jogador? }. */
export function subirDaBase(c, uid) {
  const m = c.mundo, cl = clubeUsuario(c), base = baseDoUsuario(c), i = base.findIndex(j => j.uid === uid);
  if (i < 0) return { ok: false, motivo: 'jogador não está na base' };
  if (cl.elenco.length >= V.TAM_MAX) return { ok: false, motivo: `elenco cheio (${V.TAM_MAX}): dispense alguém antes` };
  const j = base.splice(i, 1)[0], p = paraElenco(j, m.ano); p.id = j.id || j.uid; cl.elenco.push(p); MK.completarContratos(m);
  return { ok: true, jogador: p };
}
/** Dispensa um garoto da base (vai para o mercado de livres). */
export function dispensarDaBase(c, uid) {
  const m = c.mundo, base = baseDoUsuario(c), i = base.findIndex(j => j.uid === uid); if (i < 0) return { ok: false, motivo: 'jogador não está na base' };
  const j = base.splice(i, 1)[0], p = paraElenco(j, m.ano); p.id = j.id || j.uid; p.daBase = false; m.livres.push(p); return { ok: true };
}

/* ----------------------------- Janelas de transferência do usuário ----------------------------- */
/** Semana do calendário (da próxima partida; entre temporadas = 0). */
export const semanaAtual = c => {
  if (c.fase === 'entretempo') return 0;
  const h = hojeDe(c); if (h !== null) return Math.floor(h / 7) + 1;                  // modo dia a dia: a janela vale para o dia de HOJE
  return c.temp.eventos[c.temp.idx] ? c.temp.eventos[c.temp.idx].sem : 99;
};

/* ----------------------------- Relógio: o calendário corre dia a dia ----------------------------- */
/**
 * Modo dia a dia (`c.extra.diaADia`, ligado pela tela): o dia de HOJE (0 = 1º de janeiro) fica em `c.extra.hoje`. Depois de cada partida do usuário
 * hoje = dia do jogo; avancarDia() anda um dia por vez até o próximo jogo e PARA antes se chegar uma proposta por um jogador do usuário.
 * Devolve o dia (número) ou null quando o modo está desligado (testes e simulações usam a carreira como antes, de jogo em jogo).
 */
export function hojeDe(c) {
  const x = c.extra; if (!x || !x.diaADia || c.fase !== 'jogando' || !c.temp) return null;
  if (typeof x.hoje === 'number' && x.hojeAno === c.temp.ano) return x.hoje;
  const ult = c.mundo.saude && c.mundo.saude.ultimo ? c.mundo.saude.ultimo[c.usuario] : undefined;
  return typeof ult === 'number' ? ult : 0;                                           // ano novo: 1º de janeiro; save antigo: dia do último jogo
}
const chaveProposta = o => `${o.tipo}|${o.clube}|${o.jogador}`;
/**
 * Um dia de janela aberta: pode chegar UMA proposta (o sorteio é fixo para o dia). Quem está à venda/empréstimo atrai mais; uma proposta que já
 * chegou nesta janela (aceita, recusada ou ainda na caixa) não volta. Devolve a oferta nova ou null.
 */
/** Propostas que ainda não chegaram nesta janela (as já vistas, aceitas ou recusadas, não voltam). A caixa do usuário fica como estava. */
function propostasNovas(c) {
  const m = c.mundo, x = c.extra, k = `${m.ano}|${m.mercado.contador}`;
  if (!x.propVistas || x.propVistas.k !== k) { x.propVistas = { k, l: [] }; m.caixaEntrada = []; }          // janela nova: as propostas da janela anterior vencem
  const vistas = x.propVistas, caixa = m.caixaEntrada || (m.caixaEntrada = []), pool = MK.gerarOfertasUsuario(m).filter(o => !vistas.l.includes(chaveProposta(o)));
  m.caixaEntrada = caixa;                                                             // gerarOfertasUsuario troca a caixa: devolve a que o usuário já tinha
  return { pool, vistas, caixa };
}
const entrar = (caixa, vistas, o) => { vistas.l.push(chaveProposta(o)); o.id = caixa.reduce((mx, q) => Math.max(mx, q.id), 0) + 1; caixa.push(o); return o; };
function sortearProposta(c, dia) {
  const eu = clubeUsuario(c), { pool, vistas, caixa } = propostasNovas(c); if (!pool.length) return null;
  const vitrine = pool.some(o => { const p = eu.elenco.find(q => q.nome === o.jogador); return p && (p.aVenda || p.aEmprestimo); });
  const r = rng(semente(`prop|${c.temp.ano}|${dia}|${c.usuario}`));
  if (r() > (vitrine ? 0.35 : 0.12)) return null;
  return entrar(caixa, vistas, pool[Math.floor(r() * pool.length)]);
}
/** Entre temporadas não passam dias: as propostas da janela chegam todas de uma vez (só as que ainda não vieram). Devolve quantas entraram. */
export function propostasDoEntretempo(c) {
  const { pool, vistas, caixa } = propostasNovas(c); for (const o of pool) entrar(caixa, vistas, o); return pool.length;
}
/**
 * Passa UM dia até o próximo jogo do usuário. Devolve { dia, parou: null|'proposta'|'jogo', oferta?, falta } ou null (fim do ano / modo desligado).
 * 'jogo' = chegou o dia da partida; 'proposta' = chegou uma proposta (o calendário PARA ali, mesmo faltando dias).
 */
export function avancarDia(c) {
  const h = hojeDe(c); if (h === null || desempregado(c)) return null;
  const d = proximoJogo(c); if (!d) return null;
  if (h >= d.dia) return { dia: h, parou: 'jogo', falta: 0 };
  const x = c.extra, dia = h + 1; x.hoje = dia; x.hojeAno = c.temp.ano;
  let oferta = null;
  if (janelaDoUsuario(c).aberta) oferta = sortearProposta(c, dia); else c.mundo.caixaEntrada = [];   // janela fechada: as propostas pendentes vencem
  const falta = d.dia - dia;
  return { dia, parou: oferta ? 'proposta' : falta <= 0 ? 'jogo' : null, oferta, falta };
}
/**
 * O usuário só negocia nas janelas: entre as temporadas, nas primeiras semanas do ano (até a 6) e no meio do ano (semanas 20 a 28).
 * Devolve { aberta, motivo, ate }: `ate` = semana em que fecha; quando fechada, `abre` = semana em que abre de novo.
 */
export function janelaDoUsuario(c) {
  const sem = semanaAtual(c);
  if (c.fase === 'entretempo') return { aberta: true, rotulo: 'Janela de fim de temporada', ate: null };
  if (sem <= 6) return { aberta: true, rotulo: 'Janela do início do ano', ate: 6 };
  if (sem >= 20 && sem <= 28) return { aberta: true, rotulo: 'Janela do meio do ano', ate: 28 };
  return { aberta: false, rotulo: 'Janela fechada', abre: sem < 20 ? 20 : null };
}

/** Começa a nova temporada: janela principal dos bots e sorteio de ligas e copas. (mundo.saude é zerada: todos curados e descansados.) */
export function iniciarTemporada(c) {
  if (c.fase !== 'entretempo') throw new Error('encerrarTemporada ainda não foi chamada');
  c.relatorioJanela = MK.janelaBots(c.mundo, { nome: 'principal' });
  c.temp = novaTemporada(c.mundo, c.quali); c.fase = 'jogando'; c.pend = null;
  return c.temp;
}

/* ----------------------------- Salvar e carregar ----------------------------- */
/** Objeto JSON-seguro da carreira inteira (o Armazem o comprime). */
export function exportar(c) {
  const temp = JSON.parse(JSON.stringify(c.temp)); delete temp.relatorio;
  return { v: VERSAO_CARREIRA, usuario: c.usuario, fase: c.fase, pend: c.pend, historico: c.historico, quali: c.quali, extra: c.extra || {}, relatorio: c.relatorio ? JSON.parse(JSON.stringify(c.relatorio)) : null,
           mundo: serializar(c.mundo), temp };
}
/** Reconstrói a carreira de um objeto salvo (ligar temporada ao mundo, de novo). Quem tem tela precisa religar Liga.S com mundo.saude. */
export function importar(o) {
  if (!o || !o.mundo || !o.temp) throw new Error('save de carreira inválido');
  if (o.v > VERSAO_CARREIRA) throw new Error(`save de uma versão mais nova (${o.v})`);
  const mundo = desserializar(o.mundo); mundo.usuario = o.usuario;
  const temp = ligarTemporada(o.temp, mundo);
  return { v: VERSAO_CARREIRA, mundo, temp, usuario: o.usuario, fase: o.fase, pend: o.pend || null, historico: o.historico || [], quali: o.quali || null, relatorio: o.relatorio || null, extra: o.extra || {} };
}
