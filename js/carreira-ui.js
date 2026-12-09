/**
 * carreira-ui.js — TELAS DO MODO CARREIRA: escolha do clube (60 times) e o painel do manager.
 *
 * Painel (#carr), no mesmo tema de estádio das telas Central e Tática (casca em js/casca.js + css/gestao.css; classes pf-* e cr-*), com quatro abas:
 *   INÍCIO        próxima partida (jogar ou simular), classificação, calendário, últimos resultados, situação do elenco e fim de temporada;
 *   ELENCO        tabela dos jogadores (posição, idade, overall, potencial estimado, valor, salário, contrato, energia, status) e a ficha de cada um,
 *                 com o painel em destaque da Escalação & Tática (formação, postura, titulares e táticas salvas);
 *   MERCADO       comprar (livres e clubes), propostas recebidas, base (categorias de base) e as finanças (com o extrato) — negócios só nas janelas;
 *   COMPETIÇÕES   Séries A, B e C, Copa do Brasil, Libertadores e Sul-Americana (tabelas, chaves e grupos).
 * A lógica vive em carreira.js (mundo, calendário, virada) e mercado.js; a ligação com o campo (transmissão) em carreira-liga.js.
 * Salva a carreira (Armazem, comprimido) depois de cada partida e de cada negócio.
 */
import { GuiaCarreira } from './guia-carreira.js';
import { Clubes, Elenco, Liga, Central, Escolha, Uniformes } from './campeonato.js';
import { Painel, Tatica } from './tatica.js';
import { Taticas } from './taticas-salvas.js';
import { game } from './main.js';
import { Som } from './audio.js';
import { miniCamisa } from './camisa.js';
import { Armazem } from './armazem.js';
import * as C from './carreira.js';
import { Dir } from './carreira.js';
import * as MK from './mercado.js';
import { Ponte } from './carreira-liga.js';
import { forcaDeElenco, tabelaDaLiga, tabelaLiga, tabelasDosGrupos, placarTie } from './competicoes.js';
import { jogosDoEvento, NOME_COMP } from './calendario.js';
import { diaDoEvento } from './descanso.js';
import { idadeDe, estimativa, potencialDe } from './potencial.js';
import { Lesao } from './lesao.js';
import { V } from './virada.js';
import { montarCasca, quadro, barra, cabeca, dpos, linhasKv, corEnergia, ICO_GESTAO } from './casca.js';

