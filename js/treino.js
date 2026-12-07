import { Scenarios, Tactics, TRAIN_ATTR } from './motor-campo.js';
import { Tutorial } from './tutorial.js';

/* =============================================================================
   TREINO + CONFIGURAÇÕES DE GAMEPLAY
     Ajustes : valores de jogabilidade escolhidos pelo jogador (habilidades, defesa rival, formações, ajudas, tipos de lance).
               Ficam salvos no localStorage ('nst_ajustes') e valem no Treino e no Amistoso. Campeonato e Online NÃO usam
               (lá os atributos vêm do elenco real: Elenco.attr).
     Treino  : painel lateral (#cfg) aberto pelo botão CONFIGURAR do treino, rodízio dos tipos de lance marcados e o
               placar da sessão (lances, gols, aproveitamento por tipo). Abrir o painel pausa o treino (game.menuOpen).
   Ligação com o motor (sem mexer em física/controles): o Game chama os ganchos abaixo, instalados por Treino.instalar(game):
     game.trainPick(n)       -> spec do próximo lance do treino (loadTrainingPlay)
     game.aoTreinar()        -> início do treino (startTraining)
     game.aoAmistoso()       -> início do amistoso (startMatch)
     game.aoFimTreino(t, g)  -> fim de cada lance do treino (afterPlay)
   ============================================================================= */

const $ = id => document.getElementById(id);
const CHAVE = 'nst_ajustes';

/** Perfis de dificuldade (o "Fácil" é o mesmo perfil do tutorial). */
const PERFIS = {
  facil:   { ...TRAIN_ATTR },
  padrao:  { force: 70, curve: 60, speed: 60, dribble: 50, pos: 50, reflex: 50, mark: 50, oatk: 60, mdef: 50 },
  dificil: { force: 62, curve: 55, speed: 55, dribble: 45, pos: 45, reflex: 80, mark: 82, oatk: 72, mdef: 45 },
};
const SLIDERS = ['force', 'curve', 'speed', 'dribble', 'pos', 'reflex', 'mark', 'oatk', 'mdef'];

/** Tipos de lance agrupados para o seletor do treino ('treino' = lance para iniciantes 4x1). */
const GRUPOS = [
  ['Aprender', ['treino']],
  ['Velocidade e profundidade', ['contra', 'costas', 'roubada', 'pressao', 'goleiro', 'um_x_um']],
  ['Jogo apoiado', ['entrada', 'posicional', 'fechada', 'bloco', 'diagonal', 'lado', 'isolado']],
  ['Bola na área', ['ponta', 'fundo', 'cabeca', 'escanteio', 'curto', 'arremesso', 'faltaponta']],
  ['Finalização e bola parada', ['rebote', 'longe', 'parada', 'penalti']],
];
/** Preenchimento do trilho do slider até o valor atual (CSS usa --v). */
const pintar = s => s.style.setProperty('--v', ((s.value - s.min) / (s.max - s.min) * 100).toFixed(1) + '%');
const ROTULO = t => t === 'treino' ? 'Iniciante 4x1' : Scenarios.LABEL[t] || t;

