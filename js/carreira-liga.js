/**
 * carreira-liga.js — PONTE ENTRE A CARREIRA (carreira.js, lógica pura) E O CAMPO (campeonato.js / transmissao.js).
 *
 * A carreira conhece o mundo e o calendário; o campo conhece escalação, energia e a transmissão da partida. Esta ponte:
 *   - monta o campeonato do usuário (Liga) com o elenco do mundo, na divisão em que ele está, compartilhando lesões e cartões (mundo.saude);
 *   - para cada partida do usuário (liga OU copa) prepara a Liga (energia depois dos dias de descanso, suspensos e lesionados) e entrega
 *     o jogo (fx) para a tela de uniformes/partida (Uniformes.abrir(fx));
 *   - quando a partida termina em campo (Liga.aoConcluir) devolve o resultado, a energia final e os pênaltis à carreira;
 *   - ou joga a partida por simulação (a mesma dos bots) e atualiza a Liga.
 *
 * Use depois de qualquer mudança no elenco do usuário (transferência, base...): Ponte.ligar(c) monta a Liga de novo a partir do mundo.
 * Só existe UMA carreira ativa por vez; ela usa a mesma Liga do campeonato simples (modos exclusivos: não grava em nst_liga_v1).
 */
import { Liga } from './campeonato.js';
import { Tatica } from './tatica.js';
import { chaveJ } from './identidade.js';
import { ligaJSON } from './mundo.js';
import { atribuirIds } from './identidade.js';
import * as C from './carreira.js';

