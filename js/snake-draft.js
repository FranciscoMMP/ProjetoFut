import { ONLINE_CFG } from './online-config.js';

/* =============================================================================
   SNAKE DRAFT: regras puras (sem DOM, sem rede). Quem chama é o Líder da sala (online-sala.js).
     - Catálogo único: cada jogador do brasileirao2026.json tem uma chave "clube.indice" (ex.: "0.5") e só pode
       estar em UM elenco da sala.
     - Ordem snake: rodada ímpar 1 -> N, rodada par N -> 1.
     - 4 opções por escolha com PISO DE QUALIDADE relativo ao que sobrou no pool (ver sortearOpcoes).
     - Escolha automática do humano (tempo esgotado), escolha dos bots e sorteio dos 9 reservas (Opção B).
   ============================================================================= */

const POS_DET = ['GOL', 'ZAG', 'LE', 'LD', 'MEI', 'ATA'];
/** Vagas básicas do 4-3-3 que o bot tenta preencher primeiro. */
const BASE_433 = { GOL: 1, ZAG: 2, LE: 1, LD: 1, MEI: 3, ATA: 3 };
/** Distribuição dos 9 reservas (sorteio da Opção B; também é o "alvo" do bot nas rodadas 12 a 20 da Opção A). */
const RESERVAS = { GOL: 1, ZAG: 2, LE: 1, LD: 1, MEI: 2, ATA: 2 };
/** Ordem do sorteio dos reservas: posições mais escassas primeiro. */
const ORDEM_SORTEIO = ['GOL', 'LE', 'LD', 'ZAG', 'MEI', 'ATA'];
/** Máximo de jogadores da mesma posição entre as 4 opções (2 goleiros na mesa desperdiçam a escolha). */
const MAX_MESMA_POS = { GOL: 1 };

const embaralhar = a => { const r = a.slice(); for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };
/** Maior OVR da lista; empate entre os de maior OVR resolvido por sorteio. */
const maiorOvr = lst => { const m = Math.max(...lst.map(e => e.ovr)); return embaralhar(lst.filter(e => e.ovr === m))[0]; };

