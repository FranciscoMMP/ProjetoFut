import { ONLINE_CFG, modoRede } from './online-config.js';
import { criarCanal } from './online-rede.js';
import { Sala } from './online-sala.js';
import { Narracao } from './transmissao.js';
import { Scenarios, Tactics, CFG, Rnd, Util, M } from './motor-campo.js';
import { Visual } from './render-sprites.js';
import { Elenco } from './campeonato.js';
import { OnlineTorneio, DESGASTES } from './online-torneio.js';
import { Tatica, Painel } from './tatica.js';
import { game } from './main.js';
import { Som } from './audio.js';

/* =============================================================================
   PARTIDAS DO TORNEIO ONLINE
     PartidaBot : você contra um bot. A transmissão é a do Campeonato offline (lances seus, gols do bot pela força dos
                  times); no mata-mata empatado vem a prorrogação (até 120') e a disputa de pênaltis JOGÁVEL: você bate os
                  seus e assiste o bot batendo (o goleiro é seu, controlado pelo jogo).
     PartidaPvP : você contra outro técnico, num canal Realtime só da partida. O navegador do MANDANTE é o "árbitro":
                  roda o relógio, sorteia os lances dos dois lados pela força e pela postura de cada um, cartões e narração,
                  e manda cada acontecimento para o outro. No lance de um time, o técnico dele joga e o outro ASSISTE
                  (posições transmitidas ~8x por segundo, só quando algo se move, e interpoladas com buffer adaptativo). Cada time tem 3 pausas de 20 s para mexer
                  na tática; formação, postura e substituições chegam ao outro lado e mudam a geração dos lances.
   As duas classes são o "controlador" do Game (game.online): os ganchos ficam em transmissao.js e motor-campo.js.
   ============================================================================= */

const PAUSA_S = ONLINE_CFG.PAUSA_S, PAUSAS = ONLINE_CFG.PAUSAS_POR_TIME, INTERVALO_S = 30, INTERVALO_ET_S = 10, LANCE_MAX_S = 75;
const SNAP_HZ = ONLINE_CFG.SNAP_HZ, SNAP_PARADO = ONLINE_CFG.SNAP_PARADO_MS, SNAP_EPS = ONLINE_CFG.SNAP_EPS;
const SYNC_ESPERA_MS = 1800;
const ATRASO_MIN = ONLINE_CFG.ATRASO_MIN_MS, ATRASO_MAX = ONLINE_CFG.ATRASO_MAX_MS, EXTRAPOLA_MAX = ONLINE_CFG.EXTRAPOLA_MAX_MS;
const POSTURA_DEFESA = { ofensiva: 1.2, equilibrada: 1, defensiva: 0.8 };   // postura de quem DEFENDE mexe nos lances do rival
const r1 = v => Math.round(v * 10) / 10;

/* ------------------------------ Pênaltis (comum às duas partidas) ------------------------------ */
const Penaltis = {
  /** Ordem de cobrança: os 10 de linha em campo, dos melhores batedores para os piores; o goleiro por último. */
  ordem(L) {
    const nota = p => 0.4 * (p.forca || 50) + 0.35 * (p.curva || 50) + 0.25 * (p.posicionamento || 50);
    const linha = L.tit.filter(p => !p.expulso && p.slotPos !== 'GK').sort((a, b) => nota(b) - nota(a));
    return [...linha, ...L.tit.filter(p => !p.expulso && p.slotPos === 'GK')];
  },
  /** Spec da cobrança na disputa: só o batedor e o goleiro (o resto fica fora da área e não entra no desenho). */
  spec() {
    const s = Scenarios.make('penalti');
    s.attackers = [s.attackers[0]]; s.defenders = [];
    s.semRebote = true;                                   // sem rebote jogável: defesa, trave que volta ou bola fora encerram a cobrança
    s.name = 'PÊNALTIS'; s.sub = 'disputa de pênaltis · você bate'; s.tacLabel = '';
    return s;
  },
  /** Depois do loadScenario: o batedor escolhido assume o lugar do cobrador do cenário. */
  porBatedor(p) {
    const a = game.player; a.real = p; a.visual = p.visual; a.num = p.num;
  },
  /** Chute do bot (ou de quem caiu): mira um canto (às vezes o meio), força e erro pela qualidade do batedor. */
  chuteAutomatico(p) {
    const g = game, b = g.ball, cx = CFG.FIELD.w / 2, q = Util.clamp(((p.forca || 60) + (p.curva || 60)) / 2, 40, 95);
    const lado = Rnd.chance(0.12) ? 0 : Rnd.chance(0.5) ? 1 : -1;
    const alvoX = cx + lado * Rnd.r(2.2, 4.1) * M + Rnd.r(-1, 1) * (100 - q) * 0.07 * M;
    const dx = alvoX - b.x, dy = -0.2 * M - b.y, L = Math.hypot(dx, dy) || 1;
    g.strike = { shot: { ux: dx / L, uy: dy / L, power: Util.clamp(Rnd.r(0.62, 0.9) + (q - 70) / 200, 0.45, 1) }, mx: Rnd.r(-0.15, 0.15), my: Rnd.r(-0.1, 0.18),
                 t: 1, p: 0, dir: 1, kind: 'still', first: false, slope: 1, n: 2, x0: 0.5, lim: 9 };
    g.firstTouched = true; g.confirmStrike();
  },
  /** A disputa acabou? (5 cobranças cada, com fim antecipado; depois, morte súbita a cada par). */
  decidida(P) {
    const [a, b] = [P.feitos.h, P.feitos.a], [ga, gb] = [P.h, P.a];
    if (a <= 5 && b <= 5) return ga + (5 - a) < gb || gb + (5 - b) < ga;
    return a === b && ga !== gb;
  },
};

/* ------------------------------ Energia e cartões que o time leva para a próxima rodada ------------------------------ */
/**
 * Relatório do MEU time ao fim do jogo: energia de cada jogador já com a recuperação entre rodadas (conforme o desgaste da sala)
 * e os cartões da partida. Só entra o que foge do normal (energia abaixo de 100, cartões).
 */
function relatorio(L) {
  const cfg = Sala.estado.cfg, modo = DESGASTES[OnlineTorneio.energiaModo(cfg)], en = {}, cj = {};
  for (const p of L.elenco) {
    const e = Math.min(100, p.energia + modo.fator * (30 + 0.2 * (p.folego || 50)));
    if (modo.fator > 0 && e < 99.5) en[p.chave] = Math.round(e * 10) / 10;
    if (p.cj) cj[p.chave] = { am: p.cj.am != null ? 1 : 0, verm: p.cj.verm != null ? 1 : 0 };
  }
  return { en, cj };
}

/* ------------------------------ Base dos controladores ------------------------------ */
class PartidaBase {
  constructor(o) {
    this.jogo = o.jogo; this.souCasa = o.souCasa; this.us = o.us; this.op = o.op; this.esc = o.esc; this.ko = o.ko;
    this.rotulo = o.rotulo; this.fora = !o.souCasa; this.aoSair = o.aoSair; this.reportado = false;
  }
  get m() { return game.match; }
  lado() { return this.souCasa ? 'h' : 'a'; }
  /** Placar do ponto de vista da sala (mandante x visitante). */
  placarSala() { const m = this.m; return this.souCasa ? [m.home, m.away] : [m.away, m.home]; }
  /** Gols [min, 'h'|'a', autor] para a tabela da sala. */
  golsSala() {
    const meu = this.lado(), dele = meu === 'h' ? 'a' : 'h';
    return this.m.log.slice().sort((a, b) => a.min - b.min).map(e => [Math.max(1, e.min), e.us ? meu : dele, e.scorer || '']);
  }
  reportarPlacar() {
    const [hg, ag] = this.placarSala(), k = hg + 'x' + ag + ':' + Math.floor(this.m.minute / 10);   // muda a cada gol e a cada 10 min (a sala usa isso para retomar)
    if (k === this._placar) return; this._placar = k;
    Sala.acao({ tipo: 'placar', jid: this.jogo.id, hg, ag, min: this.m.minute });
  }
  reportarResultado() {
    if (this.reportado) return; this.reportado = true;
    const m = this.m, [hg, ag] = this.placarSala();
    const pen = m.pen ? (this.souCasa ? { h: m.pen.eu, a: m.pen.ele } : { h: m.pen.ele, a: m.pen.eu }) : null;
    this.relEnviado = true;
    Sala.acao({ tipo: 'resultado', jid: this.jogo.id, hg, ag, pen, g: this.golsSala(), rel: relatorio(game.lineups.us) });
  }
  /** Tela Tática & Elenco durante a partida (as trocas contam como substituição, como no campeonato). */
  abrirPainel(eyebrow, aoFechar) {
    Painel.abrirOnline({
      L: () => game.lineups.us, aoVivo: true, eyebrow, rotuloFechar: 'Voltar ao jogo',
      salvar: () => this.taticaMudou && this.taticaMudou(),
      aoFechar: () => { game.menuOpen = !!this.pausaMenu; if (aoFechar) aoFechar(); },
    });
  }
  voltar() {
    game.sairLiga(); game.started = false; game.newMatch(); document.getElementById('end').classList.remove('show');
    if (this.aoSair) this.aoSair();
  }
  periodo(m, min) {
    if (this.disputa) return 'PÊNALTIS';
    if (m.over || m.phase === 'final' || m.phase === 'end') return 'FIM DE JOGO';
    if (m.phase === 'pause' && m.minute === 45) return 'INTERVALO';
    return null;
  }
}

