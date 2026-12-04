/**
 * cartoes.js — Cartões das partidas SIMULADAS (bot x bot e a sua partida quando você só simula). Lógica pura, sem DOM.
 *
 * Reproduz a média da transmissão ao vivo (≈ 1,9 amarelo e ≈ 0,07 vermelho direto por time e jogo): os cartões caem mais
 * em volantes e defensores do que em atacantes, o goleiro quase nunca leva, e o 2º amarelo no mesmo jogo vira expulsão.
 * O resultado tem o mesmo formato que a transmissão entrega à disciplina (Liga.registrarCartoes): [{ id, nome, am, verm }].
 */
/** Chave de identidade (id do jogador; nome como último recurso). */
const chave = p => p.id || p.nome;

export const CARTOES = {
  AMARELOS: 1.9,          // média de amarelos por time e partida
  VERMELHO_DIRETO: 0.07,  // média de vermelhos diretos por time e partida
  // Peso de cada vaga (slotPos) no sorteio de quem leva o cartão
  PESO: { GK: 0.1, CB: 1.2, DM: 1.5, CM: 1.2, LB: 1.1, RB: 1.1, LWB: 1.1, RWB: 1.1, AM: 1.0, LM: 0.9, RM: 0.9, LW: 0.9, RW: 0.9, ST: 0.8 },
};

/** Poisson por inversão (média pequena). */
function poisson(l, rand) { const L = Math.exp(-l); let k = 0, p = 1; do { k++; p *= rand(); } while (p > L && k < 12); return k - 1; }

/** Sorteia um jogador de `lista` com peso por vaga. */
function sorteio(lista, rand) {
  const ps = lista.map(p => ({ p, w: CARTOES.PESO[p.slotPos] ?? 1 }));
  let r = rand() * ps.reduce((s, o) => s + o.w, 0);
  for (const o of ps) { r -= o.w; if (r <= 0) return o.p; }
  return ps[ps.length - 1].p;
}

/**
 * Cartões de um time numa partida simulada. `tit` = os 11 em campo (objetos com nome e slotPos).
 * Devolve só quem recebeu cartão: { nome, am: levou amarelo (ou 2), verm: foi expulso (direto ou pelo 2º amarelo) }.
 */
export function sortearCartoes(tit, rand = Math.random) {
  const por = new Map();                                                    // chave -> { id, nome, am, verm, ams }
  const reg = p => { let r = por.get(chave(p)); if (!r) por.set(chave(p), r = { id: p.id, nome: p.nome, am: false, verm: false, ams: 0 }); return r; };
  const nAm = poisson(CARTOES.AMARELOS, rand), nVm = poisson(CARTOES.VERMELHO_DIRETO, rand);
  for (let i = 0; i < nAm; i++) {
    const cand = tit.filter(p => !(por.get(chave(p)) || {}).verm); if (!cand.length) break;
    const r = reg(sorteio(cand, rand)); r.am = true; r.ams++;
    if (r.ams >= 2) r.verm = true;                                          // 2º amarelo no jogo = expulsão
  }
  for (let i = 0; i < nVm; i++) {
    const cand = tit.filter(p => p.slotPos !== 'GK' && !(por.get(chave(p)) || {}).verm); if (!cand.length) break;
    reg(sorteio(cand, rand)).verm = true;
  }
  return [...por.values()].map(r => ({ id: r.id, nome: r.nome, am: r.am, verm: r.verm }));
}
