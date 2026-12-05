/**
 * lesao.js — SISTEMA DE LESÕES (lógica pura, sem DOM).
 *
 * Quando acontecem: durante a partida (minuto a minuto, na transmissão) e nas partidas simuladas (bots e a sua, quando só simula).
 * O risco de cada jogador em 90 minutos parte de uma base pequena e é multiplicado por:
 *   - CANSAÇO    : energia baixa dispara o risco (o cansaço pesa mais abaixo de 60% e muito abaixo de 35%);
 *   - IDADE      : até 29 anos neutro (jovens até 22 um pouco menos); depois sobe ~7% por ano;
 *   - RETORNO    : quem acabou de voltar de lesão e é forçado a jogar corre risco extra (2,2x no 1º jogo, 1,6x, 1,3x, 1,1x);
 *   - PROPENSÃO  : cada jogador é naturalmente mais ou menos frágil (±30%, fixo por jogador) e quem já se machucou na temporada
 *                  fica um pouco mais propenso (+6% por lesão, até 6);
 *   - POSIÇÃO    : goleiro se machuca bem menos; postura ofensiva (ritmo alto) aumenta o risco.
 * A gravidade é sorteada em DIAS de afastamento: leve 4-14, média 18-42, grave 49-105, gravíssima 126-210; os mais velhos têm mais
 * chance de lesão grave. O tempo corre com o calendário (passarDias): quem joga a cada 3 dias não se cura mais rápido que quem joga por semana.
 *
 * Estado salvo no campeonato (Liga.S.les): { [id do jogador]: { fora, tipo, grau, nova, ret, n } }  (a chave é o ID do jogador, ver identidade.js:
 * assim a lesão acompanha o jogador se ele trocar de clube)
 *   fora = DIAS que faltam para a volta; ret = jogos disputados desde a volta (0 = primeiro jogo de volta; null = sem efeito);
 *   n = lesões na temporada. (Saves antigos guardavam `fora` em jogos: migrarParaDias converte, 1 jogo = 7 dias.)
 */
import { idadeDe } from './potencial.js';
import { chaveJ } from './identidade.js';

/* ----------------------------- Constantes ajustáveis ----------------------------- */
export const LES = {
  BASE90: 0.011,                              // chance, em 90 minutos, de um jogador "normal e descansado" se lesionar (11 titulares ≈ 0,12 lesões por jogo; com cansaço e idade, ~0,15-0,2)
  F_GOLEIRO: 0.4,
  F_RETORNO: [2.2, 1.6, 1.3, 1.1],            // multiplicador no 1º, 2º, 3º e 4º jogo depois de voltar
  PROPENSAO: [0.7, 1.3],                      // faixa da fragilidade individual (fixa por jogador)
  F_HISTORICO: 0.06, HISTORICO_MAX: 6,        // +6% por lesão já sofrida na temporada
  MAX_P90: 0.4,                               // teto da chance em 90 minutos
  GRAVIDADE: [['leve', 0.56, 4, 14], ['média', 0.31, 18, 42], ['grave', 0.10, 49, 105], ['gravíssima', 0.03, 126, 210]],   // [grau, peso, mín. dias, máx. dias]
  DIAS_POR_JOGO: 7,                           // conversão dos saves antigos (lesão contada em jogos) e da rodada do campeonato simples (uma por semana)
  TIPOS: {
    leve: ['Contusão', 'Dores musculares', 'Entorse leve no tornozelo', 'Desconforto na coxa'],
    média: ['Estiramento muscular', 'Lesão na coxa', 'Entorse no tornozelo', 'Lesão no joelho'],
    grave: ['Ruptura muscular', 'Lesão nos ligamentos do tornozelo', 'Fratura no pé', 'Lesão no menisco'],
    gravíssima: ['Ruptura do ligamento cruzado', 'Fratura na perna', 'Lesão grave no joelho'],
  },
};
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
/** Hash estável de string (0 a 1) para atributos fixos por jogador. */
function hash01(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return ((h >>> 0) % 10007) / 10007; }