/* =============================== VOCÊ x BOT =============================== */
class PartidaBot extends PartidaBase {
  constructor(o) { super(o); this.disputa = null; this.fimDoLance = null; this.golNoLance = null; this.pausasRestam = PAUSAS; this.pausaAte = 0; this.intervaloAte = 0; this.tPausa = null; }
  comecar() {
    game.startOnlineMatch(this.us, this.op, this.esc, this);
    this.tPlacar = setInterval(() => { if (game.online === this && this.m && !this.m.over) this.reportarPlacar(); }, 2500);
  }
  encerrar() { clearInterval(this.tPlacar); clearTimeout(this.tPen); clearInterval(this.tPausa); }
  /** Fim dos 90' (ou 120'): mata-mata empatado vai para a prorrogação e depois para os pênaltis. */
  fimDoTempo() {
    const m = this.m;
    if (this.ko && m.home === m.away) return m.dur === 120 ? this.penaltis() : this.prorrogar();
    game.finalWhistle();
  }
  prorrogar() {
    const m = this.m; m.dur = 120; m.clock = 90; m.minute = 90; m.phase = 'pause'; m.pauseT = CFG.BC_HALF_PAUSE;
    game.feed(90, 'info', '', `FIM DO TEMPO NORMAL: ${game.placarTxt()}. Vai ter PRORROGAÇÃO: mais 30 minutos!`); Som.apito('intervalo');
    // lances extras: um terço dos da partida, nos 30 minutos a mais (pela força e pela postura, como no tempo normal)
    const n = Math.max(1, Math.round(Elenco.qtdLances(game.lineups.us, game.lineups.op, m.sorte, Tactics.postura) / 3));
    for (let k = 0, t = 0; k < n && t < 60; t++) {
      const min = Rnd.i(93, 118); if ((min >= 104 && min <= 106) || m.plan.some(p => Math.abs(p.min - min) < 4)) continue;
      m.plan.push({ min, type: game.nextType() }); k++;
    }
    m.plan.sort((a, b) => a.min - b.min); m.total = m.plays + m.plan.length;
    m.after = () => { game.feed(91, 'info', '', 'Rola a bola na PRORROGAÇÃO!'); Som.apito('curto'); };
  }
  intervaloProrrogacao() {
    const m = this.m; m.phase = 'pause'; m.pauseT = CFG.BC_HALF_PAUSE;
    game.feed(105, 'info', '', `Fim do 1º tempo da prorrogação: ${game.placarTxt()}.`); Som.apito('intervalo');
    m.after = () => { game.feed(106, 'info', '', 'Começa o 2º tempo da prorrogação!'); Som.apito('curto'); };
  }
  intervalo() { this.intervaloAte = performance.now() + INTERVALO_S * 1000; this.abrirTatica(true); }
  /** Intervalo do 1º tempo: livre (não gasta pausa), mas com o mesmo limite de tempo da partida entre técnicos. */
  noIntervalo(m) { return m.phase === 'pause' && m.minute === 45 && this.intervaloAte > performance.now(); }
  /** Mesmas regras da partida contra outro técnico: PAUSAS tempos técnicos de PAUSA_S s por time (só com o relógio correndo) e intervalo livre com limite de tempo. */
  podeTatica(m) { return !this.disputa && !m.over && (this.noIntervalo(m) || (m.phase === 'run' && this.pausasRestam > 0)); }
  /** Contra o bot a tática também pausa o relógio, mas só durante o tempo técnico (o painel fecha sozinho quando o tempo acaba). */
  abrirTatica(intervalo, forcada) {
    const m = this.m;
    if (forcada ? (this.disputa || m.over) : (!this.podeTatica(m) && !intervalo)) return;
    if (Painel.aberta() && Painel.ctx) return;
    const iv = !forcada && (!!intervalo || this.noIntervalo(m)), min = String(Math.min(game.durMin(), m.minute)).padStart(2, '0');
    let ate;
    if (iv) ate = this.intervaloAte;
    else if (forcada) {                                                    // perdi um jogador: a tela abre sozinha, PAUSA_S s, sem gastar tempo técnico
      ate = performance.now() + PAUSA_S * 1000;
      game.feed(m.minute, 'tat', '', `Tela do time aberta (${PAUSA_S} s) sem gastar tempo técnico. Pausas restantes: ${this.pausasRestam}.`);
    } else {
      this.pausasRestam--; ate = performance.now() + PAUSA_S * 1000;
      game.feed(m.minute, 'tat', '', `TEMPO TÉCNICO (${PAUSA_S} s). Pausas restantes: ${this.pausasRestam}.`);
    }
    this.pausaAte = ate; clearInterval(this.tPausa);
    this.abrirPainel(`AO VIVO · ${min}' · ${iv ? 'INTERVALO' : forcada ? 'JOGADOR A MENOS' : 'TEMPO TÉCNICO'} · <b id="on-pausa-t" class="on-tt-timer">--</b> s`, () => clearInterval(this.tPausa));
    const tic = () => {
      const el = document.getElementById('on-pausa-t'), r = Math.max(0, Math.ceil((this.pausaAte - performance.now()) / 1000));
      if (el) el.textContent = r;
      if (r <= 0) { clearInterval(this.tPausa); if (Painel.aberta() && Painel.ctx) { Painel.avisar('Tempo esgotado: o jogo recomeça.', 'ok'); Painel.fechar(); } }
    };
    this.tPausa = setInterval(tic, 250); tic();
    if (forcada) Painel.avisar(`${forcada} Você tem ${PAUSA_S} s; não conta como tempo técnico.`, 'warn'), Painel.render();
    if (iv) Painel.avisar(`INTERVALO · ${game.placarTxt()}. Ajuste o time e toque em "Voltar ao jogo" para o 2º tempo (${INTERVALO_S} s).`, 'ok'), Painel.render();
  }
  taticaMudou() {}
  /** Chamado por game.forcarTatica quando meu time perde um jogador (expulsão): abre a tela de graça, com limite de tempo. */
  taticaForcada(texto) { this.abrirTatica(false, texto); }
  fimDaPartida() { this.encerrar(); this.reportarResultado(); }

  /* ----- Disputa de pênaltis: você bate os seus e assiste o bot batendo ----- */
  penaltis() {
    const m = this.m; m.phase = 'pen'; m.clock = 120; m.minute = 120;
    const eu = this.lado(), ele = eu === 'h' ? 'a' : 'h';
    this.disputa = { h: 0, a: 0, feitos: { h: 0, a: 0 }, vez: Rnd.chance(0.5) ? 'h' : 'a', ordem: { [eu]: Penaltis.ordem(game.lineups.us), [ele]: Penaltis.ordem(game.lineups.op) }, eu };
    m.pen = { eu: 0, ele: 0 };
    game.feed(120, 'info', '', `FIM DA PRORROGAÇÃO: ${game.placarTxt()}. A vaga vai ser decidida nos PÊNALTIS! ${this.disputa.vez === eu ? 'Você começa batendo.' : 'O adversário começa batendo.'}`);
    Som.apito('fim');
    this.fimDoLance = () => this.fimDaCobranca(); this.golNoLance = () => { game.goalCounted = true; Som.gol(game.online === this && this.disputa.vez === this.disputa.eu); };
    this.tPen = setTimeout(() => this.proximaCobranca(), 2200);
  }
  proximaCobranca() {
    const D = this.disputa, m = this.m; if (!D || game.online !== this) return;
    const lado = D.vez, meu = lado === D.eu, n = D.feitos[lado], batedor = D.ordem[lado][n % D.ordem[lado].length];
    const [atk, def] = meu ? [game.lineups.us, game.lineups.op] : [game.lineups.op, game.lineups.us];
    // o lance é sempre "de quem ataca": na cobrança do bot o campo é montado do lado dele (o goleiro é o seu)
    const salvo = { L: game.lineups, f: { ...Tactics.forms }, attr: { ...game.attr } };
    game.lineups = { us: atk, op: def }; Tactics.forms.us = atk.form; Tactics.forms.opp = def.form; game.atualizarVazios();
    Object.assign(game.attr, Elenco.attr(atk, def));
    const spec = Penaltis.spec(); spec.sub = meu ? 'disputa de pênaltis · sua cobrança' : 'disputa de pênaltis · o adversário bate';
    game.loadScenario(spec); Penaltis.porBatedor(batedor); game.showBanner();
    this.salvo = salvo; this.semControle = !meu;
    game.feed(m.minute, meu ? 'chance' : 'opp', '', `${n + 1}ª cobrança ${meu ? 'sua' : 'do adversário'}: ${batedor.nomeFalado} vai para a bola.`);
    m.phase = 'play'; game.view = 'play'; game.setBroadcastUI(false);
    if (!meu) this.tPen = setTimeout(() => { if (game.online === this && game.view === 'play' && !game.locked) Penaltis.chuteAutomatico(batedor); }, 1600);
  }
  fimDaCobranca() {
    const D = this.disputa, m = this.m, lado = D.vez, meu = lado === D.eu, gol = !!game.goalCounted;
    game.lineups = this.salvo.L; Tactics.forms.us = this.salvo.f.us; Tactics.forms.opp = this.salvo.f.opp; Object.assign(game.attr, this.salvo.attr); game.atualizarVazios();
    this.semControle = false; game.resetTimer = 0; game.view = 'broadcast'; game.setBroadcastUI(true);
    D.feitos[lado]++; if (gol) D[lado]++;
    m.pen = { eu: D[D.eu], ele: D[D.eu === 'h' ? 'a' : 'h'] };
    game.feed(m.minute, gol ? (meu ? 'usgoal' : 'oppgoal') : (meu ? 'miss' : 'save'), '', `${gol ? 'GOL' : 'PERDEU'}! ${meu ? 'Sua cobrança' : 'Cobrança do adversário'}. Pênaltis: ${game.fora ? m.pen.ele : m.pen.eu} x ${game.fora ? m.pen.eu : m.pen.ele}.`);
    if (gol) game.flash(meu ? 'us' : 'op');
    D.vez = lado === 'h' ? 'a' : 'h';
    if (Penaltis.decidida(D)) {
      this.fimDoLance = null; this.golNoLance = null; const fim = this.disputa; this.disputa = null; this.dispFim = fim;
      m.phase = 'pause'; m.pauseT = 1.2; m.after = () => game.finalWhistle(); return;
    }
    m.phase = 'pen'; this.tPen = setTimeout(() => this.proximaCobranca(), 1500);
  }
}

