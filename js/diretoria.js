/**
 * diretoria.js — A DIRETORIA AVALIA O TÉCNICO (lógica pura, sem DOM; roda em Node e no navegador).
 *
 * O que existe:
 *   META        cada clube tem uma meta de temporada pela força do elenco dentro da divisão (ex.: 2º mais forte da Série A = disputar o título;
 *               15º = fugir do rebaixamento). A posição-alvo e uma tolerância definem se o ano é bom ou ruim.
 *   CONFIANÇA   0 a 100. Começa em 60 num clube novo e se move a cada jogo (resultado contra o esperado pela força dos dois elencos), a cada rodada
 *               (posição na tabela contra a meta) e em marcos (eliminação em copa, título, fim da temporada).
 *   DEMISSÃO    confiança <= LIMITE_DEMISSAO depois de pelo menos JOGOS_PROTEGIDOS de liga no clube, ou, no fim do ano, ano muito ruim
 *               (confiança baixa ou rebaixamento sem crédito). Os avisos vêm antes: abaixo de 35 a diretoria está insatisfeita, abaixo de 25 é ultimato.
 *   PROPOSTAS   demitido, o técnico recebe propostas de clubes que "demitiram o treinador por resultado abaixo do previsto" (posição bem pior
 *               que a meta deles). O alcance depende da REPUTAÇÃO (anos cumprindo a meta, títulos, demissões): reputação baixa só chega a clubes
 *               pequenos. Sempre há pelo menos 3 propostas; nunca se fica sem clube.
 * Não há mercado de técnicos: só o técnico do usuário é avaliado e demitido.
 *
 * Estado (salvo em c.extra, JSON-seguro):
 *   c.extra.dir = { conf, rep, jogos (de liga no clube atual), desde: {ano, clube}, marcos: {chave: true}, log: [{ano, texto, delta}] }
 *   c.extra.demissao = { tipo: 'meio'|'fim', ano, clube, motivo, propostas: [...] } enquanto o usuário não escolher o novo clube
 *   c.extra.veredito = { ano, delta, texto, demitido } (avaliação do fim do ano; uma vez por ano)
 *   c.extra.carreiraClubes = [{ clube, de, ate, saida: 'demitido'|'atual' }]
 */
import { nivel } from './virada.js';
import { tabelaDaLiga } from './competicoes.js';
import { gerarJovem } from './base.js';
import { rng, semente } from './potencial.js';

export const DIR = {
  CONF_INICIAL: 60, LIMITE_DEMISSAO: 15, AVISO: 35, ULTIMATO: 25,
  JOGOS_PROTEGIDOS: 8,             // jogos de liga no clube antes de poder ser demitido no meio do ano
  K_LIGA: 6, K_COPA: 4,            // peso do resultado de um jogo (pontos de confiança por 1,0 de diferença para o esperado)
  ESCALA_FORCA: 6,                 // diferença de overall que muda bastante a chance esperada (logística)
  JOGOS_TABELA: 5,                 // a posição na tabela só pesa depois de N jogos
  TOLERANCIA: 3,                   // posições aceitas abaixo do alvo
  MAX_PROPOSTAS: 5, MIN_PROPOSTAS: 3,
  GAP_DEMITIU: 3,                  // posições abaixo da meta para um clube "ter demitido o treinador"
};
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const clube = (c, nome) => c.mundo.clubes.find(x => x.nome === nome) || null;