const $id = id => document.getElementById(id);
/** Áreas com rolagem própria no celular. */
const LISTAS = ['.cr-pane.on', '.cr-corpo', '.pf-qlist', '#b-res', '.cr-comp-corpo', '.cr-jogos'];
const esc = Clubes.esc;
const kit = (v, cls = '') => miniCamisa(v).replace('class="pf-kit"', `class="pf-kit ${cls}"`);
const vis = nome => Clubes.visual(nome);
const ICO = {
  ...ICO_GESTAO,
  taca: '<svg class="pf-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10v5a5 5 0 0 1-10 0z"/><path d="M7 5H3v2a4 4 0 0 0 4 4M17 5h4v2a4 4 0 0 1-4 4"/><path d="M12 13v4M8 21h8M9 17h6v4H9z"/></svg>',
  camisa: '<svg class="pf-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3 3 6 1 11l4 2 1-2v10h12V11l1 2 4-2-2-5-5-3c-1 2-7 2-8 0z"/></svg>',
  apito: '<svg class="pf-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="14" r="5"/><path d="M11 9h11v5h-8M4 6 2 4M8 6V3"/></svg>',
  casa: '<svg class="pf-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11 12 3l9 8M5 10v10h14V10"/></svg>',
  troca: '<svg class="pf-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h14l-3-3M20 16H6l3 3"/></svg>',
  cal: '<svg class="pf-ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
};
/** R$ em milhões, no formato da tela ("R$ 12,3 mi"). */
const mi = v => 'R$ ' + (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(v && Math.abs(v) < 1 ? 2 : 1)).replace('.', ',') + ' mi';
const num = (v, d = 0) => Number(v).toFixed(d).replace('.', ',');
const DIAS_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
/** "qua 18/03" a partir do dia do ano (0 = 1º de janeiro). */
const dataDoDia = (ano, dia) => { const d = new Date(ano, 0, 1 + dia); return `${DIAS_SEMANA[d.getDay()]} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`; };
const GRUPO = { GOL: 'GOL', ZAG: 'DEF', LD: 'DEF', LE: 'DEF', MEI: 'MEI', ATA: 'ATA' };
const ATTRS = [['forca', 'Força'], ['curva', 'Curva'], ['velocidade', 'Velocidade'], ['drible', 'Drible'], ['posicionamento', 'Posicion.'], ['marcacao', 'Marcação'], ['reflexo', 'Reflexo'], ['folego', 'Fôlego']];
const SLOT = 'carreira', RESUMO = 'nst_carr_resumo';
const COR_POS = { GOL: 'var(--gold)', ZAG: 'var(--ice)', LE: 'var(--amber-500)', LD: 'var(--amber-500)', MEI: 'var(--emerald)', ATA: 'var(--red-card)' };
const OVR_PISO = 45;                                                    // começo do controle "OVR mínimo" do mercado (no piso = sem filtro)
const mi2 = n => `R$ ${(Math.round(n * 100) / 100).toFixed(2).replace('.', ',')} mi`;     // valores exatos (o mi() arredonda e escondia centavos)
const anos = n => `${n} ${n === 1 ? 'ano' : 'anos'}`;
const plural = n => `${n} ${n === 1 ? 'jogador' : 'jogadores'}`;
const semAcento = t => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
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
  el: null, sel: null, filtro: 'A', clubes: [],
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
    })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' }));      // ordem alfabética (ignora acentos e maiúsculas)
    this.desenhar();
  },
  erro() {
    this.el.innerHTML = `<main class="pf-hub pf-pick"><div class="pf-hubtop"><button class="pf-foot__btn pf-back" type="button" data-a="menu">‹ Menu</button><span class="pf-hubtop__t">Nova carreira</span></div>
      <div class="pf-pickwrap"><section class="pf-panel"><header class="pf-panel__head pf-panel__head--ink"><h2>Elencos não encontrados</h2></header>
      <div class="cr-pad"><p class="cr-hint">Não consegui abrir os arquivos <b>${Object.values(ARQUIVOS).join(', ')}</b> ao lado do jogo. Se você abriu o <b>index.html</b> direto da pasta, o navegador bloqueia a leitura:
      rode o jogo por um servidor local ou pelo GitHub Pages.</p></div></section></div></main>`;
  },
  desenhar() {
    const nA = this.clubes.filter(c => c.div === 'A').length, cont = d => this.clubes.filter(c => c.div === d).length;
    this.el.innerHTML = `<main class="pf-hub pf-pick">
      <div class="pf-hubtop"><button class="pf-foot__btn pf-back" type="button" data-a="menu">‹ Menu</button><span class="pf-hubtop__t">Nova carreira</span></div>
      <div class="pf-pickwrap"><section class="pf-panel" aria-labelledby="cp-h">
        <header class="pf-panel__head pf-panel__head--green"><h2 id="cp-h">${ICO.taca}Escolha seu clube</h2><span class="pf-panel__tag">${this.clubes.length} clubes</span></header>
        <p class="pf-pickintro">Comande qualquer clube das Séries A, B ou C. Disputa a liga, a Copa do Brasil e, se classificar, a Libertadores ou a Sul-Americana; sobe e desce de divisão,
          negocia jogadores nas janelas e cuida da base. ${nA} clubes na elite; quanto menor a divisão, menor o orçamento.</p>
        <div class="cr-pickbar">
          ${[['A', 'Série A'], ['B', 'Série B'], ['C', 'Série C']].map(([k, t]) => `<button type="button" class="cr-pill${this.filtro === k ? ' on' : ''}" data-f="${k}">${t} · ${cont(k)}</button>`).join('')}
        </div>
        <div id="cp-body" style="padding:var(--space-4);background:var(--board-green)"></div>
      </section></div>
      <div class="pk-foot"><span id="cp-sel">Toque em um clube para escolher</span><button id="cp-go" class="pf-btn pf-btn--play" type="button" disabled><span class="pf-btn__lbl">Começar carreira</span></button></div></main>`;
    this.lista(); if (this.sel) this.escolher(this.sel);
  },
  lista() {
    const ls = this.clubes.filter(c => c.div === this.filtro);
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
  el: null, c: null, aba: 'inicio', sub: { inicio: 'jogo', elenco: 'principal', mercado: 'comprar', comp: 'A', compv: 'tabela' },
  ord: { k: 'ovr', dir: -1 }, posFiltro: 'T', ordMercado: 'ovr', ofAberta: null, ofValor: null, ofRes: null, sel: null, neg: null, msg: null, filtrosAbertos: true,   // celular: Mercado › Comprar abre na pesquisa; a lista aparece em "Ver jogadores"
  filtroMercado: { origem: 'T', pos: 'T', busca: '', idadeMax: 40, ovrMin: 0 }, confirma: null, renovar: null,

  aberta() { return !!this.el && this.el.classList.contains('show'); },
  ocultar() { if (this.el) this.el.classList.remove('show'); },
  criar() {
    if (this.el) return this.el;
    this.el = document.createElement('div'); this.el.id = 'carr'; this.el.className = 'scr'; this.el.setAttribute('aria-live', 'polite');
    document.getElementById('tatica').before(this.el);
    this.el.addEventListener('click', e => this.clique(e));
    this.el.addEventListener('input', e => this.entrada(e));
    this.el.addEventListener('change', e => this.entrada(e));
    this.toastEl = document.createElement('div'); this.toastEl.className = 'pf-toast pf-cr-toast'; this.toastEl.setAttribute('role', 'status');
    document.addEventListener('keydown', e => { if (e.key !== 'Escape' || !this.aberta()) return; if (this.neg) { this.neg = null; this.render(true); } else if (this.sel) this.fecharFicha(); });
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
    this.c = c; Ponte.c = c; this.aba = 'inicio'; this.sub.inicio = 'jogo'; this.sub.elenco = 'principal'; this.sub.compv = 'tabela'; this.rodada = {}; this.filtrosAbertos = true; this.sel = null; this.neg = null; this.msg = null; this.confirma = null; this.renovar = null;
    Central.aoCarreira = () => this.mostrar(); Ponte.aoMudar = () => this.salvar();
    if (nova) await this.salvar();
    this.mostrar();
  },
  voltarAoMenu() { this.ocultar(); game.menuOpen = true; document.getElementById('menu-btn').click(); },
  mostrar() {
    if (this.c && this.c.fase === 'jogando' && !this.emAndamento()) Ponte.guardarTatica();      // volta da Escalação & Tática: titulares e energia média refletem o time de agora
    this.criar(); Escolha.ocultar(); Pick.ocultar(); $id('menu').classList.remove('show'); game.menuOpen = true; game.input.cancel();
    if (this.c.extra && this.c.extra.diaADia === undefined) this.c.extra.diaADia = true;   // calendário dia a dia (saves antigos entram no modo)
    this.el.classList.add('show'); this.render(); this.rolarTopo();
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
  async aposMudanca() { if (this.c.fase === 'jogando') Ponte.ligar(this.c); await this.salvar(); this.render(true); },

  /* ----- ações de jogo ----- */
  /** A partida do usuário já está rolando (retomar sem perder o placar). */
  emAndamento() { const a = Ponte.atual; return !!(a && a.fx && game.lineups && game.match && !game.match.over && game.match.fx === a.fx); },
  jogar() {
    if (C.desempregado(this.c)) return this.render();
    if (this.faltaDias() > 0) return this.avancar();
    if (this.emAndamento()) { this.ocultar(); game.menuOpen = false; game.input.cancel(); return; }
    const p = Ponte.partida(); if (!p) return this.render();
    if (!p.emCampo) { this.msg = { t: 'bad', x: 'Esta partida só pode ser simulada (sem elenco do adversário).' }; return this.render(); }
    this.ocultar(); Uniformes.abrir(p.fx);
  },
  simular() { if (this.emAndamento() || C.desempregado(this.c) || this.faltaDias() > 0) return; Ponte.simular(); this.render(); },

  /* ----- navegação e cliques ----- */
  clique(e) {
    if (this.correndo) return;                                                  // o calendário está correndo: espera chegar
    const b = e.target.closest('[data-a]'); if (!b || b.disabled) return;
    const a = b.dataset.a, v = b.dataset.v, id = b.dataset.id;
    const limpar = () => { this.toastEl.classList.remove('is-on'); this.sel = null; this.neg = null; this.msg = null; this.confirma = null; this.ofAberta = null; this.ofValor = null; this.ofRes = null; };
    const f = {
      guia: () => GuiaCarreira.abrir(this),
      menu: () => this.voltarAoMenu(), aba: () => { this.aba = v; this.filtrosAbertos = true; limpar(); this.render(); this.rolarTopo(); },
      'ver-elenco': () => { this.aba = 'elenco'; this.sub.elenco = 'principal'; limpar(); this.render(); this.rolarTopo(); },
      sub: () => { this.sub[b.dataset.g] = v; if (b.dataset.g === 'mercado') this.filtrosAbertos = true; limpar(); this.render(true); },
      rod: () => { this.rodada[this.sub.comp] = +v; this.render(true); },
      avancar: () => this.avancar(), 'dem-aceitar': () => this.aceitarProposta(v), jogar: () => this.jogar(), sim: () => this.simular(), tat: () => this.abrirTatica(),
      pos: () => { this.posFiltro = v; this.render(true); },
      ordenar: () => { this.ord = { k: v, dir: -1 }; this.render(true); },
      col: () => { this.ord = { k: v, dir: this.ord.k === v ? -this.ord.dir : (v === 'nome' || v === 'pos' ? 1 : -1) }; this.render(true); },
      jogador: () => { this.sel = this.sel === id ? null : id; this.confirma = null; this.render(true); }, 'ficha-fechar': () => this.fecharFicha(),
      vender: () => this.alternarLista(id, 'venda'), emprestar: () => this.alternarLista(id, 'emprestimo'), travar: () => this.alternarLista(id, 'travar'),
      dispensar: () => this.dispensar(id), 'dispensar-sim': () => this.dispensar(id, true), 'dispensar-nao': () => { this.confirma = null; this.render(true); },
      'ord-mercado': () => { this.ordMercado = v; this.render(true); },
      filtros: () => { this.filtrosAbertos = !this.filtrosAbertos; this.render(true); },
      negociar: () => { this.neg = { id, de: b.dataset.de || null }; this.msg = null; this.render(true); },
      'neg-fechar': () => { this.neg = null; this.render(true); }, 'ng-passo': () => this.passoNegociacao(b.dataset.c, +v), proposta: () => this.proposta(), contra: () => this.proposta(true), emp: () => this.emprestimo(+v),
      'of-contra': () => this.abrirContra(+id), 'of-passo': () => this.ajustarContra(+v), 'of-pre': () => this.ajustarContra(+v, true), 'of-enviar': () => this.contraproposta(+id), 'of-ver': () => this.verAtleta(id),
      aceitar: () => this.responder(+id, true), recusar: () => this.responder(+id, false),
      subir: () => this.subir(id), 'base-dispensar': () => this.dispensarBase(id),
      encerrar: () => this.encerrarTemporada(), iniciar: () => this.iniciarTemporada(), 'renovar-todos': () => { this.renovar = new Set(this.expirando().map(p => p.id)); this.render(true); },
      'renovar-nenhum': () => { this.renovar = new Set(); this.render(true); },
    }[a];
    if (f) f();
  },
  entrada(e) {
    const t = e.target, fm = this.filtroMercado;
    if (t.dataset.comp !== undefined) {                                          // seletor de campeonato (celular)
      if (e.type === 'change' && t.value !== this.sub.comp) { this.sub.comp = t.value; this.render(true); }
      return;
    }
    if (t.dataset.fm) {
      const k = t.dataset.fm;
      const valor = k === 'ovrMin' ? (+t.value <= OVR_PISO ? 0 : +t.value) : k === 'idadeMax' ? +t.value : t.value;
      if (fm[k] === valor) return;   // o "change" ao sair do campo não redesenha a lista (senão o 1º toque em "Negociar" se perdia)
      fm[k] = valor;
      this.atualizarCompra();                                                    // só os cartões: o campo continua com o foco (e o controle, arrastando)
    } else if (t.dataset.ng && this.neg) this.neg[t.dataset.ng] = +t.value;
    else if (t.dataset.of) this.ofValor = +t.value;
    else if (t.dataset.ren) { if (t.checked) this.renovar.add(t.dataset.ren); else this.renovar.delete(t.dataset.ren); }
  },
  abrirTatica() {
    if (this.c.fase !== 'jogando' || C.desempregado(this.c)) return;
    if (!this.emAndamento()) Ponte.preparar();
    this.ocultar(); Painel.abrir('central');                                    // ao fechar, a Tática chama Central.mostrar() que volta para cá
  },

  /* ----- dados auxiliares ----- */
  mundo() { return this.c.mundo; }, eu() { return C.clubeUsuario(this.c); }, ano() { return this.c.mundo.ano; },
  /** Estado de cada jogador do usuário: lesão (dias), suspensão, energia. */
  estado(p) {
    const sa = this.mundo().saude, l = sa.les[p.id], d = sa.disc[p.id];
    return { lesao: l && l.fora > 0 ? l : null, susp: d && d.susp > 0, am: d ? d.am : 0, energia: Math.round(sa.energia[p.id] ?? 100) };
  },
  /** Potencial exibido (só o teto, que o jogador pode ou não alcançar). Do SEU elenco: valor real. De outros clubes: estimativa do olheiro. */
  potTxt(p, meu) { const ano = this.ano(); return `${meu ? potencialDe(p, ano) : estimativa(p, 0, ano).max}`; },
  expirando() { return this.eu().elenco.filter(p => (p.ctr ?? 9) <= 1 && !p.emp); },

  /* =========================== Desenho =========================== */
  render(manterRolagem = false, foco = null) {
    const c = this.c; if (!c) return;
    if (c.fase === 'jogando' && !C.desempregado(c) && C.emFimDeAno(c) && !(c.extra.veredito && c.extra.veredito.ano === c.temp.ano)) { Dir.avaliarFimDeAno(c); this.salvar(); }   // a diretoria avalia o ano (pode demitir)
    const desemp = C.desempregado(c);
    if (!this.emAndamento()) Ponte.preparar();                                  // energia e lesões já com os dias de descanso até o próximo jogo
    const antes = this.posicoes(), eu = this.eu(), m = this.mundo();
    const jogando = c.fase === 'jogando', ano = jogando ? c.temp.ano : m.ano, pos = jogando ? C.posicaoUsuario(c) : null, jan = C.janelaDoUsuario(c);
    if (!desemp && this.aba === 'mercado') this.gerarCaixa();                     // antes do cabeçalho, para o contador de propostas já sair certo
    const fin = MK.resumoFinanceiro(m, eu), nCx = jan.aberta ? (m.caixaEntrada || []).length : 0;
    const abas = [['inicio', ICO.campo, 'Início'], ['elenco', ICO.camisa, 'Elenco'], ['mercado', ICO.mercado, 'Mercado'], ['comp', ICO.taca, 'Competições']];
    const corpo = desemp ? this.telaDemissao() : this.aba === 'inicio' ? this.abaInicio() : this.aba === 'elenco' ? this.abaElenco() : this.aba === 'mercado' ? this.abaMercado(jan) : this.abaComp();
    this.el.innerHTML = montarCasca({
      titulo: `Carreira · ${ano}`, visual: vis(eu.nome), nome: eu.nome, guia: !desemp,
      linha: `Série ${eu.divisao}${pos ? ` · ${pos}º lugar` : ''} · ${jogando ? (jan.aberta ? '<b>Janela aberta</b>' : 'Janela fechada') : 'Entre temporadas'}`,
      fundos: [['Verba de transferência', mi(fin.orcTransferencia)], ['Folga salarial/ano', mi(fin.folgaSalarial), fin.folgaSalarial < 0 ? 'is-bad' : '']],
      abas: desemp ? null : abas.map(([k, i, t]) => ({ a: 'aba', v: k, ico: i, rotulo: t, ativa: this.aba === k, n: k === 'mercado' ? nCx : 0 })),
      corpo: `<section class="pf-cr-view" data-aba="${this.aba}">${corpo}</section>`,
    });
    this.el.appendChild(this.toastEl);
    Som.atualizarBotoes();
    this.restaurar(antes, manterRolagem);
    this.avisar();
    if (foco) { const f = $id(foco); if (f) { f.focus(); if (f.setSelectionRange && f.type !== 'number') f.setSelectionRange(f.value.length, f.value.length); } }
  },
  /** Rolagens da tela (a área da aba, a página nas telas baixas, a ficha aberta e as fileiras de botões). */
  posicoes() {
    const q = s => this.el.querySelector(s), ficha = q('.pf-qpanel[data-ficha]');
    return { el: this.el.scrollTop, corpo: (q('.pf-cr-body') || {}).scrollTop || 0, ficha: ficha ? ficha.dataset.ficha : null, y: ficha ? ficha.scrollTop : 0,
      x: ['.pf-chips', '.pf-msub'].map(s => (q(s) || {}).scrollLeft || 0), tela: this.chaveTela, listas: LISTAS.map(s => (q(s) || {}).scrollTop || 0) };
  },
  restaurar(a, manter) {
    const q = s => this.el.querySelector(s), corpo = q('.pf-cr-body'), ficha = q('.pf-qpanel[data-ficha]');
    if (manter) { this.el.scrollTop = a.el; if (corpo) corpo.scrollTop = a.corpo; }
    // listas com rolagem própria (celular): só voltam à posição se o que está na tela é a mesma lista
    this.chaveTela = [this.aba, ...Object.values(this.sub), JSON.stringify(this.rodada || {}), this.posFiltro, this.ord.k, this.ord.dir, this.ordMercado, !!this.filtrosAbertos].join('|');
    if (manter && a.tela === this.chaveTela) LISTAS.forEach((s, i) => { const e = q(s); if (e) e.scrollTop = a.listas[i]; });
    ['.pf-chips', '.pf-msub'].forEach((s, i) => { const e = q(s); if (e) e.scrollLeft = a.x[i]; });
    if (ficha) { if (ficha.dataset.ficha === a.ficha) ficha.scrollTop = a.y; else ficha.classList.add('is-nova'); }   // só anima a folha quando ela abre
  },
  rolarTopo() { this.el.scrollTop = 0; const c = this.el.querySelector('.pf-cr-body'); if (c) c.scrollTop = 0; },
  /** Mensagem de retorno (this.msg) como aviso flutuante; cada mensagem aparece uma vez. */
  avisar() {
    const m = this.msg; if (!m || m === this.avisada) return;
    this.avisada = m; const t = this.toastEl; t.textContent = m.x; t.dataset.t = m.t;
    clearTimeout(this.toastT); void t.offsetWidth; t.classList.add('is-on');
    this.toastT = setTimeout(() => t.classList.remove('is-on'), Math.min(7000, 2200 + m.x.length * 35));
  },

  /* ---------- ABA INÍCIO ---------- */
  abaInicio() {
    const c = this.c, m = this.mundo();
    if (c.fase === 'entretempo') return this.inicioEntreTemporadas();
    if (C.emFimDeAno(c)) return this.inicioFimDeAno();
    const d = C.proximoJogo(c), eu = this.eu(), ano = c.temp.ano;
    const ult = c.mundo.saude.ultimo[c.usuario], dias = d.diasDesdeUltimo, hoje = C.hojeDe(c), falta = this.faltaDias();
    const titulares = eu.elenco.filter(p => p.titular), enMed = titulares.length ? Math.round(titulares.reduce((s, p) => s + this.estado(p).energia, 0) / titulares.length) : 100;
    const and = this.emAndamento(), adv = vis(d.adversario);
    const tabela = tabelaDaLiga(c.temp.ligas[eu.divisao]);
    const prox = `<section class="pf-panel" aria-labelledby="h-prox"><header class="pf-panel__head pf-panel__head--green"><h2 id="h-prox">${ICO.apito}Próxima partida</h2><span class="pf-panel__tag">${esc(d.nomeComp)}</span></header>
      <div class="cr-pad">
        <div class="pf-nextstrip"><div class="pf-nextstrip__top"><span class="pf-nextstrip__lbl"><span class="cr-pre">${and ? 'Em andamento' : 'Próximo'} · </span><b>${esc(d.rotulo.split(' · ').slice(1).join(' · ') || d.rotulo)}</b></span>
          <span class="pf-venue${d.casa || d.neutro ? '' : ' pf-venue--away'}"><i></i>${d.neutro ? 'Campo neutro' : d.casa ? 'Em casa' : 'Fora de casa'}</span></div>
          <div class="pf-nextstrip__vs">${kit(vis(eu.nome), 'pf-kit--md')}<b>${esc(vis(eu.nome).sg)}</b><span class="pf-nextstrip__x">×</span><b>${esc(adv.sg)}</b>${kit(adv, 'pf-kit--md')}<em>${esc(d.adversario)}</em></div></div>
        ${d.mata ? `<div class="cr-mata"><div><span>${d.dois ? 'Agregado' : 'Mata-mata'}</span><b>${d.dois ? `${d.agregado[0]} x ${d.agregado[1]}` : 'Jogo único'}</b></div>
          <p>${d.decisivo ? (d.dois ? 'Jogo da <b>volta</b>: empate no agregado vai aos <b>pênaltis</b>.' : 'Empate vai aos <b>pênaltis</b>' + (d.prorrogacao ? ' (depois da prorrogação).' : '.')) : 'Jogo de <b>ida</b>: decide na volta (sem gol fora).'}</p></div>` : ''}
        <div class="cr-kv">
          ${hoje !== null && !and ? `<div><span>Hoje</span><b id="cr-hoje">${dataDoDia(ano, hoje)}</b><small id="cr-faltam" style="display:block;margin-top:2px;color:var(--chalk-muted);font:600 12px/1.2 var(--font-body)">${falta > 0 ? `faltam ${falta} ${falta === 1 ? 'dia' : 'dias'}` : 'dia de jogo'}</small></div>` : ''}
          <div><span>${hoje !== null ? 'Próximo jogo' : 'Data'}</span><b>${dataDoDia(ano, d.dia)}</b></div>
          <div><span>Descanso</span><b>${dias === null ? '—' : dias + (dias === 1 ? ' dia' : ' dias')}</b></div>
          <div><span>Energia (titulares)</span><b style="color:${enMed < 70 ? 'var(--amber-500)' : 'var(--mint-300)'}">${enMed}%</b></div>
          ${d.mata ? `<div class="cr-so-desk"><span>${d.dois ? 'Agregado' : 'Mata-mata'}</span><b>${d.dois ? `${d.agregado[0]} x ${d.agregado[1]}` : 'jogo único'}</b></div>` : ''}
        </div>
        ${d.mata ? `<p class="cr-hint cr-so-desk">${d.decisivo ? (d.dois ? 'Jogo da <b>volta</b>: agregado empatado no fim vai aos <b>pênaltis</b>.' : 'Jogo único: empate vai aos <b>pênaltis</b>' + (d.prorrogacao ? ' (depois da prorrogação).' : '.')) : 'Jogo de <b>ida</b>: o confronto se decide na volta (sem gol fora).'}</p>` : ''}
        <div class="cr-acts">${falta > 0 ? `<button class="pf-btn pf-btn--play" type="button" data-a="avancar"${this.correndo ? ' disabled' : ''}><span class="pf-btn__lbl">${this.correndo ? 'Passando os dias…' : `Avançar até o jogo (${falta} ${falta === 1 ? 'dia' : 'dias'})`}</span></button>`
          : `<button class="pf-btn pf-btn--play" type="button" data-a="jogar"><span class="pf-btn__lbl">${and ? 'Retomar partida' : 'Jogar partida'}</span></button>
          ${and ? '' : `<button class="pf-btn-alt pf-btn-alt--amber" type="button" data-a="sim">${ICO.apito}Simular</button>`}`}
          <button class="pf-btn-alt pf-btn-alt--ice" type="button" data-a="tat">${ICO.camisa}Escalação &amp; Tática</button></div>
      </div></section>`;
    const prog = c.temp.eventos.length ? Math.round(100 * c.temp.idx / c.temp.eventos.length) : 0;
    const campanha = C.faseNasCopas(c), nomeFase = { campeao: 'campeão', vice: 'vice', semi: 'semifinal', quartas: 'quartas', oitavas: 'oitavas', fase1: '1ª fase', '16avos': '16 avos', grupos: 'grupos', preliminar: 'fase prévia' };
    const camp = Object.entries(campanha).filter(([, v]) => v).map(([k, v]) => `<div><span>${{ copaDoBrasil: 'Copa do Brasil', libertadores: 'Libertadores', sulamericana: 'Sul-Americana' }[k]}</span><b style="color:${v.emDisputa ? 'var(--mint-300)' : 'var(--chalk-muted)'}">${v.emDisputa ? 'em disputa' : (nomeFase[v.fase] || v.fase)}</b></div>`).join('');
    const sit = `<section class="pf-panel"><header class="pf-panel__head pf-panel__head--ice"><h2>${ICO.camisa}Situação</h2><span class="pf-panel__tag">Temporada ${prog}%</span></header>
      <div class="cr-pad"><div class="cr-kv"><div><span>Série ${eu.divisao}</span><b>${C.posicaoUsuario(c)}º · ${tabela.find(l => l.nome === c.usuario).P} pts</b></div>${camp}</div>${this.painelDiretoria()}${this.situacaoElenco()}</div></section>`;
    const minha = tabela.find(l => l.nome === c.usuario), dir = Dir.estado(c), conf = Math.round(dir.conf);
    const resumo = `<div class="pf-qsum">
      ${quadro('Classificação', `${C.posicaoUsuario(c)}º<i>Série ${eu.divisao}</i>`, 'gold', `<p><em>${minha.P}</em> pts em <em>${minha.J}</em> ${minha.J === 1 ? 'jogo' : 'jogos'}</p>`)}
      ${quadro('Campanha', `${minha.V}<i>V</i> ${minha.E}<i>E</i> ${minha.D}<i>D</i>`, '', `<p>Saldo de gols <em>${minha.SG > 0 ? '+' : ''}${minha.SG}</em></p>`)}
      ${quadro('Confiança da diretoria', `${conf}<i>%</i>`, conf >= 36 ? 'em' : 'bad', barra(conf, conf >= 60 ? '' : conf >= 36 ? 'am' : 'rd'))}
      ${quadro('Energia dos titulares', `${enMed}<i>%</i>`, enMed < 70 ? '' : 'em', barra(enMed, corEnergia(enMed)))}</div>`;
    // No celular as subabas mostram um bloco por vez (a tabela fica em Competições); no computador os blocos aparecem todos juntos.
    const ver = this.sub.inicio, bloco = (k, html) => `<div class="cr-pane${ver === k ? ' on' : ''}" data-pane="${k}">${html}</div>`;
    const nav = `<div class="pf-msub cr-sub-ini" role="group" aria-label="Subabas do início">${[['jogo', 'Próximo jogo'], ['jogos', 'Meus jogos'], ['clube', 'Clube']]
      .map(([k, t]) => `<button type="button" data-a="sub" data-g="inicio" data-v="${k}" aria-pressed="${ver === k}">${t}</button>`).join('')}</div>`;
    return `${resumo}${nav}<div class="cr-body cr-body--2">${bloco('jogo', prox)}${bloco('clube', sit)}
      <section class="pf-panel cr-full cr-so-desk" aria-labelledby="h-tab"><header class="pf-panel__head pf-panel__head--green"><h2 id="h-tab">${ICO.taca}Classificação</h2><span class="pf-panel__tag">Série ${eu.divisao}</span></header>${this.tabelaHtml(tabela, eu.divisao)}</section>
      ${bloco('jogos', `<section class="pf-panel cr-cal"><header class="pf-panel__head pf-panel__head--ink"><h2>${ICO.cal}Calendário</h2><span class="pf-panel__tag">Próximos jogos</span></header>${this.calendarioHtml()}</section>
      <section class="pf-panel cr-res"><header class="pf-panel__head pf-panel__head--gold"><h2>${ICO.taca}Últimos resultados</h2></header>${this.resultadosHtml()}</section>`)}</div>`;
  },
  /* ---------- DIRETORIA ---------- */
  /** Bloco "Diretoria" da aba Início: confiança, meta da temporada, reputação do técnico e o que mexeu na confiança. */
  painelDiretoria() {
    const c = this.c, e = Dir.estado(c), cor = e.conf >= 60 ? 'var(--mint-300)' : e.conf >= 36 ? 'var(--amber-500)' : 'var(--red-card)';
    const aviso = e.aviso === 'ultimato' ? '<p class="cr-alerta"><b>Ultimato da diretoria</b>Mais alguns maus resultados e você será demitido.</p>'
      : e.aviso === 'pressao' ? '<p class="cr-warn">A diretoria está preocupada e cobra resultados.</p>' : '';
    return `<div class="cr-dir"><h3>Diretoria</h3>
      <div class="cr-dir__top"><b style="color:${cor}">${esc(e.humor)}</b><span>Confiança ${Math.round(e.conf)}%</span></div>
      <div class="cr-dir__bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(e.conf)}" aria-label="Confiança da diretoria"><i style="width:${Math.max(2, Math.round(e.conf))}%;background:${cor}"></i><u style="left:${Dir.DIR.AVISO}%"></u></div>
      <div class="cr-kv"><div><span>Meta da temporada</span><b style="font-size:15px">${esc(e.meta.texto)}</b></div><div><span>Posição hoje</span><b>${e.pos}º</b></div><div><span>Reputação</span><b>${Math.round(e.rep)}</b></div></div>
      ${e.protegido ? '<p class="cr-hint">Início de trabalho: a diretoria dá um tempo antes de cobrar.</p>' : ''}${aviso}</div>`;
  },
  /** Resultado da avaliação do ano (fim de calendário): o que a diretoria achou da temporada. */
  vereditoHtml() {
    const x = this.c.extra, v = x && x.veredito; if (!v || v.ano !== this.c.temp.ano) return '';
    const bom = v.delta > 0, cls = v.demitido ? 'cr-bad' : bom ? 'cr-good' : 'cr-warn';
    return `<p class="${cls}"><b>Avaliação da diretoria:</b> ${esc(v.texto)} Confiança agora em ${Math.round(v.conf)}%.</p>`;
  },
  /** Tela de demissão: motivo, passagens por clubes e as propostas de quem dispensou o treinador (substitui as abas enquanto não escolher). */
  telaDemissao() {
    const c = this.c, x = c.extra, dm = x.demissao, m = this.mundo();
    const cards = dm.propostas.map(p => {
      const cl = C.clubeDoMundo(c, p.clube), top = cl ? cl.elenco.map(q => q.ovr).sort((x, y) => y - x).slice(0, 11) : [], ovr = top.length ? Math.round(top.reduce((q, w) => q + w, 0) / top.length) : '—', v = vis(p.clube);
      return `<article class="cr-prop">
        <div class="cr-prop__id">${kit(v, 'pf-kit--md')}<div><h3>${esc(p.clube)}</h3><small>Série ${p.divisao} · ${p.pos}º lugar${p.jogos ? ` · ${p.pontos} pts em ${p.jogos} ${p.jogos === 1 ? 'jogo' : 'jogos'}` : ''}</small></div></div>
        <div class="cr-kv"><div><span>OVR dos titulares</span><b>${ovr}</b></div><div><span>Meta</span><b style="font-size:14px">${esc(p.meta)}</b></div></div>
        <p class="cr-hint">${esc(p.motivo)}.</p>
        <button class="pf-btn pf-btn--play" type="button" data-a="dem-aceitar" data-v="${esc(p.clube)}"><span class="pf-btn__lbl">Aceitar proposta</span></button></article>`;
    }).join('');
    const hist = (x.carreiraClubes || []).map(h => `<li><b>${esc(h.clube)}</b> · ${h.de}${h.ate && h.ate !== h.de ? '–' + h.ate : ''} · ${h.saida === 'demitido' ? '<span class="cr-tag cr-tag--d">Demitido</span>' : h.saida === 'atual' ? 'atual' : esc(h.saida)}</li>`).join('');
    return `<div class="cr-body"><section class="pf-panel cr-final"><header class="pf-panel__head pf-panel__head--red"><h2>${ICO.apito}Você foi demitido</h2><span class="pf-panel__tag">${esc(dm.clube)}</span></header>
      <div class="cr-pad"><p class="cr-bad">${esc(dm.motivo)}</p>
        <p class="cr-hint">Sua reputação caiu. Clubes que dispensaram o treinador por falta de resultado procuram um novo comando: escolha onde recomeçar${dm.tipo === 'fim' ? ' antes de encerrar a temporada' : ' (a temporada continua de onde está)'}.</p>
        <div class="cr-props">${cards}</div>
        ${hist ? `<h3 class="cr-dir__h">Seus clubes</h3><ul class="cr-dir__log">${hist}</ul>` : ''}</div></section></div>`;
  },
  async aceitarProposta(nome) {
    const c = this.c, r = Dir.aceitarProposta(c, nome);
    if (!r.ok) { this.msg = { t: 'bad', x: r.motivo }; return this.render(); }
    Ponte.ligar(c, { guardarTatica: false });                                   // monta a Liga do novo clube (sem herdar a tática do anterior)
    this.msg = { t: 'good', x: `Você assumiu o ${nome}. A diretoria deu 60% de confiança para começar.` }; this.aba = 'inicio'; this.sel = null; this.neg = null;
    await this.salvar(); this.render(); this.rolarTopo();
  },
  /* ---------- CALENDÁRIO DIA A DIA ---------- */
  /** Quantos dias faltam até o jogo (0 = hoje é dia de jogo ou o modo dia a dia está desligado). */
  faltaDias() {
    const c = this.c; if (!c || c.fase !== 'jogando' || C.desempregado(c) || C.emFimDeAno(c) || this.emAndamento()) return 0;
    const h = C.hojeDe(c), d = C.proximoJogo(c); return h === null || !d ? 0 : Math.max(0, d.dia - h);
  },
  /**
   * Corre o calendário um dia por vez (o relógio da tela anda) até o dia do jogo OU até chegar uma proposta por um jogador:
   * nesse caso para na hora e abre Mercado › Propostas.
   */
  async avancar() {
    const c = this.c; if (this.correndo || !this.faltaDias()) return;
    this.correndo = true; this.msg = null; this.render(true);
    const ano = c.temp.ano, esperar = ms => new Promise(ok => setTimeout(ok, ms)); let fim = null;
    try {
      for (;;) {
        const r = C.avancarDia(c); if (!r) break;
        const e = $id('cr-hoje'); if (e) e.textContent = dataDoDia(ano, r.dia);
        const f = $id('cr-faltam'); if (f) f.textContent = r.falta > 0 ? `faltam ${r.falta} ${r.falta === 1 ? 'dia' : 'dias'}` : 'dia de jogo';
        if (r.parou) { fim = r; break; }
        await esperar(260);                                   // ~4 dias por segundo: dá para ver o calendário correndo
      }
    } finally { this.correndo = false; }
    if (fim && fim.parou === 'proposta') {
      const o = fim.oferta;
      this.aba = 'mercado'; this.sub.mercado = 'ofertas'; this.sel = null; this.neg = null;
      this.msg = { t: 'good', x: o.tipo === 'compra' ? `Nova proposta: o ${o.clube} oferece ${mi(o.preco)} por ${o.jogador}.` : `Nova proposta: o ${o.clube} quer ${o.jogador} por empréstimo.` };
    }
    await this.salvar(); this.render(); this.rolarTopo();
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
        ${this.vereditoHtml()}
        ${sobe ? `<p class="cr-good">Acesso conquistado: na próxima temporada você joga a Série ${div === 'C' ? 'B' : 'A'}.</p>` : desce ? `<p class="cr-bad">Rebaixado para a Série ${div === 'A' ? 'B' : 'C'}.</p>` : ''}
        <div class="cr-camps">${tit.map(([k, v]) => `<div class="cr-chip${v === c.usuario ? ' is-gold' : ''}"><span>Campeão · ${esc(k)}</span><b style="font-size:16px">${esc(v || '—')}</b></div>`).join('')}</div>
        <h3 style="margin:8px 0 0;font:800 18px/1 var(--font-display);letter-spacing:.06em;text-transform:uppercase">Contratos que vencem (${exp.length})</h3>
        ${exp.length ? `<p class="cr-hint">Marque quem renova. Quem não renovar sai de graça para o mercado. Renovar paga o salário de mercado atual.</p>
          <div class="cr-acts"><button class="pf-btn-alt" type="button" data-a="renovar-todos" style="flex:0 1 auto;min-width:150px">Marcar todos</button><button class="pf-btn-alt" type="button" data-a="renovar-nenhum" style="flex:0 1 auto;min-width:150px">Desmarcar todos</button></div>
          <div class="cr-scroll"><table class="cr-table cr-ren" style="min-width:520px"><thead><tr><th class="l">Renova</th><th class="l">Jogador</th><th>Idade</th><th>OVR</th><th>Salário atual</th><th>Novo salário</th></tr></thead><tbody>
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
    Ponte.guardarTatica(); C.encerrarTemporada(c, { renovar: ren }); this.renovar = null; this.msg = null; this.aba = 'inicio'; await this.salvar(); this.render(); this.rolarTopo();
  },
  async iniciarTemporada() {
    const c = this.c; C.iniciarTemporada(c); Ponte.ligar(c, { guardarTatica: false }); await this.salvar(); this.aba = 'inicio'; this.render(); this.rolarTopo();
  },

  /* ---------- ABA ELENCO ---------- */
  abaElenco() {
    const sub = this.sub.elenco, nav = `<div class="pf-msub" role="group" aria-label="Subabas do elenco">${[['principal', 'Principal'], ['base', 'Base']]
      .map(([k, t]) => `<button type="button" data-a="sub" data-g="elenco" data-v="${k}" aria-pressed="${sub === k}">${t}</button>`).join('')}</div>`;
    // .cr-corpo: no celular é a área abaixo das subabas (só as listas rolam); no computador não muda nada (display: contents)
    return `${nav}<div class="cr-corpo" data-tela="${sub === 'base' ? 'base' : 'elenco'}">${sub === 'base' ? this.elencoBase() : this.elencoPrincipal()}</div>`;
  },
  elencoPrincipal() {
    const eu = this.eu(), n = eu.elenco.length;
    const grupos = ['T', 'GOL', 'DEF', 'MEI', 'ATA'], cont = k => k === 'T' ? n : eu.elenco.filter(p => GRUPO[p.posicaoDetalhada] === k).length;
    const colunas = [['nome', 'Jogador'], ['pos', 'Pos.'], ['idade', 'Idade'], ['ovr', 'OVR'], ['pot', 'Pot.'], ['valor', 'Valor'], ['sal', 'Salário/ano'], ['ctr', 'Contr.'], ['en', 'Energia']];
    const ls = this.linhasElenco();
    return `${this.destaqueTatica()}${this.resumoElenco()}
      <div class="pf-qtool"><div class="pf-chips" role="group" aria-label="Filtrar por posição">${grupos.map(k => `<button type="button" class="pf-qchip" data-a="pos" data-v="${k}" aria-pressed="${this.posFiltro === k}">${k === 'T' ? 'Todos' : k} <small>${cont(k)}</small></button>`).join('')}</div>
        <div class="pf-qsort" role="group" aria-label="Ordenar"><span>Ordenar por</span>${[['ovr', 'OVR'], ['en', 'Energia'], ['valor', 'Valor']].map(([k, t]) => `<button type="button" class="pf-qchip" data-a="ordenar" data-v="${k}" aria-pressed="${this.ord.k === k}">${t}</button>`).join('')}</div></div>
      <div class="pf-qgrid">
        <section class="pf-panel" aria-labelledby="h-el">${cabeca('ice', ICO.camisa, 'Elenco', `${n} jogadores`, 'h-el')}
          <div class="pf-qhead">${colunas.map(([k, t]) => `<span><button type="button" data-a="col" data-v="${k}" class="${this.ord.k === k ? 'on' : ''}">${t}${this.ord.k === k ? (this.ord.dir > 0 ? ' ▴' : ' ▾') : ''}</button></span>`).join('')}</div>
          <ul class="pf-qlist">${ls.map(l => this.linhaJogador(l)).join('')}</ul>${ls.length ? '' : '<p class="pf-qempty is-on">Nenhum jogador nessa posição.</p>'}</section>
        ${this.fichaDe(this.sel)}
      </div>`;
  },
  /** Painel em destaque no topo da aba Elenco: resumo do esquema atual e o botão grande para abrir a Escalação & Tática. */
  destaqueTatica() {
    const c = this.c, L = Liga.S && Liga.L[Liga.S.user], pronto = c.fase === 'jogando' && L && L.slots;
    if (!pronto) return `<section class="pf-panel">${cabeca('gold', ICO.campo, 'Escalação &amp; Tática')}
      <div class="pf-tac"><p>Disponível quando a temporada começar: é aqui que você define a formação, a postura e os 11 titulares.</p></div></section>`;
    const R = Tatica.resumo(L), post = Tatica.POSTURAS[L.postura || 'equilibrada'], salvas = Taticas.listar(L.nome), uso = salvas.find(t => Taticas.igual(t, L));
    return `<section class="pf-panel" aria-labelledby="h-tt">${cabeca('gold', ICO.camisa, 'Escalação &amp; Tática', `${esc(L.form)} · ${esc(post.nome)}`, 'h-tt')}
      <div class="pf-tac"><div class="pf-tac__st"><div><span>Formação</span><b>${esc(L.form)}</b></div><div><span>Postura</span><b>${esc(post.nome)}</b></div>
        <div class="${R.energia < 70 ? 'wn' : 'ok'}"><span>Energia média</span><b>${R.energia}%</b></div><div class="${R.improv ? 'wn' : 'ok'}"><span>Fora de posição</span><b>${R.improv}</b></div>
        <div><span>Tática em uso</span><b>${uso ? esc(uso.nome) : 'Personalizada'}</b></div></div>
        <button class="pf-btn" type="button" data-a="tat">${ICO.campo}<span class="pf-btn__lbl">Abrir escalação &amp; tática</span><small class="cr-tac-info">${esc(L.form)} · ${esc(post.nome)}${R.improv ? ` · ${R.improv} fora de posição` : ''}</small></button>
        <p>Formação, postura, titulares, substituições e as <b>táticas salvas (${salvas.length})</b>.</p></div></section>`;
  },
  /** Os quatro quadros de resumo do elenco. */
  resumoElenco() {
    const eu = this.eu(), el = eu.elenco, n = el.length, cap = V.TAM_MAX, st = el.map(p => this.estado(p));
    const inj = st.filter(s => s.lesao).length, sus = st.filter(s => !s.lesao && s.susp).length, aptos = n - inj - sus;
    const media = l => l.length ? l.reduce((s, x) => s + x, 0) / l.length : 0;
    const ovr = media(el.map(p => p.ovr)), tit = media(el.filter(p => p.titular).map(p => p.ovr)), en = Math.round(media(st.map(s => s.energia))), cheio = n >= cap;
    return `<div class="pf-qsum">
      ${quadro('Jogadores', `${n}<i>/ ${cap}</i>`, cheio ? 'bad' : '', `${barra(n / cap * 100, cheio ? 'rd' : 'gd')}<p>${cheio ? '<span class="rd">Elenco cheio · dispense para contratar</span>' : `Vagas: <em>${cap - n}</em> · mínimo ${V.TAM_MIN}`}</p>`)}
      ${quadro('OVR médio', num(ovr, 1), 'gold', `<p>Titulares <em>${tit ? num(tit, 1) : '—'}</em></p>`)}
      ${quadro('Energia média', `${en}<i>%</i>`, 'em', barra(en, corEnergia(en)))}
      ${quadro('Disponibilidade', `${aptos}<i>/ ${n} aptos</i>`, '', `<p><span class="rd">${inj} ${inj === 1 ? 'lesionado' : 'lesionados'}</span> · <span class="am">${sus} ${sus === 1 ? 'suspenso' : 'suspensos'}</span></p>`)}</div>`;
  },
  linhasElenco() {
    const ano = this.ano(), eu = this.eu();
    let ls = eu.elenco.map(p => ({ p, nome: p.nome, pos: p.posicaoDetalhada, idade: idadeDe(p, ano), ovr: p.ovr, pot: potencialDe(p, ano), valor: MK.valorMercado(p, ano), sal: p.sal || 0, ctr: p.ctr ?? 0, en: this.estado(p).energia }));
    if (this.posFiltro !== 'T') ls = ls.filter(l => GRUPO[l.pos] === this.posFiltro);
    const { k, dir } = this.ord, g = { GOL: 0, ZAG: 1, LD: 2, LE: 3, MEI: 4, ATA: 5 };
    ls.sort((a, b) => (k === 'nome' ? a.nome.localeCompare(b.nome, 'pt-BR') : k === 'pos' ? g[a.pos] - g[b.pos] : a[k] - b[k]) * dir || b.ovr - a.ovr);
    return ls;
  },
  /** Etiquetas de situação do jogador (lista e ficha). */
  etiquetas(p) {
    const s = this.estado(p), t = [], tag = (cls, txt) => t.push(`<span class="pf-qtag${cls ? ' pf-qtag--' + cls : ''}">${txt}</span>`);
    if (s.lesao) tag('inj', `${esc(s.lesao.tipo || 'Lesão')} ${esc(Lesao.fmtDias ? Lesao.fmtDias(s.lesao.fora) : s.lesao.fora + 'd')}`);
    if (s.susp) tag('sus', 'Suspenso'); else if (s.am === 2) tag('sus', '2 amarelos');
    if (p.titular) tag('tit', 'Titular');
    if (p.aVenda) tag('sale', 'À venda');
    if (p.aEmprestimo) tag('loan', 'Empréstimo');
    if (p.intransferivel) tag('lock', 'Intransferível');
    if (p.emp) tag('lock', `Do ${esc(p.emp.dono)}`);
    return t.join('');
  },
  linhaJogador(l) {
    const p = l.p;
    return `<li><button type="button" class="pf-qrow${this.sel === p.id ? ' is-sel' : ''}" data-a="jogador" data-id="${esc(p.id)}">
      <span class="c-nm"><b>${esc(p.nome)}</b><span>${this.etiquetas(p)}</span></span><span class="c-pos">${dpos(l.pos)}</span><span class="c-age" data-l="IDADE">${l.idade}</span>
      <span class="c-ovr">${l.ovr}</span><span class="c-pot${l.pot > l.ovr + 1 ? ' up' : ''}" data-l="POT.">${l.pot}</span>
      <span class="c-en"><span class="pf-qen"><b>${l.en}%</b>${barra(l.en, corEnergia(l.en))}</span></span>
      <span class="c-val" data-l="VALOR">${mi(l.valor)}<small>${mi(l.sal)}/ano</small></span><span class="c-sal">${mi(l.sal)}</span>
      <span class="c-ctr${l.ctr <= 1 ? ' am' : ''}">${anos(l.ctr)}</span></button></li>`;
  },
  /** Ficha do jogador selecionado (coluna lateral no PC, folha inferior no celular): atributos, contrato e ações. */
  fichaDe(id) {
    const p = id && this.eu().elenco.find(x => x.id === id);
    if (!p) return `<div class="pf-qscrim"></div><aside class="pf-qpanel" aria-label="Ficha do jogador"><div class="pf-qempty pf-qempty-p">${ICO.camisa}Selecione um jogador para ver atributos, contrato e ações.</div></aside>`;
    const jan = C.janelaDoUsuario(this.c), ano = this.ano(), s = this.estado(p), idade = idadeDe(p, ano), custo = Math.round((p.sal || 0) * MK.M.RESCISAO * 100) / 100;
    const blq = jan.aberta ? '' : ' disabled title="Só nas janelas de transferência"';
    const botao = (acao, txt, cls = '', extra = '') => `<button type="button" class="pf-btn pf-btn--sm ${cls}" data-a="${acao}" data-id="${esc(p.id)}"${extra}><span class="pf-btn__lbl">${txt}</span></button>`;
    const acoes = p.emp ? '' : `<div class="pf-qact">
      ${botao('vender', p.aVenda ? 'Tirar da venda' : 'Colocar à venda', p.aVenda ? 'pf-btn--ghost' : '', blq)}
      ${botao('emprestar', p.aEmprestimo ? 'Tirar do empréstimo' : 'Emprestar', p.aEmprestimo ? 'pf-btn--ghost' : 'pf-btn--ice', blq)}
      ${botao('travar', p.intransferivel ? 'Liberar do intransferível' : 'Tornar intransferível', 'pf-btn--ghost pf-btn--wide')}
      ${this.confirma === p.id ? `${botao('dispensar-sim', `Confirmar · ${mi(custo)}`, 'pf-btn--red')}${botao('dispensar-nao', 'Cancelar', 'pf-btn--ghost')}` : botao('dispensar', 'Dispensar jogador', 'pf-btn--bad pf-btn--wide', blq)}</div>`;
    const status = s.lesao ? 'Lesionado' : s.susp ? 'Suspenso' : p.titular ? 'Titular' : 'Reserva';
    const negoc = p.emp ? 'Emprestado a você' : p.intransferivel ? 'Intransferível' : p.aVenda && p.aEmprestimo ? 'Venda e empréstimo' : p.aVenda ? 'À venda' : p.aEmprestimo ? 'Para empréstimo' : 'Fora da lista';
    return `<div class="pf-qscrim is-on" data-a="ficha-fechar"></div><aside class="pf-qpanel is-open" data-ficha="${esc(p.id)}" aria-label="Ficha do jogador">
      <header class="pf-qp__hd" style="--pc:${COR_POS[p.posicaoDetalhada]}"><button type="button" class="pf-qp__x" data-a="ficha-fechar" aria-label="Fechar">✕</button>${kit(vis(this.c.usuario))}<div><h3>${esc(p.nome)}</h3><small>${dpos(p.posicaoDetalhada)} ${idade} anos ${this.etiquetas(p)}</small></div></header>
      <div class="pf-qp__ovr"><div><small>OVR</small><b>${p.ovr}</b></div><div><small>Potencial (máx.)</small><b>${this.potTxt(p, true)}</b></div></div>
      <section class="pf-qp__sec"><h4>Atributos de gameplay</h4><div class="pf-qattr">${ATTRS.map(([k, t]) => `<div>${t}${barra(p[k] || 0, (p[k] || 0) >= 75 ? 'gd' : '')}<b>${p[k] ?? '—'}</b></div>`).join('')}</div></section>
      <section class="pf-qp__sec"><h4>Contrato e situação</h4><div class="pf-qkv">${linhasKv([['Contrato', anos(p.ctr ?? 0)], ['Salário', `${mi(p.sal || 0)}/ano`], ['Valor de mercado', mi(MK.valorMercado(p, ano))], ['Energia', `${s.energia}%`], ['Status', status], ['Negociação', negoc]])}</div></section>
      ${p.emp ? `<p class="pf-qp__note is-warn">Emprestado pelo ${esc(p.emp.dono)} até o fim da temporada ${ano + (p.emp.anos || 1) - 1}: não pode ser vendido nem dispensado.</p><div style="height:14px"></div>`
        : `${jan.aberta ? '' : `<p class="pf-qp__note is-warn">Venda, empréstimo e dispensa só nas janelas de transferência (${jan.abre ? 'abre na semana ' + jan.abre : 'fecha até o fim da temporada'}).</p>`}${this.confirma === p.id ? `<p class="pf-qp__note is-warn">A rescisão custa ${mi(custo)} da verba de transferência.</p>` : ''}${acoes}`}</aside>`;
  },
  fecharFicha() { this.sel = null; this.confirma = null; this.render(true); },
  alternarLista(id, tipo) {
    const p = this.eu().elenco.find(x => x.id === id); if (!p) return;
    if (tipo !== 'travar' && !C.janelaDoUsuario(this.c).aberta) return;
    const op = tipo === 'venda' ? { venda: !p.aVenda } : tipo === 'emprestimo' ? { emprestimo: !p.aEmprestimo } : { intransferivel: !p.intransferivel };
    MK.colocarNoMercado(this.mundo(), this.c.usuario, p.nome, op);
    const txt = tipo === 'venda' ? (p.aVenda ? 'à venda (desconto de 20% no preço): propostas chegam em Mercado › Propostas' : 'fora da lista de venda')
      : tipo === 'emprestimo' ? (p.aEmprestimo ? 'disponível para empréstimo' : 'fora da lista de empréstimo')
        : (p.intransferivel ? 'agora é intransferível: ninguém fará proposta por ele' : 'voltou a poder receber propostas');
    this.msg = { t: 'good', x: `${p.nome}: ${txt}.` };
    if (tipo !== 'travar') this.gerarCaixa(true);
    this.salvar(); this.render(true);
  },
  async dispensar(id, ok = false) {
    const p = this.eu().elenco.find(x => x.id === id); if (!p) return;
    if (!ok) { this.confirma = id; return this.render(true); }
    const r = MK.dispensar(this.mundo(), this.eu(), p); this.confirma = null;
    this.msg = r.ok ? { t: 'good', x: `${p.nome} dispensado. Rescisão de ${mi(r.custo)}.` } : { t: 'bad', x: r.motivo }; if (r.ok) this.sel = null;
    await this.aposMudanca();
  },

  /* ---------- ABA MERCADO ---------- */
  abaMercado(jan) {
    const sub = [['comprar', 'Comprar'], ['ofertas', 'Propostas'], ['financas', 'Finanças']], nCx = jan.aberta ? (this.mundo().caixaEntrada || []).length : 0, n = this.eu().elenco.length;
    const corpo = this.sub.mercado === 'comprar' ? this.mercadoComprar(jan) : this.sub.mercado === 'ofertas' ? this.mercadoOfertas(jan) : this.mercadoFinancas();
    const quando = jan.aberta ? (jan.ate ? `<span>até a <b>semana ${jan.ate}</b></span>` : '<span>antes da <b>nova temporada</b></span>') : `<span>${jan.abre ? `abre na <b>semana ${jan.abre}</b>` : 'volta no <b>fim da temporada</b>'}</span>`;
    return `<div class="pf-msub" role="group" aria-label="Subabas do mercado">${sub.map(([k, t]) => `<button type="button" data-a="sub" data-g="mercado" data-v="${k}" aria-pressed="${this.sub.mercado === k}">${t}${k === 'ofertas' && nCx ? ` <b>${nCx}</b>` : ''}</button>`).join('')}</div>
      <div class="pf-mwin2${jan.aberta ? '' : ' is-closed'}"><span class="st">${esc(jan.rotulo)}</span>${quando}<div class="rl"><span>Elenco ${n}/${V.TAM_MAX}</span><span>${jan.aberta ? 'Pagamento à vista' : 'Finanças liberadas'}</span></div></div>
      <div class="cr-corpo" data-tela="${this.sub.mercado}">${corpo}</div>`;
  },
  avisoCheio(texto) {
    const n = this.eu().elenco.length; if (n < V.TAM_MAX) return '';
    return `<div class="pf-qwarn" role="alert"><div><b>Elenco principal cheio (${n}/${V.TAM_MAX})</b><span>${texto}</span></div><button type="button" class="pf-btn pf-btn--ghost" data-a="ver-elenco"><span class="pf-btn__lbl">Ir ao elenco</span></button></div>`;
  },
  /** Candidatos à compra (filtrados e ordenados): livres e jogadores de clubes. Devolve { total, lista (40 primeiros) }. */
  candidatos() {
    const m = this.mundo(), f = this.filtroMercado, ano = this.ano(), q = semAcento(f.busca.trim()), eu = this.eu(), out = [];
    const ok = p => (f.pos === 'T' || GRUPO[p.posicaoDetalhada] === f.pos || p.posicaoDetalhada === f.pos) && (!q || semAcento(p.nome).includes(q)) && p.ovr >= f.ovrMin && idadeDe(p, ano) <= f.idadeMax && !p.emp;
    if (f.origem === 'T' || f.origem === 'L') for (const p of m.livres) if (ok(p)) out.push({ p, de: null });
    for (const c of m.clubes) if (c !== eu && (f.origem === 'T' || f.origem === c.divisao)) for (const p of c.elenco) if (ok(p)) out.push({ p, de: c });
    if (this.ordMercado === 'preco') for (const o of out) o.pedido = MK.pedidoDe(o.p, o.de, ano);
    out.sort(this.ordMercado === 'preco' ? (a, b) => a.pedido - b.pedido || b.p.ovr - a.p.ovr : this.ordMercado === 'idade' ? (a, b) => idadeDe(a.p, ano) - idadeDe(b.p, ano) || b.p.ovr - a.p.ovr : (a, b) => b.p.ovr - a.p.ovr);
    return { total: out.length, lista: out.slice(0, 40) };
  },
  mercadoComprar(jan) {
    const f = this.filtroMercado, r = this.candidatos();
    const op = (lista, v) => lista.map(([k, t]) => `<option value="${k}"${v === k ? ' selected' : ''}>${t}</option>`).join('');
    return `${this.avisoCheio('Para contratar, dispense ou venda alguém na aba Elenco.')}
      <section class="pf-panel cr-compra${this.filtrosAbertos ? ' is-filtrando' : ''}" aria-labelledby="b-h">${cabeca('ice', ICO.bola, 'Comprar', `<span id="b-count">${plural(r.total)}</span>`, 'b-h')}
        <div class="pf-mfil">
          <button type="button" class="cr-filtros" data-a="filtros" aria-expanded="${!!this.filtrosAbertos}">Filtros${this.filtrosAtivos() ? ` <b>${this.filtrosAtivos()}</b>` : ''}</button>
          <label class="pf-fld pf-fld--q"><span>Buscar por nome</span><input id="fm-busca" data-fm="busca" type="search" placeholder="Ex.: Rocha" autocomplete="off" value="${esc(f.busca)}"></label>
          <label class="pf-fld"><span>Origem do jogador</span><select id="fm-origem" data-fm="origem">${op([['T', 'Todas as origens'], ['A', 'Série A'], ['B', 'Série B'], ['C', 'Série C'], ['L', 'Sem clube']], f.origem)}</select></label>
          <label class="pf-fld"><span>Posição</span><select id="fm-pos" data-fm="pos">${op([['T', 'Todas'], ['GOL', 'Goleiro'], ['DEF', 'Defensores'], ['ZAG', '· Zagueiro'], ['LE', '· Lateral esq.'], ['LD', '· Lateral dir.'], ['MEI', 'Meias'], ['ATA', 'Atacantes']], f.pos)}</select></label>
          <label class="pf-fld"><span>OVR mínimo <em id="fm-ovr-v">${Math.max(OVR_PISO, f.ovrMin)}</em></span><input id="fm-ovr" data-fm="ovrMin" type="range" min="${OVR_PISO}" max="90" value="${Math.max(OVR_PISO, f.ovrMin)}"></label>
          <label class="pf-fld"><span>Idade máxima <em id="fm-idade-v">${f.idadeMax}</em></span><input id="fm-idade" data-fm="idadeMax" type="range" min="17" max="45" value="${Math.min(45, f.idadeMax)}"></label>
        </div>
        <div class="pf-pbody"><div class="pf-qsort"><span>Ordenar</span>${[['ovr', 'Maior OVR'], ['preco', 'Menor pedido'], ['idade', 'Mais jovem']].map(([k, t]) => `<button type="button" class="pf-qchip" data-a="ord-mercado" data-v="${k}" aria-pressed="${this.ordMercado === k}">${t}</button>`).join('')}</div></div>
        ${this.filtrosAbertos ? '<button type="button" class="cr-filtros cr-filtros--ver" data-a="filtros">Ver jogadores</button>' : ''}
        <div id="b-res">${this.listaCompra(jan, r)}</div></section>
      ${this.negociacao()}`;
  },
  /** Quantos filtros estão diferentes do padrão (mostrado no botão "Filtros" do celular). */
  filtrosAtivos() { const f = this.filtroMercado; return (f.origem !== 'T') + (f.pos !== 'T') + (f.ovrMin > OVR_PISO) + (f.idadeMax < 40); },
  /** Só os cartões (redesenhados enquanto o usuário digita ou arrasta um filtro, sem perder o foco). */
  listaCompra(jan, r) {
    const m = this.mundo(), ano = this.ano(), eu = this.eu(), fin = MK.resumoFinanceiro(m, eu);
    if (!r.lista.length) return '<p class="pf-qempty is-on">Nenhum jogador com esses filtros.</p>';
    return `<ul class="pf-mlist">${r.lista.map(({ p, de }) => {
      const av = MK.avaliarCompra(m, eu, p, de), pedido = de ? av.pedido : 0;
      return `<li class="pf-mcard"><span class="c-ovr">${p.ovr}</span>
        <div class="m-nm"><b>${esc(p.nome)} ${dpos(p.posicaoDetalhada)}</b><span>${de ? kit(vis(de.nome)) : ''}<u>${de ? esc(de.nome) : 'Sem clube'}</u> · ${idadeDe(p, ano)} anos · POT est. <u>${this.potTxt(p, false)}</u>${de ? ` · Série ${de.divisao}` : ''}${p.aVenda ? ' · <u>à venda</u>' : ''}</span></div>
        <div class="m-cmp">${this.comparar(p, pedido, av.salPedido, fin)}</div>
        <div class="m-act"><div class="px">${de ? mi(pedido) : 'Grátis'}<small>${de ? 'Pedido' : 'Livre'} · salário ${mi(av.salPedido)}/ano</small></div>
          <button type="button" class="pf-btn" data-a="negociar" data-id="${esc(p.id)}" data-de="${de ? esc(de.nome) : ''}"${jan.aberta ? '' : ' disabled'}><span class="pf-btn__lbl">${jan.aberta ? 'Negociar' : 'Janela fechada'}</span></button></div></li>`;
    }).join('')}</ul>${r.total > r.lista.length ? `<p class="pf-fnote">Mostrando 40 de ${r.total}. Refine os filtros para ver outros. POT é o teto estimado pelo olheiro.</p>` : ''}`;
  },
  /** Etiquetas de comparação de um alvo com o seu elenco e com os seus dois orçamentos. */
  comparar(p, pedido, sal, fin) {
    const det = p.posicaoDetalhada, mesmos = this.eu().elenco.filter(q => q.posicaoDetalhada === det).sort((a, b) => b.ovr - a.ovr);
    const n = Math.max(1, mesmos.filter(q => q.titular).length), ref = mesmos[Math.min(n, mesmos.length) - 1], out = [];
    const tag = (cls, ico, txt) => out.push(`<span class="pf-cmp${cls ? ' pf-cmp--' + cls : ''}">${ico ? `<b>${ico}</b> ` : ''}${txt}</span>`);
    if (!ref) tag('up', '↑', `Preenche vaga em ${det}`);
    else if (p.ovr > ref.ovr) tag('up', '↑', `+${p.ovr - ref.ovr} sobre o ${n}º ${det} (${esc(ref.nome.split(' ').slice(-1)[0])})`);
    else tag('', '', `Reserva · não melhora ${det}`);
    const folga = fin.folgaSalarial;
    if (sal > folga) tag('bad', '!', `Estoura a folha<span class="cr-det"> (+${mi(sal)}/ano)</span>`);
    else if (sal > folga * 0.5) tag('warn', '▲', `Aperta a folha<span class="cr-det"> (+${mi(sal)}/ano)</span>`);
    else tag('', '✓', `Folha cabe<span class="cr-det"> (+${mi(sal)}/ano)</span>`);
    if (pedido > fin.orcTransferencia) tag('bad', '!', 'Acima da verba');
    return out.join('');
  },
  atualizarCompra() {
    const alvo = $id('b-res'); if (!alvo) return;
    const r = this.candidatos(), f = this.filtroMercado;
    alvo.innerHTML = this.listaCompra(C.janelaDoUsuario(this.c), r); $id('b-count').textContent = plural(r.total);
    $id('fm-ovr-v').textContent = Math.max(OVR_PISO, f.ovrMin); $id('fm-idade-v').textContent = f.idadeMax;
  },
  /** Janela de negociação (folha no celular, centralizada no PC). */
  negociacao() {
    const n = this.neg; if (!n) return '';
    const m = this.mundo(), de = n.de ? MK.clubePorNome(m, n.de) : null, p = (de ? de.elenco : m.livres).find(x => x.id === n.id); if (!p) return '';
    const av = MK.avaliarCompra(m, this.eu(), p, de), pedido = de ? av.pedido : 0, ano = this.ano(), r = n.res, aberta = C.janelaDoUsuario(this.c).aberta, fin = MK.resumoFinanceiro(m, this.eu());
    const campo = (id, rotulo, valor, passo, chave) => `<div class="of-ctr"><label for="${id}">${rotulo}</label><div class="row"><button type="button" class="st" data-a="ng-passo" data-c="${chave}" data-v="${-passo}" aria-label="Diminuir">−</button><input id="${id}" data-ng="${chave}" type="number" inputmode="decimal" step="0.01" min="0" value="${valor}"><button type="button" class="st" data-a="ng-passo" data-c="${chave}" data-v="${passo}" aria-label="Aumentar">+</button></div></div>`;
    return `<div class="pf-qscrim pf-qscrim--modal is-on" data-a="neg-fechar"></div><aside class="pf-qpanel pf-qpanel--modal is-open" data-ficha="neg-${esc(p.id)}" role="dialog" aria-modal="true" aria-label="Negociação com ${esc(p.nome)}">
      <header class="pf-qp__hd" style="--pc:${COR_POS[p.posicaoDetalhada]}"><button type="button" class="pf-qp__x" data-a="neg-fechar" aria-label="Fechar">✕</button>${de ? kit(vis(de.nome)) : ''}<div><h3>${esc(p.nome)}</h3><small>${dpos(p.posicaoDetalhada)} ${idadeDe(p, ano)} anos · ${de ? esc(de.nome) : 'Sem clube'}</small></div></header>
      <div class="pf-qp__ovr"><div><small>OVR</small><b>${p.ovr}</b></div><div><small>Potencial (est. do olheiro)</small><b>${this.potTxt(p, false)}</b></div></div>
      <p class="cr-hint">Estimativa do olheiro: pode errar, principalmente em jogadores jovens. Veteranos já não têm mais o que crescer.</p>
      <section class="pf-qp__sec"><h4>Proposta</h4><div class="pf-qkv">${linhasKv([['Valor de mercado', mi(av.valor)], ['Pedido', de ? mi(pedido) : 'Livre'], ['Salário pedido', `${mi(av.salPedido)}/ano`], ['Sua verba', mi(fin.orcTransferencia)], ['Sua folga salarial', `${mi(fin.folgaSalarial)}/ano`]])}</div></section>
      <div class="pf-neg">${de ? campo('ng-preco', 'Oferta pela transferência (R$ mi)', n.preco ?? pedido, 0.5, 'preco') : ''}${campo('ng-sal', 'Salário anual (R$ mi)', n.sal ?? av.salPedido, 0.1, 'sal')}
        ${r ? `<p class="pf-nres${r.aceito ? ' is-ok' : r.contra ? ' is-warn' : ''}" role="status">${esc(r.motivo || (r.aceito ? 'Negócio fechado!' : 'Recusado.'))}</p>` : ''}</div>
      <div class="pf-qact">${r && r.contra ? `<button type="button" class="pf-btn pf-btn--em pf-btn--sm pf-btn--wide" data-a="contra"><span class="pf-btn__lbl">Aceitar: ${de ? mi(r.contra.preco) + ' + ' : ''}${mi(r.contra.sal)}/ano</span></button>` : ''}
        <button type="button" class="pf-btn pf-btn--sm pf-btn--wide" data-a="proposta"${aberta ? '' : ' disabled'}><span class="pf-btn__lbl">Fazer proposta</span></button>
        ${de ? [1, 2].map(a => `<button type="button" class="pf-btn pf-btn--ice pf-btn--sm" data-a="emp" data-v="${a}"${aberta ? '' : ' disabled'}><span class="pf-btn__lbl">Empréstimo ${a} ${a === 1 ? 'ano' : 'anos'}</span></button>`).join('') : ''}
        <button type="button" class="pf-btn pf-btn--ghost pf-btn--sm pf-btn--wide" data-a="neg-fechar"><span class="pf-btn__lbl">Fechar</span></button></div></aside>`;
  },
  passoNegociacao(chave, d) {
    const el = $id(chave === 'preco' ? 'ng-preco' : 'ng-sal'); if (!el || !this.neg) return;
    el.value = Math.max(0, Math.round((+el.value + d) * 100) / 100); this.neg[chave] = +el.value;
  },
  async proposta(contra = false) {
    const n = this.neg; if (!n) return; const m = this.mundo();
    const de = n.de ? MK.clubePorNome(m, n.de) : null, p = (de ? de.elenco : m.livres).find(x => x.id === n.id); if (!p) return;
    const av0 = MK.avaliarCompra(m, this.eu(), p, de);
    let preco = de ? +($id('ng-preco') || { value: av0.pedido }).value : 0, sal = +($id('ng-sal') || { value: av0.salPedido }).value;
    if (contra && n.res && n.res.contra) { preco = n.res.contra.preco; sal = n.res.contra.sal; }
    const r = MK.proporCompra(m, this.c.usuario, n.de, p.nome, preco, sal);
    n.preco = preco; n.sal = sal; n.res = r;
    if (r.aceito) { this.msg = { t: 'good', x: `${p.nome} contratado${r.preco ? ' por ' + mi(r.preco) : ' (livre)'} com salário de ${mi(r.sal)}/ano.` }; this.neg = null; await this.aposMudanca(); }
    else this.render(true);
  },
  async emprestimo(anosEmp) {
    const n = this.neg; if (!n || !n.de) return; const m = this.mundo(), de = MK.clubePorNome(m, n.de), p = de && de.elenco.find(x => x.id === n.id); if (!p) return;
    const r = MK.proporEmprestimo(m, this.c.usuario, n.de, p.nome, anosEmp);
    n.res = { aceito: r.aceito, motivo: r.aceito ? `Empréstimo fechado por ${anosEmp} temporada(s): taxa ${mi(r.taxa)} e salário ${mi(r.sal)}/ano.` : `${r.motivo}${r.chance != null ? ` (chance de aceitar: ${Math.round(r.chance * 100)}%)` : ''}` };
    if (r.aceito) { this.msg = { t: 'good', x: n.res.motivo }; this.neg = null; await this.aposMudanca(); } else this.render(true);
  },
  /** Caixa de entrada: gera as propostas da janela atual (uma vez por janela, ou quando forçado). */
  gerarCaixa(forcar = false) {
    const m = this.mundo(), x = this.c.extra || (this.c.extra = {});
    if (!C.janelaDoUsuario(this.c).aberta) { m.caixaEntrada = []; return; }
    if (this.c.fase === 'entretempo') {                                           // entre temporadas não há dias: as propostas da janela chegam de uma vez (sem repetir as já vistas)
      const k = `${m.ano}|${m.mercado.contador}`; if (forcar || x.cxJanela !== k || !m.caixaEntrada) { C.propostasDoEntretempo(this.c); x.cxJanela = k; } return;
    }
    if (!m.caixaEntrada) m.caixaEntrada = [];                                     // durante a temporada as propostas chegam com os dias (C.avancarDia)
  },
  mercadoOfertas() {
    const cx = this.mundo().caixaEntrada || [], eu = this.eu(), vitrine = eu.elenco.filter(p => p.aVenda || p.aEmprestimo).map(p => p.nome);
    return `<section class="pf-panel" aria-labelledby="o-h">${cabeca('gold', ICO.taca, 'Propostas recebidas', `${cx.length} ${cx.length === 1 ? 'aberta' : 'abertas'}`, 'o-h')}
      <div class="pf-oinfo"><span>Jogadores colocados <b>à venda</b> ou <b>para empréstimo</b> atraem mais propostas; na venda, <em>com 20% de desconto</em>.${vitrine.length ? ` Na vitrine: <b>${vitrine.map(esc).join(', ')}</b>.` : ''}</span>
        <span>${this.c.fase === 'entretempo' ? 'Entre temporadas as propostas da janela chegam de uma vez.' : 'Na temporada as propostas chegam com o passar dos dias; o calendário para quando uma chega.'}</span></div>
      ${cx.length ? `<ul class="pf-ofr" style="list-style:none;margin:0">${cx.map(o => this.cartaoOferta(o)).join('')}</ul>` : '<p class="pf-qempty is-on">Nenhuma proposta no momento.</p>'}</section>`;
  },
  /** Cartão de uma proposta: clube, jogador, valor × referência, termos, contraproposta e resposta. */
  cartaoOferta(o) {
    const ano = this.ano(), p = this.eu().elenco.find(q => q.nome === o.jogador); if (!p) return '';
    const emp = o.tipo === 'emprestimo', atual = emp ? o.taxa : o.preco, valor = MK.valorMercado(p, ano), ref = emp ? valor * MK.M.TAXA_EMP * (o.anos || 1) : valor;
    const d = ref ? Math.round((atual / ref - 1) * 100) : 0, cls = d > 2 ? 'up' : d < -2 ? 'dn' : 'eq', cl = C.clubeDoMundo(this.c, o.clube);
    const aberta = this.ofAberta === o.id, minimo = Math.round((atual + 0.1) * 100) / 100, sug = this.ofValor ?? Math.max(minimo, Math.ceil(atual * 1.15 * 10) / 10);
    const res = this.ofRes && this.ofRes.id === o.id ? this.ofRes : null;
    const termos = [emp ? `Empréstimo · ${o.anos} ${o.anos === 1 ? 'temporada' : 'temporadas'}` : 'Venda definitiva', `Contrato: ${anos(p.ctr ?? 0)}`, `Sal. ${mi(p.sal || 0)}/ano`];
    if (!emp) termos.push(`Você recebe ${Math.round(MK.M.REPASSE_VENDA * 100)}%`);
    return `<li class="pf-offer" data-s="open"${aberta ? ' data-ctr' : ''}>
      <div class="of-top">${kit(vis(o.clube))}<div><small>Clube interessado${cl ? ` · Série ${cl.divisao}` : ''}</small><h3><span class="of-kind${emp ? ' of-kind--loan' : ''}">${emp ? 'Empréstimo' : 'Compra'}</span>${esc(o.clube)}</h3></div></div>
      <div class="of-pl"><b>${esc(p.nome)}</b>${dpos(p.posicaoDetalhada)}<span>${idadeDe(p, ano)} anos</span><span class="o">OVR ${p.ovr}</span></div>
      <div class="of-val"><div class="big"><small>${emp ? 'Taxa oferecida' : 'Valor oferecido'}</small><b>${mi2(atual)}<em class="${cls}">${d > 0 ? '+' : ''}${d}%</em></b></div><div><small>${emp ? 'Taxa de referência' : 'Valor de mercado'}</small><b>${mi2(ref)}</b></div></div>
      <div class="of-terms">${termos.map(t => `<span>${t}</span>`).join('')}${p.aVenda && !emp ? '<span style="color:var(--gold)">Na lista · −20%</span>' : ''}</div>
      <div class="of-ctr"><label for="of-valor-${o.id}">Sua contraproposta (R$ mi · mínimo ${num(minimo, 2)})</label><div class="row"><button type="button" class="st" data-a="of-passo" data-v="-0.5" aria-label="Diminuir">−</button><input id="of-valor-${o.id}" data-of="valor" type="number" inputmode="decimal" step="0.01" min="${minimo}" value="${aberta ? sug : minimo}"><button type="button" class="st" data-a="of-passo" data-v="0.5" aria-label="Aumentar">+</button></div>
        <div class="pre">${[[1, emp ? 'Referência' : 'Mercado'], [1.1, '+10%'], [1.25, '+25%']].map(([k, t]) => `<button type="button" data-a="of-pre" data-v="${Math.max(minimo, Math.round(ref * k * 100) / 100)}">${t}</button>`).join('')}</div>
        <button type="button" class="pf-btn pf-btn--sm" data-a="of-enviar" data-id="${o.id}"><span class="pf-btn__lbl">Enviar contraproposta</span></button>
        <p class="hint">O clube responde na hora: pode aceitar, subir a oferta ou desistir se o valor for exagerado.</p></div>
      ${res ? `<div class="of-res is-${res.t}" role="status">${esc(res.x)}</div>` : ''}
      <div class="of-act"><button type="button" class="pf-btn pf-btn--ghost pf-btn--sm v" data-a="of-ver" data-id="${esc(p.id)}"><span class="pf-btn__lbl">Ver detalhes do atleta</span></button>
        <button type="button" class="pf-btn pf-btn--ice pf-btn--sm" data-a="of-contra" data-id="${o.id}" aria-expanded="${aberta}"><span class="pf-btn__lbl">${aberta ? 'Fechar' : 'Contraproposta'}</span></button>
        <button type="button" class="pf-btn pf-btn--em pf-btn--sm" data-a="aceitar" data-id="${o.id}"><span class="pf-btn__lbl">Aceitar</span></button>
        <button type="button" class="pf-btn pf-btn--bad pf-btn--sm" data-a="recusar" data-id="${o.id}"><span class="pf-btn__lbl">Recusar</span></button></div></li>`;
  },
  abrirContra(id) { this.ofAberta = this.ofAberta === id ? null : id; this.ofValor = null; this.ofRes = null; this.render(true); },
  ajustarContra(v, absoluto) {
    const el = this.el.querySelector(`#of-valor-${this.ofAberta}`); if (!el) return;
    el.value = Math.max(+el.min, Math.round((absoluto ? v : +el.value + v) * 100) / 100); this.ofValor = +el.value;
  },
  verAtleta(id) { this.aba = 'elenco'; this.sub.elenco = 'principal'; this.posFiltro = 'T'; this.sel = id; this.confirma = null; this.render(); this.rolarTopo(); },
  /** Envia a contraproposta; se o clube aceitar, o negócio é fechado pelo valor combinado. */
  async contraproposta(id) {
    const m = this.mundo(), o = (m.caixaEntrada || []).find(x => x.id === id), campo = $id(`of-valor-${id}`); if (!o) return this.render(true);
    const r = MK.contraproposta(m, id, campo ? campo.value : NaN);
    if (!r.ok) { this.ofRes = { id, t: 'bad', x: r.motivo }; return this.render(true); }
    this.ofValor = null;
    if (r.resultado === 'aceita') {
      const rr = MK.responderOferta(m, id, true); this.ofAberta = null; this.ofRes = null;
      this.msg = rr.ok ? { t: 'good', x: o.tipo === 'compra' ? `${r.motivo} ${o.jogador} vendido por ${mi(rr.preco)}.` : `${r.motivo} ${o.jogador} emprestado.` } : { t: 'bad', x: rr.motivo };
      return this.aposMudanca();
    }
    if (r.resultado === 'retirada') { this.ofAberta = null; this.ofRes = null; this.msg = { t: 'bad', x: r.motivo }; }
    else this.ofRes = { id, t: r.resultado === 'recontra' ? 'warn' : 'bad', x: r.motivo };
    await this.salvar(); this.render(true);
  },
  async responder(id, aceitar) {
    if (this.ofAberta === id) { this.ofAberta = null; this.ofRes = null; this.ofValor = null; }
    const m = this.mundo(), o = (m.caixaEntrada || []).find(x => x.id === id), r = MK.responderOferta(m, id, aceitar);
    this.msg = r.ok ? (r.recusada ? { t: 'warn', x: 'Proposta recusada.' } : { t: 'good', x: o && o.tipo === 'compra' ? `${o.jogador} vendido por ${mi(r.preco)}.` : `${o ? o.jogador : 'Jogador'} emprestado.` }) : { t: 'bad', x: r.motivo };
    await this.aposMudanca();
  },
  elencoBase() {
    const base = C.baseDoUsuario(this.c), limite = 20, lotado = this.eu().elenco.length >= V.TAM_MAX;
    return `${this.avisoCheio('Dispense alguém no elenco principal antes de subir um garoto.')}
      <section class="pf-panel" aria-labelledby="y-h">${cabeca('green', ICO.bola, 'Categoria de base', `${base.length} / 12`, 'y-h')}
      <p class="pf-fnote" style="padding-top:12px">Eles evoluem a cada temporada; quem completa <b>${limite} anos</b> sem subir é liberado na virada. O potencial é o teto estimado e fica mais preciso com os anos de clube.</p>
      ${base.length ? `<ul class="pf-ybase">${base.slice().sort((a, b) => b.idade - a.idade || b.ovr - a.ovr).map(j => {
        const e = estimativa(j, j.anos || 0), ult = j.idade >= limite - 1;
        return `<li class="pf-yc"><b>${esc(j.nome)}</b><span class="yt"${ult ? '' : ' style="color:var(--chalk-muted)"'}>${j.idade >= limite ? 'Suba ou será liberado' : ult ? 'Último ano na base' : `Na base ${anos(j.anos || 0)}`}</span>
          <div class="r">${dpos(j.posicaoDetalhada)}<span>${j.idade} anos</span></div><div class="r"><span>OVR <b style="color:var(--chalk)">${j.ovr}</b></span><span>POT <b style="color:var(--emerald)">${e.max}</b></span></div>
          <div class="r2"><button type="button" class="pf-btn pf-btn--sm" data-a="subir" data-id="${esc(j.uid)}"${lotado ? ' disabled' : ''}><span class="pf-btn__lbl">Subir</span></button><button type="button" class="pf-btn pf-btn--ghost pf-btn--sm" data-a="base-dispensar" data-id="${esc(j.uid)}"><span class="pf-btn__lbl">Dispensar</span></button></div></li>`;
      }).join('')}</ul>` : '<p class="pf-qempty is-on">Sua base está vazia: novos garotos chegam a cada virada de temporada.</p>'}</section>`;
  },
  async subir(uid) { const r = C.subirDaBase(this.c, uid); this.msg = r.ok ? { t: 'good', x: `${r.jogador.nome} subiu para o elenco principal.` } : { t: 'bad', x: r.motivo }; await this.aposMudanca(); },
  async dispensarBase(uid) { const r = C.dispensarDaBase(this.c, uid); this.msg = r.ok ? { t: 'warn', x: 'Garoto dispensado (foi para o mercado de livres).' } : { t: 'bad', x: r.motivo }; await this.aposMudanca(); },
  /** Extrato do clube: transferências, empréstimos, rescisões (mais recentes primeiro) e a premiação de cada temporada. */
  movimentacoes() {
    const m = this.mundo(), u = this.c.usuario, taxa = M => Math.round(M * MK.M.REPASSE_VENDA * 100) / 100, out = [];
    for (const [i, h] of (m.mercado.historico || []).entries()) {
      if (h.de !== u && h.para !== u) continue;
      const emp = h.tipo === 'emprestimo', entrou = h.de === u, v = entrou ? taxa(h.preco || 0) : -(h.preco || 0);
      out.push({ ano: h.ano, ord: h.seq || i / 1000, v, t: `${emp ? 'Empréstimo' : entrou ? 'Venda' : 'Compra'} · ${h.jogador}`,
        d: entrou ? `${h.ano} · para o ${h.para} · ${Math.round(MK.M.REPASSE_VENDA * 100)}% de ${mi2(h.preco || 0)}` : `${h.ano} · ${h.de === 'livre' ? 'jogador sem clube' : 'do ' + h.de}` });
    }
    for (const r of m.mercado.rescisoes || []) out.push({ ano: r.ano, ord: r.seq, v: -r.custo, t: `Rescisão · ${r.jogador}`, d: `${r.ano} · dispensa` });
    for (const h of this.c.historico) if (h.premio) out.push({ ano: h.ano + 0.5, ord: 0, v: h.premio, t: `Premiação da temporada ${h.ano}`, d: `${h.posicao}º na Série ${h.divisao} · ${Math.round(MK.M.PREMIO_TRANSF * 100)}% vai para a verba` });
    return out.sort((a, b) => b.ano - a.ano || b.ord - a.ord).slice(0, 40);
  },
  mercadoFinancas() {
    const eu = this.eu(), m = this.mundo(), fin = MK.resumoFinanceiro(m, eu), ced = MK.cedidosPor(m, this.c.usuario), emp = eu.elenco.filter(p => p.emp), h = this.c.historico;
    const uso = fin.orcSalario > 0 ? fin.folha / fin.orcSalario * 100 : 100, mov = this.movimentacoes();
    const extrato = (titulo, ico, linhas, vazio) => `<section class="pf-panel">${cabeca('ink', ico, titulo)}${linhas.length ? `<ul class="pf-finlist">${linhas.join('')}</ul>` : `<p class="pf-qempty is-on">${vazio}</p>`}</section>`;
    const porAno = '<i>/ano</i>';
    return `<section class="pf-panel">${cabeca('ice', ICO.taca, 'Finanças', `Temporada ${this.c.fase === 'jogando' ? this.c.temp.ano : m.ano}`)}
        <div class="pf-fstats">${quadro('Verba de transferência', mi(fin.orcTransferencia), 'gold')}${quadro('Orçamento salarial', mi(fin.orcSalario) + porAno)}${quadro('Folha atual', mi(fin.folha) + porAno)}
          ${quadro('Folga salarial', mi(fin.folgaSalarial) + porAno, fin.folgaSalarial < 0 ? 'bad' : 'em')}${quadro('Poder do clube', num(fin.poder, 1))}${quadro('Reputação', `${fin.reputacao > 0 ? '+' : ''}${num(fin.reputacao, 1)}`)}</div>
        <div class="pf-sec" style="padding-top:0"><div class="pf-fr"><div><b>Uso do orçamento salarial</b><span>${Math.round(uso)}%</span></div>${barra(uso, uso > 100 ? 'rd' : uso > 93 ? 'am' : '')}</div></div>
        <p class="pf-fnote">O orçamento salarial e a verba de transferência são renovados a cada temporada pela divisão, pela tradição do clube e pelo desempenho; os prêmios de liga e copas entram no fim do ano.</p>
        ${emp.length ? `<p class="pf-fnote">Emprestados para você: ${emp.map(p => `<b>${esc(p.nome)}</b> (${esc(p.emp.dono)})`).join(', ')}.</p>` : ''}
        ${ced.length ? `<p class="pf-fnote">Cedidos por você: ${ced.map(x => `<b>${esc(x.jogador.nome)}</b> → ${esc(x.para)}`).join(', ')}.</p>` : ''}</section>
      <div class="pf-fin">${extrato('Últimas movimentações', ICO.troca, mov.map(x => `<li><span>${esc(x.t)}<small>${esc(x.d)}</small></span><b class="${x.v > 0 ? 'in' : x.v < 0 ? 'out' : 'zero'}">${x.v > 0 ? '+' : x.v < 0 ? '−' : ''}${mi2(Math.abs(x.v))}</b></li>`), 'Nenhum negócio ainda.')}
        ${extrato('Histórico de temporadas', ICO.cal, h.slice().reverse().map(x => `<li><span>${x.ano} · ${x.posicao}º na Série ${x.divisao}<small>${x.movimento === 'subiu' ? 'Subiu de divisão' : x.movimento ? 'Rebaixado' : 'Permaneceu na divisão'}</small></span><b class="${x.premio ? 'in' : 'zero'}">${x.premio ? '+' : ''}${mi(x.premio || 0)}</b></li>`), 'A primeira temporada ainda está em andamento.')}</div>`;
  },

  /* ---------- ABA COMPETIÇÕES ---------- */
  /** Competições: escolhe o campeonato e vê tabela (ou fases), rodadas e artilharia. */
  abaComp() {
    const t = this.c.temp, sel = this.sub.comp, eu = this.eu(), liga = ['A', 'B', 'C'].includes(sel), jogando = this.c.fase === 'jogando';
    const ops = [['A', 'Série A'], ['B', 'Série B'], ['C', 'Série C'], ['copa', 'Copa do Brasil'], ['lib', 'Libertadores'], ['sul', 'Sul-Americana']];
    const vistas = liga ? [['tabela', 'Tabela'], ['rodadas', 'Rodadas'], ['artilharia', 'Artilharia']] : [['tabela', 'Fases'], ['artilharia', 'Artilharia']];
    const ver = vistas.some(([k]) => k === this.sub.compv) ? this.sub.compv : 'tabela';          // copas não têm "Rodadas"
    const corpo = !jogando ? '<p class="pf-msg">As competições do próximo ano são sorteadas quando a temporada começa.</p>'
      : ver === 'artilharia' ? this.artilhariaHtml(sel) : ver === 'rodadas' ? this.rodadaHtml(sel) : liga ? this.tabelaHtml(tabelaDaLiga(t.ligas[sel]), sel) : this.copaHtml(sel);
    return `<div class="pf-msub pf-msub--comp" role="group" aria-label="Competições">${ops.map(([k, n]) => `<button type="button" data-a="sub" data-g="comp" data-v="${k}" aria-pressed="${sel === k}">${n}${k === eu.divisao ? ' ★' : ''}</button>`).join('')}</div>
      <select class="cr-comp-sel" data-comp id="cr-comp-sel" aria-label="Campeonato">${ops.map(([k, n]) => `<option value="${k}"${sel === k ? ' selected' : ''}>${n}${k === eu.divisao ? ' ★' : ''}</option>`).join('')}</select>
      <div class="pf-msub cr-comp-vistas" role="group" aria-label="O que ver">${vistas.map(([k, n]) => `<button type="button" data-a="sub" data-g="compv" data-v="${k}" aria-pressed="${ver === k}">${n}</button>`).join('')}</div>
      <section class="pf-panel cr-comp-painel" data-ver="${ver}">${cabeca('green', ICO.taca, esc(NOME_COMP[sel]), jogando ? String(t.ano) : String(this.mundo().ano))}<div class="cr-comp-corpo">${corpo}</div></section>`;
  },
  /** Todos os jogos de uma rodada da liga (passada ou futura), com os autores dos gols; as setas trocam a rodada. */
  rodadaHtml(k) {
    const t = this.c.temp, fx = t.ligas[k].fx, eu = this.c.usuario;
    const jogada = i => fx[i].every(j => j.hg !== null);
    let ultima = -1; fx.forEach((_, i) => { if (jogada(i)) ultima = i; });
    const r = Math.max(0, Math.min(fx.length - 1, this.rodada[k] ?? ultima));        // abre na última rodada já encerrada
    const ev = t.eventos.find(e => e.comp === k && e.rodada === r), quando = ev ? ' · ' + dataDoDia(t.ano, diaDoEvento(ev)) : '';
    const meu = j => j.h === eu || j.a === eu;
    const clube = n => `${kit(vis(n), 'pf-kit--sm')}<b class="cr-sg">${esc(vis(n).sg)}</b><span class="cr-nome">${esc(n)}</span>`;
    const autores = (j, lado) => {
      const m = new Map(); for (const [min, l, nome] of j.g || []) if (l === lado) m.set(nome, [...(m.get(nome) || []), min + "'"]);
      return [...m].map(([n, ms]) => `${esc(Elenco.falado(n))} ${ms.join(' ')}`).join('<br>');
    };
    const itens = fx[r].slice().sort((a, b) => meu(b) - meu(a)).map(j => `<li class="cr-jg${meu(j) ? ' is-me' : ''}">
        <div class="cr-jg__l"><span>${clube(j.h)}</span><span class="cr-jg__p">${j.hg === null ? '×' : `${j.hg} × ${j.ag}`}</span><span>${clube(j.a)}</span></div>
        ${j.g && j.g.length ? `<div class="cr-jg__g"><div>${autores(j, 'h')}</div><div>${autores(j, 'a')}</div></div>` : ''}</li>`).join('');
    const seta = (alvo, rotulo, sinal, trava) => `<button type="button" class="pf-btn-alt" data-a="rod" data-v="${alvo}" aria-label="${rotulo}"${trava ? ' disabled' : ''}>${sinal}</button>`;
    return `<div class="cr-rodnav">${seta(r - 1, 'Rodada anterior', '‹', r === 0)}<div>Rodada ${r + 1} de ${fx.length}<small>${jogada(r) ? 'encerrada' : 'a disputar'}${quando}</small></div>${seta(r + 1, 'Próxima rodada', '›', r === fx.length - 1)}</div>
      <ul class="cr-jogos">${itens}</ul>`;
  },
  /** Artilheiros da competição (nas copas continentais só há autores dos clubes brasileiros). */
  artilhariaHtml(k) {
    const t = this.c.temp, eu = this.c.usuario;
    const jogos = ['A', 'B', 'C'].includes(k) ? t.ligas[k].fx.flat()
      : t[k].etapas.flatMap(e => e.tipo === 'grupos' ? e.grupos.flatMap(g => g.fx.flat()) : e.ties.flatMap(x => x.jogos));
    const m = new Map();
    for (const j of jogos) for (const [, lado, nome] of j.g || []) {
      const clube = lado === 'h' ? j.h : j.a, chave = clube + '|' + nome, o = m.get(chave) || { clube, nome, gols: 0 };
      o.gols++; m.set(chave, o);
    }
    const top = [...m.values()].sort((a, b) => b.gols - a.gols || a.nome.localeCompare(b.nome, 'pt-BR')).slice(0, 30);
    const nota = k === 'lib' || k === 'sul' ? '<p class="cr-hint cr-art__nota">Só entram os gols de jogadores de clubes brasileiros.</p>' : '';
    if (!top.length) return `${nota}<p class="pf-msg">Nenhum gol marcado ainda.</p>`;
    return `${nota}<ol class="cr-art">${top.map((o, i) => `<li class="${o.clube === eu ? 'is-me' : ''}"><span class="cr-art__pos">${i + 1}</span>${kit(vis(o.clube), 'pf-kit--sm')}
      <b>${esc(o.nome)}</b><em>${esc(vis(o.clube).sg)}</em><span class="cr-art__g">${o.gols}</span></li>`).join('')}</ol>`;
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