/* ============================ VOCÊ x OUTRO TÉCNICO ============================ */
class PartidaPvP extends PartidaBase {
  constructor(o) {
    super(o);
    this.arbitro = o.souCasa; this.adv = o.adv;                     // adv = participante adversário da sala
    this.canal = null; this.seq = 0; this.ultimoSeq = 0; this.online = new Set();
    this.S = null;                                                  // estado do árbitro
    this.assistindo = false; this.snaps = []; this.semControle = false;
    this.pausaMinha = false; this.pausasRestam = { h: PAUSAS, a: PAUSAS }; this.fase = 'run'; this.pausaAte = 0; this.disputa = null;
    this.penUsado = false; this.lastType = null; this.meuLance = null;
    this.ep = 0; this.sincronizado = false; this.tSync = null;      // ep = "época" do árbitro: quem assume sobe um número e vence conflitos
  }
  get meuLado() { return this.lado(); }
  get ladoDele() { return this.lado() === 'h' ? 'a' : 'h'; }
  /** Time de um lado da sala ('h'/'a') no MEU navegador. */
  timeDe(l) { return l === this.meuLado ? game.lineups.us : game.lineups.op; }

  async comecar() {
    game.startOnlineMatch(this.us, this.op, this.esc, this);
    const m = this.m; m.plan = []; m.total = 0; m.phase = 'run';
    this.canal = criarCanal(modoRede(), `${Sala.codigo}-${this.jogo.id}`, { id: Sala.eu.id, nome: Sala.eu.nome });
    this.canal.aoReceber((t, d) => this.receber(t, d));
    this.canal.aoPresenca(ids => { this.online = ids; this.vigiar(); });
    try { await this.canal.conectar(); } catch (e) { game.feed(0, 'info', '', 'Não foi possível conectar à partida: ' + e.message); }
    this.enviarTatica();                                            // o outro lado recebe a escalação/postura iniciais
    this.enviar('ola', { id: Sala.eu.id });                          // "voltei": se o outro já tem a partida andando, ele responde com o estado (sync)
    const j = Sala.jogoDe(Sala.eu.id), emAndamento = !!(j && j.vivo && j.vivo.min > 0);
    if (this.arbitro) {
      if (!emAndamento) this.iniciarArbitro();                      // partida nova: o mandante começa já
      else this.tSync = setTimeout(() => this.semResposta(), SYNC_ESPERA_MS);   // reconexão: espera o outro dizer em que minuto está
    } else game.feed(0, 'info', '', `Partida contra ${this.adv.nome}: o relógio é controlado pelo mandante.`);
  }
  /** Reconexão do mandante sem ninguém para dar o estado: retoma do último placar/minuto registrado na sala. */
  semResposta() {
    if (game.online !== this || this.m.over || this.sincronizado || !this.arbitro || this.S) return;
    const j = Sala.jogoDe(Sala.eu.id), v = j && j.vivo, m = this.m;
    if (v && v.min > 0) {
      m.minute = v.min; m.clock = v.min; m.home = this.souCasa ? v.hg : v.ag; m.away = this.souCasa ? v.ag : v.hg;
      game.feed(m.minute, 'info', '', `Partida retomada aos ${m.minute} min (${game.placarTxt()}).`); game._hudKey = '';
    }
    this.iniciarArbitro(!!(v && v.min > 0));
  }
  encerrar() {
    document.getElementById('next').style.display = '';
    clearTimeout(this.tVigia); clearTimeout(this.tSync); clearInterval(this.tPlacar);
    if (this.canal) { const c = this.canal; this.canal = null; setTimeout(() => c.sair(), 1500); }
  }
  enviar(t, d) { if (this.canal) this.canal.enviar(t, d); }

