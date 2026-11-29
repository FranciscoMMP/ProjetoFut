import { ONLINE_CFG, modoRede } from './online-config.js';
import { Sala } from './online-sala.js';
import { SnakeDraft } from './snake-draft.js';
import { OnlineTorneio, FORMATOS, FORMATOS_POR_VAGAS, RESERVAS_MODOS, TURNOS, DESGASTES, SUSPENSOES } from './online-torneio.js';
import { Clubes, Dados, Elenco, Uniformes } from './campeonato.js';
import { iniciarPartidaOnline } from './online-partida.js';
import { Tatica, Painel } from './tatica.js';
import { game, openMenu } from './main.js';
import { Som } from './audio.js';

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
    if (!Dados.json && !(await Dados.carregar())) { this.vista = 'semdados'; return this.render(); }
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
    else if (this.vista === 'semdados') h = this.telaMsg(`Não consegui abrir <b>${esc(Dados.URL)}</b>. Abra o Campeonato Brasileiro uma vez para escolher o arquivo (ele fica guardado no navegador) ou rode o jogo por um servidor local.`);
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
  telaMsg(txt) { return `<div class="lg-wrap on-wrap">${this.cabecalho('MODO ONLINE · DRAFT RÁPIDO', 'Online')}<section class="lg-card"><div class="lg-pad"><p class="lg-msg">${txt}</p></div></section></div>`; },
  avisos() {
    return (this.erro ? `<p class="on-alerta err" role="alert">${esc(this.erro)}</p>` : '') + (this.aviso ? `<p class="on-alerta ok" role="status">${esc(this.aviso)}</p>` : '');
  },

  /* ----- Convite: tela enxuta para quem chegou pelo link (?sala=CODIGO) ----- */
  telaConvite() {
    const cod = this.convite();
    return `<div class="lg-wrap on-wrap on-conv-wrap">
      ${this.cabecalho('CONVITE PARA O DRAFT', 'Entrar na sala', this.selo())}
      ${this.avisos()}
      <section class="lg-card on-conv">
        <div class="on-conv-top"><i class="strip2 camisa-g" style="--a:#16a34a;--b:#eab308"></i>
          <div><span class="lg-eyebrow">VOCÊ FOI CONVIDADO PARA A SALA</span><div class="on-codigo on-conv-cod" title="Código da sala"><b>${esc(cod)}</b></div></div></div>
        <div class="lg-pad">
          <label class="on-lbl" for="on-nome">Como você quer ser chamado?</label>
          <input id="on-nome" class="on-in" type="text" maxlength="${ONLINE_CFG.NOME_MAX}" autocomplete="nickname" placeholder="Seu apelido" value="${esc(Sala.nomeSalvo())}" ${this.ocupado ? 'disabled' : ''}>
          <button type="button" class="btn lg-play on-conv-go" data-a="entrar-convite" data-c="${esc(cod)}">Entrar na sala</button>
          <p class="lg-msg">Depois de entrar, você escolhe o clube e marca PRONTO. O líder da sala começa o draft.</p>
          <button type="button" class="on-conv-outras" data-a="convite-off">Ver todas as opções do modo online</button>
        </div>
      </section>
    </div>`;
  },

  /* ----- Entrada ----- */
  telaEntrada() {
    const s = Sala.sessaoSalva(), local = modoRede() === 'local';
    return `<div class="lg-wrap on-wrap">
      ${this.cabecalho('MODO ONLINE · DRAFT RÁPIDO', 'Lobby online', this.selo())}
      ${this.avisos()}
      <div class="on-entrada">
        <section class="lg-card on-c-nome"><h3>Seu técnico</h3><div class="lg-pad">
          <label class="on-lbl" for="on-nome">Nome que os outros vão ver</label>
          <input id="on-nome" class="on-in" type="text" maxlength="${ONLINE_CFG.NOME_MAX}" autocomplete="nickname" placeholder="Ex.: Professor Chico" value="${esc(Sala.nomeSalvo())}">
        </div></section>
        <section class="lg-card"><h3>Criar sala <small>você vira o líder</small></h3><div class="lg-pad">
          <p class="lg-msg">Gera um código curto para os amigos entrarem. O líder escolhe quantos times, o formato do torneio e o modo dos reservas; vagas sem humano viram <b>bots</b> quando o draft começa.</p>
          <button type="button" class="btn lg-play" data-a="criar">Criar sala</button></div></section>
        <section class="lg-card"><h3>Entrar em sala</h3><div class="lg-pad">
          <label class="on-lbl" for="on-cod">Código da sala</label>
          <div class="on-linha"><input id="on-cod" class="on-in on-cod" type="text" maxlength="${ONLINE_CFG.TAM_CODIGO}" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCDE" value="${esc(this.codigoDigitado)}">
          <button type="button" class="btn" data-a="entrar">Entrar</button></div></div></section>
        ${s ? `<section class="lg-card on-c-volta"><h3>Sala recente</h3><div class="lg-pad"><p class="lg-msg">Você estava na sala <b class="on-cod-txt">${esc(s.codigo)}</b>.</p>
          <button type="button" class="btn alt" data-a="voltar" data-c="${esc(s.codigo)}">Voltar à sala ${esc(s.codigo)}</button></div></section>` : ''}
      </div>
      <section class="lg-card on-nota"><h3>Como funciona</h3><div class="lg-pad">
        <p class="lg-msg"><b>1.</b> Cada técnico escolhe um clube do Brasileirão (escudo e uniformes) e marca PRONTO. <b>2.</b> No snake draft, cada vez aparecem 4 jogadores sorteados: você tem ${ONLINE_CFG.TIMER_ESCOLHA_S} s para escolher um; se o tempo acabar, fica o de maior OVR. A ordem vai 1 → N na rodada ímpar e volta N → 1 na par. <b>3.</b> Com os elencos fechados, você ajusta escalação, formação e postura antes do torneio.</p>
        ${local ? `<p class="lg-msg on-local"><b>Simulação local:</b> a sala existe só neste navegador. Abra o jogo em outra aba e entre com o mesmo código para simular outro técnico. Para jogar com amigos em outros aparelhos, preencha o Supabase em <b>js/online-config.js</b>.</p>` : ''}
      </div></section>
    </div>`;
  },

  /* ----- Lobby ----- */
  telaLobby() {
    const E = Sala.estado, me = Sala.euP(), lider = Sala.souHost, cfg = E.cfg, h = Sala.humanos(), bots = Math.max(0, cfg.vagas - h.length);
    const pode = Sala.podeIniciar();
    const aba = this.abaDe('lobby', me && me.clube == null ? 'clube' : 'torneio');   // quem ainda não tem clube abre direto em "Meu clube"
    const seg = (a, itens, atual, bloq = () => false) => itens.map(([v, txt]) => `<button type="button" data-a="${a}" data-v="${v}" class="${String(v) === String(atual) ? 'on' : ''}" aria-pressed="${String(v) === String(atual)}" ${!lider || bloq(v) ? 'disabled' : ''}>${txt}</button>`).join('');
    const formatos = FORMATOS_POR_VAGAS[cfg.vagas] || ['pontos'];
    const linhaPart = p => {
      const vis = p.clube != null ? Clubes.visual(Sala.json.clubes[p.clube].nome) : null, eu = p.id === Sala.eu.id;
      return `<div class="on-part${eu ? ' eu' : ''}${p.online ? '' : ' off'}">
        ${vis ? strip(vis) : '<i class="strip2 vazio"></i>'}
        <span class="on-pn"><b>${esc(p.nome)}</b><small>${vis ? esc(Sala.json.clubes[p.clube].nome) : 'sem clube'}</small></span>
        <span class="on-tags">${p.id === E.hostId ? '<i class="on-tag lider">LÍDER</i>' : ''}${eu ? '<i class="on-tag">VOCÊ</i>' : ''}${p.online ? '' : '<i class="on-tag off">DESCONECTADO</i>'}
          <i class="on-tag ${p.pronto ? 'pronto' : 'espera'}">${p.pronto ? 'PRONTO' : 'AGUARDANDO'}</i></span>
        ${lider && !eu ? `<button type="button" class="on-x" data-a="expulsar" data-id="${esc(p.id)}" aria-label="Tirar ${esc(p.nome)} da sala">×</button>` : ''}
      </div>`;
    };
    const dono = new Map(E.part.filter(p => p.clube != null).map(p => [p.clube, p]));
    const clubes = Sala.json.clubes.map((c, i) => ({ c, i, vis: Clubes.visual(c.nome) })).sort((a, b) => a.c.nome.localeCompare(b.c.nome, 'pt-BR'));
    const cardClube = ({ c, i, vis }) => {
      const d = dono.get(i), meu = d && d.id === Sala.eu.id, tomado = d && !meu;
      const kits = vis.kits.map(k => `<span class="on-kit" title="Uniforme"><i style="background:${k.a}"></i><i style="background:${k.b}"></i><i style="background:${k.cal}"></i></span>`).join('');
      return `<button type="button" class="pk-card on-clube${meu ? ' on' : ''}${tomado ? ' tomado' : ''}" data-a="clube" data-i="${i}" ${tomado ? 'disabled' : ''} aria-pressed="${!!meu}">
        ${strip(vis)}<span class="pk-n">${esc(c.nome)}</span><span class="pk-sg">${esc(vis.sg)}</span>
        <span class="pk-ovr on-kits">${kits}</span>
        <span class="pk-st">${tomado ? `COM <b>${esc(d.nome)}</b>` : meu ? '<b>SEU CLUBE</b>' : 'LIVRE'}</span></button>`;
    };
    return `<div class="lg-wrap on-wrap">
      ${this.cabecalho(`SALA ONLINE · LOBBY · ${lider ? 'VOCÊ É O LÍDER' : 'LÍDER: ' + esc((Sala.parte(E.hostId) || {}).nome || '')}`, 'Preparação da sala',
        `<div class="on-codigo" title="Código da sala"><span>CÓDIGO</span><b>${esc(E.codigo)}</b></div>${this.selo()}`,
        `<button type="button" class="btn alt sm" data-a="copiar">Copiar convite</button><button type="button" class="btn alt sm" data-a="sair">Sair da sala</button>`)}
      ${this.avisos()}
      ${this.navAbas('lobby', aba, [['torneio', 'Torneio &amp; participantes', 'Torneio'], ['clube', 'Meu técnico &amp; clube', 'Meu clube']])}
      ${this.paneIni('lobby', 'torneio', aba, 'on-grid')}
          <section class="lg-card"><h3>Torneio <small>${lider ? 'só o líder altera' : 'definido pelo líder'}</small></h3><div class="lg-pad">
            <div class="on-opt"><span class="on-lbl">Quantidade de times</span><div class="seg on-seg">${seg('vagas', Sala.vagasPermitidas().map(v => [v, v]), cfg.vagas, v => v < h.length)}</div></div>
            <div class="on-opt"><span class="on-lbl">Formato</span><div class="seg on-seg">${seg('formato', formatos.map(f => [f, FORMATOS[f].nome]), cfg.formato)}</div>
              <p class="tt-d">${FORMATOS[cfg.formato].desc}${cfg.vagas === 4 ? ' Com 4 times não há fase de grupos.' : cfg.vagas === 20 ? ' Com 20 times o torneio é sempre em pontos corridos.' : ''}</p></div>
            ${OnlineTorneio.temTurnos(cfg.formato) ? `<div class="on-opt"><span class="on-lbl">${cfg.formato === 'grupos' ? 'Turnos na fase de grupos' : 'Turnos'}</span><div class="seg on-seg">${seg('turnos', Object.entries(TURNOS).map(([k, v]) => [k, `${v.nome} <small>${OnlineTorneio.rodadasTurnos({ ...cfg, turnos: k })} rodadas${cfg.formato === 'grupos' ? ' por grupo' : ''}</small>`]), cfg.turnos || 'returno')}</div>
              <p class="tt-d">${TURNOS[cfg.turnos || 'returno'].desc}${cfg.formato === 'grupos' ? ' Vale para os jogos dentro de cada grupo; o mata-mata seguinte não muda.' : ''}</p></div>` : ''}
            ${OnlineTorneio.temDesgaste(cfg.formato) ? `<div class="on-opt"><span class="on-lbl">Desgaste entre rodadas</span><div class="seg on-seg">${seg('energia', Object.entries(DESGASTES).map(([k, v]) => [k, v.nome]), OnlineTorneio.energiaModo(cfg))}</div>
              <p class="tt-d">${DESGASTES[OnlineTorneio.energiaModo(cfg)].desc} Os bots sempre jogam descansados.</p></div>
            <div class="on-opt"><span class="on-lbl">Suspensões por cartão</span><div class="seg on-seg">${seg('suspensoes', Object.entries(SUSPENSOES).map(([k, v]) => [k, v.nome]), OnlineTorneio.suspensaoOn(cfg) ? 'on' : 'off')}</div>
              <p class="tt-d">${SUSPENSOES[OnlineTorneio.suspensaoOn(cfg) ? 'on' : 'off'].desc} Bots não são suspensos.</p></div>` : ''}
            <div class="on-opt"><span class="on-lbl">Reservas (9 vagas por elenco)</span><div class="seg on-seg">${seg('reservas', Object.entries(RESERVAS_MODOS).map(([k, v]) => [k, `${v.nome} <small>${v.curto}</small>`]), cfg.reservas)}</div>
              <p class="tt-d">${RESERVAS_MODOS[cfg.reservas].desc}${cfg.reservas === 'sorteio' ? ` Só entram jogadores livres com OVR até ${ONLINE_CFG.RESERVA_OVR_MAX}.` : ''}</p></div>
            <div class="on-resumo"><div><b>${cfg.vagas}</b><span>VAGAS</span></div><div><b>${h.length}</b><span>TÉCNICOS</span></div><div><b>${bots}</b><span>BOTS AO INICIAR</span></div><div><b>${cfg.reservas === 'draft' ? 20 : 11}</b><span>RODADAS DO DRAFT</span></div></div>
          </div></section>
          <section class="lg-card"><h3>Participantes <small>${h.length}/${cfg.vagas}</small></h3><div class="on-parts">
            ${h.map(linhaPart).join('')}
            ${bots ? `<div class="on-part bot"><i class="strip2 vazio"></i><span class="on-pn"><b>${bots} vaga${bots > 1 ? 's' : ''} de bot</b><small>preenchida${bots > 1 ? 's' : ''} com clubes livres quando o líder iniciar</small></span><span class="on-tags"><i class="on-tag">BOT</i></span></div>` : ''}
          </div></section>
      </div>
      ${this.paneIni('lobby', 'clube', aba)}<div class="on-col">
          <section class="lg-card"><h3>Seu técnico</h3><div class="lg-pad">
            <label class="on-lbl" for="on-meu-nome">Nome</label>
            <input id="on-meu-nome" class="on-in" type="text" maxlength="${ONLINE_CFG.NOME_MAX}" value="${esc(me ? me.nome : '')}" autocomplete="nickname">
          </div></section>
          <section class="lg-card"><h3>Escolha seu clube <small>escudo e uniformes</small></h3><div class="lg-pad"><div class="pk-grid on-clubes">${clubes.map(cardClube).join('')}</div></div></section>
        </div>
      </div>
      <div class="pk-foot on-foot">
        <span class="on-status">${me && me.clube == null ? 'Escolha um clube para marcar PRONTO.' : lider ? (pode.ok ? '<b>Tudo pronto.</b> Ao iniciar, as vagas restantes viram bots.' : esc(pode.motivo)) : 'Aguardando o líder iniciar o draft.'}</span>
        <button type="button" class="btn ${me && me.pronto ? 'warn' : 'alt'}" data-a="pronto" ${me && me.clube != null ? '' : 'disabled'} aria-pressed="${!!(me && me.pronto)}">${me && me.pronto ? 'Pronto' : 'Marcar pronto'}</button>
        ${lider ? `<button type="button" class="btn lg-play" data-a="iniciar" ${pode.ok ? '' : 'disabled'}>Iniciar draft</button>` : ''}
      </div>
    </div>`;
  },

  /* ----- Abas (só apresentação): a aba aberta é lembrada por sala e por tela, e trocar de aba não refaz a tela ----- */
  abaDe(g, padrao) { const k = Sala.estado ? Sala.estado.codigo : ''; if (this.abasSala !== k) { this.abasSala = k; this.abas = {}; } return this.abas[g] || (this.abas[g] = padrao); },
  navAbas(g, atual, lista) {
    return `<nav class="lg-tabs on-tabs" role="tablist">${lista.map(([id, txt, curto]) => `<button type="button" role="tab" class="lg-tab${id === atual ? ' on' : ''}" data-a="aba" data-g="${g}" data-aba="${id}" aria-selected="${id === atual}"><span class="t-l">${txt}</span><span class="t-s">${curto || txt}</span></button>`).join('')}</nav>`;
  },
  paneIni(g, id, atual, cls = '') { return `<div class="on-pane ${cls}${id === atual ? ' on' : ''}" data-g="${g}" data-aba="${id}" role="tabpanel">`; },

  /* ----- Draft ----- */
  cardJogador(e, extra = '') {
    const p = e.p, gol = e.pos === 'GOL', vis = Clubes.visual(Sala.json.clubes[e.ci].nome);
    const at = gol ? [['REF', p.reflexo], ['POS', p.posicionamento], ['FOR', p.forca], ['FÔL', p.folego]]
                   : [['VEL', p.velocidade], ['DRI', p.drible], ['FOR', p.forca], [GRUPO[e.pos] === 'DEF' ? 'MAR' : 'CUR', GRUPO[e.pos] === 'DEF' ? p.marcacao : p.curva]];
    return `<span class="on-op-top">${posTag(e.pos)}<span class="on-op-cl">${strip(vis)}${esc(vis.sg)}</span></span>
      <b class="on-op-n">${esc(p.nome)}</b>
      <span class="on-op-ovr"><b>${e.ovr}</b><small>OVR</small></span>
      <span class="on-op-at">${at.map(([r, v]) => `<span><small>${r}</small><b>${Number.isFinite(v) ? v : '—'}</b></span>`).join('')}</span>${extra}`;
  },
  telaDraft() {
    const E = Sala.estado, D = E.draft, me = Sala.euP(), vez = Sala.parte(D.vez), minha = D.vez === Sala.eu.id;
    if (D.vez !== this.vezAnterior) { this.vezAnterior = D.vez; this.sel = null; if (minha) Som.apito('curto'); }
    if (this.sel && !D.opcoes.includes(this.sel)) this.sel = null;
    const visDe = p => p && p.clube != null ? Clubes.visual(Sala.json.clubes[p.clube].nome) : { a: '#2c343d', b: '#2c343d' };
    const ops = D.opcoes.map(k => Sala.catalogo.get(k)).filter(Boolean);
    const sigOps = D.g + ':' + D.opcoes.join(','), novas = sigOps !== this.sigOps; this.sigOps = sigOps;   // cartas novas na mesa: animação de entrada (só uma vez)
    const abaD = this.abaDe('draft', 'elenco');
    // destaque da última escolha (minha ou de outro técnico): fica logo abaixo da vez, visível no celular sem rolar até o histórico
    const ult = D.log[D.log.length - 1];
    let blocoUlt = '';
    if (ult && Sala.catalogo.get(ult.k)) {
      const pu = Sala.parte(ult.id), eu_ = Sala.catalogo.get(ult.k), minhaUlt = ult.id === Sala.eu.id, novaUlt = ult.g !== this.ultSig;
      this.ultSig = ult.g;
      blocoUlt = `<section class="on-ult ${minhaUlt ? 'eu' : 'adv'}${novaUlt ? ' nova' : ''}" aria-live="polite">${strip(visDe(pu))}
        <div class="on-ult-t"><span class="lg-eyebrow">ÚLTIMA ESCOLHA · #${ult.g + 1}${ult.a ? ' · AUTOMÁTICA' : ''}</span><b>${minhaUlt ? 'Você escolheu' : esc(pu ? pu.nome : '?') + ' escolheu'}</b></div>
        <div class="on-ult-j">${posTag(eu_.pos)}<span class="on-ult-n">${esc(eu_.p.nome)}</span><span class="c-ovr">${eu_.ovr}</span></div></section>`;
    }
    const ordemR = SnakeDraft.ordemDaRodada(D.rodada, D.ordem), feitosNaRodada = D.g % D.ordem.length;
    const meus = Sala.elencoDe(Sala.eu.id), cont = SnakeDraft.contagem(meus);
    const base = Object.entries(SnakeDraft.BASE_433).map(([pos, n]) => `<div class="${(cont[pos] || 0) >= n ? 'ok' : ''}"><span>${pos}</span><b>${cont[pos] || 0}<small>/${n}</small></b></div>`).join('');
    const ultimas = D.log.slice(-8).reverse().map(l => {
      const p = Sala.parte(l.id), e = Sala.catalogo.get(l.k);
      return `<div class="on-log${l.id === Sala.eu.id ? ' eu' : ''}"><span class="on-log-n">#${l.g + 1}</span>${strip(visDe(p))}<span class="on-log-t"><b>${esc(p ? p.nome : '?')}</b> leva ${esc(e.p.nome)}</span>${posTag(e.pos)}<span class="c-ovr">${e.ovr}</span>${l.a ? '<i class="on-tag auto">AUTO</i>' : ''}</div>`;
    }).join('') || '<p class="lg-msg lg-pad">Nenhuma escolha ainda.</p>';
    const resumoTimes = D.ordem.map(id => {
      const p = Sala.parte(id), el = Sala.elencoDe(id), m = el.length ? (el.reduce((s, e) => s + e.ovr, 0) / el.length).toFixed(1) : '—';
      return `<tr class="${id === Sala.eu.id ? 'me' : ''}${id === D.vez ? ' vez' : ''}"><td class="cl">${strip(visDe(p))}<b>${esc(p.nome)}</b>${p.tipo === 'bot' ? ' <i class="on-tag">BOT</i>' : ''}</td><td>${el.length}</td><td class="pt">${m}</td></tr>`;
    }).join('');
    return `<div class="lg-wrap on-wrap">
      ${this.cabecalho(`SALA ${esc(E.codigo)} · SNAKE DRAFT · ${E.cfg.reservas === 'draft' ? 'DRAFT COMPLETO' : 'TITULARES + SORTEIO'}`, `Rodada ${D.rodada}<small class="on-de">/${D.rodadas}</small>`,
        `<div class="lg-round on-timer${minha ? ' meu' : ''}"><span>${vez && vez.tipo === 'bot' ? 'BOT' : 'TEMPO'}</span><b id="on-timer">--</b><i class="on-tbar"><i id="on-tfill"></i></i></div>`,
        `<button type="button" class="btn alt sm" data-a="sair">Sair da sala</button>`)}
      <section class="on-vez${minha ? ' meu' : ''}${novas && minha ? ' chegou' : ''}">${strip(visDe(vez))}
        <div><span class="lg-eyebrow">ESCOLHA ${D.g + 1} DE ${D.total} · ${D.rodada % 2 ? '1 → N' : 'N → 1'}</span>
        <b>${minha ? 'Sua vez de escolher' : vez ? `Vez de ${esc(vez.nome)}` : ''}</b>
        <small>${minha ? 'Toque em um jogador e confirme (ou toque nele de novo). Sem escolha até o fim do tempo, fica o de maior OVR.' : vez && vez.tipo === 'bot' ? 'O bot prioriza as vagas vazias do 4-3-3 dele.' : vez && !vez.online ? 'Técnico desconectado: o sistema escolhe por ele.' : 'Aguarde a sua vez. As opções da mesa aparecem para todos.'}</small></div>
      </section>
      ${blocoUlt}
      <section class="lg-card on-mesa"><h3>${minha ? 'Suas opções' : 'Opções na mesa'} <small>4 sorteadas do pool livre</small></h3>
        <div class="on-ops${novas ? ' novas' : ''}">${ops.map(e => `<button type="button" class="on-op s-${GRUPO[e.pos] || 'MEI'}${this.sel === e.k ? ' on' : ''}" data-a="op" data-k="${e.k}" ${minha ? '' : 'disabled'} aria-pressed="${this.sel === e.k}">${this.cardJogador(e)}</button>`).join('')}</div>
        ${minha ? `<div class="on-conf"><button type="button" class="btn lg-play" data-a="confirmar" ${this.sel ? '' : 'disabled'}>${this.sel ? 'Confirmar ' + esc(Sala.catalogo.get(this.sel).p.nome) : 'Escolha um jogador'}</button></div>` : ''}
      </section>
      <section class="lg-card on-ordem"><h3>Ordem da rodada ${D.rodada} <small>${D.rodada % 2 ? 'ida' : 'volta'}</small></h3>
        <div class="on-fila">${ordemR.map((id, i) => { const p = Sala.parte(id); return `<span class="on-fi${id === D.vez ? ' vez' : ''}${i < feitosNaRodada ? ' foi' : ''}${id === Sala.eu.id ? ' eu' : ''}">${strip(visDe(p))}<b>${i + 1}</b>${esc(p.nome)}</span>`; }).join('')}</div></section>
      ${this.navAbas('draft', abaD, [['elenco', 'Meu elenco'], ['ultimas', 'Últimas escolhas', 'Últimas'], ['times', 'Times da sala', 'Times']])}
      ${this.paneIni('draft', 'elenco', abaD)}
        <section class="lg-card"><h3>Seu elenco <small>${meus.length}/${D.rodadas}</small></h3><div class="lg-pad">
          <div class="on-base" title="Vagas do 4-3-3 cobertas">${base}</div>
          <div class="on-lista">${meus.slice().sort((a, b) => ORDEM_POS.indexOf(a.pos) - ORDEM_POS.indexOf(b.pos) || b.ovr - a.ovr).map(e => `<div class="on-li">${posTag(e.pos)}<span>${esc(e.p.nome)}</span><span class="c-ovr">${e.ovr}</span></div>`).join('') || '<p class="lg-msg">Suas escolhas aparecem aqui.</p>'}</div>
          ${me && E.cfg.reservas === 'sorteio' ? `<p class="tt-d">Ao fim da 11ª rodada o sistema sorteia seus 9 reservas (OVR até ${ONLINE_CFG.RESERVA_OVR_MAX}).</p>` : ''}
        </div></section></div>
      ${this.paneIni('draft', 'ultimas', abaD)}<section class="lg-card"><h3>Últimas escolhas</h3><div class="on-logs">${ultimas}</div></section></div>
      ${this.paneIni('draft', 'times', abaD)}<section class="lg-card"><h3>Times da sala <small>OVR médio do que já escolheram</small></h3><div class="tbl-w"><table class="tbl"><thead><tr><th class="cl">Técnico</th><th>JOG</th><th>OVR</th></tr></thead><tbody>${resumoTimes}</tbody></table></div></section></div>
    </div>`;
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
  telaCentral() {
    const E = Sala.estado, T = E.torneio, me = Sala.euP(), L = this.meu(), aberta = !T.prep.fim, times = this.times();
    const h = Sala.humanos(), prontos = h.filter(p => p.confirmado).length, total = OnlineTorneio.totalRodadas(T);
    if (this.verRodada == null || this.verSala !== E.codigo || this.verT !== T.rodada) { this.verRodada = T.rodada; this.verSala = E.codigo; this.verT = T.rodada; }
    const turnos = OnlineTorneio.temTurnos(T.formato) ? ' · ' + TURNOS[T.turnos].nome.toUpperCase() : '';
    const relogio = aberta
      ? `<div class="lg-round on-timer on-prep${me && me.confirmado ? ' ok' : ''}"><span>${T.rodada ? 'PRÓXIMA RODADA' : 'TIME INICIAL'}</span><b id="on-timer">--:--</b><i class="on-tbar"><i id="on-tfill"></i></i></div>`
      : `<div class="lg-round"><span>RODADA</span><b>${Math.min(T.rodada + 1, total)}/${total}</b></div>`;
    const P = L ? Tatica.POSTURAS[L.postura || 'equilibrada'] : null, R = L ? Tatica.resumo(L) : null;
    const titulares = L ? Tatica.slots(L.form).map(sl => { const j = L.slots.get(sl.key), imp = Tatica.rotuloImprov(j);
      return `<div class="on-li tit${imp ? ' imp' : ''}"><em class="on-slot">${esc(sl.rot)}</em><span>${esc(j.nome)}${imp ? ` <i class="on-tag off">${esc(imp.curto)}</i>` : ''}</span><span class="c-ovr">${j.ovr}</span></div>`; }).join('') : '';
    let tabela;
    if (T.rodadas) tabela = `<section class="lg-card on-tab"><h3>Classificação <small>${T.turnos === 'unico' ? 'turno único' : 'turno e returno'}</small></h3>${this.tabelaPontos(E.part.map(p => p.id), T.rodadas)}</section>`;
    else if (T.grupos) tabela = `<section class="lg-card on-tab"><h3>Fase de grupos <small>os 2 primeiros avançam · ${T.turnos === 'unico' ? 'turno único' : 'turno e returno'}</small></h3>
        <div class="on-grupos">${T.grupos.map(g => `<div class="on-grupo"><span class="on-sub">GRUPO ${g.nome}</span>${this.tabelaPontos(g.ids, g.rodadas, 2, true)}</div>`).join('')}</div></section>
      <section class="lg-card on-tab">${this.cardChave(T)}</section>`;
    else tabela = `<section class="lg-card on-tab">${this.cardChave(T)}</section>`;
    const estadoTec = p => p.tipo === 'bot' ? '<i class="on-tag pronto">BOT · PRONTO</i>' : p.confirmado ? `<i class="on-tag pronto">${p.autoPronto ? 'PRONTO (AUTOMÁTICO)' : 'PRONTO'}</i>` : '<i class="on-tag espera">AJUSTANDO</i>';
    const elencoCard = Tm => {
      const p = E.part.find(q => q.id === Tm.partId), sort = (a, b) => ORDEM_POS.indexOf(Tatica.rotPos(a)) - ORDEM_POS.indexOf(Tatica.rotPos(b)) || b.ovr - a.ovr;
      const sorteados = new Set((E.sorteio && E.sorteio.porTime[Tm.partId]) || []);
      const linha = j => `<div class="on-li${j.slotKey ? ' tit' : ''}"><em class="tt-pos p-${j.posicao}">${Tatica.rotPos(j)}</em><span>${esc(j.nome)}${sorteados.has(j.chave) ? ' <i class="on-tag">SORTEADO</i>' : ''}${j.suspenso ? ' <i class="on-tag off">SUSPENSO</i>' : ''}${OnlineTorneio.temDesgaste(T.formato) && j.energia < 95 ? ` <small class="mute">${Math.round(j.energia)}%</small>` : ''}</span><span class="c-ovr">${j.ovr}</span></div>`;
      return `<details class="on-time"><summary>${strip(Tm.vis)}<b>${esc(Tm.nome)}</b><small>${esc(p.nome)}${p.tipo === 'bot' ? ' · BOT' : ''} · ${Tm.form}</small><span class="c-ovr">${Tm.ovr.toFixed(1)}</span></summary>
        <div class="on-lista"><span class="on-sub">TITULARES</span>${Tm.elenco.filter(j => j.slotKey).sort(sort).map(linha).join('')}
        <span class="on-sub">RESERVAS</span>${Tm.elenco.filter(j => !j.slotKey).sort(sort).map(linha).join('')}</div></details>`;
    };
    const abaC = this.abaDe('central', 'time');
    const mj = this.meuJogo(), feitos = (T.jogos || []).filter(x => x.fim).length, tot = (T.jogos || []).length;
    const fimPrep = T.etapa === 'fim' ? `<p class="on-alerta ok"><b>Torneio encerrado.</b> Campeão: ${T.campeao ? `<b>${esc(this.nomeClube(T.campeao))}</b> (${esc(Sala.parte(T.campeao).nome)})` : 'definido pela classificação'}.</p>`
      : T.etapa === 'uni' ? `<p class="on-alerta ok">Escolha dos uniformes em andamento${mj ? '' : ': você não joga esta rodada, acompanhe pela tabela'}.</p>`
      : T.etapa === 'jogo' ? `<p class="on-alerta ok"><b>${esc(OnlineTorneio.nomeRodada(T, T.rodada))} em andamento:</b> ${feitos} de ${tot} jogos encerrados. ${mj ? (mj.fim ? 'Seu jogo acabou: acompanhe os outros placares aqui.' : 'Seu jogo está rolando.') : 'Você não joga esta rodada.'}${mj && !mj.fim ? ` <button type="button" class="btn sm" data-a="entrar-jogo">Entrar na partida</button>` : ''}</p>` : '';
    return `<div class="lg-wrap on-wrap">
      ${this.cabecalho(`SALA ${esc(E.codigo)} · ${esc(FORMATOS[T.formato].nome.toUpperCase())}${turnos} · ${E.part.length} TIMES`, 'Central do Torneio', relogio,
        `<button type="button" class="btn alt sm" data-a="sair">Sair da sala</button>`)}
      ${fimPrep}${this.avisos()}
      ${this.navAbas('central', abaC, [['time', 'Meu time &amp; rodada', 'Meu time'], ['tabela', T.rodadas ? 'Classificação' : T.grupos ? 'Grupos &amp; chave' : 'Chaveamento', T.rodadas ? 'Tabela' : 'Chave'], ['salas', 'Técnicos &amp; elencos', 'Elencos']])}
      ${this.paneIni('central', 'time', abaC, 'on-grid on-central')}
        ${L ? `<section class="lg-card on-meu"><h3>Seu time titular <span class="badge casa">${L.form}</span></h3><div class="lg-pad">
          <div class="on-meu-id">${strip(L.vis)}<div><b>${esc(L.nome)}</b><small>${esc(me.nome)} · ${esc(P.nome)} · OVR ${L.ovr.toFixed(1)}${R.improv ? ` · ${R.improv} improvisado${R.improv > 1 ? 's' : ''}` : ''}</small></div></div>
          <div class="on-lista on-xi">${titulares}</div>
          ${OnlineTorneio.temDesgaste(T.formato) && (R.energia < 100 || L.trocasSusp.length) ? `<p class="tt-d on-desg">Energia média do time: <b>${R.energia}%</b>${L.trocasSusp.length ? ` · <span class="tt-susp">Suspenso${L.trocasSusp.length > 1 ? 's' : ''} nesta rodada: ${esc(L.trocasSusp.join(', '))}</span> (já fora da escalação)` : ''}</p>` : ''}
          <p class="tt-d">${aberta ? 'Escalação automática: os melhores do seu elenco no 4-3-3. Mude jogadores, formação e postura em Tática &amp; Elenco e marque PRONTO.' : 'Você ainda pode ajustar o time antes da próxima rodada.'}</p>
          <div class="on-bts"><button type="button" class="btn" data-a="tatica">Tática &amp; Elenco</button></div>
        </div></section>` : ''}
        <section class="lg-card on-rodada">${this.cardRodada(T)}</section>
      </div>
      ${this.paneIni('central', 'tabela', abaC)}${tabela}</div>
      ${this.paneIni('central', 'salas', abaC)}<section class="lg-card on-tecs"><h3>Técnicos <small>${prontos}/${h.length} prontos</small></h3><div class="on-parts">
        ${E.part.map(p => `<div class="on-part${p.id === Sala.eu.id ? ' eu' : ''}${p.online ? '' : ' off'}">${strip(this.visDe(p.id))}<span class="on-pn"><b>${esc(p.nome)}</b><small>${esc(this.nomeClube(p.id))}</small></span>
          <span class="on-tags">${p.id === E.hostId ? '<i class="on-tag lider">LÍDER</i>' : ''}${p.online ? '' : '<i class="on-tag off">DESCONECTADO</i>'}${estadoTec(p)}</span></div>`).join('')}
      </div></section>
      <section class="lg-card on-elencos"><h3>Elencos da sala <small>toque para abrir</small></h3><div class="on-times">${times.map(elencoCard).join('')}</div></section></div>
      <div class="pk-foot on-foot">
        <span class="on-status">${aberta ? (me && me.confirmado ? `<b>Pronto.</b> Aguardando ${h.length - prontos} técnico${h.length - prontos === 1 ? '' : 's'}. Quem não marcar até o fim do tempo entra pronto automaticamente.` : (T.rodada ? 'Ajuste o time para a próxima rodada e marque PRONTO.' : 'Ajuste o time inicial e marque PRONTO.') + ' No fim do tempo, quem não marcou entra pronto automaticamente.') : `<b>Rodada ${Math.min(T.rodada + 1, total)}.</b> ${T.etapa === 'fim' ? 'Fim do torneio.' : 'Os jogos acontecem pela tela de partida; você volta para cá no fim.'}`}</span>
        ${aberta ? `<button type="button" class="btn lg-play ${me && me.confirmado ? 'warn' : ''}" data-a="pronto-torneio" aria-pressed="${!!(me && me.confirmado)}">${me && me.confirmado ? 'Pronto' : 'Marcar pronto'}</button>` : ''}
      </div>
    </div>`;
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
      if (t) { t.textContent = txt; t.parentElement.classList.toggle('urg', a.urg && s <= (a.mmss ? 15 : 5)); }
      if (f) f.style.width = (a.dur ? Math.min(100, 100 * resta / a.dur) : 0) + '%';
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
Online.el.addEventListener('input', e => { if (e.target.id === 'on-cod') { const c = Sala.normalizarCodigo(e.target.value); e.target.value = c; Online.codigoDigitado = c; } });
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