/* ----------------------------- Meta do clube ----------------------------- */
/** Posição do clube por força (média dos 11 melhores) dentro da divisão (1 = mais forte) e no país (entre os 60). */
export function rankDe(c, nome) {
  const cl = clube(c, nome); if (!cl) return { div: 10, global: 30 };
  const ord = ls => ls.slice().sort((a, b) => nivel(b) - nivel(a)).map(x => x.nome);
  return { div: ord(c.mundo.clubes.filter(x => x.divisao === cl.divisao)).indexOf(nome) + 1, global: ord(c.mundo.clubes).indexOf(nome) + 1 };
}
/** Meta de temporada: { alvo (posição), tol, texto, divisao, rank }. */
export function metaDoClube(c, nome) {
  const cl = clube(c, nome), div = cl ? cl.divisao : 'A', r = rankDe(c, nome).div;
  let alvo = r, tol = DIR.TOLERANCIA, texto;
  if (div === 'A') { texto = r <= 3 ? 'Disputar o título' : r <= 6 ? 'Classificar para a Libertadores' : r <= 10 ? 'Classificar para a Sul-Americana' : r <= 16 ? 'Terminar no meio da tabela' : 'Fugir do rebaixamento'; if (r > 16) { alvo = 16; tol = 0; } }
  else if (div === 'B') { texto = r <= 6 ? 'Brigar pelo acesso à Série A' : r <= 14 ? 'Terminar no meio da tabela' : 'Fugir do rebaixamento'; if (r <= 6) alvo = Math.min(r, 4); if (r > 14) { alvo = 16; tol = 0; } }
  else { texto = r <= 6 ? 'Brigar pelo acesso à Série B' : 'Terminar no meio da tabela'; if (r <= 6) alvo = Math.min(r, 4); else alvo = Math.min(r, 14); }
  if (div !== 'C' && alvo + tol > 16) tol = Math.max(0, 16 - alvo);                  // a zona de rebaixamento nunca é "aceitável"
  return { alvo, tol, texto, divisao: div, rank: r };
}

/* ----------------------------- Estado ----------------------------- */
export const humor = conf => conf >= 80 ? 'Muito satisfeita' : conf >= 60 ? 'Satisfeita' : conf >= DIR.AVISO ? 'Preocupada' : conf >= DIR.ULTIMATO ? 'Insatisfeita' : 'Ultimato';
const dir = c => (c.extra || (c.extra = {})).dir || null;
/** Reputação inicial: clube forte dá nome ao técnico (1º do país ≈ 78; último ≈ 25). */
const repInicial = (c, nome) => Math.round(25 + (60 - rankDe(c, nome).global) * 0.9);
/** Começa (ou recomeça num clube novo) o ciclo da diretoria. `manterRep` = reputação do técnico que veio de outro clube. */
export function iniciarDiretoria(c, manterRep = null) {
  const x = c.extra || (c.extra = {});
  x.dir = { conf: DIR.CONF_INICIAL, rep: manterRep != null ? manterRep : repInicial(c, c.usuario), jogos: 0, desde: { ano: c.temp ? c.temp.ano : c.mundo.ano, clube: c.usuario }, marcos: {}, log: [] };
  const lista = x.carreiraClubes || (x.carreiraClubes = []);
  lista.push({ clube: c.usuario, de: x.dir.desde.ano, ate: null, saida: 'atual' });
  return x.dir;
}
/** Garante o estado (saves anteriores à diretoria). */
export function garantir(c) { return dir(c) || iniciarDiretoria(c); }
const mexer = (c, delta, texto) => {
  const d = garantir(c), antes = d.conf; d.conf = clamp(Math.round((d.conf + delta) * 10) / 10, 0, 100);
  if (texto) { d.log.push({ ano: c.temp.ano, texto, delta: Math.round((d.conf - antes) * 10) / 10 }); if (d.log.length > 12) d.log.shift(); }
};
/** Resumo para a tela. */
export function estado(c) {
  const d = garantir(c), cl = clube(c, c.usuario), meta = metaDoClube(c, c.usuario);
  const tab = c.temp ? tabelaDaLiga(c.temp.ligas[cl.divisao]) : [], pos = tab.findIndex(l => l.nome === c.usuario) + 1, lin = tab.find(l => l.nome === c.usuario);
  const aviso = d.conf <= DIR.ULTIMATO ? 'ultimato' : d.conf <= DIR.AVISO ? 'pressao' : null;
  return { conf: d.conf, humor: humor(d.conf), meta, pos, jogosTabela: lin ? lin.J : 0, rep: d.rep, aviso, protegido: d.jogos < DIR.JOGOS_PROTEGIDOS, jogosNoClube: d.jogos, ultimos: d.log.slice(-4).reverse(), demissao: (c.extra || {}).demissao || null };
}