  /* ---------------- Árbitro (navegador do mandante): relógio, plano de lances, eventos ---------------- */
  iniciarArbitro(retomada) {
    this.seq = Math.max(this.seq, this.ultimoSeq);                  // os eventos de quem assume continuam a numeração (senão o outro os ignora)
    const S = this.S || (this.S = { min: 0, clock: 0, dur: 90, fase: 'run', ate: 0, plano: [], sorte: { h: Rnd.r(-1.3, 1.3), a: Rnd.r(-1.3, 1.3) },
                                     gh: 0, ga: 0, pausas: { h: PAUSAS, a: PAUSAS }, lance: null, pen: null });
    if (retomada) { S.min = this.m.minute; S.clock = this.m.minute; S.gh = this.souCasa ? this.m.home : this.m.away; S.ga = this.souCasa ? this.m.away : this.m.home; S.fase = 'run'; S.plano = []; }
    this.replanejar();
    this.tPlacar = setInterval(() => { if (game.online === this && !this.m.over) this.reportarPlacar(); }, 2500);
  }
  /** Lances de um lado: força de quem ataca x quem defende, postura de quem ataca (mais/menos lances) e de quem defende (exposta/fechada). */
  qtdLances(l) {
    const att = this.timeDe(l), def = this.timeDe(l === 'h' ? 'a' : 'h');
    const n = Elenco.qtdLances(att, def, this.S.sorte[l], att.postura || 'equilibrada') * (POSTURA_DEFESA[def.postura] || 1);
    return n * Tatica.reducaoAtaque(att) * (1 + 0.6 * (Tatica.exposicao(def) - 1));
  }
  /** Mantém no plano a quantidade certa de lances de cada lado para o tempo que falta (chamado no início e a cada mudança tática). */
  replanejar() {
    const S = this.S; if (!S || S.fase === 'fim' || S.pen) return;
    const ini = S.min + 2, fim = S.dur - 3, total = S.dur === 120 ? 30 : 87 - 3, resta = Util.clamp((fim - S.min) / total, 0, 1);
    for (const l of ['h', 'a']) {
      const base = S.dur === 120 ? this.qtdLances(l) / 3 : this.qtdLances(l);
      const alvo = Math.round(base * resta), meus = S.plano.filter(p => p.lado === l);
      const livre = min => min >= ini && min <= fim && !(min >= 44 && min <= 46) && !(min >= 89 && min <= 91) && !(min >= 104 && min <= 106) && S.plano.every(p => Math.abs(p.min - min) > 3);
      for (let t = 0; meus.length < alvo && t < 120; t++) { const min = Rnd.i(ini, fim); if (livre(min)) { const p = { min, lado: l }; S.plano.push(p); meus.push(p); } }
      while (meus.length > alvo) { const p = meus.splice(Rnd.i(0, meus.length - 1), 1)[0]; S.plano.splice(S.plano.indexOf(p), 1); }
    }
    S.plano.sort((a, b) => a.min - b.min);
  }
  evento(e) { e.seq = ++this.seq; this.enviar('ev', e); this.aplicar(e); }
  tick(dt) {
    const m = this.m; if (!m) return;
    // contagem do aviso "É a sua chance!" e do apito final (a transmissão local não roda o relógio)
    if (m.phase === 'prompt') { m.pauseT -= dt; const cd = m.promptEl && m.promptEl.querySelector('.cd'); if (cd) cd.textContent = Math.max(1, Math.ceil(m.pauseT)); if (m.pauseT <= 0) game.startPlay(); }
    if (m.phase === 'final') { m.pauseT -= dt; if (m.pauseT <= 0) { m.phase = 'end'; game.endMatch(); } }
    if (this.fase === 'pausa' || this.fase === 'intervalo') this.mostrarPausa();
    if (!this.arbitro || !this.S) return;
    const S = this.S, agora = performance.now();
    if (S.fase === 'run') {
      S.clock = Math.min(S.dur, S.clock + dt / CFG.BC_MIN_SEC);
      while (S.fase === 'run' && S.min < Math.floor(S.clock)) { S.min++; this.minutoArbitro(S.min); }
    } else if ((S.fase === 'pausa' || S.fase === 'intervalo' || S.fase === 'respiro') && agora >= S.ate) this.retomar();
    else if (S.fase === 'lance' && agora >= S.ate) this.lanceSemResposta();
  }
  minutoArbitro(min) {
    const S = this.S;
    if (min >= S.dur) return this.fimDoTempoArbitro();
    if (min === 45) { S.fase = 'intervalo'; S.ate = performance.now() + INTERVALO_S * 1000; S.prontos = new Set(); return this.evento({ k: 'intervalo', min, s: INTERVALO_S }); }
    if (min === 105 && S.dur === 120) { S.fase = 'respiro'; S.ate = performance.now() + INTERVALO_ET_S * 1000; return this.evento({ k: 'intervaloET', min, s: INTERVALO_ET_S }); }
    if (S.plano.length && S.plano[0].min <= min) {
      const p = S.plano.shift();
      if (!this.ladoConectado(p.lado)) return this.lanceSimulado(p.lado, min);
      S.fase = 'lance'; S.lance = { lado: p.lado, min }; S.ate = performance.now() + LANCE_MAX_S * 1000;
      return this.evento({ k: 'lance', l: p.lado, min });
    }
    const n = this.narracaoArbitro(min);
    this.evento({ k: 'min', min, n });
    for (const c of n) if (c.t === 'cartao' && c.verm && this.ladoConectado(c.l)) this.concederPausa(c.l, true);   // expulsão: o time do expulso ganha a tela do time de graça
  }
  ladoConectado(l) { const id = l === this.meuLado ? Sala.eu.id : this.adv.id; return id === Sala.eu.id || this.online.has(id); }
  /** Narração de um minuto sem lance (os gols só saem dos lances jogados); cartões com o jogador real. */
  narracaoArbitro(min) {
    if (Math.random() > 0.55) return [];
    const k = Rnd.pick(['neutro', 'neutro', 'neutro', 'meio', 'desarme', 'falta', 'falta', 'escanteio', 'chance', 'chance', 'amarelo', 'postura']), l = Rnd.chance(0.5) ? 'h' : 'a';
    if (k === 'amarelo' || (Math.random() < 0.004)) return [this.cartaoArbitro(min, l, k !== 'amarelo')].filter(Boolean);
    if (k === 'postura') { const T = this.timeDe(l); return T.postura === 'equilibrada' ? [{ t: 'neutro', l }] : [{ t: T.postura, l }]; }
    return [{ t: k, l }];
  }
  cartaoArbitro(min, l, direto) {
    const T = this.timeDe(l), p = Rnd.pick(T.tit.filter(q => q.slotPos !== 'GK' && !q.expulso)); if (!p) return null;
    const dois = !direto && p.cj && p.cj.am != null;
    return { t: 'cartao', l, k: p.chave, verm: direto || dois, dois };
  }
  lanceSimulado(l, min) {
    // técnico desconectado: o lance dele é resolvido pela força dos times (como o "Simular" do campeonato)
    const att = this.timeDe(l), def = this.timeDe(l === 'h' ? 'a' : 'h'), A = Elenco.attr(att, def);
    const atk = A.force * 0.2 + A.curve * 0.2 + A.speed * 0.2 + A.dribble * 0.25 + A.pos * 0.15, dfs = A.mark * 0.6 + A.reflex * 0.4;
    const gol = Math.random() < Util.clamp(0.17 * Math.exp(2.2 * (atk - dfs) / 100), 0.03, 0.6);
    this.registrarLance(l, { gol, autor: gol ? (Rnd.pick(Tatica.ativos(att.ata)) || att.tit[0]).chave : null, chave: 'SIMULADO' }, min);
  }
  lanceSemResposta() { const L = this.S.lance; if (L) this.lanceSimulado(L.lado, L.min); }
  /** Resultado de um lance (vindo de quem jogou): placar, evento para os dois e um respiro antes de o relógio voltar. */
  registrarLance(l, r, min) {
    const S = this.S; if (!S || (S.fase !== 'lance' && S.fase !== 'run')) return;
    if (r.gol) { if (l === 'h') S.gh++; else S.ga++; }
    S.lance = null; S.fase = 'respiro'; S.ate = performance.now() + CFG.BC_RESULT_PAUSE * 1000;
    S.min = Math.min(S.dur - 1, (min || S.min) + 1); S.clock = S.min;
    this.evento({ k: 'res', l, min: S.min, gol: !!r.gol, autor: r.autor || null, chave: r.chave || '', nomes: r.nomes || {}, gh: S.gh, ga: S.ga });
  }
  retomar() {
    const S = this.S; if (!S) return;
    const era = S.fase; S.fase = 'run'; S.clock = S.min;
    this.evento({ k: 'retoma', era, min: S.min });
  }
  fimDoTempoArbitro() {
    const S = this.S;
    if (this.ko && S.gh === S.ga) {
      if (S.dur === 90) {
        S.dur = 120; S.fase = 'respiro'; S.ate = performance.now() + INTERVALO_ET_S * 1000;
        this.evento({ k: 'prorrog', min: 90 }); this.replanejar(); return;
      }
      return this.iniciarPenaltisArbitro();
    }
    S.fase = 'fim'; this.evento({ k: 'fim', gh: S.gh, ga: S.ga });
  }
  /* ----- pênaltis: o árbitro chama cada cobrança; o técnico de cada lado bate a sua e assiste a do outro ----- */
  iniciarPenaltisArbitro() {
    const S = this.S;
    S.fase = 'pen'; S.pen = { h: 0, a: 0, feitos: { h: 0, a: 0 }, vez: Rnd.chance(0.5) ? 'h' : 'a', ordem: { h: Penaltis.ordem(this.timeDe('h')).map(p => p.chave), a: Penaltis.ordem(this.timeDe('a')).map(p => p.chave) } };
    this.evento({ k: 'penIni', primeiro: S.pen.vez });
    setTimeout(() => this.chamarCobranca(), 2400);
  }
  chamarCobranca() {
    const S = this.S, P = S && S.pen; if (!P) return;
    const l = P.vez, n = P.feitos[l], k = P.ordem[l][n % P.ordem[l].length];
    S.fase = 'lance'; S.lance = { lado: l, pen: true }; S.ate = performance.now() + 40000;
    if (!this.ladoConectado(l)) { setTimeout(() => this.registrarCobranca(l, Math.random() < 0.74), 1200); return; }
    this.evento({ k: 'penVez', l, n, cobr: k });
  }
  registrarCobranca(l, gol) {
    const S = this.S, P = S && S.pen; if (!P || P.vez !== l) return;
    P.feitos[l]++; if (gol) P[l]++;
    P.vez = l === 'h' ? 'a' : 'h'; S.lance = null; S.fase = 'pen';
    const fim = Penaltis.decidida(P);
    this.evento({ k: 'penRes', l, gol, ph: P.h, pa: P.a, fh: P.feitos.h, fa: P.feitos.a });
    if (fim) { S.fase = 'fim'; setTimeout(() => this.evento({ k: 'fim', gh: S.gh, ga: S.ga, ph: P.h, pa: P.a }), 1500); }
    else setTimeout(() => this.chamarCobranca(), 1800);
  }

