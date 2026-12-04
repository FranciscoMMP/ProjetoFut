/**
 * carreira-ui.js — TELAS DO MODO CARREIRA: escolha do clube (60 times) e o painel do manager.
 *
 * Painel (#carr), no mesmo tema de estádio das telas Central e Tática (classes pf-* e cr-*, css/carreira.css), com quatro abas:
 *   INÍCIO        próxima partida (jogar ou simular), classificação, calendário, últimos resultados, situação do elenco e fim de temporada;
 *   ELENCO        tabela dos jogadores (posição, idade, overall, potencial estimado, valor, salário, contrato, energia, status) e a ficha de cada um,
 *                 com o atalho para Tática & Elenco (formação, postura e escalação);
 *   MERCADO       comprar (livres e clubes), propostas recebidas, base (categorias de base) e as finanças — só nas janelas de transferência;
 *   COMPETIÇÕES   Séries A, B e C, Copa do Brasil, Libertadores e Sul-Americana (tabelas, chaves e grupos).
 * A lógica vive em carreira.js (mundo, calendário, virada) e mercado.js; a ligação com o campo (transmissão) em carreira-liga.js.
 * Salva a carreira (Armazem, comprimido) depois de cada partida e de cada negócio.
 */
import { Clubes, Liga, Central, Escolha, Uniformes } from './campeonato.js';
import { Painel } from './tatica.js';
import { game } from './main.js';
import { Som } from './audio.js';
import { miniCamisa } from './camisa.js';
import { Armazem } from './armazem.js';
import * as C from './carreira.js';
import * as MK from './mercado.js';
import { Ponte } from './carreira-liga.js';
import { forcaDeElenco, tabelaDaLiga, tabelaLiga, tabelasDosGrupos, placarTie } from './competicoes.js';
import { jogosDoEvento, NOME_COMP } from './calendario.js';
import { diaDoEvento } from './descanso.js';
import { idadeDe, estimativa } from './potencial.js';
import { Lesao } from './lesao.js';
import { V } from './virada.js';

const $id = id => document.getElementById(id);
const esc = Clubes.esc;
const kit = (v, cls = '') => miniCamisa(v).replace('class="pf-kit"', `class="pf-kit ${cls}"`);
const vis = nome => Clubes.visual(nome);
const ICO = {
  taca: '<svg class="pf-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10v5a5 5 0 0 1-10 0z"/><path d="M7 5H3v2a4 4 0 0 0 4 4M17 5h4v2a4 4 0 0 1-4 4"/><path d="M12 13v4M8 21h8M9 17h6v4H9z"/></svg>',
  camisa: '<svg class="pf-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3 3 6 1 11l4 2 1-2v10h12V11l1 2 4-2-2-5-5-3c-1 2-7 2-8 0z"/></svg>',
  apito: '<svg class="pf-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="14" r="5"/><path d="M11 9h11v5h-8M4 6 2 4M8 6V3"/></svg>',
  casa: '<svg class="pf-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11 12 3l9 8M5 10v10h14V10"/></svg>',
  troca: '<svg class="pf-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h14l-3-3M20 16H6l3 3"/></svg>',
  cal: '<svg class="pf-ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
};
/** R$ em milhões, no formato da tela ("R$ 12,3 mi"). */
const mi = v => 'R$ ' + (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1)).replace('.', ',') + ' mi';
const num = (v, d = 0) => Number(v).toFixed(d).replace('.', ',');
const DIAS_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
/** "qua 18/03" a partir do dia do ano (0 = 1º de janeiro). */
const dataDoDia = (ano, dia) => { const d = new Date(ano, 0, 1 + dia); return `${DIAS_SEMANA[d.getDay()]} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`; };
const GRUPO = { GOL: 'GOL', ZAG: 'DEF', LD: 'DEF', LE: 'DEF', MEI: 'MEI', ATA: 'ATA' };
const ATTRS = [['forca', 'Força'], ['curva', 'Curva'], ['velocidade', 'Velocidade'], ['drible', 'Drible'], ['posicionamento', 'Posicion.'], ['marcacao', 'Marcação'], ['reflexo', 'Reflexo'], ['folego', 'Fôlego']];
const SLOT = 'carreira', RESUMO = 'nst_carr_resumo';
const ARQUIVOS = { A: 'brasileirao2026.json', B: 'brasileirao2026-serie-b.json', C: 'brasileirao2026-serie-c.json', lib: 'libertadores2026.json', sul: 'sulamericana2026.json' };

/* =============================================================================
   DADOS E ESCOLHA DO CLUBE
   ============================================================================= */
const Dados = {
  json: null,
  /** Lê os cinco JSONs (Séries A, B e C, Libertadores e Sul-Americana). Devolve true, ou false se algum não abrir. */
  async carregar() {
    if (this.json) return true;
    try {
      const l = async f => { const r = await fetch('./' + f); if (!r.ok) throw new Error(f); return r.json(); };
      const [A, B, Cc, lib, sul] = await Promise.all([l(ARQUIVOS.A), l(ARQUIVOS.B), l(ARQUIVOS.C), l(ARQUIVOS.lib), l(ARQUIVOS.sul)]);
      this.json = { ligas: [{ divisao: 'A', json: A }, { divisao: 'B', json: B }, { divisao: 'C', json: Cc }], conmebol: [lib, sul] };
      return true;
    } catch (_) { return false; }
  },
  /** Cópia nova dos JSONs (o mundo altera os objetos que recebe). */
  copia() { return { ligas: this.json.ligas.map(l => ({ divisao: l.divisao, json: JSON.parse(JSON.stringify(l.json)) })), conmebol: this.json.conmebol.map(j => JSON.parse(JSON.stringify(j))) }; },
};