/* ----------------------------- Durante a temporada ----------------------------- */
/** Pontos esperados (1 vitória, 0,5 empate): a chance logística comprimida para o centro, porque empates tiram pontos dos favoritos. */
const pEsperada = (meu, adv) => 0.5 + (1 / (1 + Math.pow(10, -(meu - adv) / DIR.ESCALA_FORCA)) - 0.5) * 0.55;
const fatorClube = r => (r <= 12 ? 1.5 : r <= 30 ? 1 : 0.6);
/**
 * Depois de cada partida do usuário (já com o placar): ajusta a confiança e, se for o caso, demite.
 * `d` = descrição da partida (carreira.proximoJogo), `jogo` = o jogo do calendário (hg/ag preenchidos).
 */
export function aposJogo(c, d, jogo) {
  if (!jogo || jogo.hg === null || (c.extra && c.extra.demissao)) return;
  const dr = garantir(c), eu = clube(c, c.usuario), adv = clube(c, d.adversario), casa = jogo.h === c.usuario;
  const gp = casa ? jogo.hg : jogo.ag, gc = casa ? jogo.ag : jogo.hg;
  const meu = nivel(eu), contra = adv ? nivel(adv) : 68;
  let pontos = gp > gc ? 1 : gp < gc ? 0 : 0.5;
  if (pontos === 0.5 && d.mata && jogo.pen) pontos = 0.5;
  const exp = pEsperada(meu + (casa ? 1.5 : 0), contra), k = d.liga ? DIR.K_LIGA : DIR.K_COPA;
  let delta = (pontos - exp) * k;
  if (d.liga) dr.jogos++;
  const t = c.temp, tx = [];
  if (pontos === 0 && exp > 0.7) tx.push(`derrota para ${d.adversario}`);
  // eliminação em mata-mata (uma vez por fase)
  if (!d.liga && d.mata) {
    const comp = t[d.comp], etapa = comp && comp.etapas.find(e => e.id === d.etapa), tie = etapa && etapa.tipo === 'mata' ? etapa.ties.find(x => x.a === c.usuario || x.b === c.usuario) : null;
    const chave = `elim|${t.ano}|${d.comp}|${d.etapa}`;
    if (tie && tie.vencedor && tie.vencedor !== c.usuario && !dr.marcos[chave]) {
      dr.marcos[chave] = true; const base = d.comp === 'copa' ? 4 : d.comp === 'lib' ? 5 : 2;
      delta -= base * fatorClube(rankDe(c, c.usuario).global); tx.push(`eliminação na ${d.nomeComp || d.comp}`);
    }
    if (tie && tie.vencedor === c.usuario && etapa.id === 'final' && !dr.marcos[`tit|${t.ano}|${d.comp}`]) { dr.marcos[`tit|${t.ano}|${d.comp}`] = true; delta += d.comp === 'copa' ? 14 : 18; tx.push(`título da ${d.nomeComp || d.comp}`); }
  }
  // posição na tabela contra a meta (a cada jogo de liga, depois de alguns jogos)
  if (d.liga) {
    const tab = tabelaDaLiga(t.ligas[eu.divisao]), i = tab.findIndex(l => l.nome === c.usuario), lin = tab[i], meta = metaDoClube(c, c.usuario);
    if (lin && lin.J >= DIR.JOGOS_TABELA) { const folga = meta.alvo + meta.tol - (i + 1); delta += clamp(folga * 0.25, -1.6, 0.4); if (folga < -2) tx.push(`${i + 1}º lugar, longe da meta`); }
  }
  mexer(c, delta, tx.length ? tx.join('; ') : null);
  verificarDemissao(c, 'meio');
}
/** Confiança baixa demais (e já passou o prazo de proteção): demissão no meio do ano. */
function verificarDemissao(c, tipo) {
  const dr = garantir(c); if (c.extra.demissao || c.extra.semDemissao) return;      // semDemissao: opção "diretoria paciente" (e testes)
  if (tipo === 'meio' && (dr.conf > DIR.LIMITE_DEMISSAO || dr.jogos < DIR.JOGOS_PROTEGIDOS)) return;
  const cl = clube(c, c.usuario), tab = tabelaDaLiga(c.temp.ligas[cl.divisao]), pos = tab.findIndex(l => l.nome === c.usuario) + 1, lin = tab.find(l => l.nome === c.usuario), meta = metaDoClube(c, c.usuario);
  const motivo = `Resultados abaixo do esperado: ${pos}º lugar na Série ${cl.divisao} com ${lin ? lin.P : 0} pontos em ${lin ? lin.J : 0} ${lin && lin.J === 1 ? 'jogo' : 'jogos'} (meta: ${meta.texto.toLowerCase()}). A diretoria perdeu a confiança no seu trabalho.`;
  demitir(c, tipo, motivo);
}
/** Registra a demissão e gera as propostas dos clubes que dispensaram o treinador. */
function demitir(c, tipo, motivo) {
  const dr = garantir(c), x = c.extra, lista = x.carreiraClubes || [];
  const atual = lista[lista.length - 1]; if (atual && atual.ate === null) { atual.ate = c.temp.ano; atual.saida = 'demitido'; }
  dr.rep = clamp(dr.rep - 10, 0, 100);
  x.demissao = { tipo, ano: c.temp.ano, clube: c.usuario, motivo, propostas: gerarPropostas(c) };
  dr.log.push({ ano: c.temp.ano, texto: 'Demitido pela diretoria', delta: 0 });
}