export const Ponte = {
  c: null,          // carreira ativa
  atual: null,      // { descricao, fx, emCampo } da partida preparada
  aoMudar: null,    // chamado depois de cada partida resolvida (as telas atualizam)
  conmebol: null,   // Map nome -> clube ({ nome, pais, jogadores }) dos JSONs da Libertadores/Sul-Americana: elenco dos adversários estrangeiros (só para a partida)

  /** Monta a Liga do usuário na divisão dele, com as saúdes do mundo. Guarda a tática atual na carreira antes de remontar. */
  ligar(c, { guardarTatica = true, conmebol = null } = {}) {
    if (conmebol) this.definirConmebol(conmebol);
    if (guardarTatica) this.guardarTatica();
    this.c = c; this.atual = null;
    const m = c.mundo, div = C.divisaoUsuario(c);
    Liga.removerAvulso();
    Liga.prepararDivisao(ligaJSON(m, div), div);
    const idx = Liga.L.findIndex(l => l.nome === c.usuario);
    if (idx < 0) throw new Error(`${c.usuario} não está na Série ${div}`);
    Liga.novoCarreira(idx, c.temp.ligas[div], m.saude, (c.extra && c.extra.tat) || null);
    Liga.aoConcluir = fx => this.registrar(fx);
    Liga.aoSalvar = () => this.guardarTatica();
    this.sincronizar();
    return Liga.L[idx];
  },
  /** `jsons` = JSONs da Libertadores e da Sul-Americana (os mesmos de nova()). Os elencos estrangeiros não vão para o save: são lidos daqui na hora do jogo. */
  definirConmebol(jsons) {
    const usados = new Set(); this.conmebol = new Map();
    for (const j of jsons) { atribuirIds(j, usados); for (const cl of j.clubes || []) if (cl.pais !== 'brazil' && !this.conmebol.has(cl.nome)) this.conmebol.set(cl.nome, cl); }
  },
  /** Anota na carreira a formação/postura/titulares atuais do usuário (vai junto com o save). */
  guardarTatica() {
    if (!this.c || !Liga.S || !Liga.S.calendario || !Liga.L[Liga.S.user]) return;
    // com a partida em andamento vale a escalação salva antes do apito, não as substituições
    const travada = Liga.escalacaoTravada();
    this.c.extra = this.c.extra || {}; this.c.extra.tat = travada || Tatica.serializar(Liga.L[Liga.S.user]);
    // os titulares de agora também vão para o elenco do mundo (p.titular): painel, tabela do Elenco e simulações enxergam a escalação atual
    const L = Liga.L[Liga.S.user], ids = new Set(travada ? Object.values(travada.tit) : L.tit.map(p => chaveJ(p))), eu = C.clubeUsuario(this.c);
    // (se um titular acabou de ser vendido/emprestado, o mundo já escolheu o substituto: não sobrescreve com os 10 que sobraram da Liga)
    if (eu && [...ids].every(k => eu.elenco.some(q => chaveJ(q) === k))) for (const p of eu.elenco) p.titular = ids.has(chaveJ(p));
  },
  /** O estado do mundo (energia, lesões, cartões, resultados do calendário) para dentro da Liga. */
  sincronizar() {
    const c = this.c, S = Liga.S, eu = Liga.L[S.user], sa = c.mundo.saude, div = C.divisaoUsuario(c);
    for (const p of eu.elenco) p.energia = sa.energia[chaveJ(p)] ?? 100;
    Liga.importarResultados(c.temp.ligas[div]);
    const r = S.fx.findIndex(rd => rd.some(f => (f.h === S.user || f.a === S.user) && f.hg === null)); S.round = r < 0 ? S.fx.length : r;
    Liga.aplicarDisciplina(); Tatica.recalc(eu);
  },
  /**
   * Prepara a próxima partida do usuário. Devolve { descricao, fx, emCampo } ou null se o ano acabou.
   * `emCampo` = dá para jogar na transmissão (adversário do mundo ou estrangeiro com elenco em `conmebol`; sem os JSONs, estrangeiro só por simulação).
   */
  partida() {
    const c = this.c; Liga.removerAvulso();
    const d = C.prepararUsuario(c); if (!d) return null;
    this.sincronizar();
    let fx = null;
    if (d.liga) { Liga.S.round = d.rodada; fx = Liga.jogoDoUsuario(); }
    else {
      const co = C.clubeDoMundo(c, d.adversario), fora = !co && this.conmebol && this.conmebol.get(d.adversario);
      if (co) fx = Liga.montarAvulso(co, d.casa);
      else if (fora) fx = Liga.montarAvulso({ nome: fora.nome, divisao: 'A', elenco: fora.jogadores, estrangeiro: true }, d.casa);   // clube estrangeiro: elenco do JSON, só para esta partida
    }
    // jogo que decide a vaga: a partida em campo precisa do agregado para saber se vai à prorrogação e aos pênaltis
    if (fx) fx.mata = d.decisivo ? { agregado: d.agregado, prorrogacao: d.prorrogacao } : null;
    return (this.atual = { descricao: d, fx, emCampo: !!fx });
  },
  /**
   * Põe o elenco do usuário no estado de AGORA (dias de descanso já passados: energia recuperada e lesões se curando) sem montar a partida.
   * Chamado ao abrir o painel e a Tática, para mostrarem a energia de quem vai a campo, não a do fim do jogo anterior. Idempotente.
   */
  preparar() {
    const c = this.c; if (!c || c.fase !== 'jogando' || C.desempregado(c) || C.emFimDeAno(c) || !Liga.S || !Liga.S.calendario) return;
    if (this.atual && this.atual.fx && Liga.jogoDoUsuario() === this.atual.fx && Liga.L[Liga.S.user].elenco.some(p => p.lesaoPendente)) return;
    if (!C.prepararUsuario(c)) return;
    this.sincronizar();
  },
  /** Simula a partida do usuário (sem entrar em campo) e põe o resultado e o desgaste na Liga. Devolve o que a carreira devolveu. */
  simular() {
    const c = this.c; Liga.removerAvulso();
    const r = C.simularJogoUsuario(c); this.atual = null;
    this.sincronizar(); Liga.salvarTatica(); if (this.aoMudar) this.aoMudar(c);
    return r;
  },
  /** (chamado pela Liga) A partida do usuário terminou em campo: devolve placar, gols, energia final e pênaltis à carreira. */
  registrar(fx) {
    const c = this.c, S = Liga.S, eu = Liga.L[S.user];
    const energia = Object.fromEntries(eu.elenco.map(p => [chaveJ(p), p.energia]));
    const r = C.resolverJogoUsuario(c, { hg: fx.hg, ag: fx.ag, g: fx.g, energia, externo: true, pen: fx.pen || null });
    Liga.removerAvulso(); this.atual = null; this.sincronizar(); this.guardarTatica(); if (this.aoMudar) this.aoMudar(c);
    return r;
  },
  /** Virada de ano: encerra a temporada e já remonta a Liga para a próxima (a divisão pode ter mudado). `fn` roda entre as duas fases (transferências do usuário). */
  virarAno(opts = {}, fn = null) {
    const c = this.c; this.guardarTatica();
    const rel = C.encerrarTemporada(c, opts); if (fn) fn(rel);
    C.iniciarTemporada(c); this.ligar(c, { guardarTatica: false });
    return rel;
  },
};