/** Descrição curta de cada tipo (mostrada no seletor e como dica no topo do campo). */
const SCN_DESC = {
  treino: 'Para começar: 4 atacantes contra 1 zagueiro, com uma dica de controle por lance. Usa sempre o perfil fácil.',
  contra: 'Contra-ataque a partir do meio-campo: 3x2, 2x1, 3x3 (defesa se recompondo) ou 4x3.',
  entrada: 'Ataque posicional na entrada da área contra 3 ou 4 zagueiros fechados.',
  parada: 'Falta frontal ou lateral com barreira. O batedor fica parado: arraste da bola para bater.',
  ponta: 'Bola na ponta: cruze para os atacantes que entram na área.',
  fechada: 'Retranca: 5 zagueiros dentro da área contra 2 ou 3 atacantes.',
  posicional: 'Muita gente (5 a 7 por lado): tenha paciência, troque passes e ache a brecha.',
  escanteio: 'Área cheia (4-6 atacantes x 7-9 defensores). Arraste forte: o cruzamento sai no alto e a cabeçada é automática.',
  penalti: 'Só você e o goleiro: arraste da bola para escolher o canto e a força.',
  um_x_um: 'Você escapou da marcação: drible o goleiro, toque para o apoio ou chute.',
  costas: 'Defesa com a linha alta: lance em profundidade, mas cuidado com o impedimento.',
  roubada: 'Bola recuperada no campo de ataque, defesa desorganizada: aja rápido.',
  lado: 'Superioridade numérica junto à lateral (3x2 ou 4x3) com a defesa deslocada.',
  fundo: 'Ponta na linha de fundo: passe rasteiro para trás, para quem vem de frente para o gol.',
  rebote: 'A bola sobrou na entrada da área: chute de primeira ou toque rápido.',
  bloco: 'Defesa recuada deixa espaço na entrada da área: chute de fora ou procure a brecha.',
  isolado: 'Ponta no mano a mano com o lateral; centroavante na área e um meia de apoio chegando.',
  diagonal: 'Meia conduz contra uma linha de 4 compacta: os companheiros atacam o espaço entre zagueiro e lateral em diagonal.',
  longe: 'A bola chega rolando na meia-lua, sem marcação: bata de primeira ou domine e procure o passe.',
  cabeca: 'Ponta aberto perto da área: arraste forte para a área, a bola vai alta e a cabeçada é automática (vale impedimento).',
  pressao: 'O rival perdeu a bola na saída, no meio-campo, com o time esticado: ataque antes da recomposição.',
  goleiro: 'O goleiro saiu da área e a bola sobrou: ele volta correndo, tente a cobertura ou conduza.',
  arremesso: 'Lateral com as mãos perto da área: só direção e força. Arrasto curto = bola baixa no pé; longo = bola alta na área (cabeçada automática).',
  curto: 'Escanteio curto ensaiado: dois companheiros perto da bandeirinha contra um rival saindo para pressionar.',
  faltaponta: 'Falta pelo lado, perto da linha de fundo, barreira de 2: levante na área (cabeçada automática) ou bata no gol.',
};

/* ------------------------------ Ajustes (salvos) ------------------------------ */
const Ajustes = {
  attr: { ...PERFIS.padrao }, aidsTreino: true, aidsJogo: false, forms: { us: '4-3-3', opp: '4-4-2' }, n: 0, tipos: ['treino'],

  carregar() {
    this.forms = { ...Tactics.forms };
    try {
      const d = JSON.parse(localStorage.getItem(CHAVE) || 'null'); if (!d) return;
      for (const k of SLIDERS) if (Number.isFinite(d.attr && d.attr[k])) this.attr[k] = Math.max(1, Math.min(99, Math.round(d.attr[k])));
      if (typeof d.aidsTreino === 'boolean') this.aidsTreino = d.aidsTreino;
      if (typeof d.aidsJogo === 'boolean') this.aidsJogo = d.aidsJogo;
      for (const k of ['us', 'opp']) if (d.forms && Tactics.FORMATIONS[d.forms[k]]) this.forms[k] = d.forms[k];
      if ([0, 4, 5, 6, 7].includes(d.n)) this.n = d.n;
      if (Array.isArray(d.tipos)) this.tipos = d.tipos.filter(t => t === 'treino' || Scenarios.TYPES.includes(t));
    } catch (_) { /* save corrompido: fica com o padrão */ }
  },
  salvar() {
    try { localStorage.setItem(CHAVE, JSON.stringify({ attr: this.attr, aidsTreino: this.aidsTreino, aidsJogo: this.aidsJogo, forms: this.forms, n: this.n, tipos: this.tipos })); } catch (_) {}
  },
  /** Os ajustes só mexem no jogo fora do campeonato/online (lá o elenco real manda). */
  livre(game) { return !game.lineups && !game.online; },
  /** Leva formações, nº de jogadores do posicional e ajudas para o motor (atributos: ver Treino.attrDoLance). */
  aplicar(game) {
    if (!this.livre(game)) return;
    Tactics.forms.us = this.forms.us; Tactics.forms.opp = this.forms.opp; Tactics.postura = 'equilibrada';
    Scenarios.forceN = this.n; game.forceScn = 'rand';
    game.showAids = this.aidsJogo; game.trainAids = this.aidsTreino;
  },
  /** Ataque x defesa resumidos (mesma conta usada no status da transmissão). */
  balanco() {
    const a = this.attr;
    return { atk: Math.round(a.force * 0.2 + a.curve * 0.2 + a.speed * 0.2 + a.dribble * 0.25 + a.pos * 0.15), def: Math.round(a.mark * 0.6 + a.reflex * 0.4), oatk: a.oatk, mdef: a.mdef };
  },
  perfilAtual() { return Object.keys(PERFIS).find(k => SLIDERS.every(s => PERFIS[k][s] === this.attr[s])) || null; },
};

