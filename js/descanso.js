/**
 * descanso.js — DIAS DE DESCANSO E CANSAÇO ACUMULADO (lógica pura).
 *
 * O calendário do ano tem DIAS: o meio de semana cai na quarta (dia 3 da semana) e o fim de semana no sábado (dia 6). Entre dois jogos de um
 * clube passam-se N dias e a energia dos jogadores volta proporcionalmente a N: com 7 dias (uma semana) a recuperação é a de sempre, com 3 ou 4
 * dias é pela metade, e uma folga longa recupera um pouco mais (teto de 1,5x).
 *
 * Duas camadas usam isto:
 *   - Seu clube (energia real, jogador a jogador): Tatica.recuperarDias(L, dias) usa fatorDias(dias).
 *   - Mundo simulado (bots, Séries B/C, copas): cada clube tem uma energia média dos titulares (estado { e, dia }); entrarEmCampo() recupera os dias
 *     passados, aplica o rodízio (o técnico não deixa a energia de entrada cair de PISO) e devolve a perda de força em pontos de overall.
 */
export const DESC = {
  DIA_MEIO: 3, DIA_FIM: 6,           // quarta e sábado (dia da semana, 0 = domingo)
  REF_DIAS: 7,                       // intervalo em que a recuperação base é a de um jogo por semana
  FATOR_MIN: 0.15, FATOR_MAX: 1.5,   // limites do fator de recuperação
  REC_SEMANA: 42,                    // energia média recuperada em 7 dias (jogador de fôlego médio)
  GASTO_JOGO: 40,                    // energia média gasta por um titular em um jogo (já considerando substituições)
  PISO: 55,                          // rodízio: o técnico poupa titulares e a energia média de entrada não passa daqui para baixo
  LIMIAR: 65,                        // acima desta energia média durante o jogo não há perda
  PEN_POR_PONTO: 0.15,               // pontos de overall perdidos por ponto de energia abaixo do limiar
};
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/** Dia do ano (0..) de um evento do calendário { sem, per }. */
export const diaDoEvento = ev => (ev.sem - 1) * 7 + (ev.per === 'M' ? DESC.DIA_MEIO : DESC.DIA_FIM);
/** Fator de recuperação para `dias` de intervalo (1 = uma semana). */
export const fatorDias = dias => clamp(dias / DESC.REF_DIAS, DESC.FATOR_MIN, DESC.FATOR_MAX);

/** Estado de cansaço de um clube simulado. */
export const novoCansaco = () => ({ e: 100, dia: null });
/**
 * O clube vai a campo no dia `dia`: recupera os dias desde o último jogo, aplica o rodízio e desgasta.
 * Devolve { entrada (energia média de entrada), media (durante o jogo), penal (pontos de overall perdidos) } e atualiza `est`.
 * `fator` (opcional) = profundidade do elenco (>1 recupera/rodízio melhor); por ora 1.
 */
export function entrarEmCampo(est, dia, fator = 1) {
  if (est.dia !== null) est.e = Math.min(100, est.e + DESC.REC_SEMANA * fatorDias(dia - est.dia) * fator);
  const entrada = Math.max(DESC.PISO, est.e), media = entrada - DESC.GASTO_JOGO / 2;
  const penal = Math.max(0, DESC.LIMIAR - media) * DESC.PEN_POR_PONTO;
  est.e = Math.max(0, entrada - DESC.GASTO_JOGO); est.dia = dia;
  return { entrada, media, penal };
}
/** Força efetiva com a perda por cansaço (não altera o original). */
export const comPenalidade = (f, penal) => (penal > 0 ? { atk: f.atk - penal, def: f.def - penal, ovr: f.ovr - penal } : f);