const SnakeDraft = {
  POS_DET, BASE_433, RESERVAS,

  /** Posição detalhada usada no draft (GOL, ZAG, LE, LD, MEI, ATA). JSON sem a detalhada: DEF vira ZAG. */
  posDet(p) { return POS_DET.includes(p.posicaoDetalhada) ? p.posicaoDetalhada : ({ GOL: 'GOL', DEF: 'ZAG', MEI: 'MEI', ATA: 'ATA' }[p.posicao] || 'MEI'); },
  chave(ci, pi) { return ci + '.' + pi; },

  /** Catálogo da sala: Map chave -> { k, ci, pi, p (jogador do JSON), ovr, pos }. Igual em todos os navegadores (mesmo JSON). */
  catalogo(json) {
    const m = new Map();
    json.clubes.forEach((c, ci) => c.jogadores.forEach((p, pi) => {
      const k = this.chave(ci, pi);
      m.set(k, { k, ci, pi, p, ovr: p.ovr | 0, pos: this.posDet(p) });
    }));
    return m;
  },

  /** Quantas escolhas tem o draft. */
  total(n, rodadas) { return n * rodadas; },
  /** Quem escolhe na escolha global g (0-based): rodada ímpar vai 1 -> N, par volta N -> 1. */
  quem(g, ordem) {
    const n = ordem.length, r = Math.floor(g / n), i = g % n;
    return { rodada: r + 1, posNaRodada: i + 1, id: ordem[r % 2 === 0 ? i : n - 1 - i] };
  },
  /** Ordem da rodada r (1-based), já invertida nas rodadas pares (para a faixa "ordem snake" da tela). */
  ordemDaRodada(r, ordem) { return r % 2 === 1 ? ordem.slice() : ordem.slice().reverse(); },

  /** Quantos jogadores de cada posição há na lista de entradas do catálogo. */
  contagem(lst) { const c = {}; for (const e of lst) c[e.pos] = (c[e.pos] || 0) + 1; return c; },

  /**
   * Sorteia as opções da vez com PISO DE QUALIDADE relativo ao pool que sobrou (ordenado por OVR):
   *   - 1 opção vem do TOPO (25% melhores que ainda estão livres)     -> sempre há pelo menos uma escolha forte;
   *   - 1 opção vem dos 60% melhores                                    -> no máximo 2 das 4 podem ser "fracas";
   *   - 2 opções vêm do pool inteiro                                    -> jogador de OVR baixo continua aparecendo.
   * Como as faixas são relativas, o piso acompanha o draft: no fim (pool raspado) "topo" é o melhor do que restou.
   * Também evita mesa repetitiva: no máximo 1 goleiro e 2 jogadores da mesma posição. A ordem final é embaralhada
   * (a opção forte não fica sempre no mesmo lugar).
   */
  sortearOpcoes(livres, n = ONLINE_CFG.OPCOES_POR_ESCOLHA) {
    if (livres.length <= n) return embaralhar(livres).map(e => e.k);
    const ord = livres.slice().sort((a, b) => b.ovr - a.ovr), L = ord.length;
    const corteTopo = Math.max(n, Math.ceil(L * 0.25)), corteMeio = Math.min(L, Math.max(corteTopo + n, Math.ceil(L * 0.6)));
    const faixas = [ord.slice(0, corteTopo), ord.slice(0, corteMeio), ord, ord];
    const esc = [];
    const cabe = e => !esc.includes(e) && esc.filter(x => x.pos === e.pos).length < (MAX_MESMA_POS[e.pos] || 2);
    for (const faixa of faixas.slice(0, n)) {
      let e = null;
      for (let t = 0; t < 40 && !e; t++) { const c = faixa[Math.floor(Math.random() * faixa.length)]; if (cabe(c)) e = c; }
      if (!e) e = faixa.find(cabe) || ord.find(x => !esc.includes(x));   // pool sem variedade: aceita repetir posição
      esc.push(e);
    }
    while (esc.length < n) esc.push(ord.find(x => !esc.includes(x)));      // n > 4 (configuração)
    return embaralhar(esc).map(e => e.k);
  },

  /** Tempo esgotado (ou humano desconectado): o jogador de maior OVR entre as opções; empate decidido por sorteio. */
  escolhaAutomatica(opcoes) { return maiorOvr(opcoes).k; },

  /**
   * Escolha do bot entre as 4 opções (entradas do catálogo), olhando o elenco que ele já montou:
   *   1) Falta goleiro e há um GOL na mesa: leva o goleiro (é a única vaga cujo improviso custa -55%; sem essa regra,
   *      ~15% dos bots terminavam as 11 rodadas sem goleiro nas simulações com os elencos reais).
   *   2) Maior OVR entre as opções que cobrem uma vaga básica do 4-3-3 ainda vazia (1 GOL, 2 ZAG, 1 LE, 1 LD, 3 MEI, 3 ATA).
   *   3) Base completa (Opção A, rodadas 12 a 20): maior OVR que cobre o banco (1 GOL, 2 ZAG, 1 LE, 1 LD, 2 MEI, 2 ATA).
   *   4) Nenhuma opção cobre vaga pendente: maior OVR geral.
   */
  escolhaBot(opcoes, meus) {
    const tem = this.contagem(meus), falta = (alvo, pos) => (alvo[pos] || 0) - (tem[pos] || 0) > 0;
    if (falta(BASE_433, 'GOL')) { const g = opcoes.filter(e => e.pos === 'GOL'); if (g.length) return maiorOvr(g).k; }
    let cand = opcoes.filter(e => falta(BASE_433, e.pos));
    if (!cand.length && POS_DET.every(p => !falta(BASE_433, p))) {
      const alvo = Object.fromEntries(POS_DET.map(p => [p, BASE_433[p] + RESERVAS[p]]));
      cand = opcoes.filter(e => falta(alvo, e.pos));
    }
    return maiorOvr(cand.length ? cand : opcoes).k;
  },

  /**
   * Opção B: sorteia os 9 reservas de cada time (1 GOL, 2 ZAG, 1 LE, 1 LD, 2 MEI, 2 ATA) só com jogadores LIVRES de OVR
   * até o teto. Para nenhum time ser sorteado com o banco todo fraco, o sorteio é equilibrado: em cada posição sorteia-se
   * o lote de jogadores (aleatório entre os elegíveis) e o lote é distribuído em "snake" do melhor para o pior, numa ordem
   * de times também sorteada. Se faltar jogador elegível numa posição, completa com os de MENOR OVR acima do teto e,
   * em último caso, com qualquer jogador livre (improvisado); tudo isso volta em `avisos`.
   * ids = participantes; livres = entradas do catálogo ainda sem dono. Devolve { porTime: { id: [chaves] }, avisos: [txt] }.
   */
  sortearReservas(ids, livres, teto = ONLINE_CFG.RESERVA_OVR_MAX) {
    const porTime = Object.fromEntries(ids.map(id => [id, []])), usados = new Set(), avisos = [], n = ids.length;
    for (const pos of ORDEM_SORTEIO) {
      const precisa = RESERVAS[pos] * n, daPos = livres.filter(e => e.pos === pos && !usados.has(e.k));
      let lote = embaralhar(daPos.filter(e => e.ovr <= teto)).slice(0, precisa);
      if (lote.length < precisa) {
        const acima = daPos.filter(e => e.ovr > teto).sort((a, b) => a.ovr - b.ovr).slice(0, precisa - lote.length);
        if (acima.length) avisos.push(`${pos}: ${acima.length} reserva${acima.length > 1 ? 's' : ''} acima do teto de OVR ${teto} (faltou jogador elegível).`);
        lote = lote.concat(acima);
      }
      if (lote.length < precisa) {
        const qualquer = livres.filter(e => !usados.has(e.k) && !lote.includes(e)).sort((a, b) => a.ovr - b.ovr).slice(0, precisa - lote.length);
        if (qualquer.length) avisos.push(`${pos}: ${qualquer.length} vaga${qualquer.length > 1 ? 's' : ''} preenchida${qualquer.length > 1 ? 's' : ''} com jogador de outra posição.`);
        lote = lote.concat(qualquer);
      }
      lote.sort((a, b) => b.ovr - a.ovr);
      const ordemTimes = embaralhar(ids);
      lote.forEach((e, i) => {
        const r = Math.floor(i / n), j = i % n;
        porTime[ordemTimes[r % 2 === 0 ? j : n - 1 - j]].push(e.k); usados.add(e.k);
      });
    }
    return { porTime, avisos };
  },
};

export { SnakeDraft, embaralhar };
