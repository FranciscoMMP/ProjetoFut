import { ONLINE_CFG, modoRede } from './online-config.js';
import { Sala } from './online-sala.js';
import { SnakeDraft } from './snake-draft.js';
import { OnlineTorneio, FORMATOS, FORMATOS_POR_VAGAS, RESERVAS_MODOS, TURNOS, DESGASTES, SUSPENSOES } from './online-torneio.js';
import { Clubes, Dados, Elenco, Uniformes } from './campeonato.js';
import { iniciarPartidaOnline } from './online-partida.js';
import { Tatica, Painel } from './tatica.js';
import { game, openMenu } from './main.js';
import { Som } from './audio.js';
import { miniCamisa } from './camisa.js';

/* =============================================================================
   TELAS DO MODO ONLINE (HTML por cima do jogo, no mesmo visual da Central do Campeonato)
     entrada  : nome do técnico, Criar sala / Entrar em sala (código) / Voltar à sala
     lobby    : código da sala, configuração do torneio (só o Líder mexe), participantes, clube e PRONTO
     draft    : vez + cronômetro, as 4 opções, ordem snake da rodada, seu elenco e últimas escolhas
     pos      : elencos fechados (sorteio dos reservas), Tática & Elenco do seu time e confirmação da escalação
   Toda a regra está em online-sala.js; aqui só se desenha o estado e se mandam as intenções do jogador.
   ============================================================================= */