  /* ---------------- Mensagens ---------------- */
  receber(t, d) {
    if (!d) return;
    if (t === 'ev') { if (!this.arbitro && d.seq > this.ultimoSeq) { this.ultimoSeq = d.seq; this.aplicar(d); } return; }
    if (t === 'tat') { if (d.l !== this.meuLado) this.aplicarTaticaDele(d); return; }
    if (t === 'spec') { if (d.l !== this.meuLado) this.specDele(d); return; }
    if (t === 'snap') { if (this.assistindo) this.receberFoto(d); return; }
    if (t === 'ola') { if (d.id === this.adv.id) this.advVoltou(); return; }
    if (t === 'sync') { this.aplicarSync(d); return; }
    if (!this.arbitro) return;
    const S = this.S; if (!S) return;
    if (t === 'fimLance') { if (S.lance && S.lance.lado === d.l) { if (S.lance.pen) this.registrarCobranca(d.l, !!d.gol); else this.registrarLance(d.l, d, S.lance.min); } return; }
    if (t === 'pedePausa') return this.concederPausa(d.l);
    if (t === 'retomar') { if ((S.fase === 'pausa' && S.pausaDe === d.l) || S.fase === 'intervalo') { if (S.fase === 'intervalo') { S.prontos.add(d.l); if (S.prontos.size < 2) return; } this.retomar(); } return; }
  }
  /* ---------------- Reconexão: o outro técnico saiu e voltou (recarregou a página, caiu a internet...) ---------------- */
  /** O outro avisou que (re)entrou. Quem tem a partida andando passa o estado; se eu não era o árbitro, assumo (ele perdeu o relógio). */
  advVoltou() {
    if (game.online !== this || this.m.over) return;
    if (this.assistindo) this.sairDoLance();                         // o lance que eu via foi interrompido: volta para a narração
    const andando = this.m.minute > 0 || this.ultimoSeq > 0 || (this.S && this.seq > 0);
    if (!andando) return;                                            // início normal da partida: nada a recuperar
    if (!this.arbitro) {
      this.arbitro = true; this.ep++;
      game.feed(this.m.minute, 'info', '', `${this.adv.nome} reconectou: você assume o relógio da partida.`);
    }
    if (!this.S) this.iniciarArbitro(true);
    this.enviarSync();
    const S = this.S;
    if (S && S.fase === 'lance' && S.lance && S.lance.lado === this.ladoDele) {   // o lance dele se perdeu na queda: refaz o aviso para ele jogar de novo
      S.ate = performance.now() + LANCE_MAX_S * 1000; this.evento({ k: 'lance', l: S.lance.lado, min: S.lance.min });
    }
  }
  enviarSync() {
    const S = this.S; if (!S) return;
    this.enviarTatica();
    this.enviar('sync', { ep: this.ep, seq: this.seq, min: S.min, dur: S.dur, gh: S.gh, ga: S.ga, fase: S.fase, pausas: { ...S.pausas },
                          resta: Math.max(0, Math.round(S.ate - performance.now())) });
  }
  /** Recebi o estado de quem está com o relógio: acerto minuto, placar, pausas e fase e passo a só acompanhar. */
  aplicarSync(d) {
    const m = this.m; if (game.online !== this || m.over) return;
    if (this.arbitro && this.S && !(d.ep > this.ep)) return;        // eu continuo mandando (a minha época é igual ou maior)
    clearTimeout(this.tSync); this.sincronizado = true;
    if (this.arbitro) { this.arbitro = false; this.S = null; clearInterval(this.tPlacar); }
    this.ep = d.ep; this.ultimoSeq = Math.max(this.ultimoSeq, d.seq);
    m.minute = Math.max(m.minute, d.min); m.clock = m.minute; if (d.dur) m.dur = d.dur;
    m.home = this.souCasa ? d.gh : d.ga; m.away = this.souCasa ? d.ga : d.gh;
    this.pausasRestam = { ...d.pausas };
    if (d.fase === 'pausa' || d.fase === 'intervalo') { this.fase = d.fase; this.pausaAte = performance.now() + d.resta; m.phase = 'pause'; if (d.fase === 'intervalo') this.abrirTaticaLivre('INTERVALO'); }
    else { this.fase = 'run'; if (m.phase !== 'prompt' && m.phase !== 'play') m.phase = 'run'; }
    game.feed(m.minute, 'info', '', `Você reconectou: partida em ${m.minute} min, ${game.placarTxt()}.`); game._hudKey = '';
  }
  /** gratis = pausa por expulsão: o time do expulso reorganiza a equipe sem gastar um dos tempos técnicos. */
  concederPausa(l, gratis) {
    const S = this.S; if (!S || S.fase !== 'run' || (!gratis && S.pausas[l] <= 0)) return;
    if (!gratis) S.pausas[l]--;
    S.fase = 'pausa'; S.pausaDe = l; S.ate = performance.now() + PAUSA_S * 1000;
    this.evento({ k: 'pausa', l, s: PAUSA_S, restam: { ...S.pausas }, gratis: !!gratis });
  }
  /** Aplica um evento do árbitro no meu navegador (o árbitro aplica os próprios também). */
  aplicar(e) {
    const m = this.m; if (!m || m.over) return;
    const meu = e.l === this.meuLado, cx = game.cx, lado = meu ? 'us' : 'op';
    if (e.min != null && e.k !== 'res') { m.minute = Math.max(m.minute, e.min); m.clock = m.minute; }
    switch (e.k) {
      case 'min': {
        this.fase = 'run'; if (m.phase !== 'prompt' && m.phase !== 'play') m.phase = 'run';
        game.minutoTatico(e.min, false);
        for (const n of e.n || []) this.narrar(e.min, n);
        break;
      }
      case 'intervalo': {
        this.fase = 'intervalo'; this.pausaAte = performance.now() + e.s * 1000; m.phase = 'pause';
        if (game.lineups) { Tatica.intervalo(game.lineups.us); Tatica.intervalo(game.lineups.op); }
        game.feed(45, 'info', '', `FIM DO PRIMEIRO TEMPO! Intervalo de ${e.s} s: ${game.placarTxt()}. Dá para mexer no time sem gastar pausa.`); Som.apito('intervalo');
        this.abrirTaticaLivre('INTERVALO');
        break;
      }
      case 'intervaloET': game.feed(e.min, 'info', '', `Fim do 1º tempo da prorrogação: ${game.placarTxt()}.`); this.fase = 'intervalo'; this.pausaAte = performance.now() + e.s * 1000; m.phase = 'pause'; Som.apito('intervalo'); break;
      case 'prorrog': m.dur = 120; this.fase = 'intervalo'; this.pausaAte = performance.now() + INTERVALO_ET_S * 1000; m.phase = 'pause'; game.feed(90, 'info', '', `FIM DO TEMPO NORMAL: ${game.placarTxt()}. Vai ter PRORROGAÇÃO: mais 30 minutos!`); Som.apito('intervalo'); break;
      case 'retoma': {
        this.fase = 'run'; m.phase = 'run';
        if (this.pausaMinha || (Painel.aberta() && Painel.ctx)) { this.pausaMinha = false; this.fecharPainel(); }
        if (e.era === 'intervalo') { game.feed(e.min, 'info', '', e.min >= 90 ? 'Rola a bola na PRORROGAÇÃO!' : e.min > 90 ? 'Começa o 2º tempo da prorrogação!' : 'ROLA A BOLA para o segundo tempo!'); Som.apito('curto'); }
        if (e.era === 'pausa') game.feed(e.min, 'info', '', 'Fim do tempo técnico: o jogo recomeça.');
        break;
      }
      case 'pausa': {
        this.pausasRestam = e.restam; this.fase = 'pausa'; this.pausaAte = performance.now() + e.s * 1000; m.phase = 'pause';
        game.feed(m.minute, 'tat', '', e.gratis
          ? `${cx.club(lado)} reorganiza o time depois da expulsão (${e.s} s, não gasta tempo técnico).`
          : `TEMPO TÉCNICO de ${cx.club(lado)} (${e.s} s). Pausas restantes: ${cx.club('us')} ${this.pausasRestam[this.meuLado]}, ${cx.club('op')} ${this.pausasRestam[this.ladoDele]}.`, false, meu ? 'us' : 'op');
        if (meu) { this.pausaMinha = true; this.abrirPainelPartida(e.gratis ? 'JOGADOR A MENOS' : 'TEMPO TÉCNICO'); if (e.gratis) { Painel.avisar(`Você perdeu um jogador. Tem ${e.s} s para reorganizar o time; não conta como tempo técnico.`, 'warn'); Painel.render(); } }
        break;
      }
      case 'lance': this.fase = 'lance'; if (meu) this.meuLanceComeca(e.min); break;                 // o lance do rival é anunciado pelo spec (specDele)
      case 'res': this.resultadoLance(e); break;
      case 'penIni': {
        this.disputa = { h: 0, a: 0 }; m.pen = { eu: 0, ele: 0 }; m.phase = 'pen'; m.minute = m.dur || 120;
        game.feed(m.minute, 'info', '', `FIM DA PRORROGAÇÃO: ${game.placarTxt()}. A vaga vai ser decidida nos PÊNALTIS! ${e.primeiro === this.meuLado ? 'Você começa batendo.' : `${this.adv.nome} começa batendo.`}`); Som.apito('fim');
        break;
      }
      case 'penVez': {
        const T = this.timeDe(e.l), p = T.elenco.find(q => q.chave === e.cobr) || T.tit[0];
        game.feed(m.minute, meu ? 'chance' : 'opp', '', `${e.n + 1}ª cobrança ${meu ? 'sua' : 'de ' + this.adv.nome}: ${p.nomeFalado} vai para a bola.`);
        if (meu) this.minhaCobranca(p);
        break;
      }
      case 'penRes': {
        if (this.assistindo) this.sairDoLance();
        m.pen = { eu: this.souCasa ? e.ph : e.pa, ele: this.souCasa ? e.pa : e.ph };
        game.feed(m.minute, e.gol ? (meu ? 'usgoal' : 'oppgoal') : (meu ? 'miss' : 'save'), '', `${e.gol ? 'GOL' : 'PERDEU'}! ${meu ? 'Sua cobrança' : 'Cobrança de ' + this.adv.nome}. Pênaltis: ${game.fora ? m.pen.ele : m.pen.eu} x ${game.fora ? m.pen.eu : m.pen.ele}.`);
        if (e.gol) { game.flash(meu ? 'us' : 'op'); Som.gol(meu); }
        break;
      }
      case 'fim': {
        if (this.assistindo) this.sairDoLance();
        this.disputa = null; this.fecharPainel();
        m.home = this.souCasa ? e.gh : e.ga; m.away = this.souCasa ? e.ga : e.gh;
        if (e.ph != null) m.pen = { eu: this.souCasa ? e.ph : e.pa, ele: this.souCasa ? e.pa : e.ph };
        this.fase = 'fim'; m.minute = game.durMin(); game.finalWhistle();
        break;
      }
    }
    game._hudKey = '';
  }
  /** Linha de narração de um minuto (cada navegador escolhe a frase; os fatos são os mesmos). */
  narrar(min, n) {
    const meu = n.l === this.meuLado, cx = game.cx, say = arr => cx.fmt(Rnd.pick(arr));
    switch (n.t) {
      case 'neutro': game.feed(min, meu ? 'us' : 'opp', '', say(meu ? Narracao.US : Narracao.OPP)); break;
      case 'meio': game.feed(min, 'neutral', '', say(Narracao.MID)); break;
      case 'desarme': game.feed(min, 'neutral', '', say(meu ? Narracao.DESARME_US : Narracao.DESARME_OPP), false, meu ? 'us' : 'op'); break;
      case 'falta': Som.apito('curto'); game.feed(min, 'neutral', '', say(meu ? Narracao.FOUL_OPP : Narracao.FOUL_US), false, meu ? 'us' : 'op'); break;
      case 'escanteio': game.feed(min, 'corner', '', say(meu ? Narracao.CORNER_US : Narracao.CORNER_OPP), false, meu ? 'us' : 'op'); break;
      case 'chance': game.feed(min, meu ? 'us' : 'save', '', say(meu ? Narracao.US_WASTE : Narracao.SAVE), false, meu ? 'us' : 'op'); break;
      case 'ofensiva': game.feed(min, meu ? 'us' : 'opp', '', meu ? cx.fmt('{U} adiantado, com muita gente no ataque: o time ganha espaço, mas deixa a defesa exposta.') : say(Narracao.CONTRA_OPP)); break;
      case 'defensiva': game.feed(min, meu ? 'neutral' : 'opp', '', meu ? say(Narracao.FECHADO_US) : cx.fmt('{O} recuado em duas linhas: difícil achar espaço.'), false, meu ? 'us' : 'op'); break;
      case 'cartao': this.aplicarCartao(min, n); break;
    }
  }
  aplicarCartao(min, n) {
    const meu = n.l === this.meuLado, T = this.timeDe(n.l), p = T.elenco.find(q => q.chave === n.k); if (!p || p.expulso) return;
    const cx = game.cx, side = meu ? 'us' : 'opp', c = this.m.cards[side];
    Som.apito('curto');
    if (n.verm) {
      c.r++; if (n.dois) c.y++; p.expulso = true; p.cj = { ...(p.cj || {}), verm: min };
      game.feed(min, 'red', '', cx.fmt(meu ? (n.dois ? Narracao.SECOND_US : Narracao.RED_US) : (n.dois ? Narracao.SECOND_OPP : Narracao.RED_OPP), { X: p.nomeFalado }), false, meu ? 'us' : 'op');
      game.atualizarVazios(); Tatica.recalc(T); Object.assign(game.attr, Elenco.attr(game.lineups.us, game.lineups.op));
      if (meu) game.feed(min, 'tat', '', cx.fmt(Narracao.EXPULSO_US[p.vaga] || Narracao.EXPULSO_US.MEI), false, 'us');
      if (this.arbitro) this.replanejar();
    } else {
      c.y++; p.cj = { am: min };
      game.feed(min, 'yellow', '', cx.fmt(Rnd.pick(Narracao.YELLOW), { X: p.nomeFalado, Y: cx.jog(meu ? 'op' : 'us', 'p') }), false, meu ? 'us' : 'op');
    }
  }