export const Lesao = {
  /* ----------------------------- Risco ----------------------------- */
  /** Multiplicador pelo cansaço (energia 0-100): neutro até 80%, sobe a 1,2 aos 60%, 1,7 aos 35% e 2,7 em zero. */
  fatorEnergia(e) {
    e = clamp(e == null ? 100 : e, 0, 100);
    if (e >= 80) return 1;
    if (e >= 60) return 1 + 0.2 * (80 - e) / 20;
    if (e >= 35) return 1.2 + 0.5 * (60 - e) / 25;
    return 1.7 + 1.0 * (35 - e) / 35;
  },
  /** Multiplicador pela idade: jovens (≤ 22) um pouco menos expostos; a partir dos 30, +7% por ano (teto 1,9). */
  fatorIdade(a) { return a <= 22 ? 0.95 : a <= 29 ? 1 : Math.min(1.9, 1 + 0.07 * (a - 29)); },
  /** Multiplicador pelo retorno: ret = jogos disputados desde a volta (0 = primeiro). null/≥4 = sem efeito. */
  fatorRetorno(ret) { return ret != null && ret >= 0 && ret < LES.F_RETORNO.length ? LES.F_RETORNO[ret] : 1; },
  /** Fragilidade individual fixa do jogador. */
  propensao(p) { const [a, b] = LES.PROPENSAO; return a + (b - a) * hash01('les|' + p.nome); },
  /**
   * Chance de lesão em 90 minutos. p = jogador; ctx = { energia, ritmo (postura, 1 = normal), entrada (estado salvo do jogador), ano }.
   * Devolve a probabilidade já com todos os multiplicadores.
   */
  risco90(p, ctx = {}) {
    const en = ctx.entrada || {}, idade = idadeDe(p, ctx.ano);
    let r = LES.BASE90 * this.fatorEnergia(ctx.energia ?? p.energia) * this.fatorIdade(idade) * this.fatorRetorno(en.ret) * this.propensao(p);
    r *= 1 + LES.F_HISTORICO * Math.min(en.n || 0, LES.HISTORICO_MAX);
    r *= Math.pow(ctx.ritmo || 1, 0.8);
    if (p.posicao === 'GOL' || p.slotPos === 'GK') r *= LES.F_GOLEIRO;
    return Math.min(LES.MAX_P90, r);
  },
  /** Chance por minuto (usa o mesmo risco de 90 minutos, diluído; a energia é a do momento). */
  riscoMinuto(p, ctx = {}) { return 1 - Math.pow(1 - this.risco90(p, ctx), 1 / 90); },

  /** Sorteia a gravidade: { grau, tipo, dias }. Jogadores mais velhos tendem a lesões mais graves. */
  gravidade(p, ctx = {}, rand = Math.random) {
    const idade = idadeDe(p, ctx.ano), extra = 1 + 0.05 * Math.max(0, idade - 28);
    const pesos = LES.GRAVIDADE.map(([g, w]) => g === 'leve' || g === 'média' ? w : w * extra), tot = pesos.reduce((s, v) => s + v, 0);
    let r = rand() * tot, k = 0;
    while (k < pesos.length - 1 && (r -= pesos[k]) > 0) k++;
    const [grau, , min, max] = LES.GRAVIDADE[k], tipos = LES.TIPOS[grau];
    return { grau, tipo: tipos[Math.floor(rand() * tipos.length)], dias: min + Math.floor(rand() * (max - min + 1)) };
  },
  /** Texto curto do tempo de afastamento: "9 dias", "5 semanas", "4 meses". */
  fmtDias(d) {
    d = Math.max(0, Math.round(d));
    if (d <= 14) return `${d} dia${d === 1 ? '' : 's'}`;
    if (d <= 70) { const s = Math.round(d / 7); return `${s} semana${s === 1 ? '' : 's'}`; }
    const m = Math.max(2, Math.round(d / 30)); return `${m} meses`;
  },

  /* ----------------------------- Estado ----------------------------- */
  /** Estado de lesão do jogador (pela chave de identidade), ou null. */
  entrada(S, p) { return S && S.les ? S.les[chaveJ(p)] || null : null; },
  /** Registra uma lesão nova (g = resultado de gravidade()): o jogador fica `dias` dias fora a partir de agora. */
  registrar(S, p, g) {
    const mapa = S.les || (S.les = {}), k = chaveJ(p), e = mapa[k] || (mapa[k] = { fora: 0, n: 0, ret: null });
    e.fora = g.dias; e.tipo = g.tipo; e.grau = g.grau; e.ret = null; e.n = (e.n || 0) + 1;
    return e;
  },
  /**
   * O calendário avançou `dias` dias até o próximo jogo do clube: quem estava lesionado se aproxima da volta (fora -= dias); ao zerar, volta
   * (ret = 0: risco extra no primeiro jogo); quem já voltou soma um jogo de retorno e, depois de 4, o efeito acaba. Chamar UMA vez por jogo do clube.
   */
  passarDias(S, dias = LES.DIAS_POR_JOGO, ids = null) {
    for (const [id, e] of Object.entries(S.les || {})) {
      if (ids && !ids.has(id)) continue;                                      // só os jogadores de um clube (mundo simulado: cada clube tem o seu calendário)
      if (e.fora > 0) { e.fora = Math.max(0, e.fora - dias); if (e.fora === 0) e.ret = 0; }
      else if (e.ret != null) { e.ret++; if (e.ret >= LES.F_RETORNO.length) e.ret = null; }
    }
  },
  /** Campeonato simples (uma rodada por semana): a rodada fecha e passam 7 dias. */
  novaRodada(S) { this.passarDias(S, LES.DIAS_POR_JOGO); },
  /** Save antigo (S.lesDias ausente): `fora` estava em jogos; converte para dias (1 jogo = 7 dias). Idempotente. */
  migrarParaDias(S) {
    if (!S || S.lesDias) return;
    for (const e of Object.values(S.les || {})) { if (e.fora > 0) e.fora *= LES.DIAS_POR_JOGO; delete e.nova; }
    S.lesDias = true;
  },
  /** Sorteia lesões numa partida simulada de um clube. `energiaDe(p)` = energia média do jogador no jogo. Devolve [{ p, g }]. */
  rolarPartida(S, L, energiaDe, rand = Math.random, ctx = {}) {
    const out = [], ritmo = ((ctx.ritmos || {})[L.idx]) || 1;
    for (const p of L.tit) {
      if (p.expulso) continue;
      const pr = this.risco90(p, { ...ctx, energia: energiaDe(p), ritmo, entrada: this.entrada(S, p) });
      if (rand() < pr) { const g = this.gravidade(p, ctx, rand); this.registrar(S, p, g); out.push({ p, g }); }
    }
    return out;
  },
  /** Copia o estado salvo para os jogadores do elenco (p.lesionado = dias fora; p.lesao; p.retorno; p.lesoes). */
  marcarElenco(S, L) {
    const mapa = S.les || {};
    for (const p of L.elenco) {
      const e = mapa[chaveJ(p)];
      p.lesionado = e && e.fora > 0 ? e.fora : 0;
      p.lesao = p.lesionado ? { tipo: e.tipo, grau: e.grau } : null;
      p.retorno = e && e.fora === 0 && e.ret != null ? e.ret : null;
      p.lesoes = e ? e.n || 0 : 0;
    }
  },
  /** Zera as lesões da temporada (virada): todos curados e sem histórico. */
  novaTemporada(S) { S.les = {}; },
};
