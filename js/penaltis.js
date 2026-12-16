/**
 * penaltis.js — DISPUTA DE PÊNALTIS JOGÁVEL (carreira/campeonato e torneio online contra bot).
 *
 * Você bate as suas cobranças e assiste o adversário bater (o goleiro é controlado pelo jogo).
 * Enquanto a disputa acontece ela fica em `game.disputa`, e o Game a consulta:
 *   - golNoLance()      o gol da cobrança não entra no placar da partida;
 *   - fimDaCobranca()   registra a cobrança e chama a próxima (ou o apito final);
 *   - semControle       true na cobrança do adversário (o jogador só assiste).
 * O resultado fica em match.pen = { eu, ele }.
 */
import { Scenarios, Tactics, CFG, Rnd, Util, M } from './motor-campo.js';
import { Elenco } from './campeonato.js';
import { Som } from './audio.js';

export const Penaltis = {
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
  porBatedor(game, p) {
    const a = game.player; a.real = p; a.visual = p.visual; a.num = p.num;
  },
  /** Chute do bot (ou de quem caiu): mira um canto (às vezes o meio), força e erro pela qualidade do batedor. */
  chuteAutomatico(game, p) {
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

export class Disputa {
  /** meuLado: 'h' ou 'a' (mandante ou visitante). */
  constructor(game, meuLado) {
    this.game = game; this.eu = meuLado; this.ele = meuLado === 'h' ? 'a' : 'h';
    this.h = 0; this.a = 0; this.feitos = { h: 0, a: 0 }; this.vez = Rnd.chance(0.5) ? 'h' : 'a';
    this.ordem = { [this.eu]: Penaltis.ordem(game.lineups.us), [this.ele]: Penaltis.ordem(game.lineups.op) };
    this.salvo = null; this.timer = null; this.semControle = false;
  }
  get minhaVez() { return this.vez === this.eu; }

  comecar() {
    const g = this.game, m = g.match;
    m.phase = 'pen'; m.clock = m.minute = g.durMin(); m.pen = { eu: 0, ele: 0 };
    const fim = g.durMin() === 120 ? 'FIM DA PRORROGAÇÃO' : 'FIM DE JOGO';
    g.feed(m.minute, 'info', '', `${fim}: ${g.placarTxt()}. A vaga vai ser decidida nos PÊNALTIS! ${this.minhaVez ? 'Você começa batendo.' : 'O adversário começa batendo.'}`);
    Som.apito('fim');
    this.agendar(2200, () => this.proximaCobranca());
  }
  /** setTimeout que espera o menu fechar (e o celular voltar em pé) fora do online, onde o jogo não pausa. */
  agendar(ms, fn) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      const g = this.game; if (g.disputa !== this) return;
      if (!g.online && (g.menuOpen || g.girar)) return this.agendar(300, fn);
      fn();
    }, ms);
  }
  proximaCobranca() {
    const g = this.game, m = g.match, meu = this.minhaVez, n = this.feitos[this.vez], batedor = this.ordem[this.vez][n % this.ordem[this.vez].length];
    const [atk, def] = meu ? [g.lineups.us, g.lineups.op] : [g.lineups.op, g.lineups.us];
    // o lance é sempre "de quem ataca": na cobrança do adversário o campo é montado do lado dele (o goleiro é o seu)
    this.salvo = { L: g.lineups, f: { ...Tactics.forms }, attr: { ...g.attr } };
    g.lineups = { us: atk, op: def }; Tactics.forms.us = atk.form; Tactics.forms.opp = def.form || Elenco.FORM; g.atualizarVazios();
    Object.assign(g.attr, Elenco.attr(atk, def));
    const spec = Penaltis.spec(); spec.sub = meu ? 'disputa de pênaltis · sua cobrança' : 'disputa de pênaltis · o adversário bate';
    g.loadScenario(spec); Penaltis.porBatedor(g, batedor); g.showBanner();
    this.semControle = !meu;
    g.feed(m.minute, meu ? 'chance' : 'opp', '', `${n + 1}ª cobrança ${meu ? 'sua' : 'do adversário'}: ${batedor.nomeFalado} vai para a bola.`);
    m.phase = 'play'; g.view = 'play'; g.setBroadcastUI(false);
    if (!meu) {
      const chutar = () => { if (g.view === 'play' && !g.locked) Penaltis.chuteAutomatico(g, batedor); };
      this.agendar(1600, chutar);
    }
  }
  golNoLance() { this.game.goalCounted = true; Som.gol(this.minhaVez); }
  /** Devolve as escalações e os atributos ao seu lado. */
  restaurar() {
    const g = this.game, s = this.salvo; if (!s) return;
    g.lineups = s.L; Tactics.forms.us = s.f.us; Tactics.forms.opp = s.f.opp; Object.assign(g.attr, s.attr); g.atualizarVazios();
    this.salvo = null; this.semControle = false;
  }
  fimDaCobranca() {
    const g = this.game, m = g.match, lado = this.vez, meu = this.minhaVez, gol = !!g.goalCounted;
    this.restaurar();
    g.resetTimer = 0; g.view = 'broadcast'; g.setBroadcastUI(true);
    this.feitos[lado]++; if (gol) this[lado]++;
    m.pen = { eu: this[this.eu], ele: this[this.ele] };
    g.feed(m.minute, gol ? (meu ? 'usgoal' : 'oppgoal') : (meu ? 'miss' : 'save'), '', `${gol ? 'GOL' : 'PERDEU'}! ${meu ? 'Sua cobrança' : 'Cobrança do adversário'}. Pênaltis: ${g.fora ? m.pen.ele : m.pen.eu} x ${g.fora ? m.pen.eu : m.pen.ele}.`);
    if (gol) g.flash(meu ? 'us' : 'op');
    this.vez = lado === 'h' ? 'a' : 'h';
    if (Penaltis.decidida(this)) {
      g.disputa = null;
      m.phase = 'pause'; m.pauseT = 1.2; m.after = () => g.finalWhistle(); return;
    }
    m.phase = 'pen'; this.agendar(1500, () => this.proximaCobranca());
  }
  /** Partida abandonada no meio da disputa. */
  cancelar() { clearTimeout(this.timer); this.restaurar(); }
}