const $id = id => document.getElementById(id);
const esc = s => Clubes.esc(s);
const strip = v => `<i class="strip2" style="--a:${v.a};--b:${v.b}"></i>`;
const ORDEM_POS = ['GOL', 'ZAG', 'LD', 'LE', 'MEI', 'ATA'];
const GRUPO = { GOL: 'GOL', ZAG: 'DEF', LE: 'DEF', LD: 'DEF', MEI: 'MEI', ATA: 'ATA' };
const kitSvg = (vis, i = 0, nome = '') => miniCamisa(vis && vis.kits ? (vis.kits[i] || vis.kits[0]) : null, nome);   // mini-camisa pixel art com as cores reais do clube
const ico = d => `<svg class="pf-ico" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICO_TROFEU = ico('<path d="M7 3h10v5a5 5 0 0 1-10 0z"/><path d="M7 5H3v2a4 4 0 0 0 4 4M17 5h4v2a4 4 0 0 1-4 4"/><path d="M12 13v4M8 21h8M9 17h6v4H9z"/>');
const ICO_TECNICO = ico('<circle cx="8" cy="14" r="5"/><path d="M11 9h11v5h-8M4 6 2 4M8 6V3"/>');
const ICO_CAMISA = ico('<path d="M8 3 3 6 1 11l4 2 1-2v10h12V11l1 2 4-2-2-5-5-3c-1 2-7 2-8 0z"/>');
const ICO_BOLA = ico('<circle cx="12" cy="12" r="9.5"/><path d="m12 7.5 4 2.9-1.5 4.6h-5L8 10.4z"/><path d="M12 7.5V2.5M16 10.4l5-1.6M14.5 15l3 4M9.5 15l-3 4M8 10.4 3 8.8"/>');
const ICO_ORDEM = ico('<path d="M6 4 2 6l1 4 2-1v9h8V9l2 1 1-4-4-2c-.7 1.4-5.3 1.4-6 0z"/><path d="M15.5 4.6 18 4l4 2-1 4-2-1v9h-4"/>');
const posTag = pos => `<em class="tt-pos p-${GRUPO[pos] || 'MEI'}">${pos}</em>`;

const Online = {
  el: $id('online'), vista: 'entrada', erro: '', aviso: '', ocupado: false,
  sel: null, vezAnterior: null, meuTime: null, meuSig: '', timesCache: null, timesSig: '', tRelogio: null, codigoDigitado: '',
  verRodada: null, verSala: null, verT: null, partidaId: null, abas: {}, abasSala: null, ultSig: null, semConvite: false,

  aberta() { return this.el.classList.contains('show'); },
  ocultar() { this.el.classList.remove('show'); },
  /** Mostra a tela (sem recarregar dados). */
  mostrar() {
    $id('menu').classList.remove('show'); game.menuOpen = true; game.input.cancel();
    this.el.classList.add('show'); this.render();
  },
  /** Menu > Online: carrega os elencos, prepara o catálogo do draft e abre a entrada (ou a sala em andamento). */
  async abrir() {
    for (const id of ['pick', 'liga', 'kits', 'tatica']) $id(id).classList.remove('show');
    this.vista = Sala.conectado() ? 'sala' : 'carregando'; this.mostrar();
    if ((!Dados.json || Dados.divisao !== 'A') && !(await Dados.carregar('A'))) { this.vista = 'semdados'; return this.render(); }
    Sala.preparar(Dados.json);
    if (!Sala.conectado()) this.vista = 'entrada';
    const conv = this.convite(); if (conv && !this.codigoDigitado) this.codigoDigitado = conv;
    this.render();
  },
  /** Código de convite na URL (?sala=ABCDE). */
  convite() { try { return Sala.normalizarCodigo(new URLSearchParams(location.search).get('sala') || ''); } catch (_) { return ''; } },
  temConvite() { return this.convite().length === ONLINE_CFG.TAM_CODIGO; },
  /** Entrou pelo link da sala e ainda não está nela: mostra a tela enxuta (só apelido + entrar) em vez do lobby geral. */
  emConvite() { return this.temConvite() && !this.semConvite; },

  /* ------------------------------ Ações ------------------------------ */
  nomeDigitado() { const n = $id('on-nome'); return n ? n.value : Sala.nomeSalvo(); },
  async criar() {
    if (this.ocupado) return;
    const nome = this.nomeDigitado();                                  // lê o campo antes de trocar a tela para "conectando"
    this.ocupado = true; this.erro = ''; this.vista = 'conectando'; this.render();
    try { await Sala.criar(nome); this.vista = 'sala'; this.sel = null; }
    catch (e) { this.erro = e.message || String(e); this.vista = 'entrada'; }
    this.ocupado = false; this.render();
  },
  async entrar(codigo) {
    if (this.ocupado) return;
    const c = Sala.normalizarCodigo(codigo || ($id('on-cod') && $id('on-cod').value));
    this.codigoDigitado = c;
    if (c.length !== ONLINE_CFG.TAM_CODIGO) { this.erro = `Digite o código de ${ONLINE_CFG.TAM_CODIGO} caracteres da sala.`; return this.render(); }
    const nome = this.nomeDigitado();                                  // idem: o campo some quando a tela muda
    this.ocupado = true; this.erro = ''; this.vista = 'conectando'; this.render();
    try { await Sala.entrar(c, nome); this.vista = 'sala'; this.sel = null; }
    catch (e) { this.erro = e.message || String(e); this.vista = 'entrada'; }
    this.ocupado = false; this.render();
  },
  sairDaSala() { this.semConvite = true; Sala.sair(); this.vista = 'entrada'; this.meuTime = null; this.timesCache = null; this.render(); },
  copiarConvite() {
    const local = modoRede() === 'local' ? '&local=1' : '';
    const url = `${location.origin}${location.pathname}?sala=${Sala.codigo}${local}`;
    const ok = () => { this.aviso = 'Convite copiado. Mande o link (ou só o código) para os outros técnicos.'; this.render(); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(ok, () => { this.aviso = `Código da sala: ${Sala.codigo}`; this.render(); });
    else { this.aviso = `Código da sala: ${Sala.codigo}`; this.render(); }
  },
  escolherOpcao(k) {
    const D = Sala.estado.draft; if (!D || D.vez !== Sala.eu.id || !D.opcoes.includes(k)) return;
    if (this.sel === k) return this.confirmarOpcao();                 // tocar de novo na escolhida = confirmar
    this.sel = k; this.render();
  },
  confirmarOpcao() { const D = Sala.estado.draft; if (this.sel && D && D.vez === Sala.eu.id) { Sala.acao({ tipo: 'escolha', k: this.sel }); Som.clique(); } },

  /* ------------------------------ Time do usuário (Central do Torneio) ------------------------------ */
  /** Meu time no formato do campeonato (recriado só quando o elenco muda; a tela Tática & Elenco mexe nele). */
  meu() {
    const E = Sala.estado, me = Sala.euP(); if (!E || !me || E.fase !== 'torneio') return null;
    const sig = E.codigo + '|' + (E.elencos[me.id] || []).join(',') + '|' + JSON.stringify((E.torneio && E.torneio.jog && E.torneio.jog[me.id]) || {}) + '|' + E.cfg.energia + E.cfg.suspensoes;
    if (!this.meuTime || this.meuSig !== sig) {
      this.meuTime = OnlineTorneio.montarTime(E, me, E.part.indexOf(me), Sala.json, Sala.catalogo); this.meuSig = sig;
    }
    return this.meuTime;
  },
  /** Todos os times (para a lista de elencos da sala), recalculados só quando elencos/táticas mudam. */
  times() {
    const E = Sala.estado, sig = JSON.stringify([E.codigo, E.elencos, E.taticas, E.torneio && E.torneio.jog]);
    if (!this.timesCache || this.timesSig !== sig) { this.timesCache = OnlineTorneio.times(E, Sala.json, Sala.catalogo); this.timesSig = sig; }
    return this.timesCache;
  },
  prepAberta() { const E = Sala.estado; return !!(E && E.fase === 'torneio' && E.torneio && !E.torneio.prep.fim); },
  /** Meu jogo na rodada em andamento (null se estou eliminado ou fora da fase de jogos). */
  meuJogo() { const E = Sala.estado, T = E && E.torneio; return T && T.jogos && Sala.eu ? T.jogos.find(j => j.h === Sala.eu.id || j.a === Sala.eu.id) || null : null; },
  abrirTatica() {
    const L = this.meu(); if (!L) return;
    this.ocultar();
    Painel.abrirOnline({
      L: () => this.meuTime,
      eyebrow: `ONLINE · SALA ${esc(Sala.codigo)}${this.prepAberta() ? (Sala.estado.torneio.rodada ? ' · PRÓXIMA RODADA · ' : ' · TIME INICIAL · ') + '<b id="on-tt-timer" class="on-tt-timer">--:--</b>' : ' · CENTRAL DO TORNEIO'}`,
      rotuloFechar: 'Voltar à central',
      salvar: T => Sala.acao({ tipo: 'tatica', tat: OnlineTorneio.serializar(T) }),
      aoFechar: () => this.mostrar(),
    });
    this.relogio();
  },
  /** PRONTO da Central (alterna enquanto o cronômetro corre); manda junto a tática atual. */
  alternarPronto() {
    const me = Sala.euP(), L = this.meu(); if (!me || !L || !this.prepAberta()) return;
    Sala.acao({ tipo: 'prontoTorneio', v: !me.confirmado, tat: OnlineTorneio.serializar(L) });
    if (!me.confirmado) Som.apito('curto');
  },
  nomeClube(id) { const p = Sala.parte(id); return p && p.clube != null ? Sala.json.clubes[p.clube].nome : '?'; },
  visDe(id) { const p = Sala.parte(id); return p && p.clube != null ? Clubes.visual(Sala.json.clubes[p.clube].nome) : { a: '#2c343d', b: '#2c343d', sg: '---' }; },

  /* ------------------------------ Desenho ------------------------------ */
  render() {
    if (!this.aberta()) return;
    // redesenhar a tela não pode tirar o foco/cursor de quem está digitando
    const a = document.activeElement, foco = a && a.id && this.el.contains(a) && 'value' in a ? { id: a.id, v: a.value, s: a.selectionStart, e: a.selectionEnd } : null;
    // mesma tela: mantém a rolagem; tela nova (lobby -> draft -> central): volta ao topo
    const chaveTela = this.vista + '|' + (Sala.estado ? Sala.estado.codigo + Sala.estado.fase : ''), top = chaveTela === this.ultimaTela ? this.el.scrollTop : 0;
    this.ultimaTela = chaveTela;
    let h;
    if (this.vista === 'carregando') h = this.telaMsg('Carregando elencos do Brasileirão...');
    else if (this.vista === 'semdados') h = this.telaMsg(`Não consegui abrir <b>${esc(Dados.URL)}</b>. Abra a Temporada Única uma vez para escolher o arquivo (ele fica guardado no navegador) ou rode o jogo por um servidor local.`);
    else if (this.vista === 'conectando') h = this.telaMsg(modoRede() === 'supabase' ? 'Conectando ao servidor da sala...' : 'Abrindo a sala na simulação local...');
    else if (this.vista === 'entrada' || !Sala.conectado()) { this.vista = 'entrada'; h = this.emConvite() ? this.telaConvite() : this.telaEntrada(); }
    else {
      const f = Sala.estado.fase;
      h = f === 'lobby' ? this.telaLobby() : f === 'draft' ? this.telaDraft() : f === 'torneio' && Sala.estado.torneio ? (Sala.estado.torneio.etapa === 'uni' && this.meuJogo() ? this.telaUniforme() : this.telaCentral())
        : this.telaMsg('Esta sala foi criada por uma versão anterior do jogo. Saia e crie uma sala nova.');
    }
    this.el.innerHTML = h; this.el.scrollTop = top;
    if (foco) { const n = $id(foco.id); if (n) { n.value = foco.v; n.focus(); try { n.setSelectionRange(foco.s, foco.e); } catch (_) {} } }
    Som.atualizarBotoes(); this.relogio(); this.desenharUniformes();
  },
  cabecalho(eyebrow, titulo, extra = '', acoes = '') {
    return `<header class="lg-head">
        <div class="lg-id"><div><span class="lg-eyebrow">${eyebrow}</span><b class="lg-club">${titulo}</b></div></div>
        ${extra}
        <div class="lg-actions">${acoes}<button type="button" class="btn alt sm som-btn" aria-pressed="true">SOM: ON</button><button type="button" class="btn alt sm" data-a="menu">Menu</button></div>
      </header>`;
  },
  selo() { const m = modoRede(); return `<span class="on-modo ${m}" title="${m === 'supabase' ? 'Salas pela internet (Supabase Realtime)' : 'Sala só neste navegador: outras abas entram como outros técnicos'}">${m === 'supabase' ? 'SERVIDOR ONLINE' : 'SIMULAÇÃO LOCAL'}</span>`; },
  telaMsg(txt) {
    return `<main class="pf-on" data-screen="msg"><section class="pf-onscr pf-onscr--msg">
      ${this.topo({ dir: 'menu', dirTxt: '← Menu', peq: 'Decisivo', tit: 'Modo online · Draft rápido', dir2: this.srv() + this.som() })}
      <div class="pf-onbody"><div class="pf-wrap"><section class="pf-panel" aria-live="polite"><div class="pf-pbody"><p class="pf-msgbig">${txt}</p></div></section></div></div></section></main>`;
  },
  avisos() {
    return (this.erro ? `<p class="on-alerta err" role="alert">${esc(this.erro)}</p>` : '') + (this.aviso ? `<p class="on-alerta ok" role="status">${esc(this.aviso)}</p>` : '');
  },

  /* ----- Peças do visual de estádio (barra superior, servidor, som, alertas) ----- */
  srv() {
    const on = modoRede() === 'supabase';
    return `<span class="pf-srv${on ? '' : ' pf-srv--local'}" title="${on ? 'Salas pela internet (Supabase Realtime)' : 'Sala só neste navegador: outras abas entram como outros técnicos'}"><i></i><span class="d">${on ? 'Servidor online' : 'Simulação local'}</span><span class="m">${on ? 'Online' : 'Local'}</span></span>`;
  },
  som(cls = '') { return `<button type="button" class="pf-ohb som-btn ${cls}" aria-pressed="true">SOM: ON</button>`; },
  /** Barra superior das telas online. `dir` = ação do botão da esquerda (data-a). */
  topo({ cls = '', dir, dirTxt, peq, tit, dir2 = '' }) {
    return `<header class="pf-ontop ${cls}"><div class="pf-wrap"><button type="button" class="pf-ohb pf-ohb--back" data-a="${dir}">${dirTxt}</button>
      <div class="pf-ontop__title"><small>${peq}</small><h1>${tit}</h1></div>
      <div class="pf-ontop__r">${dir2}</div></div></header>`;
  },
  /** Alertas de sala (erro / aviso) no estilo do sistema: borda firme, tipografia condensada. */
  alertas() {
    return (this.erro ? `<p class="pf-alert pf-alert--err" role="alert">${esc(this.erro)}</p>` : '') + (this.aviso ? `<p class="pf-alert pf-alert--ok" role="status">${esc(this.aviso)}</p>` : '');
  },
  tituloPainel(ico, txt, cor, tag = '', id = '') {
    return `<header class="pf-panel__head pf-panel__head--${cor}"><h2${id ? ` id="${id}"` : ''}>${ico}${txt}</h2>${tag ? `<span class="pf-panel__tag">${tag}</span>` : ''}</header>`;
  },

  /* ----- Convite: tela enxuta para quem chegou pelo link (?sala=CODIGO) ----- */
  telaConvite() {
    const cod = this.convite();
    return `<main class="pf-on" data-screen="entry"><section class="pf-onscr pf-onscr--entry" aria-label="Convite para a sala">
      ${this.topo({ dir: 'menu', dirTxt: '← Menu', peq: 'Convite para o draft', tit: 'Entrar na sala', dir2: this.srv() + this.som() })}
      <div class="pf-onbody"><div class="pf-wrap">
        ${this.alertas()}
        <section class="pf-panel" aria-labelledby="on-hc">${this.tituloPainel(ICO_TROFEU, 'Você foi convidado', 'gold', '', 'on-hc')}
          <div class="pf-pbody"><div class="pf-room pf-room--conv" title="Código da sala"><span>Código</span><b>${esc(cod)}</b></div>
            <div><label class="pf-lbl" for="on-nome">Como você quer ser chamado?</label>
            <input id="on-nome" class="pf-input" type="text" maxlength="${ONLINE_CFG.NOME_MAX}" autocomplete="nickname" placeholder="Seu apelido" value="${esc(Sala.nomeSalvo())}" ${this.ocupado ? 'disabled' : ''}></div>
            <p class="pf-hint2">Primeira vez jogando? Faça o tutorial em <b>Menu › Treino &amp; Tutorial</b>.</p>
            <button type="button" class="pf-btn" data-a="entrar-convite" data-c="${esc(cod)}"><span class="pf-btn__lbl">Entrar na sala</span></button>
            <p class="pf-hint2">Depois de entrar, você escolhe o clube e marca PRONTO. O líder da sala começa o draft.</p>
            <button type="button" class="pf-btn-alt" data-a="convite-off">Ver todas as opções do modo online</button></div></section>
      </div></div></section></main>`;
  },

  /* ----- Entrada ----- */
  telaEntrada() {
    const s = Sala.sessaoSalva(), local = modoRede() === 'local', completo = this.codigoDigitado.length >= ONLINE_CFG.TAM_CODIGO;
    return `<main class="pf-on" data-screen="entry"><section class="pf-onscr pf-onscr--entry" aria-label="Entrada no modo online">
      ${this.topo({ dir: 'menu', dirTxt: '← Menu', peq: 'Decisivo', tit: 'Modo online · Draft rápido', dir2: this.srv() + this.som() })}
      <div class="pf-onbody" data-s="entry"><div class="pf-wrap">
        ${this.alertas()}
        <section class="pf-panel" aria-labelledby="on-h1">${this.tituloPainel(ICO_TECNICO, 'Seu técnico', 'ice', '', 'on-h1')}
          <div class="pf-pbody"><div><label class="pf-lbl" for="on-nome">Nome que os outros vão ver</label>
            <input class="pf-input" id="on-nome" type="text" maxlength="${ONLINE_CFG.NOME_MAX}" autocomplete="nickname" placeholder="Ex.: Professor Chico" value="${esc(Sala.nomeSalvo())}"></div>
            <p class="pf-hint2">Primeira vez jogando? Faça o tutorial em <b>Menu › Treino &amp; Tutorial</b>.</p></div></section>
        <div class="pf-paths">
          <section class="pf-panel pf-path" aria-labelledby="on-h2">${this.tituloPainel(ICO_TROFEU, 'Criar sala', 'gold', 'Você vira o líder', 'on-h2')}
            <div class="pf-pbody"><p>Gera um <b>código curto</b> para convidar os amigos. Você escolhe times, formato e reservas; as vagas sem humano viram <b>bots</b> quando o draft começa.</p>
              <button type="button" class="pf-btn" data-a="criar"><span class="pf-btn__lbl">Criar sala</span></button></div></section>
          <section class="pf-panel pf-path" aria-labelledby="on-h3">${this.tituloPainel(ICO_CAMISA, 'Entrar em sala', 'green', '', 'on-h3')}
            <div class="pf-pbody"><div><label class="pf-lbl" for="on-cod">Código da sala</label>
              <input class="pf-input pf-code" id="on-cod" type="text" maxlength="${ONLINE_CFG.TAM_CODIGO}" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCDE" value="${esc(this.codigoDigitado)}"></div>
              <button type="button" class="pf-btn pf-btn--em${completo ? '' : ' is-off'}" id="on-entrar" data-a="entrar"><span class="pf-btn__lbl">Entrar</span></button></div></section>
        </div>
        ${s ? `<section class="pf-panel" aria-labelledby="on-h4">${this.tituloPainel(ICO_TECNICO, 'Sala recente', 'ink', esc(s.codigo), 'on-h4')}
          <div class="pf-pbody"><p>Você estava na sala <b class="on-cod-txt">${esc(s.codigo)}</b>.</p>
            <button type="button" class="pf-btn pf-btn--ice" data-a="voltar" data-c="${esc(s.codigo)}"><span class="pf-btn__lbl">Voltar à sala ${esc(s.codigo)}</span></button></div></section>` : ''}
        <ol class="pf-steps" aria-label="Como funciona"><li><span><b>Escolha o clube</b> e fique pronto</span></li><li><span>Monte o elenco no <b>Snake Draft</b> de 4 cartas, ${ONLINE_CFG.TIMER_ESCOLHA_S} s por vez</span></li><li><span>Ajuste a <b>tática</b> e dispute o torneio</span></li></ol>
        ${local ? `<p class="pf-hint2 pf-hint2--local"><b>Simulação local:</b> a sala existe só neste navegador. Abra o jogo em outra aba e entre com o mesmo código para simular outro técnico. Para jogar com amigos em outros aparelhos, preencha o Supabase em <b>js/online-config.js</b>.</p>` : ''}
      </div></div></section></main>`;
  },

  /* ----- Lobby ----- */
  telaLobby() {
    const E = Sala.estado, me = Sala.euP(), lider = Sala.souHost, cfg = E.cfg, h = Sala.humanos(), bots = Math.max(0, cfg.vagas - h.length);
    const pode = Sala.podeIniciar();
    const seg = (a, itens, atual, bloq = () => false) => itens.map(([v, txt]) => `<button type="button" data-a="${a}" data-v="${v}" class="${String(v) === String(atual) ? 'on' : ''}" aria-pressed="${String(v) === String(atual)}" ${!lider || bloq(v) ? 'disabled' : ''}>${txt}</button>`).join('');
    const formatos = FORMATOS_POR_VAGAS[cfg.vagas] || ['pontos'];
    const kitDe = p => { const vis = p.clube != null ? Clubes.visual(Sala.json.clubes[p.clube].nome) : null; return vis ? kitSvg(vis, 0, Sala.json.clubes[p.clube].nome) : '<i class="pf-person__empty"></i>'; };
    const linhaPart = p => {
      const eu = p.id === Sala.eu.id, lid = p.id === E.hostId;
      return `<li class="pf-person${eu ? ' pf-person--me' : ''}${p.online ? '' : ' pf-person--off'}">${kitDe(p)}
        <div class="pf-person__nm"><b>${esc(p.nome)}</b><span>${p.clube != null ? esc(Sala.json.clubes[p.clube].nome) : 'sem clube'}</span></div>
        <div class="pf-tags">${lid ? '<span class="pf-tg pf-tg--lead">Líder</span>' : ''}${eu ? '<span class="pf-tg pf-tg--me">Você</span>' : ''}${p.online ? '' : '<span class="pf-tg pf-tg--off">Desconectado</span>'}
          <span class="pf-tg ${p.pronto ? 'pf-tg--ok' : 'pf-tg--wait'}">${p.pronto ? 'Pronto' : 'Aguardando'}</span></div>
        ${lider && !eu ? `<button type="button" class="pf-person__x" data-a="expulsar" data-id="${esc(p.id)}" aria-label="Tirar ${esc(p.nome)} da sala">×</button>` : ''}</li>`;
    };
    const dono = new Map(E.part.filter(p => p.clube != null).map(p => [p.clube, p]));
    const clubes = Sala.json.clubes.map((c, i) => ({ c, i, vis: Clubes.visual(c.nome) })).sort((a, b) => a.c.nome.localeCompare(b.c.nome, 'pt-BR'));
    const cardClube = ({ c, i, vis }) => {
      const d = dono.get(i), meu = d && d.id === Sala.eu.id, tomado = d && !meu, st = meu ? 'mine' : tomado ? 'taken' : 'free';
      return `<button type="button" class="pf-oclub" data-a="clube" data-i="${i}" data-st="${st}" ${tomado ? 'disabled' : ''} aria-pressed="${!!meu}">
        <span class="pf-oclub__top"><span class="pf-oclub__kits">${kitSvg(vis, 0, c.nome)}${kitSvg(vis, 1)}</span><span class="pf-oclub__name"><b>${esc(c.nome)}</b><i>${esc(vis.sg)}</i></span></span>
        <span class="pf-oclub__st">${tomado ? esc(d.nome) : meu ? 'Seu clube' : 'Livre'}</span></button>`;
    };
    const msg = me && me.clube == null ? 'Escolha um clube para marcar <b>PRONTO</b>.' : lider ? (pode.ok ? '<b>Tudo pronto.</b> Ao iniciar, as vagas restantes viram bots.' : esc(pode.motivo)) : 'Aguardando o líder iniciar o draft.';
    return `<main class="pf-on" data-screen="lobby" data-role="${lider ? 'leader' : 'guest'}"><section class="pf-onscr pf-onscr--lobby" aria-label="Lobby da sala">
      ${this.topo({ cls: 'pf-ontop--lobby', dir: 'sair', dirTxt: '← Sair da sala', peq: `Sala online · ${lider ? 'Você é o líder' : 'Líder: ' + esc((Sala.parte(E.hostId) || {}).nome || '')}`, tit: 'Preparação da sala',
        dir2: `<div class="pf-room" title="Código da sala"><span>Código</span><b>${esc(E.codigo)}</b></div><button type="button" class="pf-ohb pf-ohb--copy" data-a="copiar">Copiar convite</button>${this.srv()}${this.som('o-sound')}` })}
      <div class="pf-onbody" data-s="lobby"><div class="pf-wrap">
        ${this.alertas()}
        <div class="pf-ongrid"><div>
          <section class="pf-panel" aria-labelledby="on-h5">${this.tituloPainel(ICO_TROFEU, 'Torneio', 'green', lider ? 'Só o líder altera' : 'Definido pelo líder', 'on-h5')}
            <div class="pf-pbody">
              <div><span class="pf-lbl">Quantidade de times</span><div class="pf-osg" role="group" aria-label="Quantidade de times">${seg('vagas', Sala.vagasPermitidas().map(v => [v, v]), cfg.vagas, v => v < h.length)}</div></div>
              <div><span class="pf-lbl">Formato</span><div class="pf-osg" role="group" aria-label="Formato">${seg('formato', formatos.map(f => [f, FORMATOS[f].nome]), cfg.formato)}</div>
                <p class="pf-hint2">${FORMATOS[cfg.formato].desc}${cfg.vagas === 4 ? ' Com 4 times não há fase de grupos.' : cfg.vagas === 20 ? ' Com 20 times o torneio é sempre em pontos corridos.' : ''}</p></div>
              ${OnlineTorneio.temTurnos(cfg.formato) ? `<div><span class="pf-lbl">${cfg.formato === 'grupos' ? 'Turnos na fase de grupos' : 'Turnos'}</span><div class="pf-osg" role="group" aria-label="Turnos">${seg('turnos', Object.entries(TURNOS).map(([k, v]) => [k, `${v.nome} <small>${OnlineTorneio.rodadasTurnos({ ...cfg, turnos: k })} rodadas${cfg.formato === 'grupos' ? ' por grupo' : ''}</small>`]), cfg.turnos || 'returno')}</div>
                <p class="pf-hint2">${TURNOS[cfg.turnos || 'returno'].desc}${cfg.formato === 'grupos' ? ' Vale para os jogos dentro de cada grupo; o mata-mata seguinte não muda.' : ''}</p></div>` : ''}
              ${OnlineTorneio.temDesgaste(cfg.formato) ? `<div><span class="pf-lbl">Desgaste entre rodadas</span><div class="pf-osg" role="group" aria-label="Desgaste">${seg('energia', Object.entries(DESGASTES).map(([k, v]) => [k, v.nome]), OnlineTorneio.energiaModo(cfg))}</div>
                <p class="pf-hint2">${DESGASTES[OnlineTorneio.energiaModo(cfg)].desc} Os bots sempre jogam descansados.</p></div>
              <div><span class="pf-lbl">Suspensões por cartão</span><div class="pf-osg" role="group" aria-label="Suspensões">${seg('suspensoes', Object.entries(SUSPENSOES).map(([k, v]) => [k, v.nome]), OnlineTorneio.suspensaoOn(cfg) ? 'on' : 'off')}</div>
                <p class="pf-hint2">${SUSPENSOES[OnlineTorneio.suspensaoOn(cfg) ? 'on' : 'off'].desc} Bots não são suspensos.</p></div>` : ''}
              <div><span class="pf-lbl">Reservas (9 vagas por elenco)</span><div class="pf-osg" role="group" aria-label="Reservas">${seg('reservas', Object.entries(RESERVAS_MODOS).map(([k, v]) => [k, `${v.nome} <small>${v.curto}</small>`]), cfg.reservas)}</div>
                <p class="pf-hint2">${RESERVAS_MODOS[cfg.reservas].desc}${cfg.reservas === 'sorteio' ? ` Só entram jogadores livres com OVR até ${ONLINE_CFG.RESERVA_OVR_MAX}.` : ''}</p></div>
              <div class="pf-nums"><div class="pf-num"><b>${cfg.vagas}</b><span>Vagas</span></div><div class="pf-num"><b>${h.length}</b><span>Técnicos</span></div><div class="pf-num"><b>${bots}</b><span>Bots ao iniciar</span></div><div class="pf-num"><b>${cfg.reservas === 'draft' ? 20 : 11}</b><span>Rodadas do draft</span></div></div>
            </div></section>
          <section class="pf-panel" aria-labelledby="on-h6">${this.tituloPainel(ICO_CAMISA, 'Escolha seu clube', 'ice', 'Série A 2026', 'on-h6')}
            <div class="pf-pbody pf-pbody--tec"><div><label class="pf-lbl" for="on-meu-nome">Seu nome de técnico</label>
              <input id="on-meu-nome" class="pf-input" type="text" maxlength="${ONLINE_CFG.NOME_MAX}" value="${esc(me ? me.nome : '')}" autocomplete="nickname"></div></div>
            <div class="pf-oclubs" id="on-clubes">${clubes.map(cardClube).join('')}</div>
            <div class="pf-pbody" style="padding-top:0"><div class="pf-olg"><span class="l"><i></i>Livre</span><span class="m"><i></i>Seu clube</span><span class="t"><i></i>Ocupado</span></div></div></section>
        </div>
        <div class="pf-side"><section class="pf-panel pf-side" aria-labelledby="on-h7">${this.tituloPainel(ICO_TECNICO, 'Participantes', 'ink', `${h.length}/${cfg.vagas}`, 'on-h7')}
          <ol class="pf-people" id="on-people">${h.map(linhaPart).join('')}
            ${bots ? `<li class="pf-person pf-person--bot"><i class="pf-person__empty"></i><div class="pf-person__nm"><b>${bots} vaga${bots > 1 ? 's' : ''} de bot</b><span>preenchida${bots > 1 ? 's' : ''} com clubes livres quando o líder iniciar</span></div><div class="pf-tags"><span class="pf-tg pf-tg--bot">Bots</span></div></li>` : ''}</ol></section></div>
        </div>
      </div></div>
      <footer class="pf-onfoot"><div class="pf-wrap"><p class="pf-onfoot__msg" id="on-status">${msg}</p>
        <button type="button" class="pf-btn pf-btn--ice pf-btn--ready${me && me.clube != null ? '' : ' is-off'}" data-a="pronto" ${me && me.clube != null ? '' : 'disabled'} aria-pressed="${!!(me && me.pronto)}"><span class="pf-btn__lbl">${me && me.pronto ? 'Pronto ✓' : 'Marcar pronto'}</span></button>
        ${lider ? `<button type="button" class="pf-btn${pode.ok ? '' : ' is-off'}" data-a="iniciar" ${pode.ok ? '' : 'disabled'}><span class="pf-btn__lbl">Iniciar draft</span></button>`
                : `<button type="button" class="pf-btn is-off" disabled><span class="pf-btn__lbl">Líder inicia</span></button>`}</div></footer>
    </section></main>`;
  },

  /* ----- Abas (só apresentação): a aba aberta é lembrada por sala e por tela, e trocar de aba não refaz a tela ----- */
  abaDe(g, padrao) { const k = Sala.estado ? Sala.estado.codigo : ''; if (this.abasSala !== k) { this.abasSala = k; this.abas = {}; } return this.abas[g] || (this.abas[g] = padrao); },
  navAbas(g, atual, lista) {
    return `<nav class="lg-tabs on-tabs" role="tablist">${lista.map(([id, txt, curto]) => `<button type="button" role="tab" class="lg-tab${id === atual ? ' on' : ''}" data-a="aba" data-g="${g}" data-aba="${id}" aria-selected="${id === atual}"><span class="t-l">${txt}</span><span class="t-s">${curto || txt}</span></button>`).join('')}</nav>`;
  },
  paneIni(g, id, atual, cls = '') { return `<div class="on-pane ${cls}${id === atual ? ' on' : ''}" data-g="${g}" data-aba="${id}" role="tabpanel">`; },

  /* ----- Draft ----- */
  telaDraft() {
    const E = Sala.estado, D = E.draft, me = Sala.euP(), vez = Sala.parte(D.vez), minha = D.vez === Sala.eu.id;
    if (D.vez !== this.vezAnterior) { this.vezAnterior = D.vez; this.sel = null; if (minha) Som.apito('curto'); }
    if (this.sel && !D.opcoes.includes(this.sel)) this.sel = null;
    const visP = p => p && p.clube != null ? Clubes.visual(Sala.json.clubes[p.clube].nome) : null;
    const kitP = p => { const v = visP(p); return v ? kitSvg(v, 0, Sala.json.clubes[p.clube].nome) : '<i class="pf-person__empty"></i>'; };
    const dpos = pos => `<span class="pf-dpos" data-pos="${pos}">${pos}</span>`;
    // Revelação da escolha do adversário: a mesa anterior fica ~1,2 s com a carta levada em destaque e as outras apagadas
    const ultL = D.log[D.log.length - 1];
    if (D.g !== this.gVisto) {
      if (this.gVisto != null && D.g === this.gVisto + 1 && this.opsVisto && ultL && ultL.id !== Sala.eu.id && this.opsVisto.includes(ultL.k)) {
        this.revela = { ops: this.opsVisto, k: ultL.k, quem: (Sala.parte(ultL.id) || {}).nome || '?', ate: Date.now() + 1200 };
        clearTimeout(this.tRevela); this.tRevela = setTimeout(() => { this.revela = null; if (this.aberta()) this.render(); }, 1200);
      } else this.revela = null;
      this.gVisto = D.g; this.opsVisto = D.opcoes.slice();
    }
    const rev = this.revela && Date.now() < this.revela.ate ? this.revela : null;
    const ops = (rev ? rev.ops : D.opcoes).map(k => Sala.catalogo.get(k)).filter(Boolean);
    const sigOps = D.g + ':' + D.opcoes.join(','), novas = !rev && sigOps !== this.sigOps; if (!rev) this.sigOps = sigOps;   // cartas novas na mesa: animação de entrada (só uma vez)
    const abaD = this.abaDe('draft', 'elenco');
    const ult = D.log[D.log.length - 1];
    let blocoUlt = '<div><small>Última escolha</small><b>Nenhuma ainda</b></div>';
    if (ult && Sala.catalogo.get(ult.k)) {
      const pu = Sala.parte(ult.id), eu_ = Sala.catalogo.get(ult.k), minhaUlt = ult.id === Sala.eu.id, novaUlt = ult.g !== this.ultSig;
      this.ultSig = ult.g;
      blocoUlt = `${kitP(pu)}<div><small>Última escolha · #${ult.g + 1}${ult.a ? ' · automática' : ''}</small><b>${minhaUlt ? 'Você escolheu' : esc(pu ? pu.nome : '?') + ' escolheu'}</b></div>
        <span class="pf-dr-mini${novaUlt ? ' is-new' : ''}">${dpos(eu_.pos)}${esc(eu_.p.nome.split(' ').slice(-1)[0])} ${eu_.ovr}</span>`;
    }
    const ordemR = SnakeDraft.ordemDaRodada(D.rodada, D.ordem), feitosNaRodada = D.g % D.ordem.length, ida = D.rodada % 2 === 1;
    const meus = Sala.elencoDe(Sala.eu.id), cont = SnakeDraft.contagem(meus);
    const slots = Object.entries(SnakeDraft.BASE_433).map(([pos, n]) => `<div class="pf-dslot${(cont[pos] || 0) >= n ? ' full' : ''}"><span>${pos}</span><b>${cont[pos] || 0}<small>/${n}</small></b></div>`).join('');
    const roster = meus.slice().sort((a, b) => ORDEM_POS.indexOf(a.pos) - ORDEM_POS.indexOf(b.pos) || b.ovr - a.ovr).map(e => `<li>${dpos(e.pos)}<span>${esc(e.p.nome)}</span><b>${e.ovr}</b></li>`).join('');
    const feed = D.log.slice(-14).reverse().map(l => {
      const p = Sala.parte(l.id), e = Sala.catalogo.get(l.k);
      return `<li${l.id === Sala.eu.id ? ' class="me"' : ''}><b>#${l.g + 1}</b><span><strong>${esc(p ? p.nome : '?')}</strong> leva ${esc(e.p.nome)}${l.a ? ' <i class="pf-tg pf-tg--bot">Auto</i>' : ''}</span><span class="pf-dpos" data-pos="${e.pos}">${e.pos} ${e.ovr}</span></li>`;
    }).join('') || '<li><span></span><span>Nenhuma escolha ainda.</span><span></span></li>';
    const resumoTimes = D.ordem.map(id => {
      const p = Sala.parte(id), el = Sala.elencoDe(id), m = el.length ? (el.reduce((s, e) => s + e.ovr, 0) / el.length).toFixed(1) : '—';
      return `<tr class="${id === Sala.eu.id ? 'me ' : ''}${id === D.vez ? 'now' : ''}"><td>${kitP(p)}${esc(p.nome)}${p.tipo === 'bot' ? ' <i class="pf-tg pf-tg--bot">Bot</i>' : ''}</td><td>${el.length}<i>/${D.rodadas}</i></td><td>${m}</td></tr>`;
    }).join('');
    const carta = e => {
      const levou = rev && rev.k === e.k, perdeu = rev && !levou, minha = !rev && D.vez === Sala.eu.id;
      const p = e.p, gol = e.pos === 'GOL', vis = Clubes.visual(Sala.json.clubes[e.ci].nome), sel = !rev && this.sel === e.k;
      const at = gol ? [['REF', p.reflexo], ['POS', p.posicionamento], ['FOR', p.forca], ['FÔL', p.folego]]
                     : [['VEL', p.velocidade], ['DRI', p.drible], ['FOR', p.forca], [GRUPO[e.pos] === 'DEF' ? 'MAR' : 'CUR', GRUPO[e.pos] === 'DEF' ? p.marcacao : p.curva]];
      const mx = Math.max(...at.map(([, v]) => Number.isFinite(v) ? v : 0));
      const rot = levou ? 'Escolhido' : !minha ? 'Aguarde' : sel ? 'Confirmar' : 'Escolher<span class="lg"> jogador</span>';
      return `<article class="pf-dcard${sel ? ' is-sel' : ''}${levou ? ' is-took' : ''}${perdeu ? ' is-lost' : ''}" ${levou ? `data-by="${esc(rev.quem)}"` : ''} data-pos="${e.pos}" data-ok="${minha ? 1 : 0}" ${minha ? `data-a="op" data-k="${e.k}"` : ''}>
        <div class="pf-dcard__hd">${dpos(e.pos)}<span class="pf-dcard__club">${kitSvg(vis, 0, Sala.json.clubes[e.ci].nome)}${esc(vis.sg)}</span></div>
        <h3 class="pf-dcard__nm">${esc(p.nome)}</h3>
        <div class="pf-dcard__ovr"><span>OVR</span><b>${e.ovr}</b></div>
        <div class="pf-dcard__at">${at.map(([r, v]) => `<div class="pf-dat${Number.isFinite(v) && v === mx ? ' hi' : ''}"><span>${r}</span><b>${Number.isFinite(v) ? v : '—'}</b><i><u style="width:${Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 0}%"></u></i></div>`).join('')}</div>
        <button type="button" class="pf-btn" data-a="${sel ? 'confirmar' : 'op'}" data-k="${e.k}" ${minha ? '' : 'disabled'} aria-pressed="${sel}"><span class="pf-btn__lbl">${rot}</span></button></article>`;
    };
    const dica = minha ? `Escolha 1 dos 4 jogadores em até ${ONLINE_CFG.TIMER_ESCOLHA_S} segundos: toque para marcar e confirme (ou toque de novo). Sem escolha, fica o de maior OVR.`
      : vez && vez.tipo === 'bot' ? 'O bot prioriza as vagas vazias do 4-3-3 dele.' : vez && !vez.online ? 'Técnico desconectado: o sistema escolhe por ele.' : 'Aguarde a sua vez. As opções da mesa aparecem para todos.';
    return `<main class="pf-dr" id="pf-dr">
      ${this.topo({ dir: 'sair', dirTxt: '← Sair da sala', peq: `Sala ${esc(E.codigo)} · Snake draft · ${E.cfg.reservas === 'draft' ? 'Draft completo' : 'Titulares + sorteio'}`, tit: `Rodada ${D.rodada}<small>/${D.rodadas}</small>`,
        dir2: `<span class="pf-dr-prog">Escolha <b>${D.g + 1}</b> de ${D.total}</span><div class="pf-dr-tm${minha ? ' meu' : ''}" ${minha ? '' : 'data-bot'}><span>${vez && vez.tipo === 'bot' ? 'Bot' : minha ? 'Tempo' : 'Vez'}</span><b id="on-timer">--</b></div>${this.som('d-sound')}` })}
      <div class="pf-dr-bar"><i id="on-tfill"></i></div>
      <div class="pf-dr-body" data-tab="${abaD}"><div class="pf-wrap">
        ${this.alertas()}
        <div class="pf-dr-top2">
          <div class="pf-dr-turn${novas && minha ? ' chegou' : ''}" ${minha ? 'data-me' : ''} role="status" aria-live="polite">${kitP(vez)}<div><small>Escolha ${D.g + 1} de ${D.total} · ${ida ? '1 → N' : 'N → 1'}</small><h2>${minha ? 'Sua vez de escolher' : vez ? `Vez de ${esc(vez.nome)}` : ''}</h2><p>${dica}</p></div></div>
          <div class="pf-dr-last" aria-live="polite">${blocoUlt}</div>
        </div>
        <section class="pf-panel" aria-labelledby="on-d1">${this.tituloPainel(ICO_CAMISA, minha ? 'Suas opções' : 'Opções na mesa', 'green', '4 do pool livre', 'on-d1')}
          <div class="pf-dr-table${novas ? ' novas' : ''}">${ops.map(carta).join('')}</div></section>
        <section class="pf-panel" aria-labelledby="on-d2"><header class="pf-panel__head pf-panel__head--ink"><h2 id="on-d2">${ICO_ORDEM}Ordem da rodada ${D.rodada}</h2><span class="pf-dr-dir">${ida ? 'Ida · 1 → N' : 'Volta · N → 1'}</span></header>
          <div class="pf-dr-order">${ordemR.map((id, i) => { const p = Sala.parte(id); return `<span class="pf-dchip${i < feitosNaRodada ? ' is-done' : ''}${id === D.vez ? ' is-now' : ''}${id === Sala.eu.id ? ' is-me' : ''}"><em>${i + 1}</em>${kitP(p)}<b>${esc(p.nome)}</b></span>`; }).join('')}</div></section>
        <div class="pf-dr-tabs"><div class="pf-osg" role="group" aria-label="Painéis">${[['elenco', 'Meu elenco'], ['feed', 'Últimas escolhas'], ['times', 'Times da sala']].map(([k, t]) => `<button type="button" data-a="dtab" data-aba="${k}" aria-pressed="${k === abaD}">${t}</button>`).join('')}</div></div>
        <div class="pf-dr-panels">
          <section class="pf-panel pf-dr-pn" id="p-elenco" aria-labelledby="on-d3">${this.tituloPainel(ICO_TECNICO, 'Seu elenco', 'gold', `${meus.length}/${D.rodadas}`, 'on-d3')}
            <div class="pf-dslots">${slots}</div><ul class="pf-droster">${roster}</ul>${roster ? '' : '<p class="pf-dempty">Suas escolhas aparecem aqui.</p>'}
            ${me && E.cfg.reservas === 'sorteio' ? `<p class="pf-dempty">Ao fim da 11ª rodada o sistema sorteia seus 9 reservas (OVR até ${ONLINE_CFG.RESERVA_OVR_MAX}).</p>` : ''}</section>
          <section class="pf-panel pf-dr-pn" id="p-feed" aria-labelledby="on-d4">${this.tituloPainel(ICO_BOLA, 'Últimas escolhas', 'ice', 'Ao vivo', 'on-d4')}<ol class="pf-dfeedp">${feed}</ol></section>
          <section class="pf-panel pf-dr-pn" id="p-times" aria-labelledby="on-d5">${this.tituloPainel(ICO_TROFEU, 'Times da sala', 'green', 'OVR médio', 'on-d5')}
            <table class="pf-dteams"><thead><tr><th>Técnico</th><th>Escolhas</th><th>OVR</th></tr></thead><tbody>${resumoTimes}</tbody></table></section>
        </div>
      </div></div>
    </main>`;
  },

  /* ----- Central do Torneio ----- */
  /** Texto do meio da linha do jogo: "x", placar final (com pênaltis) ou placar ao vivo da partida em andamento. */
  placarJogo(j, T) {
    if (j.hg != null) return `${j.hg} x ${j.ag}${j.pen ? ` <small>(${j.pen.h}-${j.pen.a} pên.)</small>` : ''}`;
    const v = T.etapa === 'jogo' && j.h && j.a && (T.jogos || []).find(x => x.h === j.h && x.a === j.a && !x.fim);
    return v && v.vivo ? `${v.vivo.hg} x ${v.vivo.ag} <small>${v.vivo.min}'</small>` : 'x';
  },
  linhaJogo(j, T) {
    const eu = Sala.eu.id, meu = j.h === eu || j.a === eu;
    const lado = (id, vaga, casa) => {
      const nome = id ? `<b><span class="full">${esc(this.nomeClube(id))}</span><span class="sg">${esc(this.visDe(id).sg)}</span></b>` : `<b class="mute on-vaga">${esc(OnlineTorneio.rotuloVaga(vaga || {}, T))}</b>`;
      const st = id ? strip(this.visDe(id)) : '<i class="strip2 vazio"></i>';
      return casa ? `<span class="rd-h">${nome}${st}</span>` : `<span class="rd-a">${st}${nome}</span>`;
    };
    return `<div class="rd${meu ? ' me' : ''}"><div class="rd-t">${lado(j.h, j.vh, true)}<span class="rd-s"><em>${this.placarJogo(j, T)}</em></span>${lado(j.a, j.va, false)}</div></div>`;
  },
  cardRodada(T) {
    const total = OnlineTorneio.totalRodadas(T), r = Math.max(0, Math.min(total - 1, this.verRodada || 0)), jogos = OnlineTorneio.jogosDaRodada(T, r);
    let corpo;
    if (jogos.some(j => j.grupo)) {
      const porGrupo = {}; for (const j of jogos) (porGrupo[j.grupo] = porGrupo[j.grupo] || []).push(j);
      corpo = Object.entries(porGrupo).map(([g, l]) => `<span class="on-sub on-sub-pad">GRUPO ${g}</span>${l.map(j => this.linhaJogo(j, T)).join('')}`).join('');
    } else corpo = jogos.map(j => this.linhaJogo(j, T)).join('');
    return `<h3>${r === T.rodada ? 'Próxima rodada' : 'Calendário'} <small>${esc(OnlineTorneio.nomeRodada(T, r))}</small></h3>
      <div class="rd-nav"><button type="button" class="btn alt sm" data-a="rod-prev" ${r === 0 ? 'disabled' : ''} aria-label="Rodada anterior">&lsaquo;</button>
        <span>${esc(OnlineTorneio.nomeRodada(T, r).toUpperCase())} <small>${r + 1} de ${total}</small></span>
        <button type="button" class="btn alt sm" data-a="rod-next" ${r >= total - 1 ? 'disabled' : ''} aria-label="Próxima rodada">&rsaquo;</button></div>${corpo}`;
  },
  tabelaPontos(ids, rodadas, classif = 0, compacta = false) {
    const tab = OnlineTorneio.classificacao(ids, rodadas, id => this.nomeClube(id)), eu = Sala.eu.id;
    const cols = compacta ? ['P', 'J', 'V', 'SG'] : ['P', 'J', 'V', 'E', 'D', 'GP', 'GC', 'SG'];
    const val = (t, c) => c === 'SG' ? (t.SG > 0 ? '+' : '') + t.SG : t[c];
    return `<div class="tbl-w"><table class="tbl"><thead><tr><th>Pos</th><th class="cl">Clube</th>${cols.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>
      ${tab.map((t, k) => { const p = Sala.parte(t.id); return `<tr class="${t.id === eu ? 'me' : ''}${k < classif ? ' z-lib' : ''}"><td class="pos">${k + 1}</td>
        <td class="cl" title="${esc(p.nome)}">${strip(this.visDe(t.id))}<b><span class="full">${esc(this.nomeClube(t.id))}</span><span class="sg">${esc(this.visDe(t.id).sg)}</span></b>${p.tipo === 'bot' ? '' : ` <small class="on-tec">${esc(p.nome)}</small>`}</td>
        ${cols.map(c => `<td class="${c === 'P' ? 'pt' : ''}">${val(t, c)}</td>`).join('')}</tr>`; }).join('')}</tbody></table></div>`;
  },
  cardChave(T) {
    const caixa = j => {
      const lado = (v) => v.id ? `<span class="on-ch-t">${strip(this.visDe(v.id))}<b>${esc(this.visDe(v.id).sg)}</b><span class="on-ch-n">${esc(this.nomeClube(v.id))}</span></span>`
                               : `<span class="on-ch-t vazio"><i class="strip2 vazio"></i><span class="on-ch-n">${esc(OnlineTorneio.rotuloVaga(v, T))}</span></span>`;
      const meu = j.casa.id === Sala.eu.id || j.fora.id === Sala.eu.id;
      return `<div class="on-ch-j${meu ? ' me' : ''}">${lado(j.casa)}${lado(j.fora)}</div>`;
    };
    return `<h3>Chaveamento <small>jogo único</small></h3><div class="on-chave">${T.chave.fases.map(f => `<div class="on-ch-f"><span class="on-sub">${esc(f.nome.toUpperCase())}</span><div class="on-ch-js">${f.jogos.map(caixa).join('')}</div></div>`).join('')}</div>`;
  },
  /* ----- Central do Torneio (online): mesma estrutura da Central do Campeonato do Brasileirão, adaptada à sala ----- */
  kitPF(vis, cls = '') { return kitSvg(vis, 0).replace('class="pf-kit"', `class="pf-kit ${cls}"`); },
  /** Classificação no padrão da Central do Brasileirão (lista .pf-tr). `classif` = quantos primeiros avançam (zona verde). */
  tabelaPF(ids, rodadas, classif = 0) {
    const tab = OnlineTorneio.classificacao(ids, rodadas, id => this.nomeClube(id)), eu = Sala.eu.id;
    const rows = tab.map((t, k) => {
      const p = Sala.parte(t.id), v = this.visDe(t.id), z = k < classif ? 'g4' : 'n';
      return `<li class="pf-tr${t.id === eu ? ' is-me' : ''}" style="--i:${k}" title="${esc(p.nome)}"${t.id === eu ? ' aria-current="true"' : ''}>
        <span class="pf-td pf-pos pf-pos--${z}">${k + 1}</span>
        <span class="pf-td pf-club">${this.kitPF(v, 'pf-kit--sm')}<b class="pf-club__code">${esc(v.sg)}</b><span class="pf-club__name">${esc(this.nomeClube(t.id))}${p.tipo === 'bot' ? '' : ` <small class="on-tec">${esc(p.nome)}</small>`}</span></span>
        <span class="pf-td pf-pts">${t.P}</span><span class="pf-td">${t.J}</span><span class="pf-td">${t.V}</span>
        <span class="pf-td pf-x">${t.E}</span><span class="pf-td pf-x">${t.D}</span><span class="pf-td pf-x">${t.GP}</span><span class="pf-td pf-x">${t.GC}</span>
        <span class="pf-td">${t.SG > 0 ? '+' : ''}${t.SG}</span></li>`;
    }).join('');
    return `<div class="pf-th" aria-hidden="true"><span>#</span><span>Clube</span><span>Pts</span><span>J</span><span>V</span><span class="pf-x">E</span><span class="pf-x">D</span><span class="pf-x">GP</span><span class="pf-x">GC</span><span>SG</span></div><ol class="pf-tbody">${rows}</ol>`;
  },
  /** Chaveamento (mata-mata) com mini-camisas. */
  chavePF(T) {
    const caixa = j => {
      const lado = v => v.id ? `<span class="on-ch-t">${this.kitPF(this.visDe(v.id), 'pf-kit--sm')}<b>${esc(this.visDe(v.id).sg)}</b><span class="on-ch-n">${esc(this.nomeClube(v.id))}</span></span>`
                             : `<span class="on-ch-t vazio"><i class="pf-person__empty"></i><span class="on-ch-n">${esc(OnlineTorneio.rotuloVaga(v, T))}</span></span>`;
      const meu = j.casa.id === Sala.eu.id || j.fora.id === Sala.eu.id;
      return `<div class="on-ch-j${meu ? ' me' : ''}">${lado(j.casa)}${lado(j.fora)}</div>`;
    };
    return `<div class="on-chave">${T.chave.fases.map(f => `<div class="on-ch-f"><span class="on-sub">${esc(f.nome.toUpperCase())}</span><div class="on-ch-js">${f.jogos.map(caixa).join('')}</div></div>`).join('')}</div>`;
  },
  /** Placar da rodada no padrão da Central (rodada navegável por rod-prev / rod-next). */
  placarPF(T) {
    const total = OnlineTorneio.totalRodadas(T), r = Math.max(0, Math.min(total - 1, this.verRodada || 0)), jogos = OnlineTorneio.jogosDaRodada(T, r), eu = Sala.eu.id;
    const lado = (id, vaga, casa) => {
      const v = id ? this.visDe(id) : null;
      const nome = id ? `<b class="pf-club__code">${esc(v.sg)}</b>` : `<b class="pf-club__code mute">${esc(OnlineTorneio.rotuloVaga(vaga || {}, T))}</b>`;
      const k = id ? this.kitPF(v, 'pf-kit--sm') : '<i class="pf-person__empty"></i>';
      return casa ? `${k}${nome}` : `${nome}${k}`;
    };
    const rows = jogos.map((j, k) => {
      const meu = j.h === eu || j.a === eu, fim = j.hg != null;
      return `<li class="pf-resitem"><div class="pf-res${meu ? ' is-me' : ''}" style="--i:${k}">
        <span class="pf-res__t${fim && j.hg > j.ag ? ' is-win' : ''}">${lado(j.h, j.vh, true)}</span>
        <span class="pf-res__s${fim ? '' : ' is-pend'}">${this.placarJogo(j, T).replace(/^x$/, '<em>x</em>').replace(/^(\d+) x (\d+)/, '$1<em>x</em>$2')}</span>
        <span class="pf-res__t pf-res__t--a${fim && j.ag > j.hg ? ' is-win' : ''}">${lado(j.a, j.va, false)}</span></div></li>`;
    }).join('');
    const grupos = jogos.some(j => j.grupo);
    const corpo = grupos ? (() => { const g = {}; for (const [i, j] of jogos.entries()) (g[j.grupo] = g[j.grupo] || []).push(rows.split('</li>')[i] + '</li>'); return Object.entries(g).map(([n, l]) => `<li class="on-sub on-sub-pad">GRUPO ${n}</li>${l.join('')}`).join(''); })() : rows;
    const rotulo = r === T.rodada ? 'a disputar' : r < T.rodada ? 'encerrada' : 'a seguir';
    return `<header class="pf-panel__head pf-panel__head--ink"><h2 id="on-h-res"><svg class="pf-ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>Placar da rodada</h2></header>
      <div class="pf-resnav"><button type="button" class="pf-btn-alt" data-a="rod-prev" ${r === 0 ? 'disabled' : ''} aria-label="Rodada anterior">‹</button>
        <div class="pf-resnav__t">${esc(OnlineTorneio.nomeRodada(T, r))}<small>${rotulo} · ${r + 1} de ${total}</small></div>
        <button type="button" class="pf-btn-alt" data-a="rod-next" ${r >= total - 1 ? 'disabled' : ''} aria-label="Próxima rodada">›</button></div>
      <ul class="pf-reslist">${corpo}</ul>`;
  },
  /** Gerenciamento do time: prévia tática com os 11 titulares reais, formação, OVR e setores. Abre Tática & Elenco (data-a="tatica"). */
  equipePF(L, T) {
    const R = Tatica.resumo(L), M = (l, f) => l.length ? l.reduce((s, p) => s + f(p), 0) / l.length : 0, ef = p => Tatica.ovrEf(p);
    const meio = M(Tatica.ativos(L.mei || []), ef);
    const dots = Tatica.slots(L.form).map(s => {
      const p = L.slots.get(s.key); if (!p) return '';
      const c = Painel.posCampo(s), x = (100 - c.top) * 2, y = c.left * 1.2;
      const cls = s.pos === 'GK' ? 'fp-gk' : s.vaga === 'DEF' ? (/^[LR](WB|B)$/.test(s.pos) ? 'fp-lat' : 'fp-def') : s.vaga === 'MEI' ? 'fp-mei' : 'fp-ata';
      const imp = Tatica.rotuloImprov(p);
      return `<rect class="fp-dot ${imp ? 'fp-imp' : cls}" x="${(x - 5).toFixed(1)}" y="${(y - 5).toFixed(1)}" width="10" height="10"><title>${esc(p.nome)}</title></rect>`;
    }).join('');
    const faixas = [0, 1, 2, 3, 4, 5, 6, 7].map(k => `<rect x="${k * 25}" y="0" width="25" height="120" fill="${k % 2 ? '#166534' : '#14532D'}"/>`).join('');
    const al = [];
    if (R.improv) al.push(`${R.improv} jogador${R.improv > 1 ? 'es' : ''} improvisado${R.improv > 1 ? 's' : ''}`);
    if (OnlineTorneio.temDesgaste(T.formato) && R.energia < 100) al.push(`energia média ${R.energia}%`);
    if (L.trocasSusp && L.trocasSusp.length) al.push(`suspenso${L.trocasSusp.length > 1 ? 's' : ''}: ${esc(L.trocasSusp.join(', '))}`);
    const camisa = '<svg class="pf-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3 3 6 1 11l4 2 1-2v10h12V11l1 2 4-2-2-5-5-3c-1 2-7 2-8 0z"/></svg>';
    return `<section class="pf-panel pf-team" aria-labelledby="on-h-team">
      <header class="pf-panel__head pf-panel__head--ice"><h2 id="on-h-team">${camisa}Gerenciamento do time</h2></header>
      <div class="pf-team__body">
        <svg class="pf-formpitch" viewBox="0 0 200 120" shape-rendering="crispEdges" role="img" aria-label="Formação ${esc(L.form)} com os 11 titulares">${faixas}
          <path d="M100 2v116M2 2h196v116H2z" fill="none" stroke="#F8FAFC" stroke-opacity=".55" stroke-width="1.5"/><circle cx="100" cy="60" r="14" fill="none" stroke="#F8FAFC" stroke-opacity=".55" stroke-width="1.5"/>
          <path d="M2 30h24v60H2M198 30h-24v60h24" fill="none" stroke="#F8FAFC" stroke-opacity=".55" stroke-width="1.5"/>${dots}</svg>
        <div class="pf-team__stats">
          <div class="pf-formbox"><span class="pf-formbox__lbl">Formação</span><b class="pf-formbox__v">${esc(L.form)}</b></div>
          <div class="pf-ovr"><span class="pf-ovr__lbl">OVR</span><b class="pf-ovr__v">${L.ovr.toFixed(1)}</b></div>
          <div class="pf-sectors"><div class="pf-sector"><span>Ataque</span><b>${Math.round(L.ataque)}</b></div><div class="pf-sector"><span>Meio</span><b>${Math.round(meio)}</b></div><div class="pf-sector"><span>Defesa</span><b>${Math.round(L.defesa)}</b></div></div>
        </div>
        <p class="pf-team__alert${al.length ? ' is-warn' : ''}">${al.length ? 'Atenção: ' + al.join(' · ') + '.' : 'Escalação sem alertas.'}</p>
        <button class="pf-btn-alt pf-btn-alt--ice" id="on-tatica" type="button" data-a="tatica">${camisa}Escalação &amp; Tática</button>
      </div></section>`;
  },
  telaCentral() {
    const E = Sala.estado, T = E.torneio, me = Sala.euP(), L = this.meu(), aberta = !T.prep.fim, times = this.times(), eu = Sala.eu.id;
    const h = Sala.humanos(), prontos = h.filter(p => p.confirmado).length, total = OnlineTorneio.totalRodadas(T);
    if (this.verRodada == null || this.verSala !== E.codigo || this.verT !== T.rodada) { this.verRodada = T.rodada; this.verSala = E.codigo; this.verT = T.rodada; }
    const taca = '<svg class="pf-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10v5a5 5 0 0 1-10 0z"/><path d="M7 5H3v2a4 4 0 0 0 4 4M17 5h4v2a4 4 0 0 1-4 4"/><path d="M12 13v4M8 21h8M9 17h6v4H9z"/></svg>';
    const apito = '<svg class="pf-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="14" r="5"/><path d="M11 9h11v5h-8M4 6 2 4M8 6V3"/></svg>';
    const fim = T.etapa === 'fim', turnos = OnlineTorneio.temTurnos(T.formato) ? ' · ' + TURNOS[T.turnos].nome : '';
    const mj = this.meuJogo(), feitos = (T.jogos || []).filter(x => x.fim).length, tot = (T.jogos || []).length;
    // posição na tabela (só em formatos com classificação)
    let lugar = '—';
    if (T.rodadas) { const t = OnlineTorneio.classificacao(E.part.map(p => p.id), T.rodadas, id => this.nomeClube(id)); lugar = (t.findIndex(x => x.id === eu) + 1) + 'º'; }
    else if (T.grupos) { const g = T.grupos.find(x => x.ids.includes(eu)); if (g) lugar = (OnlineTorneio.classificacao(g.ids, g.rodadas, id => this.nomeClube(id)).findIndex(x => x.id === eu) + 1) + 'º'; }
    // um quadrado por rodada: resultado do SEU jogo (verde vitória, branco empate, vermelho derrota)
    const barra = Array.from({ length: total }, (_, k) => {
      const j = OnlineTorneio.jogosDaRodada(T, k).find(x => x.h === eu || x.a === eu); let r = '';
      if (j && j.hg != null) { const pro = j.h === eu ? j.hg : j.ag, contra = j.h === eu ? j.ag : j.hg; r = pro > contra ? 'v' : pro < contra ? 'd' : 'e'; }
      return `<i class="${r ? 'r-' + r : ''}${k === T.rodada && !fim ? ' now' : ''}" title="${esc(OnlineTorneio.nomeRodada(T, k))}"></i>`;
    }).join('');
    // próximo confronto
    let prox = '';
    const jr = OnlineTorneio.jogosDaRodada(T, Math.min(T.rodada, total - 1)).find(x => x.h === eu || x.a === eu);
    if (!fim && jr) {
      const casa = jr.h === eu, opId = casa ? jr.a : jr.h, ov = opId ? this.visDe(opId) : null;
      prox = `<div class="pf-nextstrip" aria-label="Próximo confronto">
        <div class="pf-nextstrip__top"><span class="pf-nextstrip__lbl">${T.etapa === 'jogo' ? 'Em andamento' : 'Próximo'} · <b>${esc(OnlineTorneio.nomeRodada(T, T.rodada))}</b></span><span class="pf-venue${casa ? '' : ' pf-venue--away'}"><i></i>${casa ? 'Em casa' : 'Fora de casa'}</span></div>
        <div class="pf-nextstrip__vs">${L ? this.kitPF(L.vis, 'pf-kit--md') : ''}<b>${esc(L ? L.vis.sg : '')}</b><span class="pf-nextstrip__x">×</span><b>${opId ? esc(ov.sg) : '?'}</b>${opId ? this.kitPF(ov, 'pf-kit--md') : '<i class="pf-person__empty"></i>'}<em>${opId ? esc(this.nomeClube(opId)) : esc(OnlineTorneio.rotuloVaga((casa ? jr.va : jr.vh) || {}, T))}</em></div></div>`;
    }
    const relogio = aberta ? `<div class="pf-prep on-timer on-prep${me && me.confirmado ? ' ok' : ''}"><span>${T.rodada ? 'Próxima rodada' : 'Time inicial'}</span><b id="on-timer">--:--</b><i class="on-tbar"><i id="on-tfill"></i></i></div>` : '';
    const acao = aberta ? `<button type="button" class="pf-btn ${me && me.confirmado ? 'pf-btn--em' : 'pf-btn--play'}" data-a="pronto-torneio" aria-pressed="${!!(me && me.confirmado)}"><span class="pf-btn__lbl">${me && me.confirmado ? 'Pronto ✓' : 'Marcar pronto'}</span></button>`
      : mj && !mj.fim && T.etapa === 'jogo' ? `<button type="button" class="pf-btn pf-btn--play" data-a="entrar-jogo"><span class="pf-btn__lbl">Entrar na partida</span></button>` : '';
    const status = fim ? `<b>Torneio encerrado.</b> Campeão: ${T.campeao ? `<b>${esc(this.nomeClube(T.campeao))}</b> (${esc(Sala.parte(T.campeao).nome)})` : 'definido pela classificação'}.`
      : T.etapa === 'uni' ? `Escolha dos uniformes em andamento${mj ? '' : ': você não joga esta rodada, acompanhe pela tabela'}.`
      : T.etapa === 'jogo' ? `<b>${esc(OnlineTorneio.nomeRodada(T, T.rodada))} em andamento:</b> ${feitos} de ${tot} jogos encerrados. ${mj ? (mj.fim ? 'Seu jogo acabou: acompanhe os outros placares aqui.' : 'Seu jogo está rolando.') : 'Você não joga esta rodada.'}`
      : me && me.confirmado ? `<b>Pronto.</b> Aguardando ${h.length - prontos} técnico${h.length - prontos === 1 ? '' : 's'}. Quem não marcar até o fim do tempo entra pronto automaticamente.`
      : (T.rodada ? 'Ajuste o time para a próxima rodada e marque PRONTO.' : 'Ajuste o time inicial e marque PRONTO.') + ' No fim do tempo, quem não marcou entra pronto automaticamente.';
    // tabela / chave
    let tabela;
    if (T.rodadas) tabela = `<section class="pf-panel pf-table" aria-labelledby="on-h-tab"><header class="pf-panel__head pf-panel__head--green"><h2 id="on-h-tab">${taca}Classificação</h2><span class="pf-panel__tag">${T.turnos === 'unico' ? 'Turno único' : 'Turno e returno'}</span></header>${this.tabelaPF(E.part.map(p => p.id), T.rodadas)}</section>`;
    else if (T.grupos) tabela = `<section class="pf-panel pf-table" aria-labelledby="on-h-tab"><header class="pf-panel__head pf-panel__head--green"><h2 id="on-h-tab">${taca}Fase de grupos</h2><span class="pf-panel__tag">2 primeiros avançam</span></header>
        ${T.grupos.map(g => `<span class="on-sub on-sub-pad">GRUPO ${g.nome}</span>${this.tabelaPF(g.ids, g.rodadas, 2)}`).join('')}</section>
      <section class="pf-panel" aria-labelledby="on-h-ch"><header class="pf-panel__head pf-panel__head--ink"><h2 id="on-h-ch">${taca}Chaveamento</h2><span class="pf-panel__tag">Jogo único</span></header>${this.chavePF(T)}</section>`;
    else tabela = `<section class="pf-panel" aria-labelledby="on-h-ch"><header class="pf-panel__head pf-panel__head--green"><h2 id="on-h-ch">${taca}Chaveamento</h2><span class="pf-panel__tag">Jogo único</span></header>${this.chavePF(T)}</section>`;
    // técnicos e elencos da sala (no lugar da artilharia)
    const tag = p => !p.online && p.tipo !== 'bot' ? '<span class="pf-tg pf-tg--off">Desconectado</span>' : p.tipo === 'bot' ? '<span class="pf-tg pf-tg--ok">Pronto</span>' : p.confirmado ? '<span class="pf-tg pf-tg--ok">Pronto</span>' : '<span class="pf-tg pf-tg--wait">Ajustando</span>';
    const ORD = ORDEM_POS, sort = (a, b) => ORD.indexOf(Tatica.rotPos(a)) - ORD.indexOf(Tatica.rotPos(b)) || b.ovr - a.ovr;
    const elencoCard = Tm => {
      const p = E.part.find(q => q.id === Tm.partId), sorteados = new Set((E.sorteio && E.sorteio.porTime[Tm.partId]) || []);
      const linha = j => `<div class="on-li${j.slotKey ? ' tit' : ''}"><em class="tt-pos p-${j.posicao}">${Tatica.rotPos(j)}</em><span>${esc(j.nome)}${sorteados.has(j.chave) ? ' <i class="on-tag">SORTEADO</i>' : ''}${j.suspenso ? ' <i class="on-tag off">SUSPENSO</i>' : ''}${OnlineTorneio.temDesgaste(T.formato) && j.energia < 95 ? ` <small class="mute">${Math.round(j.energia)}%</small>` : ''}</span><span class="c-ovr">${j.ovr}</span></div>`;
      return `<details class="on-time"><summary>${this.kitPF(Tm.vis, '')}<span class="on-time__id"><b>${esc(Tm.nome)}</b><small>${esc(p.nome)}${p.tipo === 'bot' ? ' · BOT' : ''}${p.id === E.hostId ? ' · líder' : ''}</small></span><span class="c-ovr">${Tm.ovr.toFixed(1)}</span>${tag(p)}</summary>
        <div class="on-lista"><span class="on-sub">TITULARES</span>${Tm.elenco.filter(j => j.slotKey).sort(sort).map(linha).join('')}
        <span class="on-sub">RESERVAS</span>${Tm.elenco.filter(j => !j.slotKey).sort(sort).map(linha).join('')}</div></details>`;
    };
    const barraRodada = T.rodadas || T.grupos ? `<div class="pf-round"><div class="pf-round__lbl">${fim ? 'Torneio encerrado · ' : ''}${esc(OnlineTorneio.nomeRodada(T, Math.min(T.rodada, total - 1)))} · <b>${Math.min(T.rodada + 1, total)}</b> de ${total}</div>
              <div class="pf-round__bar" style="grid-template-columns:repeat(${total},1fr)" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${Math.min(T.rodada, total)}" aria-label="Progresso do torneio">${barra}</div></div>` : '';   // mata-mata puro: sem barra de progresso
    // placar da rodada: oculto no mata-mata puro (o chaveamento já mostra os placares); em pontos corridos fica na coluna direita, entre a classificação e os elencos
    const placar = `<div class="pf-a-res"><section class="pf-panel" aria-labelledby="on-h-res">${this.placarPF(T)}</section></div>`;
    const placarEsq = T.grupos ? placar : '', placarDir = T.rodadas ? placar : '';
    return `<main class="pf-hub pf-hub--on">
      <div class="pf-hubtop"><button class="pf-foot__btn pf-back" type="button" data-a="sair" aria-label="Sair da sala">‹ Sair da sala</button><span class="pf-hubtop__t">Central do torneio</span>
        <div class="pf-hubtop__r"><button type="button" class="pf-foot__btn som-btn" aria-pressed="true">SOM: ON</button></div></div>
      <div class="pf-hubgrid"><div class="pf-oncol pf-oncol--l">
        <div class="pf-a-head"><div class="pf-stack"><section class="pf-hubhead" aria-labelledby="on-h-club">
          <div class="pf-hubhead__bar"><span>${taca}${esc(FORMATOS[T.formato].nome)}${esc(turnos)} · ${E.part.length} times</span><b>${esc(E.codigo)}</b></div>
          <div class="pf-hubhead__body">
            <div class="pf-save__kitbox pf-save__kitbox--lg">${L ? this.kitPF(L.vis, '') : ''}</div>
            <div class="pf-hubhead__id"><h1 class="pf-hubhead__club" id="on-h-club">${esc(L ? L.nome : '—')}</h1>
              <div class="pf-hubhead__pos"><span class="pf-hubhead__rank${lugar === '—' ? ' pf-hubhead__rank--na' : ''}">${lugar}</span><span class="pf-hubhead__lbl">${esc(me ? me.nome : '')}</span></div></div>
            ${barraRodada}
            ${prox}${relogio}
            ${acao ? `<div class="pf-hubhead__acts pf-hubhead__acts--one">${acao}</div>` : ''}
            <p class="pf-hubhead__status">${status}</p>
          </div></section>${this.alertas()}</div></div>
        <div class="pf-a-team">${L ? this.equipePF(L, T) : ''}</div>
        ${placarEsq}
      </div><div class="pf-oncol pf-oncol--r">
        <div class="pf-a-table"><div class="pf-stack">${tabela}</div></div>
        ${placarDir}
        <div class="pf-a-sc"><div class="pf-stack">
          <section class="pf-panel" aria-labelledby="on-h-el"><header class="pf-panel__head pf-panel__head--ice"><h2 id="on-h-el">${apito}Técnicos e elencos</h2><span class="pf-panel__tag">${prontos}/${h.length} prontos</span></header><div class="on-times pf-times">${times.map(elencoCard).join('')}</div></section>
        </div></div>
      </div></div>
    </main>`;
  },

  /** Escolha de uniforme (15 s, todos ao mesmo tempo): o mandante escolhe livre; o visitante não pode usar camisa que choque com a dele. */
  telaUniforme() {
    const E = Sala.estado, T = E.torneio, j = this.meuJogo(), eu = Sala.eu.id, souCasa = j.h === eu, times = this.times();
    const Th = times.find(t => t.partId === j.h), Ta = times.find(t => t.partId === j.a), humano = id => Sala.parte(id).tipo === 'humano';
    const bloqueia = i => !souCasa && Elenco.choque(Elenco.kit(Th, j.kit.h), Elenco.kit(Ta, i));
    const lado = (L, id, h) => {
      const meu = id === eu, pode = meu && (h || true);
      return `<section class="kt-time" data-lado="${h ? 'h' : 'a'}">
        <h3>${strip(L.vis)}<b>${esc(L.nome)}</b><small>${meu ? 'Seu time' : esc(Sala.parte(id).nome) + (humano(id) ? '' : ' · BOT')} · ${h ? 'mandante' : 'visitante'}</small></h3>
        <div class="kt-ops">${[0, 1].map(i => { const v = L.vis.kits[i], on = (h ? j.kit.h : j.kit.a) === i, bl = meu && !h && bloqueia(i);
          return `<button type="button" class="kt-op${on ? ' on' : ''}" data-a="${meu ? 'uni' : ''}" data-i="${i}" aria-pressed="${on}" ${meu && !bl ? '' : 'disabled'} ${bl ? 'title="Choca com o uniforme do mandante"' : ''}>
          <canvas class="kt-cv" data-t="${id}" data-i="${i}" aria-hidden="true"></canvas>
          <span class="kt-n">${Elenco.NOMES_KIT[i]}${bl ? ' · bloqueado' : ''}</span><span class="kt-c">${[v.a, v.b, v.c, v.cal].filter(Boolean).map(c => `<i style="background:${c}"></i>`).join('')}</span></button>`; }).join('')}</div>
      </section>`;
    };
    const aviso = (j.aviso || {})[eu];
    const espera = souCasa ? (humano(j.a) ? 'O visitante escolhe o uniforme dele depois de ver o seu.' : 'O adversário (bot) escolhe o uniforme que não choca com o seu.')
                           : 'O mandante tem prioridade no uniforme: uma opção parecida com a dele fica bloqueada.';
    const rod = OnlineTorneio.nomeRodada(T, T.rodada);
    return `<div class="lg-wrap kt-wrap">
      <header class="kt-head"><span class="lg-eyebrow">SALA ${esc(E.codigo)} · ${esc(rod.toUpperCase())} · antes de entrar em campo</span><h2>Uniformes da <span>partida</span></h2>
        <div class="lg-round on-timer on-prep"><span>ESCOLHA</span><b id="on-timer">--</b><i class="on-tbar"><i id="on-tfill"></i></i></div>
        <p>${esc(espera)} Sem escolha, vale a sugestão automática.</p>${aviso ? `<p class="on-alerta">${esc(aviso)}</p>` : ''}</header>
      <div class="kt-grid">${lado(Th, j.h, true)}${lado(Ta, j.a, false)}</div>
      <div class="kt-foot"><button type="button" class="btn lg-play ${j.ok[eu] ? 'warn' : ''}" data-a="uni-ok">${j.ok[eu] ? 'Confirmado' : 'Confirmar uniforme'}</button></div>
    </div>`;
  },
  /** Desenha os bonecos dos uniformes (depois do HTML pronto). */
  desenharUniformes() {
    const T = Sala.estado && Sala.estado.torneio; if (!T || T.etapa !== 'uni') return;
    const times = this.times();
    for (const cv of this.el.querySelectorAll('.kt-cv')) { const L = times.find(t => t.partId === cv.dataset.t); if (L) Uniformes.boneco(cv, L, Elenco.kit(L, +cv.dataset.i)); }
  },

  /* ----- Partida ----- */
  /** Chamado a cada estado novo: quando a rodada entra em "jogo" e eu tenho um jogo pendente, abre a partida (uma vez). */
  verificarPartida() {
    const E = Sala.estado, T = E && E.torneio; if (!E || E.fase !== 'torneio' || !T || T.etapa !== 'jogo') return;
    const j = this.meuJogo(); if (!j || j.fim) return;
    const id = `${E.codigo}|${T.rodada}|${j.i}`; if (this.partidaId === id) return;
    this.partidaId = id; this.comecarPartida(j);
  },
  comecarPartida(j) {
    const E = Sala.estado, T = E.torneio, eu = Sala.eu.id, souCasa = j.h === eu, advId = souCasa ? j.a : j.h, adv = Sala.parte(advId);
    const times = OnlineTorneio.times(E, Sala.json, Sala.catalogo), us = times.find(t => t.partId === eu), op = times.find(t => t.partId === advId);   // times novos: a partida gasta energia e expulsa
    if (Painel.aberta() && Painel.ctx) Painel.fechar();
    this.ocultar(); clearInterval(this.tRelogio); this.tRelogio = null;
    iniciarPartidaOnline({ jogo: j, souCasa, us, op, esc: { us: souCasa ? j.kit.h : j.kit.a, op: souCasa ? j.kit.a : j.kit.h }, ko: OnlineTorneio.ehMata(T, T.rodada),
      rotulo: OnlineTorneio.nomeRodada(T, T.rodada).toUpperCase(), adv: adv.tipo === 'humano' ? adv : null, aoSair: () => this.mostrar() });
  },

  /** Cronômetro (vez do draft ou time inicial da Central): só o número e a barra mudam, sem redesenhar a tela inteira. */
  relogio() {
    clearInterval(this.tRelogio); this.tRelogio = null;
    const alvo = () => {
      const E = Sala.conectado() ? Sala.estado : null; if (!E) return null;
      if (E.fase === 'draft' && E.draft) return { prazo: E.draft.prazo, dur: E.draft.duracao, urg: E.draft.vez === Sala.eu.id, mmss: false };
      if (E.fase === 'torneio' && E.torneio && E.torneio.etapa === 'uni') return { prazo: E.torneio.uni.prazo, dur: E.torneio.uni.duracao, urg: true, mmss: false };
      if (E.fase === 'torneio' && E.torneio && !E.torneio.prep.fim) return { prazo: E.torneio.prep.prazo, dur: E.torneio.prep.duracao, urg: !(Sala.euP() || {}).confirmado, mmss: true };
      return null;
    };
    if (!alvo()) return;
    const tick = () => {
      const a = alvo(); if (!a) { clearInterval(this.tRelogio); this.tRelogio = null; return; }
      const resta = Math.max(0, a.prazo - Sala.agora()), s = Math.ceil(resta / 1000);
      const txt = a.mmss ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : String(s).padStart(2, '0');
      const t = $id('on-timer'), f = $id('on-tfill'), p = $id('on-tt-timer');
      if (t) { if (t.closest('.pf-dr-tm')) t.innerHTML = txt + '<small>s</small>'; else t.textContent = txt; t.parentElement.classList.toggle('urg', a.urg && s <= (a.mmss ? 15 : 5)); }
      if (f) { f.style.width = (a.dur ? Math.min(100, 100 * resta / a.dur) : 0) + '%'; if (f.closest('.pf-dr-bar')) f.className = a.urg && s <= 5 ? 'low' : a.urg && s <= 10 ? 'warn' : ''; }   // barra do draft: esmeralda > âmbar > vermelho
      if (p) { p.textContent = txt; p.classList.toggle('urg', a.urg && s <= 15); }
    };
    tick(); this.tRelogio = setInterval(tick, 200);
  },
};