const Pick = {
  el: null, sel: null, filtro: 'T', busca: '', clubes: [],
  criar() {
    if (this.el) return this.el;
    this.el = document.createElement('div'); this.el.id = 'carr-pick'; this.el.className = 'scr'; this.el.setAttribute('aria-live', 'polite');
    document.getElementById('tatica').before(this.el);
    this.el.addEventListener('click', e => {
      const card = e.target.closest('.pk-card'); if (card) return this.escolher(card.dataset.n);
      const f = e.target.closest('[data-f]'); if (f) { this.filtro = f.dataset.f; return this.desenhar(); }
      if (e.target.closest('#cp-go')) return this.iniciar();
      if (e.target.closest('[data-a="menu"]')) { this.ocultar(); Carr.voltarAoMenu(); }
    });
    this.el.addEventListener('input', e => { if (e.target.id === 'cp-busca') { this.busca = e.target.value; this.lista(); } });
    return this.el;
  },
  aberta() { return !!this.el && this.el.classList.contains('show'); },
  ocultar() { if (this.el) this.el.classList.remove('show'); },
  async mostrar() {
    this.criar(); game.menuOpen = true; game.input.cancel(); $id('menu').classList.remove('show'); Central.ocultar(); Escolha.ocultar(); Carr.ocultar();
    this.el.classList.add('show'); this.el.scrollTop = 0; this.sel = null;
    this.el.innerHTML = '<main class="pf-hub pf-pick"><p class="pf-msg">Carregando os elencos das Séries A, B e C...</p></main>';
    if (!(await Dados.carregar())) return this.erro();
    this.clubes = Dados.json.ligas.flatMap(l => l.json.clubes.map(c => {
      const f = forcaDeElenco(c.jogadores), top = c.jogadores.slice().sort((a, b) => b.ovr - a.ovr)[0];
      return { nome: c.nome, div: l.divisao, ovr: f.ovr, atk: f.atk, def: f.def, craque: top, vis: vis(c.nome) };
    })).sort((a, b) => b.ovr - a.ovr);
    this.desenhar();
  },
  erro() {
    this.el.innerHTML = `<main class="pf-hub pf-pick"><div class="pf-hubtop"><button class="pf-foot__btn pf-back" type="button" data-a="menu">‹ Menu</button><span class="pf-hubtop__t">Nova carreira</span></div>
      <div class="pf-pickwrap"><section class="pf-panel"><header class="pf-panel__head pf-panel__head--ink"><h2>Elencos não encontrados</h2></header>
      <div class="cr-pad"><p class="cr-hint">Não consegui abrir os arquivos <b>${Object.values(ARQUIVOS).join(', ')}</b> ao lado do jogo. Se você abriu o <b>index.html</b> direto da pasta, o navegador bloqueia a leitura:
      rode o jogo por um servidor local ou pelo GitHub Pages.</p></div></section></div></main>`;
  },
  desenhar() {
    const nA = this.clubes.filter(c => c.div === 'A').length, cont = d => d === 'T' ? this.clubes.length : this.clubes.filter(c => c.div === d).length;
    this.el.innerHTML = `<main class="pf-hub pf-pick">
      <div class="pf-hubtop"><button class="pf-foot__btn pf-back" type="button" data-a="menu">‹ Menu</button><span class="pf-hubtop__t">Nova carreira</span></div>
      <div class="pf-pickwrap"><section class="pf-panel" aria-labelledby="cp-h">
        <header class="pf-panel__head pf-panel__head--green"><h2 id="cp-h">${ICO.taca}Escolha seu clube</h2><span class="pf-panel__tag">${this.clubes.length} clubes</span></header>
        <p class="pf-pickintro">Comande qualquer clube das Séries A, B ou C. Disputa a liga, a Copa do Brasil e, se classificar, a Libertadores ou a Sul-Americana; sobe e desce de divisão,
          negocia jogadores nas janelas e cuida da base. ${nA} clubes na elite; quanto menor a divisão, menor o orçamento.</p>
        <div class="cr-pickbar">
          ${[['T', 'Todos'], ['A', 'Série A'], ['B', 'Série B'], ['C', 'Série C']].map(([k, t]) => `<button type="button" class="cr-pill${this.filtro === k ? ' on' : ''}" data-f="${k}">${t} · ${cont(k)}</button>`).join('')}
          <input id="cp-busca" class="cr-in" type="search" placeholder="Buscar clube" value="${esc(this.busca)}" aria-label="Buscar clube">
        </div>
        <div id="cp-body" style="padding:var(--space-4);background:var(--board-green)"></div>
      </section></div>
      <div class="pk-foot"><span id="cp-sel">Toque em um clube para escolher</span><button id="cp-go" class="pf-btn pf-btn--play" type="button" disabled><span class="pf-btn__lbl">Começar carreira</span></button></div></main>`;
    this.lista(); if (this.sel) this.escolher(this.sel);
  },
  lista() {
    const q = this.busca.trim().toLowerCase(), ls = this.clubes.filter(c => (this.filtro === 'T' || c.div === this.filtro) && (!q || c.nome.toLowerCase().includes(q)));
    $id('cp-body').innerHTML = ls.length ? `<div class="pk-grid">${ls.map((c, k) => `
      <button type="button" class="pk-card${this.sel === c.nome ? ' on' : ''}" data-n="${esc(c.nome)}" style="--a:${c.vis.a};--b:${c.vis.b};--i:${Math.min(k, 20)}" aria-pressed="${this.sel === c.nome}">
        <span class="pk-div">SÉRIE ${c.div}</span>
        <span class="pk-kit">${kit(c.vis)}</span>
        <span class="pk-id"><b class="pk-n">${esc(c.nome)}</b><i class="pk-sg">${esc(c.vis.sg)}</i></span>
        <span class="pk-ovr"><b>${num(c.ovr, 1)}</b><small>OVR</small></span>
        <span class="pk-st"><span>Ataque <b>${Math.round(c.atk)}</b></span><span>Defesa <b>${Math.round(c.def)}</b></span></span>
      </button>`).join('')}</div>` : '<p class="pf-msg">Nenhum clube encontrado.</p>';
  },
  escolher(nome) {
    this.sel = nome; const c = this.clubes.find(x => x.nome === nome); if (!c) return;
    for (const b of this.el.querySelectorAll('.pk-card')) { const on = b.dataset.n === nome; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
    $id('cp-sel').innerHTML = `<b>${esc(c.nome)}</b> · Série ${c.div} · OVR ${num(c.ovr, 1)} · craque ${esc(c.craque.nome)} (${c.craque.ovr})`; $id('cp-go').disabled = false;
  },
  async iniciar() {
    if (!this.sel) return; const nome = this.sel; $id('cp-go').disabled = true; $id('cp-sel').textContent = 'Montando o mundo...';
    await new Promise(r => setTimeout(r, 30));                                  // deixa a tela pintar antes do trabalho pesado
    const d = Dados.copia(), c = C.nova({ ligas: d.ligas, conmebol: d.conmebol, usuario: nome });
    Ponte.ligar(c, { guardarTatica: false, conmebol: d.conmebol });
    this.ocultar(); await Carr.entrar(c, true);
  },
};

/* =============================================================================
   PAINEL DO MANAGER
   ============================================================================= */
const Carr = {
  el: null, c: null, aba: 'inicio', sub: { elenco: 'jogadores', mercado: 'comprar', comp: 'A' },
  ord: { k: 'ovr', dir: -1 }, posFiltro: 'T', sel: null, neg: null, msg: null, filtroMercado: { origem: 'T', pos: 'T', busca: '', idadeMax: 40, ovrMin: 0 }, confirma: null, renovar: null,

  aberta() { return !!this.el && this.el.classList.contains('show'); },
  ocultar() { if (this.el) this.el.classList.remove('show'); },
  criar() {
    if (this.el) return this.el;
    this.el = document.createElement('div'); this.el.id = 'carr'; this.el.className = 'scr'; this.el.setAttribute('aria-live', 'polite');
    document.getElementById('tatica').before(this.el);
    this.el.addEventListener('click', e => this.clique(e));
    this.el.addEventListener('input', e => this.entrada(e));
    this.el.addEventListener('change', e => this.entrada(e));
    return this.el;
  },
  /** Menu > Carreira: resumo do save (para o card do menu). */
  resumoSalvo() { try { return JSON.parse(localStorage.getItem(RESUMO) || 'null'); } catch (_) { return null; } },
  async continuar() {
    const o = await Armazem.carregar(SLOT); if (!o) return Pick.mostrar();
    let c; try { c = C.importar(o); } catch (_) { return Pick.mostrar(); }
    if (!(await Dados.carregar())) return Pick.erro();
    if (c.fase === 'jogando') Ponte.ligar(c, { guardarTatica: false, conmebol: Dados.json.conmebol });
    else Ponte.definirConmebol(Dados.json.conmebol);
    Ponte.c = c; await this.entrar(c, false);
  },
  async apagar() { await Armazem.apagar(SLOT); localStorage.removeItem(RESUMO); },
  /** Abre o painel com a carreira `c` (nova: salva já). */
  async entrar(c, nova) {
    this.c = c; Ponte.c = c; this.aba = 'inicio'; this.sel = null; this.neg = null; this.msg = null; this.confirma = null; this.renovar = null;
    Central.aoCarreira = () => this.mostrar(); Ponte.aoMudar = () => this.salvar();
    if (nova) await this.salvar();
    this.mostrar();
  },
  voltarAoMenu() { this.ocultar(); game.menuOpen = true; document.getElementById('menu-btn').click(); },
  mostrar() {
    this.criar(); Escolha.ocultar(); Pick.ocultar(); $id('menu').classList.remove('show'); game.menuOpen = true; game.input.cancel();
    this.el.classList.add('show'); this.render(); this.el.scrollTop = 0;
  },
  /** Grava a carreira (o jogo continua mesmo se o armazenamento falhar). */
  async salvar() {
    const c = this.c; if (!c) return;
    try {
      Ponte.guardarTatica(); await Armazem.salvar(SLOT, C.exportar(c));
      const eu = C.clubeUsuario(c); localStorage.setItem(RESUMO, JSON.stringify({ clube: eu.nome, divisao: eu.divisao, ano: c.fase === 'jogando' ? c.temp.ano : c.mundo.ano, fase: c.fase,
        pos: c.fase === 'jogando' ? C.posicaoUsuario(c) : null, rodada: c.fase === 'jogando' && !C.emFimDeAno(c) ? (C.proximoJogo(c) || {}).sem : null, salvoEm: Date.now() }));
    } catch (_) { /* sem espaço ou sem IndexedDB: segue sem salvar */ }
  },
  /** Depois de mexer no elenco do usuário (negócio, base, dispensa): remonta o campo e salva. */
  async aposMudanca() { if (this.c.fase === 'jogando') Ponte.ligar(this.c); await this.salvar(); this.render(); },

  /* ----- ações de jogo ----- */
  /** A partida do usuário já está rolando (retomar sem perder o placar). */
  emAndamento() { const a = Ponte.atual; return !!(a && a.fx && game.lineups && game.match && !game.match.over && game.match.fx === a.fx); },
  jogar() {
    if (this.emAndamento()) { this.ocultar(); game.menuOpen = false; game.input.cancel(); return; }
    const p = Ponte.partida(); if (!p) return this.render();
    if (!p.emCampo) { this.msg = { t: 'bad', x: 'Esta partida só pode ser simulada (sem elenco do adversário).' }; return this.render(); }
    this.ocultar(); Uniformes.abrir(p.fx);
  },
  simular() { if (this.emAndamento()) return; Ponte.simular(); this.render(); },

  /* ----- navegação e cliques ----- */
  clique(e) {
    const b = e.target.closest('[data-a]'), tr = e.target.closest('tr[data-id]');
    if (!b && tr) { this.sel = this.sel === tr.dataset.id ? null : tr.dataset.id; this.confirma = null; this.render(true); return; }
    const th = e.target.closest('th[data-k]'); if (th) { this.ord = { k: th.dataset.k, dir: this.ord.k === th.dataset.k ? -this.ord.dir : (th.dataset.k === 'nome' || th.dataset.k === 'pos' ? 1 : -1) }; return this.render(true); }
    if (!b) return;
    const a = b.dataset.a, v = b.dataset.v;
    const f = {
      menu: () => this.voltarAoMenu(), aba: () => { this.aba = v; this.sel = null; this.neg = null; this.msg = null; this.confirma = null; this.render(); this.el.scrollTop = 0; },
      sub: () => { this.sub[b.dataset.g] = v; this.sel = null; this.neg = null; this.msg = null; this.confirma = null; this.render(); },
      jogar: () => this.jogar(), sim: () => this.simular(), tat: () => this.abrirTatica(), pos: () => { this.posFiltro = v; this.render(true); },
      vender: () => this.alternarLista(b.dataset.id, 'venda'), emprestar: () => this.alternarLista(b.dataset.id, 'emprestimo'),
      dispensar: () => this.dispensar(b.dataset.id), 'dispensar-sim': () => this.dispensar(b.dataset.id, true), 'dispensar-nao': () => { this.confirma = null; this.render(true); },
      negociar: () => { this.neg = { id: b.dataset.id, de: b.dataset.de || null }; this.msg = null; this.render(true); },
      'neg-fechar': () => { this.neg = null; this.render(true); }, proposta: () => this.proposta(), contra: () => this.proposta(true), emp: () => this.emprestimo(+v),
      ofertas: () => { this.gerarCaixa(true); this.render(true); }, aceitar: () => this.responder(+b.dataset.id, true), recusar: () => this.responder(+b.dataset.id, false),
      subir: () => this.subir(b.dataset.id), 'base-dispensar': () => this.dispensarBase(b.dataset.id),
      encerrar: () => this.encerrarTemporada(), iniciar: () => this.iniciarTemporada(), 'renovar-todos': () => { this.renovar = new Set(this.expirando().map(p => p.id)); this.render(true); },
      'renovar-nenhum': () => { this.renovar = new Set(); this.render(true); },
    }[a];
    if (f) f();
  },
  entrada(e) {
    const t = e.target, fm = this.filtroMercado;
    if (t.dataset.fm) { fm[t.dataset.fm] = t.type === 'number' ? +t.value : t.value; if (t.tagName === 'INPUT' && t.type !== 'number') { this.render(true, t.id); } else this.render(true, t.id); }
    else if (t.dataset.ren) { if (t.checked) this.renovar.add(t.dataset.ren); else this.renovar.delete(t.dataset.ren); }
  },
  abrirTatica() {
    if (this.c.fase !== 'jogando') return;
    this.ocultar(); Painel.abrir('central');                                    // ao fechar, a Tática chama Central.mostrar() que volta para cá
  },

  /* ----- dados auxiliares ----- */
  mundo() { return this.c.mundo; }, eu() { return C.clubeUsuario(this.c); }, ano() { return this.c.mundo.ano; },
  /** Estado de cada jogador do usuário: lesão (dias), suspensão, energia. */
  estado(p) {
    const sa = this.mundo().saude, l = sa.les[p.id], d = sa.disc[p.id];
    return { lesao: l && l.fora > 0 ? l : null, susp: d && d.susp > 0, am: d ? d.am : 0, energia: Math.round(sa.energia[p.id] ?? 100) };
  },
  potTxt(p, meu) { const e = estimativa(p, meu ? 4 : 0); return e.min === e.max ? `${e.min}` : `${e.min}–${e.max}`; },
  expirando() { return this.eu().elenco.filter(p => (p.ctr ?? 9) <= 1 && !p.emp); },

  /* =========================== Desenho =========================== */
  render(manterRolagem = false, foco = null) {
    const c = this.c; if (!c) return;
    const y = this.el.scrollTop, eu = this.eu(), m = this.mundo(), fin = MK.resumoFinanceiro(m, eu), v = vis(eu.nome);
    const jogando = c.fase === 'jogando', ano = jogando ? c.temp.ano : m.ano, pos = jogando ? C.posicaoUsuario(c) : null, jan = C.janelaDoUsuario(c);
    const nCx = (m.caixaEntrada || []).length, folgaCls = fin.folgaSalarial < 0 ? 'is-bad' : 'is-ok';
    const abas = [['inicio', ICO.casa, 'Início'], ['elenco', ICO.camisa, 'Elenco'], ['mercado', ICO.troca, 'Mercado'], ['comp', ICO.taca, 'Competições']];
    this.el.innerHTML = `<main class="pf-hub">
      <div class="pf-hubtop"><button class="pf-foot__btn pf-back" type="button" data-a="menu" aria-label="Voltar à tela inicial">‹ Início</button><span class="pf-hubtop__t">Carreira · ${ano}</span>
        <div class="pf-hubtop__r"><button type="button" class="pf-foot__btn som-btn" aria-pressed="true">SOM: ON</button></div></div>
      <section class="cr-banner" aria-label="Seu clube">
        <div class="pf-save__kitbox pf-save__kitbox--lg">${kit(v)}</div>
        <div class="cr-banner__id"><h1>${esc(eu.nome)}</h1><small>Série ${eu.divisao}${pos ? ` · ${pos}º lugar` : ''} · ${jogando ? (jan.aberta ? '<span style="color:var(--mint-300)">Janela aberta</span>' : 'Janela fechada') : 'Entre temporadas'}</small></div>
        <div class="cr-banner__fin">
          <div class="cr-chip is-gold"><span>Verba de transferência</span><b>${mi(fin.orcTransferencia)}</b></div>
          <div class="cr-chip ${folgaCls}"><span>Folga salarial/ano</span><b>${mi(fin.folgaSalarial)}</b></div>
        </div>
      </section>
      <nav class="cr-tabs" aria-label="Seções da carreira">${abas.map(([k, i, t]) => `<button type="button" class="cr-tab${this.aba === k ? ' on' : ''}" data-a="aba" data-v="${k}" aria-pressed="${this.aba === k}">${i}${t}${k === 'mercado' && nCx ? ` <b>${nCx}</b>` : ''}</button>`).join('')}</nav>
      ${this.aba === 'inicio' ? this.abaInicio() : this.aba === 'elenco' ? this.abaElenco() : this.aba === 'mercado' ? this.abaMercado(jan, fin) : this.abaComp()}
    </main>`;
    Som.atualizarBotoes();
    if (manterRolagem) this.el.scrollTop = y;
    if (foco) { const f = $id(foco); if (f) { f.focus(); if (f.setSelectionRange && f.type !== 'number') f.setSelectionRange(f.value.length, f.value.length); } }
  },

  /* ---------- ABA INÍCIO ---------- */
  abaInicio() {
    const c = this.c, m = this.mundo();
    if (c.fase === 'entretempo') return this.inicioEntreTemporadas();
    if (C.emFimDeAno(c)) return this.inicioFimDeAno();
    const d = C.proximoJogo(c), eu = this.eu(), ano = c.temp.ano;
    const msg = this.msg ? `<p class="cr-${this.msg.t}">${esc(this.msg.x)}</p>` : '';
    const ult = c.mundo.saude.ultimo[c.usuario], dias = d.diasDesdeUltimo;
    const titulares = eu.elenco.filter(p => p.titular), enMed = titulares.length ? Math.round(titulares.reduce((s, p) => s + this.estado(p).energia, 0) / titulares.length) : 100;
    const and = this.emAndamento(), adv = vis(d.adversario);
    const tabela = tabelaDaLiga(c.temp.ligas[eu.divisao]);
    const prox = `<section class="pf-panel" aria-labelledby="h-prox"><header class="pf-panel__head pf-panel__head--green"><h2 id="h-prox">${ICO.apito}Próxima partida</h2><span class="pf-panel__tag">${esc(d.nomeComp)}</span></header>
      <div class="cr-pad">
        <div class="pf-nextstrip"><div class="pf-nextstrip__top"><span class="pf-nextstrip__lbl">${and ? 'Em andamento' : 'Próximo'} · <b>${esc(d.rotulo.split(' · ').slice(1).join(' · ') || d.rotulo)}</b></span>
          <span class="pf-venue${d.casa || d.neutro ? '' : ' pf-venue--away'}"><i></i>${d.neutro ? 'Campo neutro' : d.casa ? 'Em casa' : 'Fora de casa'}</span></div>
          <div class="pf-nextstrip__vs">${kit(vis(eu.nome), 'pf-kit--md')}<b>${esc(vis(eu.nome).sg)}</b><span class="pf-nextstrip__x">×</span><b>${esc(adv.sg)}</b>${kit(adv, 'pf-kit--md')}<em>${esc(d.adversario)}</em></div></div>
        <div class="cr-kv">
          <div><span>Data</span><b>${dataDoDia(ano, d.dia)}</b></div>
          <div><span>Descanso</span><b>${dias === null ? '—' : dias + (dias === 1 ? ' dia' : ' dias')}</b></div>
          <div><span>Energia (titulares)</span><b style="color:${enMed < 70 ? 'var(--amber-500)' : 'var(--mint-300)'}">${enMed}%</b></div>
          ${d.mata ? `<div><span>${d.dois ? 'Agregado' : 'Mata-mata'}</span><b>${d.dois ? `${d.agregado[0]} x ${d.agregado[1]}` : 'jogo único'}</b></div>` : ''}
        </div>
        ${d.mata ? `<p class="cr-hint">${d.decisivo ? (d.dois ? 'Jogo da <b>volta</b>: agregado empatado no fim vai aos <b>pênaltis</b>.' : 'Jogo único: empate vai aos <b>pênaltis</b>' + (d.prorrogacao ? ' (depois da prorrogação).' : '.')) : 'Jogo de <b>ida</b>: o confronto se decide na volta (sem gol fora).'}</p>` : ''}
        ${msg}
        <div class="cr-acts"><button class="pf-btn pf-btn--play" type="button" data-a="jogar"><span class="pf-btn__lbl">${and ? 'Retomar partida' : 'Jogar partida'}</span></button>
          ${and ? '' : `<button class="pf-btn-alt pf-btn-alt--amber" type="button" data-a="sim">${ICO.apito}Simular</button>`}
          <button class="pf-btn-alt pf-btn-alt--ice" type="button" data-a="tat">${ICO.camisa}Tática &amp; Elenco</button></div>
      </div></section>`;
    const prog = c.temp.eventos.length ? Math.round(100 * c.temp.idx / c.temp.eventos.length) : 0;
    const campanha = C.faseNasCopas(c), nomeFase = { campeao: 'campeão', vice: 'vice', semi: 'semifinal', quartas: 'quartas', oitavas: 'oitavas', fase1: '1ª fase', '16avos': '16 avos', grupos: 'grupos', preliminar: 'fase prévia' };
    const camp = Object.entries(campanha).filter(([, v]) => v).map(([k, v]) => `<div><span>${{ copaDoBrasil: 'Copa do Brasil', libertadores: 'Libertadores', sulamericana: 'Sul-Americana' }[k]}</span><b style="color:${v.emDisputa ? 'var(--mint-300)' : 'var(--chalk-muted)'}">${v.emDisputa ? 'em disputa' : (nomeFase[v.fase] || v.fase)}</b></div>`).join('');
    const sit = `<section class="pf-panel"><header class="pf-panel__head pf-panel__head--ice"><h2>${ICO.camisa}Situação</h2><span class="pf-panel__tag">Temporada ${prog}%</span></header>
      <div class="cr-pad"><div class="cr-kv"><div><span>Série ${eu.divisao}</span><b>${C.posicaoUsuario(c)}º · ${tabela.find(l => l.nome === c.usuario).P} pts</b></div>${camp}</div>${this.situacaoElenco()}</div></section>`;
    return `<div class="cr-body cr-body--2">${prox}${sit}
      <section class="pf-panel cr-full" aria-labelledby="h-tab"><header class="pf-panel__head pf-panel__head--green"><h2 id="h-tab">${ICO.taca}Classificação</h2><span class="pf-panel__tag">Série ${eu.divisao}</span></header>${this.tabelaHtml(tabela, eu.divisao)}</section>
      <section class="pf-panel"><header class="pf-panel__head pf-panel__head--ink"><h2>${ICO.cal}Calendário</h2><span class="pf-panel__tag">Próximos jogos</span></header>${this.calendarioHtml()}</section>
      <section class="pf-panel"><header class="pf-panel__head pf-panel__head--gold"><h2>${ICO.taca}Últimos resultados</h2></header>${this.resultadosHtml()}</section></div>`;
  },
  /** Lesionados, suspensos, pendurados e cansados do elenco. */
  situacaoElenco() {
    const eu = this.eu(), l = [], tit = new Set(eu.elenco.filter(p => p.titular).map(p => p.id));
    for (const p of eu.elenco) {
      const s = this.estado(p);
      if (s.lesao) l.push(`<li><b>${esc(p.nome)}</b> · <span class="cr-tag cr-tag--d">${esc(s.lesao.tipo || 'Lesão')} · ${Lesao.fmtDias ? Lesao.fmtDias(s.lesao.fora) : s.lesao.fora + ' dias'}</span></li>`);
      else if (s.susp) l.push(`<li><b>${esc(p.nome)}</b> · <span class="cr-tag cr-tag--a">Suspenso</span></li>`);
      else if (s.am === 2) l.push(`<li><b>${esc(p.nome)}</b> · <span class="cr-tag">2 amarelos</span></li>`);
      else if (tit.has(p.id) && s.energia < 60) l.push(`<li><b>${esc(p.nome)}</b> · <span class="cr-tag cr-tag--a">Cansado ${s.energia}%</span></li>`);
    }
    return l.length ? `<ul class="cr-final" style="padding-left:18px;margin:0;display:grid;gap:6px">${l.join('')}</ul>` : '<p class="cr-good">Elenco inteiro disponível.</p>';
  },
  calendarioHtml() {
    const c = this.c, t = c.temp, out = [];
    for (let i = t.idx; i < t.eventos.length && out.length < 8; i++) {
      const ev = t.eventos[i], j = (ev.rodada !== undefined || t[ev.comp].etapas.some(e => e.id === ev.etapa)) ? jogosDoEvento(t, ev).find(x => x.h === c.usuario || x.a === c.usuario) : null;
      if (!j) continue;
      const casa = j.h === c.usuario, adv = casa ? j.a : j.h, dia = diaDoEvento(ev), dt = dataDoDia(t.ano, dia).split(' ');
      const rot = ev.rodada !== undefined ? `${NOME_COMP[ev.comp]} · Rodada ${ev.rodada + 1}` : `${NOME_COMP[ev.comp]} · ${C.NOME_ETAPA[ev.etapa] || ev.etapa}`;
      out.push(`<li class="cr-li"><div class="cr-li__d">${dt[0]}<b>${dt[1]}</b></div><div class="cr-li__t"><b>${casa ? '' : '@ '}${esc(adv)}</b><small>${esc(rot)}</small></div><span class="cr-tag${casa ? ' cr-tag--g' : ''}">${casa ? 'Casa' : 'Fora'}</span></li>`);
    }
    return out.length ? `<ul class="cr-list">${out.join('')}</ul><p class="cr-hint" style="padding:10px var(--space-4)">Jogos de mata-mata e de grupos aparecem quando a fase é sorteada.</p>` : '<p class="pf-msg">Sem mais jogos marcados.</p>';
  },
  resultadosHtml() {
    const c = this.c, t = c.temp, out = [];
    for (let i = t.idx - 1; i >= 0 && out.length < 6; i--) {
      const ev = t.eventos[i]; if (ev.rodada === undefined && !t[ev.comp].etapas.some(e => e.id === ev.etapa)) continue;
      const j = jogosDoEvento(t, ev).find(x => (x.h === c.usuario || x.a === c.usuario) && x.hg !== null); if (!j) continue;
      const casa = j.h === c.usuario, pro = casa ? j.hg : j.ag, contra = casa ? j.ag : j.hg, r = pro > contra ? 'v' : pro < contra ? 'd' : 'e';
      const rot = ev.rodada !== undefined ? `${NOME_COMP[ev.comp]} · Rodada ${ev.rodada + 1}` : `${NOME_COMP[ev.comp]} · ${C.NOME_ETAPA[ev.etapa] || ev.etapa}`;
      out.push(`<li class="cr-li"><span class="cr-tag cr-tag--${r}">${{ v: 'V', e: 'E', d: 'D' }[r]}</span><div class="cr-li__t"><b>${esc(j.h)} ${j.hg} x ${j.ag} ${esc(j.a)}</b><small>${esc(rot)}</small></div><span></span></li>`);
    }
    return out.length ? `<ul class="cr-list">${out.join('')}</ul>` : '<p class="pf-msg">Nenhuma partida jogada ainda.</p>';
  },
  /** Tabela da divisão com zonas (A: G4/G6/Z4; B: acesso/Z4; C: acesso). */
  tabelaHtml(tab, div, destaque = this.c.usuario) {
    const n = tab.length, zona = k => div === 'A' ? (k < 4 ? 'g4' : k < 6 ? 'g6' : k >= n - 4 ? 'z4' : 'n') : div === 'B' ? (k < 4 ? 'g4' : k >= n - 4 ? 'z4' : 'n') : (k < 4 ? 'g4' : 'n');
    const leg = div === 'A' ? '<span><i class="pf-sw pf-sw--g4"></i>G4 · Libertadores</span><span><i class="pf-sw pf-sw--g6"></i>G6 · Sul-Americana</span><span><i class="pf-sw pf-sw--z4"></i>Z4 · Rebaixamento</span>'
      : div === 'B' ? '<span><i class="pf-sw pf-sw--g4"></i>G4 · Acesso à Série A</span><span><i class="pf-sw pf-sw--z4"></i>Z4 · Rebaixamento</span>' : '<span><i class="pf-sw pf-sw--g4"></i>G4 · Acesso à Série B</span>';
    const rows = tab.map((t, k) => `<li class="pf-tr${t.nome === destaque ? ' is-me' : ''}" style="--i:${Math.min(k, 20)}" tabindex="0"><span class="pf-td pf-pos pf-pos--${zona(k)}">${k + 1}</span>
      <span class="pf-td pf-club">${kit(vis(t.nome), 'pf-kit--sm')}<b class="pf-club__code">${esc(vis(t.nome).sg)}</b><span class="pf-club__name">${esc(t.nome)}</span></span>
      <span class="pf-td pf-pts">${t.P}</span><span class="pf-td">${t.J}</span><span class="pf-td">${t.V}</span><span class="pf-td pf-x">${t.E}</span><span class="pf-td pf-x">${t.D}</span><span class="pf-td pf-x">${t.GP}</span><span class="pf-td pf-x">${t.GC}</span><span class="pf-td">${t.SG > 0 ? '+' : ''}${t.SG}</span></li>`).join('');
    return `<div class="pf-legend">${leg}</div><div class="pf-th" aria-hidden="true"><span>#</span><span>Clube</span><span>Pts</span><span>J</span><span>V</span><span class="pf-x">E</span><span class="pf-x">D</span><span class="pf-x">GP</span><span class="pf-x">GC</span><span>SG</span></div><ol class="pf-tbody">${rows}</ol>`;
  },
  /** Fim do calendário: resumo e o botão para encerrar a temporada (com a decisão de contratos). */
  inicioFimDeAno() {
    const c = this.c, eu = this.eu(), div = eu.divisao, pos = C.posicaoUsuario(c), res = resultadoDoAno(c), exp = this.expirando();
    if (!this.renovar) this.renovar = new Set(exp.map(p => p.id));
    const camp = res.campeoes, tit = Object.entries({ [`Série ${div}`]: camp[div], 'Copa do Brasil': camp.copa, Libertadores: camp.lib, 'Sul-Americana': camp.sul });
    const sobe = (div === 'B' && pos <= 4) || (div === 'C' && pos <= 4), desce = (div === 'A' && pos > 16) || (div === 'B' && pos > 16);
    return `<div class="cr-body"><section class="pf-panel cr-final"><header class="pf-panel__head pf-panel__head--gold"><h2>${ICO.taca}Temporada ${c.temp.ano} encerrada</h2></header>
      <div class="cr-pad"><h2>${esc(eu.nome)} terminou em ${pos}º na Série ${div}</h2>
        ${sobe ? `<p class="cr-good">Acesso conquistado: na próxima temporada você joga a Série ${div === 'C' ? 'B' : 'A'}.</p>` : desce ? `<p class="cr-bad">Rebaixado para a Série ${div === 'A' ? 'B' : 'C'}.</p>` : ''}
        <div class="cr-camps">${tit.map(([k, v]) => `<div class="cr-chip${v === c.usuario ? ' is-gold' : ''}"><span>Campeão · ${esc(k)}</span><b style="font-size:16px">${esc(v || '—')}</b></div>`).join('')}</div>
        <h3 style="margin:8px 0 0;font:800 18px/1 var(--font-display);letter-spacing:.06em;text-transform:uppercase">Contratos que vencem (${exp.length})</h3>
        ${exp.length ? `<p class="cr-hint">Marque quem renova. Quem não renovar sai de graça para o mercado. Renovar paga o salário de mercado atual.</p>
          <div class="cr-acts"><button class="pf-btn-alt" type="button" data-a="renovar-todos" style="flex:0 1 auto;min-width:150px">Marcar todos</button><button class="pf-btn-alt" type="button" data-a="renovar-nenhum" style="flex:0 1 auto;min-width:150px">Desmarcar todos</button></div>
          <div class="cr-scroll"><table class="cr-table" style="min-width:520px"><thead><tr><th class="l">Renova</th><th class="l">Jogador</th><th>Idade</th><th>OVR</th><th>Salário atual</th><th>Novo salário</th></tr></thead><tbody>
          ${exp.sort((a, b) => b.ovr - a.ovr).map(p => `<tr style="cursor:default"><td class="l"><input type="checkbox" data-ren="${esc(p.id)}" ${this.renovar.has(p.id) ? 'checked' : ''} aria-label="Renovar ${esc(p.nome)}" style="width:20px;height:20px"></td>
            <td class="l"><b>${esc(p.nome)}</b></td><td>${idadeDe(p, this.ano())}</td><td class="cr-ovr">${p.ovr}</td><td>${mi(p.sal || 0)}</td><td>${mi(MK.salarioMercado(p, this.ano() + 1))}</td></tr>`).join('')}</tbody></table></div>` : '<p class="cr-hint">Nenhum contrato vence neste ano.</p>'}
        <div class="cr-acts"><button class="pf-btn pf-btn--play" type="button" data-a="encerrar"><span class="pf-btn__lbl">Encerrar temporada ${c.temp.ano}</span></button></div>
        <p class="cr-hint">Isso paga a premiação, aplica subidas e descidas, evolui e envelhece os elencos e abre a janela de transferências antes da temporada ${c.temp.ano + 1}.</p></div></section></div>`;
  },
  /** Entre temporadas: relatório da virada e botão para começar o ano seguinte. */
  inicioEntreTemporadas() {
    const c = this.c, r = c.relatorio, h = c.historico[c.historico.length - 1], eu = this.eu(), m = this.mundo(), v = r.virada || {};
    const aposentados = (v.aposentados || []).filter(a => a.clube === c.usuario), liberados = (r.contratos.liberados || []).filter(x => x.clube === c.usuario);
    const mov = h.movimento === 'subiu' ? '<p class="cr-good">Acesso! Você sobe de divisão.</p>' : h.movimento === 'caiu' ? '<p class="cr-bad">Rebaixamento.</p>' : '';
    const base = h.base || { liberados: [], chegaram: 0 };
    return `<div class="cr-body cr-body--2"><section class="pf-panel cr-final"><header class="pf-panel__head pf-panel__head--gold"><h2>${ICO.taca}Balanço de ${h.ano}</h2></header><div class="cr-pad">
        <h2>${h.posicao}º na Série ${h.divisao}</h2>${mov}
        <div class="cr-kv"><div><span>Prêmios recebidos</span><b>${mi(h.premio || 0)}</b></div><div><span>Renovações (clube)</span><b>${eu.elenco.length} no elenco</b></div><div><span>Novos garotos na base</span><b>${base.chegaram}</b></div></div>
        ${aposentados.length ? `<p class="cr-warn">Aposentados: ${aposentados.map(a => `<b>${esc(a.nome)}</b> (${a.idade})`).join(', ')}.</p>` : ''}
        ${liberados.length ? `<p class="cr-warn">Contratos que não foram renovados: ${liberados.map(a => esc(a.nome)).join(', ')} (no mercado de livres).</p>` : ''}
        ${base.liberados.length ? `<p class="cr-warn">Chegaram aos 20 anos e deixaram a base: ${base.liberados.map(esc).join(', ')}.</p>` : ''}
      </div></section>
      <section class="pf-panel"><header class="pf-panel__head pf-panel__head--green"><h2>${ICO.troca}Janela de transferências</h2></header><div class="cr-pad">
        <p class="cr-hint">Você tem a <b>primeira escolha</b>: negocie agora, antes de os outros clubes entrarem no mercado. Use as abas <b>Elenco</b> e <b>Mercado</b>. Quando terminar, comece a temporada ${m.ano}.</p>
        <div class="cr-acts"><button class="pf-btn pf-btn--play" type="button" data-a="iniciar"><span class="pf-btn__lbl">Começar temporada ${m.ano}</span></button></div></div></section></div>`;
  },
  async encerrarTemporada() {
    const c = this.c, ren = new Set(this.expirando().filter(p => this.renovar && this.renovar.has(p.id)).map(p => p.nome));
    Ponte.guardarTatica(); C.encerrarTemporada(c, { renovar: ren }); this.renovar = null; this.msg = null; this.aba = 'inicio'; await this.salvar(); this.render(); this.el.scrollTop = 0;
  },
  async iniciarTemporada() {
    const c = this.c; C.iniciarTemporada(c); Ponte.ligar(c, { guardarTatica: false }); await this.salvar(); this.aba = 'inicio'; this.render(); this.el.scrollTop = 0;
  },

  /* ---------- ABA ELENCO ---------- */
  abaElenco() {
    const sub = [['jogadores', 'Jogadores'], ['contratos', 'Contratos']];
    return `<div class="cr-body"><section class="pf-panel" aria-labelledby="h-el"><header class="pf-panel__head pf-panel__head--ice"><h2 id="h-el">${ICO.camisa}Elenco</h2><span class="pf-panel__tag">${this.eu().elenco.length} jogadores</span></header>
      <div class="cr-sub">${sub.map(([k, t]) => `<button type="button" class="cr-pill${this.sub.elenco === k ? ' on' : ''}" data-a="sub" data-g="elenco" data-v="${k}">${t}</button>`).join('')}
        ${['T', 'GOL', 'DEF', 'MEI', 'ATA'].map(k => `<button type="button" class="cr-pill${this.posFiltro === k ? ' on' : ''}" data-a="pos" data-v="${k}" style="margin-left:${k === 'T' ? 'auto' : 0}">${k === 'T' ? 'Todos' : k}</button>`).join('')}
        <button type="button" class="pf-btn-alt pf-btn-alt--ice" data-a="tat" style="width:auto;min-height:36px" ${this.c.fase !== 'jogando' ? 'disabled title="Disponível quando a temporada começar"' : ''}>Tática &amp; Elenco</button></div>
      ${this.msg ? `<div class="cr-pad" style="padding-bottom:0"><p class="cr-${this.msg.t}">${esc(this.msg.x)}</p></div>` : ''}
      ${this.tabelaElenco()}${this.fichaDe(this.sel)}</section></div>`;
  },
  linhasElenco() {
    const ano = this.ano(), eu = this.eu();
    let ls = eu.elenco.map(p => ({ p, nome: p.nome, pos: p.posicaoDetalhada, idade: idadeDe(p, ano), ovr: p.ovr, pot: estimativa(p, 4).max, valor: MK.valorMercado(p, ano), sal: p.sal || 0, ctr: p.ctr ?? 0, en: this.estado(p).energia }));
    if (this.posFiltro !== 'T') ls = ls.filter(l => GRUPO[l.pos] === this.posFiltro);
    const { k, dir } = this.ord, g = { GOL: 0, ZAG: 1, LD: 2, LE: 3, MEI: 4, ATA: 5 };
    ls.sort((a, b) => (k === 'nome' ? a.nome.localeCompare(b.nome, 'pt-BR') : k === 'pos' ? g[a.pos] - g[b.pos] : a[k] - b[k]) * dir || b.ovr - a.ovr);
    return ls;
  },
  tabelaElenco() {
    const cols = this.sub.elenco === 'contratos'
      ? [['nome', 'Jogador', 1], ['pos', 'Pos', 1], ['idade', 'Idade'], ['ovr', 'OVR'], ['sal', 'Salário/ano'], ['ctr', 'Contrato'], ['valor', 'Valor']]
      : [['nome', 'Jogador', 1], ['pos', 'Pos', 1], ['idade', 'Idade'], ['ovr', 'OVR'], ['pot', 'Pot.'], ['valor', 'Valor'], ['sal', 'Salário/ano'], ['ctr', 'Contrato'], ['en', 'Energia']];
    const ls = this.linhasElenco(), cel = (l, k) => {
      const p = l.p, s = this.estado(p);
      switch (k) {
        case 'nome': return `<td class="l"><div class="cr-pn"><div><b>${esc(p.nome)}</b><br><small>${[s.lesao ? `<span class="cr-tag cr-tag--d">${esc(s.lesao.tipo || 'Lesão')} ${Lesao.fmtDias ? Lesao.fmtDias(s.lesao.fora) : s.lesao.fora + 'd'}</span>` : '', s.susp ? '<span class="cr-tag cr-tag--a">Suspenso</span>' : '', p.titular ? '<span class="cr-tag cr-tag--v">Titular</span>' : '', p.aVenda ? '<span class="cr-tag cr-tag--g">À venda</span>' : '', p.aEmprestimo ? '<span class="cr-tag cr-tag--g">Empréstimo</span>' : '', p.emp ? `<span class="cr-tag">Emprestado de ${esc(p.emp.dono)}</span>` : ''].filter(Boolean).join(' ')}</small></div></div></td>`;
        case 'pos': return `<td class="l"><span class="cr-pos cr-pos--${GRUPO[l.pos]}">${l.pos}</span></td>`;
        case 'ovr': return `<td class="cr-ovr">${p.ovr}</td>`;
        case 'pot': return `<td class="cr-pot">${this.potTxt(p, true)}</td>`;
        case 'valor': return `<td>${mi(l.valor)}</td>`;
        case 'sal': return `<td>${mi(l.sal)}</td>`;
        case 'ctr': return `<td${l.ctr <= 1 ? ' style="color:var(--amber-500)"' : ''}>${l.ctr} ${l.ctr === 1 ? 'ano' : 'anos'}</td>`;
        case 'en': return `<td><span class="cr-en ${s.energia < 50 ? 'low' : s.energia < 75 ? 'mid' : ''}"><i style="width:${s.energia}%"></i></span> ${s.energia}%</td>`;
        default: return `<td>${l[k]}</td>`;
      }
    };
    return `<div class="cr-scroll"><table class="cr-table"><thead><tr>${cols.map(([k, t, l]) => `<th data-k="${k}" class="${l ? 'l ' : ''}${this.ord.k === k ? 'on' : ''}">${t}${this.ord.k === k ? (this.ord.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead>
      <tbody>${ls.map(l => `<tr data-id="${esc(l.p.id)}" class="${this.sel === l.p.id ? 'is-sel' : ''}">${cols.map(([k]) => cel(l, k)).join('')}</tr>`).join('')}</tbody></table></div>`;
  },
  /** Ficha do jogador selecionado: atributos e ações (venda, empréstimo, dispensa). */
  fichaDe(id) {
    const p = id && this.eu().elenco.find(x => x.id === id); if (!p) return '<p class="cr-hint" style="padding:12px var(--space-4)">Toque em um jogador para ver a ficha e as opções.</p>';
    const jan = C.janelaDoUsuario(this.c), ano = this.ano(), s = this.estado(p), idade = idadeDe(p, ano), custo = Math.round((p.sal || 0) * MK.M.RESCISAO * 100) / 100;
    const blq = !jan.aberta ? ' disabled title="Só nas janelas de transferência"' : '';
    return `<div class="cr-ficha"><h3>${esc(p.nome)} <span class="cr-pos cr-pos--${GRUPO[p.posicaoDetalhada]}">${p.posicaoDetalhada}</span></h3>
      <div class="cr-kv"><div><span>Idade</span><b>${idade}</b></div><div><span>Overall</span><b>${p.ovr}</b></div><div><span>Potencial (olheiro)</span><b>${this.potTxt(p, true)}</b></div><div><span>Valor</span><b>${mi(MK.valorMercado(p, ano))}</b></div>
        <div><span>Salário/ano</span><b>${mi(p.sal || 0)}</b></div><div><span>Contrato</span><b>${p.ctr ?? 0} ${(p.ctr ?? 0) === 1 ? 'ano' : 'anos'}</b></div><div><span>Energia</span><b>${s.energia}%</b></div></div>
      <div class="cr-attrs">${ATTRS.map(([k, t]) => `<div>${t}<b>${p[k] ?? '—'}</b></div>`).join('')}</div>
      ${p.emp ? `<p class="cr-warn">Emprestado pelo ${esc(p.emp.dono)} até o fim da temporada ${this.ano() + (p.emp.anos || 1) - 1}: não pode ser vendido nem dispensado.</p>` : `
      <div class="cr-acts">
        <button type="button" class="pf-btn-alt${p.aVenda ? ' pf-btn-alt--amber' : ''}" data-a="vender" data-id="${esc(p.id)}"${blq}>${p.aVenda ? 'Tirar da lista de venda' : 'Colocar à venda'}</button>
        <button type="button" class="pf-btn-alt${p.aEmprestimo ? ' pf-btn-alt--amber' : ''}" data-a="emprestar" data-id="${esc(p.id)}"${blq}>${p.aEmprestimo ? 'Tirar da lista de empréstimo' : 'Oferecer por empréstimo'}</button>
        ${this.confirma === p.id ? `<button type="button" class="pf-btn pf-btn--red" data-a="dispensar-sim" data-id="${esc(p.id)}" style="flex:1 1 220px">Confirmar: pagar ${mi(custo)}</button><button type="button" class="pf-btn-alt" data-a="dispensar-nao">Cancelar</button>`
          : `<button type="button" class="pf-btn-alt" data-a="dispensar" data-id="${esc(p.id)}" style="color:var(--red-card);border-color:var(--red-card)"${blq}>Dispensar</button>`}
      </div>${jan.aberta ? '' : `<p class="cr-hint">Negócios só nas janelas de transferência (${jan.abre ? 'abre na semana ' + jan.abre : 'fecha até o fim da temporada'}).</p>`}`}</div>`;
  },
  alternarLista(id, tipo) {
    const p = this.eu().elenco.find(x => x.id === id); if (!p || !C.janelaDoUsuario(this.c).aberta) return;
    MK.colocarNoMercado(this.mundo(), this.c.usuario, p.nome, tipo === 'venda' ? { venda: !p.aVenda } : { emprestimo: !p.aEmprestimo });
    this.msg = { t: 'good', x: `${p.nome}: ${tipo === 'venda' ? (p.aVenda ? 'à venda (desconto de 20% no preço): propostas chegam na aba Mercado' : 'fora da lista de venda') : (p.aEmprestimo ? 'disponível para empréstimo' : 'fora da lista de empréstimo')}.` };
    this.gerarCaixa(true); this.salvar(); this.render(true);
  },
  async dispensar(id, ok = false) {
    const p = this.eu().elenco.find(x => x.id === id); if (!p) return;
    if (!ok) { this.confirma = id; return this.render(true); }
    const r = MK.dispensar(this.mundo(), this.eu(), p); this.confirma = null;
    this.msg = r.ok ? { t: 'good', x: `${p.nome} dispensado.` } : { t: 'bad', x: r.motivo }; if (r.ok) this.sel = null;
    await this.aposMudanca(); this.render(true);
  },

  /* ---------- ABA MERCADO ---------- */
  abaMercado(jan, fin) {
    const sub = [['comprar', 'Comprar'], ['ofertas', 'Propostas'], ['base', 'Base'], ['financas', 'Finanças']];
    const nCx = (this.mundo().caixaEntrada || []).length;
    const banner = jan.aberta ? `<p class="cr-good">${esc(jan.rotulo)}${jan.ate ? ` · até a semana ${jan.ate}` : ''}. Verba de transferência ${mi(fin.orcTransferencia)} · folga salarial ${mi(fin.folgaSalarial)}/ano.</p>`
      : `<p class="cr-warn">Janela fechada${jan.abre ? `: abre na semana ${jan.abre} (meio do ano)` : ''}. A base e as finanças continuam disponíveis.</p>`;
    const corpo = this.sub.mercado === 'comprar' ? this.mercadoComprar(jan) : this.sub.mercado === 'ofertas' ? this.mercadoOfertas(jan) : this.sub.mercado === 'base' ? this.mercadoBase() : this.mercadoFinancas(fin);
    return `<div class="cr-body"><section class="pf-panel"><header class="pf-panel__head pf-panel__head--green"><h2>${ICO.troca}Mercado</h2><span class="pf-panel__tag">${esc(jan.rotulo)}</span></header>
      <div class="cr-sub">${sub.map(([k, t]) => `<button type="button" class="cr-pill${this.sub.mercado === k ? ' on' : ''}" data-a="sub" data-g="mercado" data-v="${k}">${t}${k === 'ofertas' && nCx ? ` (${nCx})` : ''}</button>`).join('')}</div>
      <div class="cr-pad" style="padding-bottom:0">${banner}${this.msg ? `<p class="cr-${this.msg.t}">${esc(this.msg.x)}</p>` : ''}</div>${corpo}</section></div>`;
  },
  /** Candidatos à compra (filtrados): livres e jogadores de clubes. */
  candidatos() {
    const m = this.mundo(), f = this.filtroMercado, ano = this.ano(), q = f.busca.trim().toLowerCase(), eu = this.eu(), out = [];
    const ok = (p, de) => {
      if (f.pos !== 'T' && GRUPO[p.posicaoDetalhada] !== f.pos) return false;
      if (q && !p.nome.toLowerCase().includes(q)) return false;
      if (p.ovr < f.ovrMin || idadeDe(p, ano) > f.idadeMax || p.emp) return false;
      return true;
    };
    if (f.origem === 'T' || f.origem === 'L') for (const p of m.livres) if (ok(p, null)) out.push({ p, de: null });
    for (const c of m.clubes) if (c !== eu && (f.origem === 'T' || f.origem === c.divisao)) for (const p of c.elenco) if (ok(p, c)) out.push({ p, de: c });
    return out.sort((a, b) => b.p.ovr - a.p.ovr).slice(0, 40);
  },
  mercadoComprar(jan) {
    const f = this.filtroMercado, m = this.mundo(), ano = this.ano(), eu = this.eu(), ls = this.candidatos();
    const linhas = ls.map(({ p, de }) => {
      const av = MK.avaliarCompra(m, eu, p, de), pedido = de ? av.pedido : 0;
      return `<tr><td class="l"><div class="cr-pn"><div><b>${esc(p.nome)}</b><br><small>${de ? esc(de.nome) + ' · Série ' + de.divisao : 'Livre'}${p.aVenda ? ' · à venda' : ''}</small></div></div></td><td class="l"><span class="cr-pos cr-pos--${GRUPO[p.posicaoDetalhada]}">${p.posicaoDetalhada}</span></td>
        <td>${idadeDe(p, ano)}</td><td class="cr-ovr">${p.ovr}</td><td class="cr-pot">${this.potTxt(p, false)}</td><td>${de ? mi(pedido) : 'grátis'}</td><td>${mi(av.salPedido)}</td>
        <td><button type="button" class="pf-btn-alt" data-a="negociar" data-id="${esc(p.id)}" data-de="${de ? esc(de.nome) : ''}" style="min-height:34px;padding:0 10px;font-size:14px"${jan.aberta ? '' : ' disabled'}>Negociar</button></td></tr>`;
    }).join('');
    return `<div class="cr-filtros">
        <select class="cr-sel" id="fm-origem" data-fm="origem" aria-label="Origem">${[['T', 'Todos'], ['L', 'Só livres'], ['A', 'Série A'], ['B', 'Série B'], ['C', 'Série C']].map(([k, t]) => `<option value="${k}"${f.origem === k ? ' selected' : ''}>${t}</option>`).join('')}</select>
        <select class="cr-sel" id="fm-pos" data-fm="pos" aria-label="Posição">${[['T', 'Todas as posições'], ['GOL', 'Goleiros'], ['DEF', 'Defensores'], ['MEI', 'Meias'], ['ATA', 'Atacantes']].map(([k, t]) => `<option value="${k}"${f.pos === k ? ' selected' : ''}>${t}</option>`).join('')}</select>
        <input class="cr-in" id="fm-busca" data-fm="busca" type="search" placeholder="Nome do jogador" value="${esc(f.busca)}" aria-label="Buscar jogador">
        <label class="cr-hint">OVR mín. <input class="cr-in cr-in--num" id="fm-ovr" data-fm="ovrMin" type="number" min="0" max="99" value="${f.ovrMin}" style="width:70px"></label>
        <label class="cr-hint">Idade máx. <input class="cr-in cr-in--num" id="fm-idade" data-fm="idadeMax" type="number" min="15" max="45" value="${f.idadeMax}" style="width:70px"></label></div>
      <div class="cr-scroll"><table class="cr-table" style="min-width:820px"><thead><tr><th class="l" style="cursor:default">Jogador</th><th class="l" style="cursor:default">Pos</th><th style="cursor:default">Idade</th><th style="cursor:default">OVR</th><th style="cursor:default">Pot. (est.)</th><th style="cursor:default">Pedido</th><th style="cursor:default">Salário/ano</th><th style="cursor:default"></th></tr></thead>
      <tbody>${linhas || '<tr><td class="l" colspan="8">Nenhum jogador com esses filtros.</td></tr>'}</tbody></table></div>
      <p class="cr-hint" style="padding:8px var(--space-4)">Mostrando os 40 melhores pelo filtro. O potencial dos outros clubes é uma estimativa larga do olheiro.</p>${this.negociacao()}`;
  },
  negociacao() {
    const n = this.neg; if (!n) return '';
    const m = this.mundo(), de = n.de ? MK.clubePorNome(m, n.de) : null, p = (de ? de.elenco : m.livres).find(x => x.id === n.id); if (!p) return '';
    const av = MK.avaliarCompra(m, this.eu(), p, de), pedido = de ? av.pedido : 0, ano = this.ano();
    const r = n.res;
    return `<div class="cr-neg"><h3 style="margin:0;font:800 22px/1 var(--font-display);letter-spacing:.04em;text-transform:uppercase">${esc(p.nome)} <small style="font-size:14px;color:var(--chalk-muted)">${de ? esc(de.nome) : 'Livre'} · ${p.posicaoDetalhada} · ${idadeDe(p, ano)} anos · OVR ${p.ovr}</small></h3>
      <p class="cr-hint">Valor de mercado <b>${mi(av.valor)}</b> · pedido <b>${de ? mi(pedido) : 'sem transferência (livre)'}</b> · salário pedido <b>${mi(av.salPedido)}/ano</b>.</p>
      <div class="cr-neg__row">${de ? `<label>Oferta (R$ mi)<input class="cr-in cr-in--num" id="ng-preco" type="number" step="0.1" min="0" value="${n.preco ?? pedido}"></label>` : ''}
        <label>Salário (R$ mi/ano)<input class="cr-in cr-in--num" id="ng-sal" type="number" step="0.05" min="0" value="${n.sal ?? av.salPedido}"></label></div>
      ${r ? `<p class="cr-${r.aceito ? 'good' : 'bad'}">${esc(r.motivo || (r.aceito ? 'Negócio fechado!' : 'Recusado.'))}</p>` : ''}
      ${r && r.contra ? `<div class="cr-acts"><button type="button" class="pf-btn" data-a="contra">Aceitar contraproposta: ${de ? mi(r.contra.preco) + ' + ' : ''}${mi(r.contra.sal)}/ano</button></div>` : ''}
      <div class="cr-acts"><button type="button" class="pf-btn" data-a="proposta"${C.janelaDoUsuario(this.c).aberta ? '' : ' disabled'}>Fazer proposta</button>
        ${de ? `<button type="button" class="pf-btn-alt" data-a="emp" data-v="1">Pedir emprestado (1 temp.)</button><button type="button" class="pf-btn-alt" data-a="emp" data-v="2">Pedir emprestado (2 temp.)</button>` : ''}
        <button type="button" class="pf-btn-alt" data-a="neg-fechar">Fechar</button></div></div>`;
  },
  async proposta(contra = false) {
    const n = this.neg; if (!n) return; const m = this.mundo();
    const de = n.de ? MK.clubePorNome(m, n.de) : null, p = (de ? de.elenco : m.livres).find(x => x.id === n.id); if (!p) return;
    const av0 = MK.avaliarCompra(m, this.eu(), p, de);
    let preco = de ? +($id('ng-preco') || { value: av0.pedido }).value : 0, sal = +($id('ng-sal') || { value: av0.salPedido }).value;
    if (contra && n.res && n.res.contra) { preco = n.res.contra.preco; sal = n.res.contra.sal; }
    const r = MK.proporCompra(m, this.c.usuario, n.de, p.nome, preco, sal);
    n.preco = preco; n.sal = sal; n.res = r;
    if (r.aceito) { this.msg = { t: 'good', x: `${p.nome} contratado${r.preco ? ' por ' + mi(r.preco) : ' (livre)'} com salário de ${mi(r.sal)}/ano.` }; this.neg = null; await this.aposMudanca(); this.render(true); }
    else this.render(true);
  },
  async emprestimo(anos) {
    const n = this.neg; if (!n || !n.de) return; const m = this.mundo(), de = MK.clubePorNome(m, n.de), p = de && de.elenco.find(x => x.id === n.id); if (!p) return;
    const r = MK.proporEmprestimo(m, this.c.usuario, n.de, p.nome, anos);
    n.res = { aceito: r.aceito, motivo: r.aceito ? `Empréstimo fechado por ${anos} temporada(s): taxa ${mi(r.taxa)} e salário ${mi(r.sal)}/ano.` : `${r.motivo}${r.chance != null ? ` (chance de aceitar: ${Math.round(r.chance * 100)}%)` : ''}` };
    if (r.aceito) { this.msg = { t: 'good', x: n.res.motivo }; this.neg = null; await this.aposMudanca(); this.render(true); } else this.render(true);
  },
  /** Caixa de entrada: gera as propostas da janela atual (uma vez por janela, ou quando forçado). */
  gerarCaixa(forcar = false) {
    const m = this.mundo(), x = this.c.extra || (this.c.extra = {});
    if (!C.janelaDoUsuario(this.c).aberta) { m.caixaEntrada = []; return; }
    if (forcar || x.cxJanela !== m.mercado.contador || !m.caixaEntrada) { MK.gerarOfertasUsuario(m); x.cxJanela = m.mercado.contador; }
  },
  mercadoOfertas(jan) {
    this.gerarCaixa(); const cx = this.mundo().caixaEntrada || [], m = this.mundo();
    const eu = this.eu(), aVenda = eu.elenco.filter(p => p.aVenda || p.aEmprestimo).map(p => p.nome);
    return `<div class="cr-pad" style="padding-top:var(--space-3)"><p class="cr-hint">Clubes fazem propostas pelos seus jogadores. Quem você coloca <b>à venda</b> ou <b>por empréstimo</b> (aba Elenco, ficha do jogador) atrai mais propostas, com 20% de desconto.
        ${aVenda.length ? `Na vitrine: <b>${aVenda.map(esc).join(', ')}</b>.` : ''}</p>
        <div class="cr-acts"><button type="button" class="pf-btn-alt" data-a="ofertas"${jan.aberta ? '' : ' disabled'}>Atualizar propostas</button></div></div>
      ${cx.length ? cx.map(o => `<div class="cr-oferta"><div><b>${o.tipo === 'compra' ? 'Compra' : 'Empréstimo'}: ${esc(o.jogador)}</b><small>${esc(o.clube)} · ${o.tipo === 'compra' ? `oferece ${mi(o.preco)} (salário ${mi(o.sal)}/ano)` : `taxa ${mi(o.taxa)} por ${o.anos} temporada(s)`}</small></div>
        <div class="cr-acts"><button type="button" class="pf-btn" data-a="aceitar" data-id="${o.id}">Aceitar</button><button type="button" class="pf-btn-alt" data-a="recusar" data-id="${o.id}">Recusar</button></div></div>`).join('') : '<p class="pf-msg">Nenhuma proposta no momento.</p>'}`;
  },
  async responder(id, aceitar) {
    const m = this.mundo(), o = (m.caixaEntrada || []).find(x => x.id === id), r = MK.responderOferta(m, id, aceitar);
    this.msg = r.ok ? (r.recusada ? { t: 'warn', x: 'Proposta recusada.' } : { t: 'good', x: o && o.tipo === 'compra' ? `${o.jogador} vendido por ${mi(r.preco)}.` : `${o ? o.jogador : 'Jogador'} emprestado.` }) : { t: 'bad', x: r.motivo };
    await this.aposMudanca(); this.render(true);
  },
  mercadoBase() {
    const base = C.baseDoUsuario(this.c), cfg = 20, lotado = this.eu().elenco.length >= V.TAM_MAX;
    return `<div class="cr-pad" style="padding-top:var(--space-3)"><p class="cr-hint">Garotos da sua base (até 12). Eles evoluem a cada temporada; quem completa <b>${cfg} anos</b> sem subir é liberado na virada. O potencial é a estimativa do olheiro e fica mais precisa com os anos de clube.
      ${lotado ? '<b>Elenco principal cheio</b>: dispense alguém antes de subir um garoto.' : ''}</p></div>
      <div class="cr-scroll"><table class="cr-table" style="min-width:640px"><thead><tr><th class="l" style="cursor:default">Jogador</th><th class="l" style="cursor:default">Pos</th><th style="cursor:default">Idade</th><th style="cursor:default">OVR</th><th style="cursor:default">Pot. (est.)</th><th style="cursor:default">Na base</th><th style="cursor:default"></th></tr></thead><tbody>
      ${base.slice().sort((a, b) => b.idade - a.idade || b.ovr - a.ovr).map(j => { const e = estimativa(j, j.anos || 0);
        return `<tr style="cursor:default"><td class="l"><b>${esc(j.nome)}</b>${j.idade >= cfg - 1 ? `<br><small style="color:var(--amber-500)">${j.idade >= cfg ? 'Chegou ao limite: suba ou será liberado' : 'Último ano na base'}</small>` : ''}</td><td class="l"><span class="cr-pos cr-pos--${GRUPO[j.posicaoDetalhada]}">${j.posicaoDetalhada}</span></td>
        <td>${j.idade}</td><td class="cr-ovr">${j.ovr}</td><td class="cr-pot">${e.min === e.max ? e.min : e.min + '–' + e.max}</td><td>${j.anos || 0} ${(j.anos || 0) === 1 ? 'ano' : 'anos'}</td>
        <td><div class="cr-acts" style="flex-wrap:nowrap"><button type="button" class="pf-btn" data-a="subir" data-id="${esc(j.uid)}" style="min-height:34px;padding:0 10px;font-size:14px;width:auto"${lotado ? ' disabled' : ''}>Subir</button>
          <button type="button" class="pf-btn-alt" data-a="base-dispensar" data-id="${esc(j.uid)}" style="min-height:34px;padding:0 10px;font-size:14px;width:auto">Dispensar</button></div></td></tr>`; }).join('') || '<tr><td class="l" colspan="7">Sua base está vazia: novos garotos chegam a cada virada de temporada.</td></tr>'}</tbody></table></div>`;
  },
  async subir(uid) { const r = C.subirDaBase(this.c, uid); this.msg = r.ok ? { t: 'good', x: `${r.jogador.nome} subiu para o elenco principal.` } : { t: 'bad', x: r.motivo }; await this.aposMudanca(); this.render(true); },
  async dispensarBase(uid) { const r = C.dispensarDaBase(this.c, uid); this.msg = r.ok ? { t: 'warn', x: 'Garoto dispensado (foi para o mercado de livres).' } : { t: 'bad', x: r.motivo }; await this.aposMudanca(); this.render(true); },
  mercadoFinancas(fin) {
    const eu = this.eu(), m = this.mundo(), ced = MK.cedidosPor(m, this.c.usuario), emp = eu.elenco.filter(p => p.emp), h = this.c.historico;
    return `<div class="cr-pad"><div class="cr-kv"><div><span>Verba de transferência</span><b>${mi(fin.orcTransferencia)}</b></div><div><span>Orçamento salarial</span><b>${mi(fin.orcSalario)}/ano</b></div><div><span>Folha atual</span><b>${mi(fin.folha)}/ano</b></div>
      <div><span>Folga salarial</span><b style="color:${fin.folgaSalarial < 0 ? 'var(--red-card)' : 'var(--mint-300)'}">${mi(fin.folgaSalarial)}/ano</b></div><div><span>Poder do clube</span><b>${num(fin.poder, 1)}</b></div><div><span>Reputação</span><b>${fin.reputacao > 0 ? '+' : ''}${num(fin.reputacao, 1)}</b></div></div>
      <p class="cr-hint">O orçamento salarial e a verba de transferência são renovados a cada temporada pela divisão, pela tradição do clube e pelo desempenho; os prêmios de liga e copas entram no fim do ano.</p>
      ${emp.length ? `<p class="cr-warn">Emprestados para você: ${emp.map(p => `<b>${esc(p.nome)}</b> (${esc(p.emp.dono)})`).join(', ')}.</p>` : ''}
      ${ced.length ? `<p class="cr-warn">Cedidos por você: ${ced.map(x => `<b>${esc(x.jogador.nome)}</b> → ${esc(x.para)}`).join(', ')}.</p>` : ''}
      ${h.length ? `<h3 style="margin:8px 0 0;font:800 18px/1 var(--font-display);letter-spacing:.06em;text-transform:uppercase">Histórico</h3><ul class="cr-list">${h.slice().reverse().map(x => `<li class="cr-li"><div class="cr-li__d"><b>${x.ano}</b></div><div class="cr-li__t"><b>${x.posicao}º na Série ${x.divisao}</b><small>Prêmios ${mi(x.premio || 0)}${x.movimento ? ' · ' + (x.movimento === 'subiu' ? 'subiu de divisão' : 'rebaixado') : ''}</small></div><span></span></li>`).join('')}</ul>` : ''}</div>`;
  },

  /* ---------- ABA COMPETIÇÕES ---------- */
  abaComp() {
    const t = this.c.temp, sel = this.sub.comp, eu = this.eu();
    const ops = [['A', 'Série A'], ['B', 'Série B'], ['C', 'Série C'], ['copa', 'Copa do Brasil'], ['lib', 'Libertadores'], ['sul', 'Sul-Americana']];
    let corpo = '';
    if (this.c.fase !== 'jogando') corpo = '<p class="pf-msg">As competições do próximo ano são sorteadas quando a temporada começa.</p>';
    else if (['A', 'B', 'C'].includes(sel)) corpo = this.tabelaHtml(tabelaDaLiga(t.ligas[sel]), sel);
    else corpo = this.copaHtml(sel);
    return `<div class="cr-body"><section class="pf-panel"><header class="pf-panel__head pf-panel__head--green"><h2>${ICO.taca}${esc(NOME_COMP[sel])}</h2><span class="pf-panel__tag">${t.ano}</span></header>
      <div class="cr-sub">${ops.map(([k, n]) => `<button type="button" class="cr-pill${sel === k ? ' on' : ''}" data-a="sub" data-g="comp" data-v="${k}">${n}${k === eu.divisao ? ' ★' : ''}</button>`).join('')}</div>${corpo}</section></div>`;
  },
  copaHtml(k) {
    const t = this.c.temp[k], eu = this.c.usuario, etapas = t.etapas.slice().reverse();
    const camp = t.campeao ? `<p class="cr-good" style="margin:var(--space-3) var(--space-4)">Campeão: <b>${esc(t.campeao)}</b></p>` : '';
    return camp + etapas.map((e, i) => {
      const nome = k === 'copa' && e.id === 'fase1' ? 'Primeira fase' : (C.NOME_ETAPA[e.id] || e.id);
      if (e.tipo === 'grupos') {
        const tabs = tabelasDosGrupos(e);
        return `<details class="cr-etapa"${i === 0 ? ' open' : ''}><summary>${esc(nome)}<span class="cr-tag">${e.grupos.length} grupos</span></summary><div class="cr-grupos">${tabs.map((tb, gi) => `<div class="cr-grp"><h4>Grupo ${String.fromCharCode(65 + gi)}</h4><table>${tb.map((l, r) => `<tr class="${l.nome === eu ? 'is-me ' : ''}${r < 2 ? 'q' : ''}"><td>${esc(vis(l.nome).sg)} · ${esc(l.nome)}</td><td>${l.P}</td><td>${l.J}</td><td>${l.SG > 0 ? '+' : ''}${l.SG}</td></tr>`).join('')}</table></div>`).join('')}</div></details>`;
      }
      return `<details class="cr-etapa"${i === 0 ? ' open' : ''}><summary>${esc(nome)}<span class="cr-tag">${e.ties.length} confrontos</span></summary>${e.ties.map(tie => {
        const [ga, gb] = placarTie(tie), jogou = tie.jogos.some(j => j.hg !== null), me = tie.a === eu || tie.b === eu;
        const sc = jogou ? `${ga} x ${gb}${tie.pen ? ` <small>(pên. ${tie.pen[0]}-${tie.pen[1]})</small>` : ''}` : 'x';
        return `<div class="cr-tie${me ? ' is-me' : ''}"><span class="${tie.vencedor === tie.a ? 'w' : ''}">${esc(tie.a)}</span><span class="sc">${sc}</span><span class="${tie.vencedor === tie.b ? 'w' : ''}">${esc(tie.b)}</span><small style="color:var(--chalk-muted)">${tie.dois ? 'ida e volta' : 'jogo único'}</small></div>`;
      }).join('')}</details>`;
    }).join('') || '<p class="pf-msg">Ainda não há fases sorteadas.</p>';
  },
};

/** Resultado do ano (campeões e classificações) sem simular nada. */
function resultadoDoAno(c) {
  const t = c.temp, classificacao = {};
  for (const d of ['A', 'B', 'C']) classificacao[d] = tabelaDaLiga(t.ligas[d]).map(l => l.nome);
  return { classificacao, campeoes: { A: classificacao.A[0], B: classificacao.B[0], C: classificacao.C[0], copa: t.copa.campeao, lib: t.lib.campeao, sul: t.sul.campeao } };
}

export { Carr, Pick as EscolhaCarreira };