/* ----------------------------- Fim da temporada ----------------------------- */
/**
 * Avaliação final do ano (uma vez por ano, antes de encerrarTemporada): bom ano sobe a confiança e a reputação, ano ruim derruba. Pode demitir.
 * Devolve o veredito { ano, delta, texto, demitido, pos, meta }.
 */
export function avaliarFimDeAno(c) {
  const x = c.extra || (c.extra = {}), ano = c.temp.ano; if (x.veredito && x.veredito.ano === ano) return x.veredito;
  const dr = garantir(c), cl = clube(c, c.usuario), div = cl.divisao, tab = tabelaDaLiga(c.temp.ligas[div]), pos = tab.findIndex(l => l.nome === c.usuario) + 1, n = tab.length, meta = metaDoClube(c, c.usuario);
  const rebaixado = (div === 'A' || div === 'B') && pos > n - 4, acesso = (div === 'B' || div === 'C') && pos <= 4, campeao = pos === 1;
  let delta, texto, drep;
  if (campeao) { delta = 22; drep = 14; texto = `Campeão da Série ${div}: a diretoria está em festa.`; }
  else if (pos <= meta.alvo) { delta = 12 + Math.min(8, (meta.alvo - pos) * 2); drep = 6 + Math.min(6, meta.alvo - pos); texto = `Meta cumprida (${meta.texto.toLowerCase()}): ${pos}º lugar.`; }
  else if (pos <= meta.alvo + meta.tol) { delta = 2; drep = 1; texto = `${pos}º lugar: um pouco abaixo da meta (${meta.texto.toLowerCase()}), mas dentro do aceitável.`; }
  else { delta = -(8 + (pos - meta.alvo - meta.tol) * 2.5); drep = -4; texto = `${pos}º lugar: muito abaixo da meta (${meta.texto.toLowerCase()}).`; }
  if (acesso && !campeao) { delta += 8; drep += 4; texto += ' O acesso foi conquistado.'; }
  if (rebaixado) { delta -= 15; drep -= 8; texto += ' O rebaixamento pesou muito.'; }
  mexer(c, delta, texto); dr.rep = clamp(dr.rep + drep, 0, 100);
  const demitido = !x.semDemissao && (dr.conf <= 30 || (rebaixado && dr.conf < 55));
  const v = x.veredito = { ano, delta, texto, demitido, pos, meta: meta.texto, conf: dr.conf };
  if (demitido) demitir(c, 'fim', `${texto} Com a confiança em ${Math.round(dr.conf)}, a diretoria decidiu não continuar com você.`);
  return v;
}

