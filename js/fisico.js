/**
 * fisico.js — DESGASTE E RECUPERAÇÃO DE CADA JOGADOR (lógica pura, sem DOM).
 *
 * Mesmas fórmulas de tatica.js (gastoPorMin, recuperacao, fatorIdadeGasto, fatorRecuperacao, condicao), para que um clube simulado pelo mundo
 * (Séries A, B e C fora do seu campo) se canse e se recupere exatamente como o seu time. Se mudar uma constante em tatica.js, mude aqui
 * (o teste do navegador compara as duas implementações).
 */
import { idadeDe } from './potencial.js';

export const FIS = {
  DESGASTE: 0.58,                  // % de energia por minuto de um jogador de fôlego médio (igual a Tatica.DESGASTE)
  MIN_TITULAR: 0.85,               // fração média dos 90' que um titular joga (substituições)
  REC_BASE: 30, REC_FOLEGO: 0.2,   // recuperação em 7 dias: 30 + 0,2 x fôlego
};
/**
 * O fôlego do JSON acompanha o overall (clubes de divisão inferior têm fôlego menor: Série A ~67, B ~64, C ~56 nos titulares), o que deixaria
 * um time da B ou da C esgotado a cada jogo mesmo com uma partida por semana. Este bônus (em pontos de fôlego) por divisão iguala o desgaste
 * médio das três séries: o cansaço de um clube depende do calendário e do elenco, não de a divisão ser inferior.
 */
export const AJUSTE_FOLEGO = { A: 0, B: 8, C: 15 };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
/** Hash de string igual ao de Aparencia.hash (render-sprites.js). */
export function hashNome(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

/** Fôlego (1-99): o do JSON; sem ele, um valor por posição e overall. */
export function folegoDe(p, div = 'A') {
  if (Number.isFinite(p.folego)) return clamp(Math.round(p.folego + (AJUSTE_FOLEGO[div] || 0)), 1, 99);
  const h = hashNome(p.nome) % 17 - 8, ovr = p.ovr || 60;
  if (p.posicao === 'GOL') return clamp(Math.round(48 + 0.28 * ovr + h * 0.6), 40, 85);
  const bonus = { DEF: 4, MEI: 9, ATA: 0 }[p.posicao] || 0;
  return clamp(Math.round(40 + 0.3 * ovr + bonus + h * 0.6), 30, 95);
}
/** Idade acelera o desgaste: neutro até 27 anos; depois cresce (teto +75%). */
export const fatorIdadeGasto = a => { const d = Math.max(0, a - 27); return Math.min(1.75, 1 + 0.015 * d + 0.0045 * d * d); };
/** Idade reduz a recuperação: igual até 30 anos; depois -1,8% por ano (piso 78%). */
export const fatorRecuperacao = a => (a <= 30 ? 1 : Math.max(0.78, 1 - 0.018 * (a - 30)));
/** Condição física individual fixa (±8%). */
export const condicao = p => 1 + ((hashNome(p.nome) % 17) - 8) / 100;
/** Energia gasta por minuto na postura normal. */
export function gastoPorMin(p, ano, ritmo = 1, div = 'A') {
  const k = 1.6 - 1.2 * folegoDe(p, div) / 100;
  return FIS.DESGASTE * k * ritmo * (p.posicao === 'GOL' ? 0.35 : 1) * fatorIdadeGasto(idadeDe(p, ano)) * condicao(p);
}
/** Energia gasta em uma partida (titular que joga ~85% do tempo). */
export const gastoJogo = (p, ano, ritmo = 1, div = 'A') => gastoPorMin(p, ano, ritmo, div) * 90 * FIS.MIN_TITULAR;
/** Energia recuperada em 7 dias (multiplique por fatorDias(dias) de descanso.js). */
export const recuperacaoSemana = (p, ano, div = 'A') => (FIS.REC_BASE + FIS.REC_FOLEGO * folegoDe(p, div)) * fatorRecuperacao(idadeDe(p, ano));