  /* ---------------- Meu lance: eu jogo e o outro assiste ---------------- */
  meuLanceComeca(min) {
    const m = this.m, saldo = m.home - m.away;
    let type = Scenarios.sortear({ saldo, min, postura: Tactics.postura }, this.lastType, this.penUsado);
    if (type === 'penalti') this.penUsado = true;
    this.lastType = type;
    const spec = Scenarios.make(type);
    m.cur = { type, spec, min }; this.meuLance = { min };
    this.enviar('spec', { l: this.meuLado, spec, tipo: type, min, carr: this.portador(spec) });
    const car = spec.attackers[0], real = Elenco.porSlot(game.lineups.us, car.pos, car.slot && car.slot.x);
    m.phase = 'prompt'; m.pauseT = CFG.BC_AUTO_DELAY;
    m.promptEl = game.feed(min, 'chance', '', game.cx.fmt(Narracao.HEAD[type] || 'É a sua chance!', { C: real ? real.nomeFalado : 'o camisa ' + car.num }), true);
    this.zerarFotos();
  }
  portador(spec) { const c = spec.attackers[0], r = Elenco.porSlot(game.lineups.us, c.pos, c.slot && c.slot.x); return r ? r.nomeFalado : ''; }
  minhaCobranca(p) {
    const spec = Penaltis.spec(); spec.sub = 'disputa de pênaltis · sua cobrança';
    this.enviar('spec', { l: this.meuLado, spec, tipo: 'penalti', min: this.m.minute, cobr: p.chave, pen: true });
    this.meuLance = { pen: true, p };
    setTimeout(() => {
      if (game.online !== this) return;
      game.loadScenario(spec); Penaltis.porBatedor(p); game.showBanner();
      this.m.phase = 'play'; game.view = 'play'; game.setBroadcastUI(false); this.zerarFotos();
    }, 900);
  }
  golNoLance() { game.goalCounted = true; Som.gol(true); }
  /** Fim do MEU lance (gancho de afterPlay): manda o resultado ao árbitro e volta para a transmissão. */
  fimDoLance(skipped) {
    const m = this.m; if (!this.meuLance) return;
    const gol = !!game.goalCounted, nm = e => e && e.real ? e.real.nomeFalado : e && e.num != null ? 'camisa ' + e.num : '';
    const autor = gol ? ((game.shooter && game.shooter.real) || (game.player && game.player.real) || null) : null;
    const r = { l: this.meuLado, gol, autor: autor ? autor.chave : null, chave: skipped ? 'PULOU' : (game.msg ? game.msg.text : ''),
                nomes: { S: nm(game.shooter || game.player), C: nm(game.player), T: nm(game.tackler), R: nm(game.offsideP || game.player) } };
    this.enviar('snap', this.foto(true));
    const pen = this.meuLance.pen; this.meuLance = null;
    game.resetTimer = 0; game.cansacoDoLance(); game.view = 'broadcast'; game.setBroadcastUI(true); m.phase = 'pause';
    if (pen) { if (this.arbitro) this.registrarCobranca(this.meuLado, gol); else this.enviar('fimLance', r); return; }
    const st = m.stats[m.cur.type] || (m.stats[m.cur.type] = { plays: 0, goals: 0 }); st.plays++; if (gol) st.goals++; m.plays++;
    if (this.arbitro) this.registrarLance(this.meuLado, r, this.S.lance ? this.S.lance.min : m.minute); else this.enviar('fimLance', r);
  }
  resultadoLance(e) {
    const m = this.m, meu = e.l === this.meuLado, cx = game.cx;
    if (this.assistindo) this.sairDoLance();
    m.home = this.souCasa ? e.gh : e.ga; m.away = this.souCasa ? e.ga : e.gh; m.minute = e.min; m.clock = e.min; m.phase = 'pause';
    const T = this.timeDe(e.l), autor = e.autor ? T.elenco.find(p => p.chave === e.autor) : null;
    if (e.gol) {
      m.log.push({ min: e.min, text: autor ? `Gol de ${autor.nome}` : (meu ? 'Gol do seu time' : 'Gol do adversário'), us: meu, scorer: autor ? autor.nome : null });
      if (meu) m.goalsUs++;
      game.feed(e.min, meu ? 'usgoal' : 'oppgoal', '', meu ? `GOOOL! ${autor ? autor.nomeFalado : 'Seu time'} marca para ${cx.club('us')}! ${game.placarTxt()}.`
                                                         : `GOL DO ${cx.club('op').toUpperCase()}! ${autor ? autor.nomeFalado : 'O rival'} marca. ${game.placarTxt()}.`);
      game.flash(meu ? 'us' : 'op'); if (!meu) { Som.gol(false); const el = document.getElementById('bc'); el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); }
    } else if (e.chave === 'SIMULADO') game.feed(e.min, meu ? 'us' : 'save', '', meu ? 'Seu lance foi resolvido pela força dos times: a chance não entrou.' : cx.fmt('{O} ataca, mas a jogada não sai (lance simulado).'), false, meu ? 'us' : 'op');
    else {
      const R = Narracao.RES[e.chave];
      const txt = R ? cx.fmt(R[1].replace(/\{og\}/g, meu ? '{og}' : '{ug}'), e.nomes) : 'A chance se perdeu e o jogo segue.';
      game.feed(e.min, meu ? (R ? R[0] : 'miss') : 'save', '', meu ? txt : `Chance de ${cx.club('op')}: ${txt}`, false, meu ? 'us' : 'op');
    }
  }

  /* ---------------- Lance do outro: assistir ---------------- */
  specDele(d) {
    const m = this.m;
    if (!d.pen) game.feed(m.minute, 'opp', '', `${game.cx.club('op')} no ataque${d.carr ? `: ${d.carr} com a bola` : ''}. Assista ao lance de ${this.adv.nome}.`);
    this.snaps = []; this.relogio = null;
    setTimeout(() => { if (game.online === this && !m.over) this.entrarNoLance(d); }, d.pen ? 900 : CFG.BC_AUTO_DELAY * 1000);
  }
  entrarNoLance(d) {
    const L = game.lineups, f = { ...Tactics.forms };
    game.lineups = { us: L.op, op: L.us }; Tactics.forms.us = f.opp; Tactics.forms.opp = f.us; game.atualizarVazios();
    game.loadScenario(d.spec);                                           // atacantes com a camisa do outro, defensores e goleiro com a sua
    if (d.cobr) { const p = L.op.elenco.find(q => q.chave === d.cobr); if (p) Penaltis.porBatedor(p); }
    game.lineups = L; Tactics.forms.us = f.us; Tactics.forms.opp = f.opp; game.atualizarVazios();
    game.banner = { name: d.pen ? 'PÊNALTIS' : 'LANCE DO ADVERSÁRIO', sub: `${this.adv.nome} está jogando · você assiste`, tac: '', t: 3, dur: 3 };
    this.assistindo = true; this.m.phase = 'play'; game.view = 'play'; game.setBroadcastUI(false); document.getElementById('next').style.display = 'none';
  }
  sairDoLance() {
    this.assistindo = false; this.snaps = []; this.relogio = null; game.msg = null; game.toast = null; game.timeScale = 1; document.getElementById('next').style.display = '';
    game.view = 'broadcast'; game.setBroadcastUI(true);
  }
  /** Foto do lance (quem joga manda ~8 por segundo, e só quando algo se move): posições, bola, câmera lenta, mensagens e chutes. */
  foto(final) {
    const g = game, b = g.ball, P = e => [r1(e.x), r1(e.y), r1(e.vx || 0), r1(e.vy || 0), Math.round((e.facing || 0) * 100) / 100, Math.round(e.gas ?? 100)];
    const k = [];
    const marca = (e, id) => {
      const A = e.estadoAnim;
      if (A && A.kick && !this.kicks.has(A.kick)) { this.kicks.set(A.kick, 1); k.push(id); }
      if (A && A.lanc && !this.kicks.has(A.lanc)) { this.kicks.set(A.lanc, 1); k.push('L' + id); }   // 'L' = arremesso do lateral (com as mãos)
    };
    g.attackers.forEach((a, i) => marca(a, 'a' + i)); g.defenders.forEach((d, i) => marca(d, 'd' + i));
    const K = g.keeper;
    return { t: performance.now(), f: final ? 1 : 0, b: [r1(b.x), r1(b.y), r1(b.z), r1(b.rot || 0), b.state === 'carried' ? 0 : b.state === 'held' ? 2 : 1, r1(b.vx || 0), r1(b.vy || 0)],
             p: g.attackers.indexOf(g.player), A: g.attackers.map(P), D: g.defenders.map(P),
             K: [r1(K.x), r1(K.y), r1(K.vx || 0), Math.round((K.anim || 0) * 100) / 100, K.dir || 1, K.state || 'idle', Math.round((K.facing || 0) * 100) / 100],
             ts: Math.round(g.timeScale * 100) / 100, ar: g.arremesso ? 1 : 0, k, m: g.msg ? { text: g.msg.text, color: g.msg.color, sub: g.msg.sub || '' } : null,
             to: g.toast ? { text: g.toast.text, color: g.toast.color } : null, sc: g.scored && g.goalCounted ? 1 : 0 };
  }
  /** Zera o controle de envio de fotos (início de cada lance meu). */
  zerarFotos() { this.snapT = 0; this.kicks = new WeakMap(); this.ultFoto = null; this.ultEnvio = 0; }
  /** A foto mudou o bastante em relação à última enviada? (posição de qualquer jogador/bola/goleiro, ou qualquer dado "discreto") */
  mudou(f, u) {
    if (!u || f.k.length || f.sc !== u.sc || f.p !== u.p || f.ts !== u.ts || f.ar !== u.ar || f.b[4] !== u.b[4] || f.K[5] !== u.K[5]) return true;
    if (JSON.stringify(f.m) !== JSON.stringify(u.m) || JSON.stringify(f.to) !== JSON.stringify(u.to)) return true;
    const d = (a, b) => Math.abs(a[0] - b[0]) > SNAP_EPS || Math.abs(a[1] - b[1]) > SNAP_EPS;
    if (d(f.b, u.b) || Math.abs(f.b[2] - u.b[2]) > SNAP_EPS || d(f.K, u.K)) return true;
    for (let i = 0; i < f.A.length; i++) if (d(f.A[i], u.A[i])) return true;
    for (let i = 0; i < f.D.length; i++) if (d(f.D[i], u.D[i])) return true;
    return false;
  }
  aposQuadro(dt) {
    if (!this.meuLance || this.assistindo || game.view !== 'play') return;
    this.snapT = (this.snapT || 0) + dt;
    if (this.snapT < 1 / SNAP_HZ) return;
    this.snapT = 0;
    const f = this.foto(false), agora = performance.now();
    // Mudança de verdade -> manda; parado -> só uma foto "de vida" de tempos em tempos (o espectador mantém a última pose)
    if (this.mudou(f, this.ultFoto) || agora - this.ultEnvio >= SNAP_PARADO) { this.ultFoto = f; this.ultEnvio = agora; this.enviar('snap', f); }
  }
  /** Chegou uma foto do outro lado: guarda e atualiza o relógio e o buffer adaptativo de quem assiste. */
  receberFoto(d) {
    const rx = performance.now(), S = this.snaps;
    let R = this.relogio;
    if (!R || rx - R.ult > 1500) R = this.relogio = { off: rx - d.t, ult: rx, media: 1000 / SNAP_HZ, desvio: 20, atraso: Math.max(ATRASO_MIN, 1.5 * (1000 / SNAP_HZ)) };
    else {
      // "off" = diferença entre o relógio de lá e o daqui, acompanhando as fotos mais rápidas: cai na hora quando chega uma foto
      // mais cedo e sobe só 3% da diferença por foto, então um atraso pontual da rede não puxa o relógio, e um atraso duradouro é absorvido
      const o = rx - d.t; R.off = o < R.off ? o : R.off + (o - R.off) * 0.03;
      const gap = rx - R.ult;
      if (gap < SNAP_PARADO * 1.6) { const e = Math.abs(gap - R.media); R.media += (gap - R.media) * 0.1; R.desvio += (e - R.desvio) * 0.1; }
      R.ult = rx;
    }
    R.ult = rx; R.alvoAtraso = Util.clamp(1.5 * R.media + 3 * R.desvio, ATRASO_MIN, ATRASO_MAX);
    S.push({ ...d, rx }); if (S.length > 60) S.shift();
  }
  /** Quadro de quem ASSISTE: interpola as duas fotos em volta de "agora - atraso" e aplica no campo local (sem física). */
  quadro(dt) {
    const S = this.snaps, R = this.relogio; if (!S.length || !R) return;
    R.atraso += (R.alvoAtraso - R.atraso) * Math.min(1, dt * 2);      // o buffer cresce/encolhe devagar, sem pulos visíveis
    const alvo = performance.now() - R.off - R.atraso, ultima = S[S.length - 1];
    let a = S[0], b = S[0];
    for (let i = 0; i < S.length; i++) { if (S[i].t <= alvo) a = S[i]; if (S[i].t >= alvo) { b = S[i]; break; } b = S[i]; }
    const u = b.t > a.t ? Util.clamp((alvo - a.t) / (b.t - a.t), 0, 1) : 1, L = (x, y) => x + (y - x) * u;
    // Se a próxima foto atrasou (alvo passou da última), projeta o movimento pela velocidade por um tempinho (em segundos do jogo)
    const ex = b === ultima && alvo > ultima.t ? Math.min(alvo - ultima.t, EXTRAPOLA_MAX) / 1000 * (ultima.ts || 1) : 0;
    const g = game, aplica = (e, pa, pb) => { if (!e || !pa) return; pb = pb || pa; e.x = L(pa[0], pb[0]) + pb[2] * ex; e.y = L(pa[1], pb[1]) + pb[3] * ex; e.vx = L(pa[2], pb[2]); e.vy = L(pa[3], pb[3]); e.facing = pb[4]; e.gas = pb[5]; };
    g.attackers.forEach((e, i) => aplica(e, a.A[i], b.A[i])); g.defenders.forEach((e, i) => aplica(e, a.D[i], b.D[i]));
    const K = g.keeper; K.x = L(a.K[0], b.K[0]) + b.K[2] * ex; K.y = L(a.K[1], b.K[1]); K.vx = b.K[2]; K.anim = b.K[3]; K.dir = b.K[4]; K.state = b.K[5]; K.facing = b.K[6];
    const bl = g.ball, livre = b.b[4] === 1;
    bl.x = L(a.b[0], b.b[0]) + (livre ? (b.b[5] || 0) * ex : 0); bl.y = L(a.b[1], b.b[1]) + (livre ? (b.b[6] || 0) * ex : 0); bl.z = L(a.b[2], b.b[2]); bl.rot = b.b[3]; bl.state = ['carried', 'free', 'held'][b.b[4]] || 'free';
    if (b.p >= 0 && g.attackers[b.p]) g.player = g.attackers[b.p];
    g.timeScale = b.ts; g.arremesso = !!b.ar;                       // lateral: só quem ainda segura a bola com as mãos aparece com os braços para cima
    if (bl.state === 'free' && (g.path.length === 0 || Math.hypot(bl.x - g.path[g.path.length - 1].x, bl.y - g.path[g.path.length - 1].y) > 4)) g.path.push({ x: bl.x, y: bl.y });
    for (const s of S) if (s.t <= alvo && s.k && s.k.length && !s.kUsado) {
      s.kUsado = true;
      for (const id0 of s.k) {
        const mao = id0[0] === 'L', id = mao ? id0.slice(1) : id0;
        const e = id[0] === 'a' ? g.attackers[+id.slice(1)] : g.defenders[+id.slice(1)];
        if (e) { if (mao) { Visual.lancar(e); Som.chute(0.15); } else { Visual.chute(e); Som.chute(0.5); } }
      }
    }
    if (b.m && !g.msg) g.msg = { ...b.m, age: 0 }; if (g.msg) g.msg.age += dt;
    g.toast = b.to ? { ...b.to, t: 1 } : null;
    if (b.sc && !g.scored) { g.scored = true; g.goalCounted = true; }
    if (g.banner) { g.banner.t -= dt; if (g.banner.t <= 0) g.banner = null; }
  }

  /* ---------------- Tática: 3 pausas de 20 s por time; intervalo livre ---------------- */
  podeTatica(m) { return !m.over && !this.disputa && (this.fase === 'intervalo' || (this.fase === 'run' && m.phase === 'run' && this.pausasRestam[this.meuLado] > 0)); }
  abrirTatica() {
    const m = this.m; if (!this.podeTatica(m)) return;
    if (this.fase === 'intervalo') return this.abrirTaticaLivre('INTERVALO');
    if (this.arbitro) this.concederPausa(this.meuLado); else this.enviar('pedePausa', { l: this.meuLado });
  }
  abrirTaticaLivre(rot) { this.abrirPainelPartida(rot); }
  /** No PvP a abertura vem do árbitro (evento 'pausa' gratuito): o hook do game não faz nada aqui. */
  taticaForcada() {}
  abrirPainelPartida(rot) {
    this.abrirPainel(`AO VIVO · ${String(this.m.minute).padStart(2, '0')}' · ${rot} · <b id="on-pausa-t" class="on-tt-timer">--</b> s`, () => {
      // fechar a tela: devolve a pausa (ou marca pronto no intervalo)
      if (this._fechandoPorEvento) return;
      if (this.arbitro) { const S = this.S; if (S && S.fase === 'pausa' && S.pausaDe === this.meuLado) this.retomar(); else if (S && S.fase === 'intervalo') { S.prontos.add(this.meuLado); if (S.prontos.size >= 2) this.retomar(); } }
      else this.enviar('retomar', { l: this.meuLado });
    });
    game.menuOpen = false;                                       // a tela por cima não pausa nada: quem manda no relógio é o árbitro
  }
  fecharPainel() { if (Painel.aberta() && Painel.ctx) { this._fechandoPorEvento = true; Painel.fechar(); this._fechandoPorEvento = false; game.menuOpen = false; } }
  mostrarPausa() {
    const el = document.getElementById('on-pausa-t'), s = Math.max(0, Math.ceil((this.pausaAte - performance.now()) / 1000));
    if (el) el.textContent = s;
  }
  periodo(m, min) {
    if (this.disputa) return 'PÊNALTIS';
    if (this.assistindo) return 'LANCE DO RIVAL';
    if (this.fase === 'pausa') return `TEMPO TÉCNICO ${Math.max(0, Math.ceil((this.pausaAte - performance.now()) / 1000))}s`;
    if (this.fase === 'intervalo') return `INTERVALO ${Math.max(0, Math.ceil((this.pausaAte - performance.now()) / 1000))}s`;
    if (m.over || m.phase === 'final' || m.phase === 'end') return 'FIM DE JOGO';
    return min > 90 ? 'PRORROGAÇÃO' : null;
  }
  /** Mudança no meu time (formação, postura, substituição): vale nos meus lances e chega ao outro lado. */
  taticaMudou() {
    const L = game.lineups.us; Tactics.forms.us = L.form; Tactics.postura = L.postura || 'equilibrada';
    this.enviarTatica();
    if (this.arbitro) this.replanejar();
  }
  enviarTatica() {
    const L = game.lineups.us; if (!L) return;
    this.enviar('tat', { l: this.meuLado, form: L.form, postura: L.postura || 'equilibrada', tit: Object.fromEntries([...L.slots].map(([k, p]) => [k, p.chave])),
                         en: Object.fromEntries(L.elenco.map(p => [p.chave, Math.round(p.energia)])), subs: game.tj ? game.tj.subs : 0,
                         log: (game.match && game.match.subsLog || []).slice(-1) });
  }
  aplicarTaticaDele(d) {
    const T = game.lineups.op, porChave = new Map(T.elenco.map(p => [p.chave, p])), mapa = new Map();
    for (const [slot, k] of Object.entries(d.tit || {})) { const p = porChave.get(k); if (p) mapa.set(slot, p); }
    if (Tatica.FORMACOES.includes(d.form) && mapa.size === Tatica.slots(d.form).length) Tatica.escalar(T, d.form, mapa);
    for (const [k, e] of Object.entries(d.en || {})) { const p = porChave.get(k); if (p) p.energia = e; }
    const mudouPostura = T.postura !== d.postura; T.postura = d.postura;
    Tactics.forms.opp = T.form; game.atualizarVazios(); Tatica.recalc(T); Object.assign(game.attr, Elenco.attr(game.lineups.us, T));
    const sub = d.log && d.log[0];
    if (sub && sub.text !== this._ultimaSubDele) { this._ultimaSubDele = sub.text; game.feed(this.m.minute, 'sub', '', sub.text.replace(/^SUBSTITUIÇÃO/, `SUBSTITUIÇÃO em ${game.cx.club('op')}`), false, 'op'); }
    if (mudouPostura && this.m.minute > 0) game.feed(this.m.minute, 'tat', '', `MUDANÇA TÁTICA: ${game.cx.club('op')} passa a jogar na postura ${(Tatica.POSTURAS[d.postura] || {}).nome || d.postura}.`, false, 'op');
    if (this.arbitro) this.replanejar();
  }

  /* ---------------- Conexão do outro técnico ---------------- */
  vigiar() {
    clearTimeout(this.tVigia);
    if (this.online.has(this.adv.id) || this.m.over) return;
    clearTimeout(this.tAssiste);
    if (this.assistindo) this.tAssiste = setTimeout(() => { if (game.online === this && this.assistindo && !this.online.has(this.adv.id)) this.sairDoLance(); }, 3000);   // não fica preso numa imagem parada
    this.tVigia = setTimeout(() => {
      if (this.online.has(this.adv.id) || this.m.over || game.online !== this) return;
      if (this.assistindo) this.sairDoLance();
      if (!this.arbitro) {                                         // o mandante caiu: assumo o relógio de onde parou
        this.arbitro = true; this.ep++; game.feed(this.m.minute, 'info', '', `${this.adv.nome} desconectou: você assume a partida e os lances dele passam a ser simulados.`);
        this.iniciarArbitro(true);
      } else game.feed(this.m.minute, 'info', '', `${this.adv.nome} desconectou: os lances dele passam a ser simulados.`);
    }, 8000);
  }
  fimDaPartida() {
    if (this.arbitro) this.reportarResultado();
    else if (!this.relEnviado) { this.relEnviado = true; Sala.acao({ tipo: 'estadoJogo', rel: relatorio(game.lineups.us) }); }   // o árbitro manda o resultado; eu mando a energia e os cartões do meu time
    this.encerrar();
  }
}

/* ------------------------------ Entrada (chamada pela tela online) ------------------------------ */
/**
 * Começa a minha partida da rodada. o = { jogo, souCasa, us, op, esc: { us, op }, ko, rotulo, adv (participante humano ou null), aoSair }.
 */
function iniciarPartidaOnline(o) {
  $id('menu').classList.remove('show');
  const P = o.adv ? new PartidaPvP(o) : new PartidaBot(o);
  P.comecar();
  return P;
}
const $id = id => document.getElementById(id);

export { iniciarPartidaOnline, PartidaBot, PartidaPvP, Penaltis };