/* ----------------------------- Propostas ----------------------------- */
/** Pior posição por força que a reputação alcança (1 = só o mais forte). Reputação 78 → ~3; 52 → ~22; 25 → ~42. */
export const alcance = rep => Math.round(clamp(61 - rep * 0.75, 1, 60));
/** Clubes que "demitiram o treinador": posição atual bem pior que a meta, em ordem de aperto. Funciona no meio e no fim do ano. */
function pressaoDosClubes(c) {
  const out = [];
  for (const div of ['A', 'B', 'C']) {
    const tab = tabelaDaLiga(c.temp.ligas[div]);
    tab.forEach((l, i) => {
      if (l.nome === c.usuario || (c.extra.demissao && c.extra.demissao.clube === l.nome)) return;
      const cl = clube(c, l.nome); if (!cl || cl.divisao !== div) return;
      const meta = metaDoClube(c, l.nome), gap = l.J >= DIR.JOGOS_TABELA ? (i + 1) - meta.alvo : 0;
      out.push({ nome: l.nome, div, pos: i + 1, J: l.J, P: l.P, gap, meta });
    });
  }
  return out;
}
/** Propostas de emprego (3 a 5): clubes pressionados dentro do alcance da reputação; completa com os mais fracos para nunca faltar. */
export function gerarPropostas(c) {
  const dr = garantir(c), lim = alcance(dr.rep), todos = pressaoDosClubes(c).map(p => ({ ...p, rank: rankDe(c, p.nome).global }));
  const ok = todos.filter(p => p.rank >= lim), demitiram = ok.filter(p => p.gap >= DIR.GAP_DEMITIU).sort((a, b) => b.gap - a.gap);
  let escolha = demitiram.slice(0, DIR.MAX_PROPOSTAS);
  if (escolha.length < DIR.MIN_PROPOSTAS) {
    const resto = ok.filter(p => !escolha.includes(p)).sort((a, b) => b.gap - a.gap || a.rank - b.rank);
    escolha = escolha.concat(resto.slice(0, DIR.MIN_PROPOSTAS - escolha.length));
  }
  if (escolha.length < DIR.MIN_PROPOSTAS) {                                          // reputação muito baixa: os clubes mais fracos sempre aceitam
    const fracos = todos.filter(p => !escolha.includes(p)).sort((a, b) => b.rank - a.rank);
    escolha = escolha.concat(fracos.slice(0, DIR.MIN_PROPOSTAS - escolha.length));
  }
  return escolha.map(p => ({ clube: p.nome, divisao: p.div, pos: p.pos, jogos: p.J, pontos: p.P, gap: p.gap, rank: p.rank, meta: p.meta.texto,
    motivo: p.gap >= DIR.GAP_DEMITIU ? `Demitiu o treinador: ${p.pos}º lugar na Série ${p.div}, bem abaixo da meta` : 'Quer reformular a comissão técnica e procura um novo comando' }))
    .sort((a, b) => a.rank - b.rank);
}

/**
 * O usuário aceita uma proposta: passa a comandar aquele clube (a temporada segue do ponto em que está). A base do clube é criada se não existir.
 * Devolve { ok, clube } ou { ok:false, motivo }.
 */
export function aceitarProposta(c, nomeClube) {
  const x = c.extra || {}, dm = x.demissao; if (!dm) return { ok: false, motivo: 'Você não está desempregado.' };
  if (!dm.propostas.some(p => p.clube === nomeClube)) return { ok: false, motivo: 'Proposta inexistente.' };
  const novo = clube(c, nomeClube); if (!novo) return { ok: false, motivo: 'Clube não encontrado.' };
  const rep = garantir(c).rep;
  c.usuario = nomeClube; c.mundo.usuario = nomeClube; c.pend = null; c.mundo.caixaEntrada = [];
  if (x.tat) x.tat = null;                                                           // a tática do clube anterior não vale aqui
  if (!(novo.base || []).length) {
    novo.base = []; const r = rng(semente('base0|' + nomeClube)), usados = new Set(novo.elenco.map(p => p.nome));
    for (let i = 0; i < 9; i++) { const j = gerarJovem(r, usados, (nivel(novo) - 65) * 0.2, `i${nomeClube}-${i}`); j.idade += Math.floor(r() * 2); j.anos = j.idade - 15; novo.base.push(j); }
  }
  x.demissao = null; x.veredito = x.veredito && x.veredito.ano === (c.temp ? c.temp.ano : 0) ? { ...x.veredito, demitido: false, trocou: true } : x.veredito;
  iniciarDiretoria(c, rep);
  return { ok: true, clube: nomeClube };
}