/* ------------------------------ Treino (painel + rodízio) ------------------------------ */
const Treino = {
  el: null, game: null, ultimo: null, tutN: 0, sessao: { plays: 0, goals: 0, porTipo: {} }, tipoAtual: null,

  instalar(game) {
    this.game = game; this.el = $('cfg');
    Ajustes.carregar();
    game.trainAids = Ajustes.aidsTreino;
    game.trainPick = n => this.proximo(n);
    game.aoTreinar = () => this.comecar();
    game.aoAmistoso = () => { Ajustes.aplicar(game); Object.assign(game.attr, Ajustes.attr); };
    game.aoFimTreino = (tipo, gol) => this.registrar(tipo, gol);
    this.montarTipos(); this.ligarControles(); this.sincronizarUI();
  },
  aberto() { return !!this.el && this.el.classList.contains('open'); },

  /* ----- Rodízio dos lances ----- */
  comecar() {
    this.sessao = { plays: 0, goals: 0, porTipo: {} }; this.tutN = 0; this.ultimo = null;
    Ajustes.aplicar(this.game);
  },
  /** Atributos do lance: o tutorial usa o perfil fácil; os outros tipos usam os ajustes do jogador. */
  attrDoLance(tipo) { Object.assign(this.game.attr, tipo === 'treino' ? PERFIS.facil : Ajustes.attr); },
  proximo() {
    if (this.game.tutorialIdx != null) return Tutorial.cenario(this.game, this.game.tutorialIdx);
    const lista = Ajustes.tipos.length ? Ajustes.tipos : ['treino'];
    const pool = lista.length > 1 ? lista.filter(t => t !== this.ultimo) : lista;
    const tipo = pool[Math.floor(Math.random() * pool.length)];
    this.ultimo = tipo; this.tipoAtual = tipo;
    this.attrDoLance(tipo);
    if (tipo === 'treino') return Scenarios.treino(this.tutN++);
    const spec = Scenarios.make(tipo);
    spec.tip = `${ROTULO(tipo)}: ${SCN_DESC[tipo]}`;
    return spec;
  },
  registrar(tipo, gol) {
    const s = this.sessao, k = tipo || 'treino', t = s.porTipo[k] || (s.porTipo[k] = { plays: 0, goals: 0 });
    s.plays++; t.plays++; if (gol) { s.goals++; t.goals++; }
    if (this.aberto()) this.renderSessao();
  },

  /* ----- Painel ----- */
  abrir() {
    const g = this.game; g.menuOpen = true; g.input.cancel();
    this.sincronizarUI(); this.renderSessao();
    this.el.classList.add('open'); this.el.setAttribute('aria-hidden', 'false');
    $('t-cfg').setAttribute('aria-expanded', 'true');
  },
  fechar() {
    if (!this.aberto()) return;
    this.el.classList.remove('open'); this.el.setAttribute('aria-hidden', 'true');
    $('t-cfg').setAttribute('aria-expanded', 'false');
    const menu = $('menu'); this.game.menuOpen = !!(menu && menu.classList.contains('show')); this.game.input.cancel();
  },

  montarTipos() {
    const box = $('tr-tipos');
    box.innerHTML = GRUPOS.map(([nome, tipos]) => `<div class="tr-grupo"><span class="tr-gn">${nome}</span><div class="tr-chips">${
      tipos.map(t => `<button type="button" class="tr-chip${t === 'treino' ? ' tut' : ''}" data-t="${t}" aria-pressed="false" title="${SCN_DESC[t].replace(/"/g, '&quot;')}">${ROTULO(t)}</button>`).join('')}</div></div>`).join('');
  },
  /** Reflete os Ajustes no painel (sliders, selects, chips, ajudas e perfil). */
  sincronizarUI() {
    for (const k of SLIDERS) { const s = $('s-' + k), o = $('o-' + k); if (s) { s.value = Ajustes.attr[k]; pintar(s); } if (o) o.textContent = Ajustes.attr[k]; }
    $('s-fa').value = Ajustes.forms.us; $('s-fd').value = Ajustes.forms.opp; $('s-n').value = String(Ajustes.n);
    $('s-aids').checked = Ajustes.aidsJogo; $('s-aids-t').checked = Ajustes.aidsTreino;
    const sel = new Set(Ajustes.tipos);
    for (const b of this.el.querySelectorAll('.tr-chip')) { const on = sel.has(b.dataset.t); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
    const p = Ajustes.perfilAtual();
    for (const b of this.el.querySelectorAll('[data-perfil]')) { b.classList.toggle('on', b.dataset.perfil === p); b.setAttribute('aria-pressed', b.dataset.perfil === p); }
    this.renderBalanco(); this.renderResumoTipos();
  },
  renderBalanco() {
    const b = Ajustes.balanco();
    $('bal').innerHTML = `<div class="bal-row"><span>Seu ataque</span><b>${b.atk}</b><em>×</em><b>${b.def}</b><span>Defesa rival</span></div>` +
      `<div class="bal-row"><span>Ataque rival</span><b>${b.oatk}</b><em>×</em><b>${b.mdef}</b><span>Sua defesa</span></div>`;
  },
  renderResumoTipos() {
    const n = Ajustes.tipos.length, d = $('scn-desc');
    if (!n) { d.innerHTML = '<b>Nenhum tipo marcado:</b> o treino usa o lance para iniciantes.'; return; }
    if (n === 1) { d.innerHTML = `<b>${ROTULO(Ajustes.tipos[0])}:</b> ${SCN_DESC[Ajustes.tipos[0]]}`; return; }
    d.innerHTML = `<b>${n} tipos no rodízio</b> · sorteados sem repetir o mesmo duas vezes seguidas.`;
  },
  renderSessao() {
    const s = this.sessao, pct = s.plays ? Math.round(s.goals / s.plays * 100) : 0;
    const linhas = Object.entries(s.porTipo).sort((a, b) => b[1].plays - a[1].plays).slice(0, 6)
      .map(([k, v]) => `<li><span>${ROTULO(k)}</span><b>${v.goals}/${v.plays}</b><i style="--p:${v.plays ? v.goals / v.plays * 100 : 0}%"></i></li>`).join('');
    $('tr-sessao').innerHTML = `<h4>Sessão de treino</h4>
      <div class="tr-st"><div><b>${s.plays}</b><span>LANCES</span></div><div><b>${s.goals}</b><span>GOLS</span></div><div class="${pct >= 50 ? 'ok' : ''}"><b>${pct}%</b><span>APROVEITAMENTO</span></div></div>
      ${linhas ? `<ul class="tr-pt">${linhas}</ul>` : '<p class="secd">Os resultados de cada tipo de lance aparecem aqui conforme você joga.</p>'}`;
  },

  /* ----- Controles do painel ----- */
  ligarControles() {
    const g = this.game, el = this.el;
    const salvar = () => { Ajustes.salvar(); this.renderBalanco(); if (g.match && Ajustes.livre(g)) g.refreshStatus(); };
    // sliders: atualizam os ajustes e, fora do campeonato/online, o jogo na hora (o lance de iniciante continua no perfil fácil)
    for (const k of SLIDERS) {
      $('s-' + k).addEventListener('input', e => {
        Ajustes.attr[k] = +e.target.value; $('o-' + k).textContent = e.target.value; pintar(e.target);
        if (Ajustes.livre(g) && !(g.mode === 'train' && this.tipoAtual === 'treino')) g.attr[k] = Ajustes.attr[k];
        const p = Ajustes.perfilAtual(); for (const b of el.querySelectorAll('[data-perfil]')) b.classList.toggle('on', b.dataset.perfil === p);
        salvar();
      });
    }
    for (const f of Object.keys(Tactics.FORMATIONS)) { $('s-fa').add(new Option(f, f)); $('s-fd').add(new Option(f, f)); }
    $('s-fa').addEventListener('change', e => { Ajustes.forms.us = e.target.value; if (Ajustes.livre(g)) Tactics.forms.us = e.target.value; salvar(); });
    $('s-fd').addEventListener('change', e => { Ajustes.forms.opp = e.target.value; if (Ajustes.livre(g)) Tactics.forms.opp = e.target.value; salvar(); });
    $('s-n').addEventListener('change', e => { Ajustes.n = +e.target.value; if (Ajustes.livre(g)) Scenarios.forceN = Ajustes.n; salvar(); });
    $('s-aids').addEventListener('change', e => { Ajustes.aidsJogo = e.target.checked; if (Ajustes.livre(g)) g.showAids = Ajustes.aidsJogo; salvar(); });
    $('s-aids-t').addEventListener('change', e => { Ajustes.aidsTreino = e.target.checked; g.trainAids = Ajustes.aidsTreino; salvar(); });

    el.addEventListener('click', e => {
      const b = e.target.closest('button, .dr-scrim'); if (!b) return;
      if (b.dataset.t) {                                                     // chip de tipo de lance
        const t = b.dataset.t, set = new Set(Ajustes.tipos);
        set.has(t) ? set.delete(t) : set.add(t);
        Ajustes.tipos = [...GRUPOS.flatMap(x => x[1])].filter(x => set.has(x));
        this.sincronizarUI(); Ajustes.salvar();
        if (set.has(t)) $('scn-desc').innerHTML = `<b>${ROTULO(t)}:</b> ${SCN_DESC[t]}`;
        return;
      }
      if (b.dataset.tipos) {
        Ajustes.tipos = b.dataset.tipos === 'todos' ? GRUPOS.flatMap(x => x[1]) : b.dataset.tipos === 'tutorial' ? ['treino'] : [];
        this.sincronizarUI(); Ajustes.salvar(); return;
      }
      if (b.dataset.perfil) {
        Object.assign(Ajustes.attr, PERFIS[b.dataset.perfil]);
        if (Ajustes.livre(g) && !(g.mode === 'train' && this.tipoAtual === 'treino')) Object.assign(g.attr, Ajustes.attr);
        this.sincronizarUI(); salvar(); return;
      }
      if (b.id === 'resetdef') {
        Object.assign(Ajustes.attr, PERFIS.padrao); Ajustes.aidsJogo = false; Ajustes.aidsTreino = true; Ajustes.n = 0;
        Ajustes.forms = { us: '4-3-3', opp: '4-4-2' }; Ajustes.tipos = ['treino'];
        Ajustes.aplicar(g); if (Ajustes.livre(g) && !(g.mode === 'train' && this.tipoAtual === 'treino')) Object.assign(g.attr, Ajustes.attr);
        this.sincronizarUI(); salvar(); return;
      }
      if (b.dataset.a === 'fechar') return this.fechar();
      if (b.dataset.a === 'novo') { this.fechar(); if (g.mode === 'train') g.loadTrainingPlay(); }
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && this.aberto()) this.fechar(); });
  },
};

export { Ajustes, Treino, SCN_DESC, PERFIS };