/* ------------------------------ Eventos ------------------------------ */
Online.el.addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b || b.disabled) return;
  const v = b.dataset.v;
  if (b.dataset.a !== 'op') { Online.erro = ''; if (b.dataset.a !== 'copiar') Online.aviso = ''; }
  switch (b.dataset.a) {
    case 'menu': openMenu(); break;
    case 'criar': Online.criar(); break;
    case 'entrar': Online.entrar(); break;
    case 'voltar': Online.entrar(b.dataset.c); break;
    case 'sair': Online.sairDaSala(); break;
    case 'entrar-convite': Online.entrar(b.dataset.c); break;
    case 'convite-off': Online.semConvite = true; Online.render(); break;
    case 'copiar': Online.copiarConvite(); break;
    case 'vagas': Sala.acao({ tipo: 'cfg', vagas: +v }); break;
    case 'formato': Sala.acao({ tipo: 'cfg', formato: v }); break;
    case 'reservas': Sala.acao({ tipo: 'cfg', reservas: v }); break;
    case 'turnos': Sala.acao({ tipo: 'cfg', turnos: v }); break;
    case 'energia': Sala.acao({ tipo: 'cfg', energia: v }); break;
    case 'suspensoes': Sala.acao({ tipo: 'cfg', suspensoes: v }); break;
    case 'clube': { const me = Sala.euP(), i = +b.dataset.i; Sala.acao({ tipo: 'clube', clube: me && me.clube === i ? null : i }); break; }
    case 'pronto': { const me = Sala.euP(); if (me) Sala.acao({ tipo: 'pronto', v: !me.pronto }); break; }
    case 'expulsar': Sala.acao({ tipo: 'expulsar', id: b.dataset.id }); break;
    case 'iniciar': Sala.acao({ tipo: 'iniciar' }); break;
    case 'op': Online.escolherOpcao(b.dataset.k); break;
    case 'confirmar': Online.confirmarOpcao(); break;
    case 'tatica': Online.abrirTatica(); break;
    case 'pronto-torneio': Online.alternarPronto(); break;
    case 'aba': {                                                                  // troca de aba sem refazer a tela (mantém rolagem e foco)
      const g = b.dataset.g; Online.abas[g] = b.dataset.aba;
      const w = b.closest('.on-wrap') || Online.el;
      w.querySelectorAll(`.lg-tab[data-g="${g}"]`).forEach(t => { t.classList.toggle('on', t === b); t.setAttribute('aria-selected', t === b); });
      w.querySelectorAll(`.on-pane[data-g="${g}"]`).forEach(p => p.classList.toggle('on', p.dataset.aba === b.dataset.aba));
      break;
    }
    case 'dtab': {                                                                 // abas do draft no celular (Meu elenco / Últimas / Times)
      Online.abas.draft = b.dataset.aba;
      const w = b.closest('.pf-dr-body') || Online.el; w.dataset.tab = b.dataset.aba;
      b.parentElement.querySelectorAll('button').forEach(t => t.setAttribute('aria-pressed', t === b));
      break;
    }
    case 'uni': Sala.acao({ tipo: 'uniforme', i: +b.dataset.i }); Som.clique(); break;
    case 'uni-ok': Sala.acao({ tipo: 'uniOk' }); Som.clique(); break;
    case 'entrar-jogo': { const j = Online.meuJogo(); if (j && !j.fim) { Online.partidaId = null; Online.verificarPartida(); } break; }
    case 'rod-prev': Online.verRodada = Math.max(0, (Online.verRodada || 0) - 1); Online.render(); break;
    case 'rod-next': Online.verRodada = (Online.verRodada || 0) + 1; Online.render(); break;
  }
});
Online.el.addEventListener('change', e => {
  if (e.target.id === 'on-meu-nome') { const n = e.target.value.trim(); if (n) { Sala.salvarNome(n); Sala.acao({ tipo: 'nome', nome: n }); } }
  if (e.target.id === 'on-nome') Sala.salvarNome(e.target.value.trim());
});
Online.el.addEventListener('input', e => { if (e.target.id === 'on-cod') { const c = Sala.normalizarCodigo(e.target.value); e.target.value = c; Online.codigoDigitado = c; const j = $id('on-entrar'); if (j) j.classList.toggle('is-off', c.length < ONLINE_CFG.TAM_CODIGO); } });
Online.el.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'on-cod') Online.entrar();
  else if (e.target.id === 'on-nome') { if (Online.emConvite()) return Online.entrar(Online.convite()); Sala.salvarNome(e.target.value.trim()); e.target.blur(); }
  else if (e.target.id === 'on-meu-nome') e.target.blur();
});

// Estado novo da sala -> redesenha (se a tela estiver aberta)
Sala.aoMudar(motivo => {
  if (motivo === 'removido') { Online.vista = 'entrada'; Online.erro = 'Você saiu da sala (desconectado por muito tempo ou retirado pelo líder).'; }
  if (motivo === 'host' || motivo === 'retomou') Online.aviso = 'Você agora é o líder da sala.';
  const E = Sala.estado;
  // uniformes abrindo: a tela Tática & Elenco da Central fecha (salva) e a escolha aparece; jogos abrindo: começa a minha partida
  if (E && E.fase === 'torneio' && E.torneio && E.torneio.etapa === 'uni' && Painel.aberta() && Painel.ctx && !Painel.ctx.aoVivo) Painel.fechar();
  if (E && E.fase === 'torneio') Online.verificarPartida();
  if (Online.aberta()) Online.render();
});

export { Online };
