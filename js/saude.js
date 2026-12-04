/**
 * saude.js — ENERGIA, LESÕES, CARTÕES E RODÍZIO DOS CLUBES SIMULADOS (lógica pura, sem DOM).
 *
 * Todo clube que o usuário NÃO está jogando em campo (os 59 outros, nas Séries A, B e C) é tratado jogador a jogador, com as mesmas regras do seu time:
 *   - ENERGIA  : cada jogador gasta (fisico.js) ao jogar e recupera pelos DIAS até o jogo seguinte do clube (descanso.js);
 *   - RODÍZIO  : o técnico (bot) escolhe os 11 pelo overall menos o cansaço: um reserva descansado passa à frente de um titular exausto,
 *                a menos que o jogo seja decisivo (final etc.). O banco forte rende mais que o banco fraco, naturalmente;
 *   - FORÇA    : o ataque e a defesa do jogo saem dos 11 escolhidos, com a perda de cada um por cansaço (e por jogar fora de posição);
 *   - LESÕES   : sorteadas no jogo com o risco de lesao.js (cansaço, idade, retorno...), em DIAS, e o lesionado fica de fora;
 *   - CARTÕES  : sorteados como em cartoes.js; 3 amarelos ou 1 vermelho = 1 jogo de suspensão.
 *
 * O estado é um objeto simples e vive no mundo (mundo.saude), indexado pelo ID do jogador, no MESMO formato do campeonato do usuário (Liga.S):
 *   { les: { id: {fora, tipo, grau, ret, n} }, disc: { id: {am, susp} }, energia: { id: 0..100 }, ultimo: { clube: dia do último jogo }, lesDias: true }
 */
import { Lesao } from './lesao.js';
import { sortearCartoes } from './cartoes.js';
import { forcaDeElenco } from './competicoes.js';
import { fatorDias } from './descanso.js';
import { gastoJogo, recuperacaoSemana } from './fisico.js';

export const SAUDE = {
  FORMACAO: ['GOL', 'ZAG', 'ZAG', 'LD', 'LE', 'MEI', 'MEI', 'MEI', 'ATA', 'ATA', 'ATA'],       // 4-3-3 (posicaoDetalhada de cada vaga)
  SLOT: { GOL: 'GK', ZAG: 'CB', LD: 'RB', LE: 'LB', MEI: 'CM', ATA: 'ST' },                   // vaga usada pelos sorteios de cartão/lesão
  IMPROVISO: 6,                       // pontos de overall perdidos ao jogar fora da posição
  LIMIAR_FORCA: 65, PEN_POR_PONTO: 0.15,   // perda de força em campo: pontos de overall por ponto de energia média do jogo abaixo do limiar
  GOLS_PESO: { ST: 1.6, CM: 0.55, RB: 0.12, LB: 0.12, CB: 0.14, GK: 0 },                      // quem faz os gols
};
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/** Estado novo (mundo.saude). */
export const novaSaude = () => ({ les: {}, disc: {}, energia: {}, ultimo: {}, prep: {}, lesDias: true });
export const energiaDe = (sa, p) => (sa.energia[p.id] ?? 100);
/** Disponível = sem lesão e sem suspensão. */
export function disponivel(sa, p) { const l = sa.les[p.id], d = sa.disc[p.id]; return !(l && l.fora > 0) && !(d && d.susp > 0); }

/**
 * O clube vai jogar no dia `dia`: passam os dias desde o último jogo dele (energia volta, lesões se aproximam da cura).
 * Chamar UMA vez por jogo do clube, antes de escalar.
 */
export function prepararClube(sa, clube, dia, ano) {
  const feito = sa.prep || (sa.prep = {});
  if (feito[clube.nome] === dia) return;                                     // já preparado para este dia (ex.: o usuário olhou o elenco antes de simular): não recupera duas vezes
  feito[clube.nome] = dia;
  const ult = sa.ultimo[clube.nome];
  if (ult === undefined) return;
  const dias = Math.max(0, dia - ult), f = fatorDias(dias), ids = new Set(clube.elenco.map(p => p.id));
  for (const p of clube.elenco) { const e = sa.energia[p.id]; if (e !== undefined && e < 100) sa.energia[p.id] = Math.min(100, e + recuperacaoSemana(p, ano, clube.divisao) * f); }
  Lesao.passarDias(sa, dias, ids);
}

/**
 * O técnico escolhe os 11. `peso` (0..1) = importância do jogo: 1 (final) ignora o cansaço na escolha; 0 poupa quem está cansado.
 * Devolve 11 objetos { ...jogador, slotPos, entrada (energia ao entrar), gasto, ovrEf (overall efetivo durante o jogo), improvisado }.
 */
export function escalar(sa, clube, { peso = 0.3, ano } = {}) {
  const livres = clube.elenco.filter(p => disponivel(sa, p)), usados = new Set(), xi = [];
  const rod = 1 - clamp(peso, 0, 1);                                         // jogo decisivo (1): ignora o cansaço; jogo comum: o técnico pesa o cansaço por inteiro
  const perdaFadiga = p => Math.max(0, SAUDE.LIMIAR_FORCA - (energiaDe(sa, p) - gastoJogo(p, ano, 1, clube.divisao) / 2)) * SAUDE.PEN_POR_PONTO;   // o que o cansaço tiraria dele em campo
  const valor = (p, imp) => p.ovr - (imp ? SAUDE.IMPROVISO : 0) - perdaFadiga(p) * rod;
  for (const det of SAUDE.FORMACAO) {
    const grupo = { GOL: 'GOL', ZAG: 'DEF', LD: 'DEF', LE: 'DEF', MEI: 'MEI', ATA: 'ATA' }[det];
    let melhor = null, mv = -Infinity, imp = false;
    for (const p of livres) if (!usados.has(p.id) && p.posicaoDetalhada === det) { const v = valor(p, false); if (v > mv) { mv = v; melhor = p; imp = false; } }
    if (!melhor) for (const p of livres) if (!usados.has(p.id) && p.posicao === grupo) { const v = valor(p, true); if (v > mv) { mv = v; melhor = p; imp = true; } }
    if (!melhor) for (const p of livres) if (!usados.has(p.id) && p.posicao !== 'GOL') { const v = valor(p, true); if (v > mv) { mv = v; melhor = p; imp = true; } }
    if (!melhor) for (const p of clube.elenco) if (!usados.has(p.id)) { melhor = p; imp = true; break; }          // elenco quebrado: joga até lesionado
    usados.add(melhor.id);
    const entrada = energiaDe(sa, melhor), gasto = gastoJogo(melhor, ano, 1, clube.divisao), media = entrada - gasto / 2;
    const pen = Math.max(0, SAUDE.LIMIAR_FORCA - media) * SAUDE.PEN_POR_PONTO;
    xi.push({ ...melhor, slotPos: SAUDE.SLOT[det], entrada, gasto, improvisado: imp, ovrEf: melhor.ovr - (imp ? SAUDE.IMPROVISO : 0) - pen });
  }
  return xi;
}
/** Força ({ atk, def, ovr }) dos 11 escolhidos, com o overall efetivo de cada um. */
export const forcaDoXI = xi => forcaDeElenco(xi.map(p => ({ ...p, ovr: p.ovrEf, lesionado: 0 })));

/** Regra de cartões do campeonato: cada jogo cumpre uma suspensão; vermelho = 1 jogo; 3 amarelos = 1 jogo e zera. */
export function registrarCartoes(sa, lista, ids = null) {
  for (const [id, r] of Object.entries(sa.disc)) if (r.susp > 0 && (!ids || ids.has(id))) r.susp--;
  for (const c of lista) {
    const k = c.id || c.nome, r = sa.disc[k] || (sa.disc[k] = { am: 0, susp: 0 });
    if (c.verm) r.susp = 1; else if (c.am) { r.am++; if (r.am >= 3) { r.am = 0; r.susp = 1; } }
  }
}

/**
 * Depois do jogo: desgasta quem jogou, sorteia lesões e cartões, registra o dia. `gols` = gols do clube (para sortear os autores).
 * Devolve { lesoes: [{ id, nome, dias, grau, tipo }], cartoes: [...], autores: [nome...] }.
 */
export function finalizarJogo(sa, clube, xi, gols, r, dia, ano, ritmo = 1) {
  for (const p of xi) sa.energia[p.id] = Math.max(0, p.entrada - p.gasto);
  const lesoes = Lesao.rolarPartida(sa, { idx: clube.nome, tit: xi }, p => p.entrada - p.gasto / 2, r, { ano, ritmos: { [clube.nome]: ritmo } })
    .map(o => ({ id: o.p.id, nome: o.p.nome, dias: o.g.dias, grau: o.g.grau, tipo: o.g.tipo }));
  const cartoes = sortearCartoes(xi, r);
  registrarCartoes(sa, cartoes, new Set(clube.elenco.map(p => p.id)));
  const autores = [], pesos = xi.map(p => (SAUDE.GOLS_PESO[p.slotPos] ?? 0.2) * Math.pow(p.ovrEf / 75, 4)), tot = pesos.reduce((s, v) => s + v, 0);
  for (let g = 0; g < gols; g++) { let x = r() * tot, i = 0; while (i < pesos.length - 1 && (x -= pesos[i]) > 0) i++; autores.push(xi[i].nome); }
  sa.ultimo[clube.nome] = dia;
  return { lesoes, cartoes, autores };
}

/**
 * Seu clube jogou contra este (bot): o adversário também passa os dias, escala os 11 (rodízio) e se desgasta. Lesões e cartões dele NÃO são
 * sorteados aqui (já vêm da partida do usuário). Devolve o XI usado.
 */
export function jogoContraUsuario(sa, clube, dia, ano, peso = 0.3) {
  prepararClube(sa, clube, dia, ano);
  const xi = escalar(sa, clube, { peso, ano });
  for (const p of xi) sa.energia[p.id] = Math.max(0, p.entrada - p.gasto);
  sa.ultimo[clube.nome] = dia;
  return xi;
}
