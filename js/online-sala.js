import { ONLINE_CFG, modoRede } from './online-config.js';
import { criarCanal } from './online-rede.js';
import { SnakeDraft, embaralhar } from './snake-draft.js';
import { OnlineTorneio, FORMATOS_POR_VAGAS, VAGAS } from './online-torneio.js';
import { Sim, Elenco, Clubes } from './campeonato.js';

/* =============================================================================
   SALA ONLINE: protocolo e autoridade do Líder (sem DOM)
   -----------------------------------------------------------------------------
   Modelo "Líder autoritativo": o Líder (quem criou a sala) guarda o estado oficial, roda os bots e os cronômetros do
   draft e publica o estado inteiro a cada mudança. Os outros só mandam INTENÇÕES ("quero o clube 3", "escolho o
   jogador 4.12") e redesenham a tela com o estado que chega. Todo cliente guarda o último estado: se o Líder cair, o
   próximo humano da sala (ordem de entrada) assume e continua do ponto onde parou.

   Mensagens (online-rede.js):
     cliente -> Líder : ola { id, nome, sonda? } | acao { id, a: { tipo, ... } }
     Líder -> todos   : estado { ...estado completo, seq, agora } | rejeitado { para, motivo } | ocupada { codigo }
     qualquer um      : tchau { id }

   Estado da sala (o que a próxima etapa lê):
     { v, codigo, hostId, seq, agora, fase: 'lobby'|'draft'|'torneio',
       cfg: { vagas: 4|8|16|20, formato: 'mata'|'pontos'|'grupos', reservas: 'draft'|'sorteio', turnos: 'unico'|'returno', energia: 'off'|'normal'|'pesado', suspensoes: 'on'|'off' },
       part: [{ id, nome, tipo: 'humano'|'bot', clube, pronto, online, entrou, confirmado }],
       draft: { ordem: [ids], rodadas, total, g, vez, rodada, opcoes: [chaves], prazo, duracao, log: [{ g, r, id, k, a }] },
       elencos: { id: [chaves "clube.indice"] },   sorteio: { porTime, avisos, teto } | null,
       taticas: { id: { form, postura, tit: { vaga: chave } } },
       torneio: { formato, turnos, rodada, etapa: 'prep'|'uni'|'jogo'|'fim', rodadas? | grupos? + chave?, prep: { prazo, duracao, fim },
                  uni: { prazo, duracao }, campeao,
                  jog: { idHumano: { chaveJogador: [energia, amarelos, jogos de suspensão] } } (só o que foge de 100/0/0),
                  jogos: [{ i, h, a, kit: { h, a }, fim, hg, ag, pen, g, vivo: { hg, ag, min } }] (a rodada em andamento) } }
     part[].confirmado = PRONTO na Central do Torneio (bots já nascem prontos).
   ============================================================================= */

const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';           // sem 0/O, 1/I/L
const K_ID = 'nst_online_id', K_NOME = 'nst_online_nome', K_SESSAO = 'nst_online_sessao_v1', K_ESTADO = 'nst_online_estado_v1';
const KEEPALIVE_MS = 10000;

const ss = { get(k) { try { return sessionStorage.getItem(k); } catch (_) { return null; } }, set(k, v) { try { sessionStorage.setItem(k, v); } catch (_) {} } };
const ls = {
  get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (_) { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} },
  del(k) { try { localStorage.removeItem(k); } catch (_) {} },
};
const limparNome = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, ONLINE_CFG.NOME_MAX);
const novoId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)).replace(/-/g, '').slice(0, 16);

const Sala = {
  modo: null, canal: null, codigo: null, eu: null, estado: null, souHost: false,
  json: null, catalogo: null, offset: 0, online: new Set(), ouvintes: new Set(),
  tTurno: null, tPrep: null, tHost: null, tVivo: null, tSaida: new Map(), espera: null, _pub: false,

  /* ------------------------------ Identidade ------------------------------ */
  /** id da ABA (sessionStorage): sobrevive ao recarregar e permite abrir várias abas como técnicos diferentes no modo local. */
  meuId() { let id = ss.get(K_ID); if (!id) { id = novoId(); ss.set(K_ID, id); } return id; },
  nomeSalvo() { try { return localStorage.getItem(K_NOME) || ''; } catch (_) { return ''; } },
  salvarNome(n) { try { localStorage.setItem(K_NOME, n); } catch (_) {} },
  /** Sala para "Voltar à sala" depois de recarregar (só se for desta aba ou de uma aba nova, e com menos de 6 h). */
  sessaoSalva() {
    const s = ls.get(K_SESSAO), id = ss.get(K_ID);
    if (!s || !s.codigo || Date.now() - s.ts > 6 * 3600e3) return null;
    if (id && s.id !== id) return null;
    return s;
  },

  /* ------------------------------ Consultas ------------------------------ */
  preparar(json) { if (this.json === json) return; this.json = json; this.catalogo = SnakeDraft.catalogo(json); },
  aoMudar(fn) { this.ouvintes.add(fn); return () => this.ouvintes.delete(fn); },
  avisar(motivo) { for (const f of this.ouvintes) { try { f(motivo); } catch (e) { console.error(e); } } },
  conectado() { return !!(this.canal && this.estado); },
  agora() { return Date.now() + this.offset; },                  // relógio do Líder (prazos do draft)
  parte(id) { return this.estado ? this.estado.part.find(p => p.id === id) || null : null; },
  euP() { return this.eu ? this.parte(this.eu.id) : null; },
  humanos() { return this.estado ? this.estado.part.filter(p => p.tipo === 'humano') : []; },
  vagasPermitidas() { return VAGAS.filter(v => !this.json || v <= this.json.clubes.length); },
  /** Chaves já em algum elenco da sala. */
  usados() { const s = new Set(); for (const l of Object.values(this.estado.elencos || {})) for (const k of l) s.add(k); return s; },
  livres() { const u = this.usados(); return [...this.catalogo.values()].filter(e => !u.has(e.k)); },
  elencoDe(id) { return ((this.estado.elencos || {})[id] || []).map(k => this.catalogo.get(k)); },
  podeIniciar() {
    const E = this.estado, h = this.humanos();
    if (!E || E.fase !== 'lobby') return { ok: false, motivo: '' };
    if (h.length < ONLINE_CFG.MIN_HUMANOS) return { ok: false, motivo: `É preciso pelo menos ${ONLINE_CFG.MIN_HUMANOS} técnico na sala.` };
    if (h.length > E.cfg.vagas) return { ok: false, motivo: `Há ${h.length} técnicos para ${E.cfg.vagas} vagas: aumente a quantidade de times.` };
    const sem = h.filter(p => p.clube == null).length; if (sem) return { ok: false, motivo: `${sem} técnico${sem > 1 ? 's' : ''} ainda sem clube.` };
    const nao = h.filter(p => !p.pronto).length; if (nao) return { ok: false, motivo: `Falta${nao > 1 ? 'm' : ''} ${nao} técnico${nao > 1 ? 's' : ''} marcar PRONTO.` };
    return { ok: true, motivo: '' };
  },

  /* ------------------------------ Conexão ------------------------------ */
  async abrirCanal(codigo) {
    this.modo = modoRede(); this.codigo = codigo;
    this.canal = criarCanal(this.modo, codigo, this.eu);
    this.canal.aoReceber((t, d) => this.receber(t, d));
    this.canal.aoPresenca(ids => this.presenca(ids));
    try { await this.canal.conectar(); } catch (e) { this.canal = null; throw e; }
  },
  fecharCanal() {
    if (this.canal) this.canal.sair();
    this.canal = null; this.estado = null; this.souHost = false; this.online = new Set();
    clearTimeout(this.tTurno); clearTimeout(this.tPrep); clearTimeout(this.tHost); clearInterval(this.tVivo); this.tHost = null;
    for (const t of this.tSaida.values()) clearTimeout(t); this.tSaida.clear();
  },
  gerarCodigo() { let c = ''; for (let i = 0; i < ONLINE_CFG.TAM_CODIGO; i++) c += ALFABETO[Math.floor(Math.random() * ALFABETO.length)]; return c; },
  normalizarCodigo(c) { return String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, ONLINE_CFG.TAM_CODIGO); },

  /** Cria uma sala nova com código curto livre; quem cria é o Líder. */
  async criar(nome) {
    this.fecharCanal();
    this.eu = { id: this.meuId(), nome: limparNome(nome) || 'Técnico' }; this.salvarNome(this.eu.nome);
    for (let t = 0; t < 4; t++) {
      await this.abrirCanal(this.gerarCodigo());
      if (await this.sondar(1100)) { this.fecharCanal(); continue; }    // alguém respondeu: código em uso
      this.souHost = true; this.offset = 0;
      this.estado = {
        v: 1, codigo: this.codigo, hostId: this.eu.id, seq: 0, agora: Date.now(), fase: 'lobby', criado: Date.now(),
        cfg: { vagas: 8, formato: 'mata', reservas: 'sorteio', turnos: 'returno', energia: 'normal', suspensoes: 'on' },
        part: [{ id: this.eu.id, nome: this.eu.nome, tipo: 'humano', clube: null, pronto: false, online: true, entrou: Date.now(), confirmado: false }],
        draft: null, elencos: {}, sorteio: null, taticas: {},
      };
      if (!this.vagasPermitidas().includes(8)) this.estado.cfg.vagas = this.vagasPermitidas()[0];
      this.iniciarVigias(); this.salvarSessao(); this.publicar();
      return this.codigo;
    }
    throw new Error('Não consegui gerar um código de sala livre. Tente de novo.');
  },
  /** Pergunta se já existe Líder neste código (true = ocupado). */
  sondar(ms) {
    return new Promise(ok => {
      this.espera = { sonda: true, ok: () => { clearTimeout(t); this.espera = null; ok(true); } };
      const t = setTimeout(() => { this.espera = null; ok(false); }, ms);
      this.canal.enviar('ola', { id: this.eu.id, nome: this.eu.nome, sonda: true });
    });
  },

  /** Entra numa sala pelo código. Sem resposta do Líder, retoma a sala salva se esta aba era o Líder dela. */
  async entrar(codigoDigitado, nome) {
    const codigo = this.normalizarCodigo(codigoDigitado);
    if (codigo.length !== ONLINE_CFG.TAM_CODIGO) throw new Error(`O código da sala tem ${ONLINE_CFG.TAM_CODIGO} letras/números.`);
    this.fecharCanal();
    this.eu = { id: this.meuId(), nome: limparNome(nome) || 'Técnico' }; this.salvarNome(this.eu.nome);
    await this.abrirCanal(codigo);
    try {
      await new Promise((ok, falha) => {
        const pedir = () => this.canal && this.canal.enviar('ola', { id: this.eu.id, nome: this.eu.nome });
        const iv = setInterval(pedir, ONLINE_CFG.REENVIO_OLA_MS);
        const t = setTimeout(() => { fim(); falha(new Error(`Sala ${codigo} não encontrada (ninguém respondeu). Confira o código ou peça um convite novo ao líder.`)); }, ONLINE_CFG.ESPERA_ENTRAR_MS);
        const fim = () => { clearInterval(iv); clearTimeout(t); this.espera = null; };
        this.espera = { ok: () => { fim(); ok(); }, falha: m => { fim(); falha(new Error(m)); } };
        pedir();
      });
    } catch (e) {
      const salvo = ls.get(K_ESTADO);
      if (salvo && salvo.codigo === codigo && salvo.estado && salvo.estado.hostId === this.eu.id && /não encontrada/.test(e.message)) {
        this.estado = salvo.estado; this.offset = 0; this.assumirHost(true);   // o Líder recarregou a página: reabre a sala
        return codigo;
      }
      this.fecharCanal(); throw e;
    }
    this.iniciarVigias(); this.salvarSessao();
    return codigo;
  },
  /** Sai da sala. O Líder passa a liderança para o próximo humano conectado antes de sair. */
  sair() {
    if (this.canal && this.estado) {
      if (this.souHost) {
        const prox = this.sucessor(this.eu.id);
        const me = this.euP();
        if (this.estado.fase === 'lobby') this.remover(this.eu.id); else if (me) me.online = false;
        if (prox) { this.estado.hostId = prox.id; this._enviarEstado(); }
      } else this.canal.enviar('acao', { id: this.eu.id, a: { tipo: 'sair' } });
    }
    ls.del(K_SESSAO);
    this.fecharCanal(); this.avisar('saiu');
  },
  salvarSessao() { ls.set(K_SESSAO, { codigo: this.codigo, id: this.eu.id, ts: Date.now() }); },
  salvarEstado() { if (this.estado) { ls.set(K_ESTADO, { codigo: this.codigo, estado: this.estado }); ls.set(K_SESSAO, { codigo: this.codigo, id: this.eu.id, ts: Date.now() }); } },
  iniciarVigias() { clearInterval(this.tVivo); this.tVivo = setInterval(() => { if (this.souHost) this.publicar(); }, KEEPALIVE_MS); },

  /* ------------------------------ Recebimento ------------------------------ */
  receber(tipo, d) {
    if (!d) return;
    if (tipo === 'ola') {
      if (!this.souHost || !this.estado) return;
      if (d.sonda) { if (d.id !== this.eu.id) this.canal.enviar('ocupada', { codigo: this.codigo }); return; }
      return this.entrada(d.id, d.nome);
    }
    if (tipo === 'ocupada') { if (this.espera && this.espera.sonda) this.espera.ok(); return; }
    if (tipo === 'rejeitado') { if (d.para === (this.eu && this.eu.id) && this.espera && this.espera.falha) this.espera.falha(d.motivo); return; }
    if (tipo === 'acao') { if (this.souHost && this.estado && d.a) { this.aplicar(d.id, d.a); } return; }
    if (tipo === 'tchau') { if (this.online.has(d.id)) { const s = new Set(this.online); s.delete(d.id); this.presenca(s); } return; }
    if (tipo === 'estado') return this.receberEstado(d);
  },
  receberEstado(E) {
    if (!E || E.codigo !== this.codigo || !this.eu) return;
    if (this.espera && this.espera.sonda) { this.espera.ok(); return; }
    if (this.souHost) {
      if (E.hostId === this.eu.id) return;
      // Dois Líderes ao mesmo tempo (migração simultânea): fica o de maior seq; no empate, o de menor id.
      if (E.seq > this.estado.seq || (E.seq === this.estado.seq && E.hostId < this.eu.id)) { this.souHost = false; clearTimeout(this.tTurno); clearTimeout(this.tPrep); }
      else { this.publicar(); return; }
    } else if (this.estado && E.hostId === this.estado.hostId && E.seq <= this.estado.seq) return;   // repetido ou fora de ordem
    this.estado = E; this.offset = E.agora - Date.now();
    if (E.hostId === this.eu.id && !this.souHost) { this.assumirHost(); return; }  // o Líder anterior passou a liderança para mim
    const eu = this.euP();
    if (!eu) {
      if (this.espera && !this.espera.sonda) return;                              // ainda entrando: o Líder vai me incluir
      this.fecharCanal(); ls.del(K_SESSAO); this.avisar('removido'); return;
    }
    if (this.espera && this.espera.ok) this.espera.ok();
    this.salvarEstado(); this.vigiarHost(); this.avisar('estado');
  },

  /* ------------------------------ Presença ------------------------------ */
  presenca(ids) {
    this.online = ids;
    if (!this.estado) return;
    if (!this.souHost) return this.vigiarHost();
    const E = this.estado; let mudou = false;
    for (const p of this.humanos()) {
      const on = p.id === this.eu.id || ids.has(p.id);
      if (p.online !== on) { p.online = on; mudou = true; }
      if (on) { clearTimeout(this.tSaida.get(p.id)); this.tSaida.delete(p.id); }
      else if (E.fase === 'lobby' && !this.tSaida.has(p.id)) this.agendarSaida(p.id);
    }
    // a vez é de quem acabou de cair: o sistema escolhe por ele em poucos segundos
    if (E.fase === 'draft' && E.draft.vez) {
      const v = this.parte(E.draft.vez);
      if (v && v.tipo === 'humano' && !v.online) {
        const resta = E.draft.prazo - Date.now();
        if (resta > ONLINE_CFG.OFFLINE_ESCOLHA_MS) { E.draft.prazo = Date.now() + ONLINE_CFG.OFFLINE_ESCOLHA_MS; this.agendarTurno(ONLINE_CFG.OFFLINE_ESCOLHA_MS); mudou = true; }
      }
    }
    if (mudou) this.publicar();
  },
  agendarSaida(id) {
    this.tSaida.set(id, setTimeout(() => {
      this.tSaida.delete(id);
      const p = this.parte(id);
      if (this.souHost && p && !p.online && this.estado.fase === 'lobby') { this.remover(id); this.publicar(); }
    }, ONLINE_CFG.SAIR_LOBBY_MS));
  },
  /** Próximo Líder: humano conectado que entrou primeiro (mesma conta em todos os clientes). */
  sucessor(semId) {
    return this.humanos().filter(p => p.id !== semId && (p.id === (this.eu && this.eu.id) || this.online.has(p.id)))
      .sort((a, b) => a.entrou - b.entrou || (a.id < b.id ? -1 : 1))[0] || null;
  },
  vigiarHost() {
    if (!this.estado || this.souHost) return;
    if (this.online.has(this.estado.hostId)) { clearTimeout(this.tHost); this.tHost = null; return; }
    if (this.tHost) return;
    this.tHost = setTimeout(() => {
      this.tHost = null;
      if (!this.estado || this.souHost || this.online.has(this.estado.hostId)) return;
      const s = this.sucessor(this.estado.hostId);
      if (s && s.id === this.eu.id) this.assumirHost(); else this.vigiarHost();   // outro assume; continuo vigiando
    }, ONLINE_CFG.HOST_AUSENTE_MS);
  },
  /** Vira o Líder (migração ou retomada): converte os prazos para o meu relógio e religa os cronômetros. */
  assumirHost(retomada = false) {
    const E = this.estado; if (!E) return;
    const restante = E.fase === 'draft' && E.draft ? E.draft.prazo - this.agora() : 0;
    const prep = E.fase === 'torneio' && E.torneio && E.torneio.prep, restaPrep = prep && !prep.fim ? prep.prazo - this.agora() : 0;
    const restaUni = E.fase === 'torneio' && E.torneio && E.torneio.etapa === 'uni' ? E.torneio.uni.prazo - this.agora() : 0;
    const antigo = this.parte(E.hostId);
    if (antigo && antigo.id !== this.eu.id) antigo.online = false;
    const eu = this.euP(); if (eu) eu.online = true;
    this.souHost = true; this.offset = 0; E.hostId = this.eu.id;
    clearTimeout(this.tHost); this.tHost = null;
    for (const p of this.humanos()) if (p.id !== this.eu.id) p.online = this.online.has(p.id);
    if (E.fase === 'lobby') for (const p of this.humanos()) if (!p.online && !this.tSaida.has(p.id)) this.agendarSaida(p.id);
    if (E.fase === 'draft' && E.draft && E.draft.vez) {
      const v = this.parte(E.draft.vez), lim = !v || v.tipo === 'bot' ? ONLINE_CFG.BOT_ESCOLHA_MS : v.online ? ONLINE_CFG.TIMER_ESCOLHA_S * 1000 : ONLINE_CFG.OFFLINE_ESCOLHA_MS;
      const ms = Math.max(Math.min(1500, lim), Math.min(restante, lim));               // a vez de quem caiu não espera o tempo cheio
      E.draft.prazo = Date.now() + ms; this.agendarTurno(ms);
    }
    if (prep && !prep.fim) { const ms = Math.max(1000, restaPrep); prep.prazo = Date.now() + ms; this.agendarPrep(ms); }
    const T = E.fase === 'torneio' && E.torneio;
    if (T && T.etapa === 'uni') { const ms = Math.max(1000, restaUni); T.uni.prazo = Date.now() + ms; clearTimeout(this.tUni); this.tUni = setTimeout(() => this.fecharUniformes(), ms); }
    if (T && T.etapa === 'jogo') this.iniciarVigiaJogos();
    this.iniciarVigias(); this.salvarSessao(); this.publicar(); this.avisar(retomada ? 'retomou' : 'host');
  },

  /* ------------------------------ Envio ------------------------------ */
  /** Ação do jogador local: o Líder aplica direto; os outros mandam a intenção ao Líder. */
  acao(a) {
    if (!this.estado || !this.eu) return;
    if (this.souHost) this.aplicar(this.eu.id, a);
    else this.canal.enviar('acao', { id: this.eu.id, a });
  },
  /** Publica o estado (várias mudanças no mesmo instante saem numa mensagem só). */
  publicar() {
    if (!this.souHost || this._pub) return;
    this._pub = true;
    setTimeout(() => { this._pub = false; this._enviarEstado(); }, 0);
  },
  _enviarEstado() {
    const E = this.estado; if (!E || !this.canal || !this.souHost) return;
    E.seq++; E.agora = Date.now();
    this.canal.enviar('estado', E); this.salvarEstado(); this.avisar('estado');
  },
  rejeitar(id, motivo) { this.canal.enviar('rejeitado', { para: id, motivo }); },

  /* =========================== REGRAS (só o Líder) =========================== */
  entrada(id, nome) {
    const E = this.estado; let p = this.parte(id);
    if (p) {
      if (p.tipo !== 'humano') return;
      p.online = true; clearTimeout(this.tSaida.get(id)); this.tSaida.delete(id);
      if (E.fase === 'lobby' && limparNome(nome)) p.nome = limparNome(nome);
    } else {
      if (E.fase !== 'lobby') return this.rejeitar(id, 'O draft desta sala já começou: só quem estava no lobby pode voltar.');
      if (this.humanos().length >= E.cfg.vagas) return this.rejeitar(id, `Sala cheia: as ${E.cfg.vagas} vagas já têm técnico.`);
      E.part.push({ id, nome: limparNome(nome) || 'Técnico', tipo: 'humano', clube: null, pronto: false, online: true, entrou: Date.now(), confirmado: false });
    }
    this.publicar();
  },
  remover(id) {
    const E = this.estado, i = E.part.findIndex(p => p.id === id);
    if (i >= 0 && E.part[i].tipo === 'humano') E.part.splice(i, 1);
  },
  aplicar(de, a) {
    const E = this.estado, p = this.parte(de); if (!p || !a) return;
    const lobby = E.fase === 'lobby', lider = de === E.hostId;
    switch (a.tipo) {
      case 'nome': if (lobby && limparNome(a.nome)) p.nome = limparNome(a.nome); break;
      case 'clube': {
        if (!lobby) return;
        const c = a.clube == null ? null : a.clube | 0;
        if (c !== null && (c < 0 || c >= this.json.clubes.length || E.part.some(q => q !== p && q.clube === c))) return this.publicar();   // já é de outro: reenvia o estado
        p.clube = c; p.pronto = false; break;
      }
      case 'pronto': if (lobby) p.pronto = !!a.v && p.clube != null; break;
      case 'cfg': {
        if (!lobby || !lider) return;
        const c = E.cfg;
        if (a.vagas != null && this.vagasPermitidas().includes(+a.vagas) && +a.vagas >= this.humanos().length) c.vagas = +a.vagas;
        if (a.reservas && (a.reservas === 'draft' || a.reservas === 'sorteio')) c.reservas = a.reservas;
        if (a.formato) c.formato = a.formato;
        if (a.turnos === 'unico' || a.turnos === 'returno') c.turnos = a.turnos;
        if (a.energia && ['off', 'normal', 'pesado'].includes(a.energia)) c.energia = a.energia;
        if (a.suspensoes === 'on' || a.suspensoes === 'off') c.suspensoes = a.suspensoes;
        if (!c.energia) c.energia = 'normal'; if (!c.suspensoes) c.suspensoes = 'on';
        if (!c.turnos) c.turnos = 'returno';                           // sala criada antes do seletor de turnos
        const ok = FORMATOS_POR_VAGAS[c.vagas] || ['pontos'];
        if (!ok.includes(c.formato)) c.formato = ok[0];                // trava: formato que não vale para esse número de times
        break;
      }
      case 'expulsar': if (lobby && lider && a.id !== de) this.remover(a.id); break;
      case 'iniciar': if (lobby && lider && this.podeIniciar().ok) return this.iniciarDraft(); break;
      case 'escolha': if (E.fase === 'draft') this.registrarEscolha(de, a.k, false); return;
      case 'tatica': {
        if (E.fase !== 'torneio' || p.tipo !== 'humano') return;
        if (!OnlineTorneio.validarTatica(a.tat, E.elencos[de] || [])) return;
        E.taticas[de] = a.tat; break;
      }
      case 'prontoTorneio': {
        if (E.fase !== 'torneio' || p.tipo !== 'humano' || E.torneio.prep.fim) return;
        if (a.tat && OnlineTorneio.validarTatica(a.tat, E.elencos[de] || [])) E.taticas[de] = a.tat;
        p.confirmado = !!a.v;
        if (this.humanos().every(h => h.confirmado)) return this.fecharPrep();   // todos prontos: não espera o cronômetro
        break;
      }
      case 'uniforme': return this.escolherUniforme(de, a.i | 0);
      case 'uniOk': return this.uniformeOk(de);
      case 'estadoJogo': return this.estadoDoJogo(de, a.rel);
      case 'placar': return this.placarAoVivo(de, a);
      case 'resultado': return this.resultadoDaPartida(de, a);
      case 'sair': if (lobby) this.remover(de); else p.online = false; break;
      default: return;
    }
    this.publicar();
  },

  /* ------------------------------ Snake Draft ------------------------------ */
  /** Completa as vagas com bots (clubes livres), sorteia a ordem snake e abre a 1ª escolha. */
  iniciarDraft() {
    const E = this.estado, h = this.humanos();
    const livres = embaralhar(this.json.clubes.map((_, i) => i).filter(i => !E.part.some(p => p.clube === i)));
    const nBots = Math.max(0, E.cfg.vagas - h.length);
    for (let i = 0; i < nBots; i++) {
      const ci = livres[i];
      E.part.push({ id: 'bot-' + (i + 1), nome: 'Bot ' + this.json.clubes[ci].nome, tipo: 'bot', clube: ci, pronto: true, online: true, entrou: Date.now() + i, confirmado: true });
    }
    const ordem = embaralhar(E.part.map(p => p.id)), rodadas = E.cfg.reservas === 'draft' ? 20 : 11;
    E.elencos = Object.fromEntries(ordem.map(id => [id, []]));
    E.draft = { ordem, rodadas, total: SnakeDraft.total(ordem.length, rodadas), g: 0, vez: null, rodada: 1, opcoes: [], prazo: 0, duracao: 0, log: [] };
    E.sorteio = null; E.taticas = {}; E.fase = 'draft'; E.iniciado = Date.now();
    for (const t of this.tSaida.values()) clearTimeout(t); this.tSaida.clear();
    this.iniciarTurno();
  },
  iniciarTurno() {
    const E = this.estado, D = E.draft;
    if (D.g >= D.total) return this.fecharDraft();
    const q = SnakeDraft.quem(D.g, D.ordem), p = this.parte(q.id);
    D.vez = q.id; D.rodada = q.rodada;
    D.opcoes = SnakeDraft.sortearOpcoes(this.livres());
    const ms = p.tipo === 'bot' ? ONLINE_CFG.BOT_ESCOLHA_MS : p.online ? ONLINE_CFG.TIMER_ESCOLHA_S * 1000 : ONLINE_CFG.OFFLINE_ESCOLHA_MS;
    D.duracao = ms; D.prazo = Date.now() + ms;
    this.agendarTurno(ms); this.publicar();
  },
  agendarTurno(ms) { clearTimeout(this.tTurno); this.tTurno = setTimeout(() => this.expirarTurno(), Math.max(0, ms)); },
  /** Fim do tempo da vez: bot decide pela regra dele; humano recebe o maior OVR entre as 4 opções. */
  expirarTurno() {
    const E = this.estado; if (!this.souHost || !E || E.fase !== 'draft' || !E.draft.vez) return;
    const D = E.draft, p = this.parte(D.vez), ops = D.opcoes.map(k => this.catalogo.get(k)).filter(Boolean);
    if (!ops.length) { D.g++; return this.iniciarTurno(); }
    const k = p.tipo === 'bot' ? SnakeDraft.escolhaBot(ops, this.elencoDe(p.id)) : SnakeDraft.escolhaAutomatica(ops);
    this.registrarEscolha(p.id, k, p.tipo !== 'bot');
  },
  registrarEscolha(id, k, auto) {
    const E = this.estado, D = E.draft;
    if (E.fase !== 'draft' || D.vez !== id || !D.opcoes.includes(k) || this.usados().has(k)) return false;
    clearTimeout(this.tTurno);
    E.elencos[id].push(k);
    D.log.push({ g: D.g, r: D.rodada, id, k, a: auto ? 1 : 0 });
    D.g++;
    this.iniciarTurno();
    return true;
  },
  /**
   * Fim do draft: sorteio dos reservas (Opção B), escalação automática de TODOS os times (melhor 4-3-3), geração da
   * tabela/chaveamento e abertura da Central do Torneio com o cronômetro de preparação.
   */
  fecharDraft() {
    const E = this.estado, D = E.draft;
    clearTimeout(this.tTurno); D.vez = null; D.opcoes = []; D.prazo = 0;
    if (E.cfg.reservas === 'sorteio') {
      const r = SnakeDraft.sortearReservas(D.ordem, this.livres(), ONLINE_CFG.RESERVA_OVR_MAX);
      for (const id of D.ordem) E.elencos[id].push(...r.porTime[id]);
      E.sorteio = { porTime: r.porTime, avisos: r.avisos, teto: ONLINE_CFG.RESERVA_OVR_MAX };
    }
    E.taticas = {};
    const times = OnlineTorneio.times(E, this.json, this.catalogo), forca = {};
    for (const T of times) { E.taticas[T.partId] = OnlineTorneio.serializar(T); forca[T.partId] = Math.round(T.ovr * 10) / 10; }
    E.part.forEach(p => { p.confirmado = p.tipo === 'bot'; });
    const ms = ONLINE_CFG.PREP_TORNEIO_S * 1000;
    E.torneio = OnlineTorneio.gerar(E.cfg, E.part.map(p => p.id), forca);
    E.torneio.forca = forca; E.torneio.etapa = 'prep'; E.torneio.jog = {};
    E.torneio.prep = { prazo: Date.now() + ms, duracao: ms, fim: false };
    E.fase = 'torneio'; E.fimDraft = Date.now();
    this.agendarPrep(ms);
    this.publicar();
  },

  /* ------------------------------ Central do Torneio ------------------------------ */
  agendarPrep(ms) { clearTimeout(this.tPrep); this.tPrep = setTimeout(() => this.fecharPrep(), Math.max(0, ms)); },
  /** Fim da preparação (todos prontos ou fim dos 2 minutos): quem não marcou PRONTO fica pronto com o time como está. */
  fecharPrep() {
    const E = this.estado; if (!this.souHost || !E || E.fase !== 'torneio' || E.torneio.prep.fim) return;
    clearTimeout(this.tPrep);
    for (const p of E.part) { if (!p.confirmado) p.autoPronto = true; p.confirmado = true; }
    E.torneio.prep.fim = true; E.torneio.prep.prazo = 0; E.torneio.prep.fimEm = Date.now();
    this.abrirUniformes();
  },

  /* ------------------------------ Rodada: uniformes -> partidas -> fechamento ------------------------------ */
  jogoDe(id) { const T = this.estado.torneio; return (T.jogos || []).find(j => j.h === id || j.a === id) || null; },
  /** Uniforme i (0 titular, 1 reserva) do clube do participante. */
  kitDe(id, i) { const p = this.parte(id); return Elenco.kit({ vis: Clubes.visual(this.json.clubes[p.clube].nome) }, i); },
  choca(j, ih, ia) { return Elenco.choque(this.kitDe(j.h, ih), this.kitDe(j.a, ia)); },
  /** Visitante: o uniforme titular, ou o reserva se o titular confundir com o do mandante. */
  visitanteAuto(j, ih) { return this.choca(j, ih, 0) && !this.choca(j, ih, 1) ? 1 : 0; },
  humanosDoJogo(j) { return [j.h, j.a].filter(id => this.parte(id).tipo === 'humano'); },
  /** Fim da Central: monta os jogos da rodada e abre os 15 s de escolha de uniforme (todos ao mesmo tempo). */
  abrirUniformes() {
    const E = this.estado, T = E.torneio, r = T.rodada;
    T.jogos = OnlineTorneio.jogosDaRodada(T, r).filter(j => j.h && j.a).map((j, i) => ({ i, h: j.h, a: j.a, kit: { h: 0, a: 0 }, ok: {}, est: {}, fim: false, hg: null, ag: null, pen: null, g: [], vivo: null, aviso: {} }));
    for (const j of T.jogos) j.kit.a = this.visitanteAuto(j, 0);
    const ms = ONLINE_CFG.UNIFORME_S * 1000;
    T.etapa = 'uni'; T.uni = { prazo: Date.now() + ms, duracao: ms };
    clearTimeout(this.tUni); this.tUni = setTimeout(() => this.fecharUniformes(), ms);
    if (!this.humanos().some(h => this.jogoDe(h.id))) return this.fecharUniformes();   // ninguém joga (humanos eliminados): segue direto
    this.publicar();
  },
  escolherUniforme(id, i) {
    const E = this.estado, T = E.torneio, j = this.jogoDe(id); if (!j || T.etapa !== 'uni' || (i !== 0 && i !== 1)) return;
    j.aviso = {};
    if (id === j.h) {                                                          // mandante escolhe livre; o visitante se adapta se passou a chocar
      j.kit.h = i; j.ok[id] = true;
      if (this.choca(j, i, j.kit.a)) { j.kit.a = this.visitanteAuto(j, i); if (this.parte(j.a).tipo === 'humano') j.aviso[j.a] = 'O mandante escolheu um uniforme parecido com o seu: o seu foi trocado.'; }
    } else if (this.choca(j, j.kit.h, i)) {
      j.aviso[id] = 'Esse uniforme confunde com o do mandante (ele tem prioridade). Escolha o outro.';
    } else { j.kit.a = i; j.ok[id] = true; }
    this.publicar();
  },
  uniformeOk(id) {
    const T = this.estado.torneio, j = this.jogoDe(id); if (!j || T.etapa !== 'uni') return;
    j.ok[id] = true;
    if (this.humanos().every(h => !this.jogoDe(h.id) || this.jogoDe(h.id).ok[h.id] || !h.online)) return this.fecharUniformes();   // todos confirmaram: não espera os 15 s
    this.publicar();
  },
  /** Fim do tempo (ou todos confirmaram): quem não escolheu fica com a sugestão automática e as partidas começam. */
  fecharUniformes() {
    const E = this.estado, T = E.torneio; if (!this.souHost || !E || E.fase !== 'torneio' || T.etapa !== 'uni') return;
    clearTimeout(this.tUni);
    T.etapa = 'jogo'; T.uni.prazo = 0;
    const times = OnlineTorneio.times(E, this.json, this.catalogo), porId = new Map(times.map(t => [t.partId, t]));
    Sim.calibrar(times);
    const ko = OnlineTorneio.ehMata(T, T.rodada);
    for (const j of T.jogos) {
      j.aviso = {};
      if (this.humanosDoJogo(j).length) { j.desde = Date.now(); continue; }              // bot x bot: resolve na hora; os outros jogam
      this.fecharJogo(j, OnlineTorneio.simular(porId.get(j.h), porId.get(j.a), ko, Sim), true);
    }
    this.iniciarVigiaJogos();
    this.verificarRodada();
    this.publicar();
  },
  /** Grava o resultado de um jogo na estrutura do torneio (tabela/chave). */
  fecharJogo(j, res, semPublicar) {
    const T = this.estado.torneio;
    if (j.fim) return;
    j.fim = true; j.fimEm = Date.now(); j.hg = res.hg; j.ag = res.ag; j.pen = res.pen || null; j.g = res.g || []; j.vivo = null;
    OnlineTorneio.gravar(T, T.rodada, j.i, j.h, j.a, res);
    if (!semPublicar) { this.verificarRodada(); this.publicar(); }
  },
  placarAoVivo(id, a) {
    const T = this.estado.torneio, j = this.jogoDe(id); if (!j || j.fim || T.etapa !== 'jogo') return;
    j.vivo = { hg: Math.max(0, Math.min(30, a.hg | 0)), ag: Math.max(0, Math.min(30, a.ag | 0)), min: Math.max(0, Math.min(120, a.min | 0)) };
    this.publicar();
  },
  /** Resultado final enviado pelo técnico (ou pelo mandante, que é o árbitro nas partidas entre dois técnicos). */
  resultadoDaPartida(id, a) {
    const T = this.estado.torneio, j = this.jogoDe(id); if (!j || j.fim || T.etapa !== 'jogo') return;
    const n = v => Math.max(0, Math.min(30, v | 0)), hg = n(a.hg), ag = n(a.ag), ko = OnlineTorneio.ehMata(T, T.rodada);
    let pen = a.pen && a.pen.h != null ? { h: n(a.pen.h), a: n(a.pen.a) } : null;
    if (ko && hg === ag && (!pen || pen.h === pen.a)) pen = Math.random() < 0.5 ? { h: 5, a: 4 } : { h: 4, a: 5 };   // seguro: mata-mata nunca fica sem vencedor
    if (!ko) pen = null;
    if (a.rel && !j.est[id]) { this.aplicarRelatorio(id, a.rel); j.est[id] = true; }
    const g = (Array.isArray(a.g) ? a.g : []).slice(0, 40).map(x => [x[0] | 0, x[1] === 'a' ? 'a' : 'h', String(x[2] || '').slice(0, 40)]);
    this.fecharJogo(j, { hg, ag, pen, g });
  },
  /** Todos os jogos da rodada terminaram: avança a chave/tabela e abre a Central da próxima rodada (60 s) ou encerra o torneio. */
  verificarRodada() {
    const E = this.estado, T = E.torneio; if (!this.souHost || T.etapa !== 'jogo' || !T.jogos.every(j => j.fim)) return;
    // cada técnico manda a energia e os cartões do próprio time ao fim do jogo: espera até 5 s por quem ainda não mandou (depois, só cumpre suspensão)
    const pend = T.jogos.filter(j => this.humanosDoJogo(j).some(id => !j.est[id]));
    if (pend.length) {
      const esp = Math.max(...pend.map(j => j.fimEm || 0)) + 5000 - Date.now();
      if (esp > 0) { clearTimeout(this.tFechar); this.tFechar = setTimeout(() => { this.verificarRodada(); this.publicar(); }, esp + 50); return; }
      for (const j of pend) for (const id of this.humanosDoJogo(j)) if (!j.est[id]) { this.aplicarRelatorio(id, null); j.est[id] = true; }
    }
    clearTimeout(this.tFechar); clearInterval(this.tJogos); this.tJogos = null;
    const campeao = OnlineTorneio.avancar(T, T.rodada);
    if (T.grupos && T.rodada === OnlineTorneio.rodadasDeLiga(T) - 1) this.zerarAmarelos();   // virada para o mata-mata: amarelos zeram (suspensões pendentes continuam)
    T.rodada++;
    if (campeao || T.rodada >= OnlineTorneio.totalRodadas(T)) { T.etapa = 'fim'; T.campeao = campeao || null; T.jogosAnt = T.jogos; return; }
    const ms = ONLINE_CFG.PREP_RODADA_S * 1000, joga = new Set(OnlineTorneio.jogosDaRodada(T, T.rodada).flatMap(x => [x.h, x.a]));
    T.jogosAnt = T.jogos; T.jogos = []; T.etapa = 'prep'; T.prep = { prazo: Date.now() + ms, duracao: ms, fim: false };
    for (const p of E.part) { p.confirmado = p.tipo === 'bot' || !joga.has(p.id); p.autoPronto = false; }   // eliminado não segura a rodada
    this.agendarPrep(ms);
  },
  /**
   * Energia e cartões de um técnico ao fim do jogo. rel = { en: { chave: energia }, cj: { chave: { am, verm } } } do próprio time
   * (já com a recuperação entre rodadas); null = não chegou (só cumpre suspensão e mantém a energia). Estado em T.jog[id][chave] = [energia, amarelos, suspensão].
   */
  aplicarRelatorio(id, rel) {
    const E = this.estado, T = E.torneio, cfg = E.cfg, su = OnlineTorneio.suspensaoOn(cfg) && OnlineTorneio.temDesgaste(cfg.formato), en = OnlineTorneio.energiaModo(cfg) !== 'off' && OnlineTorneio.temDesgaste(cfg.formato);
    const meus = new Set(E.elencos[id] || []), antes = (T.jog = T.jog || {})[id] || {}, novo = {};
    for (const [k, r] of Object.entries(antes)) novo[k] = [rel ? 100 : r[0], r[1], r[2]];
    const R = k => novo[k] || (novo[k] = [100, 0, 0]);
    if (rel && en) for (const [k, e] of Object.entries(rel.en || {})) if (meus.has(k) && Number.isFinite(+e)) R(k)[0] = Math.max(0, Math.min(100, +e));
    for (const r of Object.values(novo)) if (r[2] > 0) r[2]--;                      // quem estava suspenso cumpriu esta rodada
    if (rel && su) for (const [k, c] of Object.entries(rel.cj || {})) {
      if (!meus.has(k) || !c) continue;
      const r = R(k);
      if (c.verm) r[2] = 1;                                                         // expulsão: fora da próxima rodada (os amarelos do mesmo jogo não acumulam)
      else if (c.am) { r[1]++; if (r[1] >= 3) { r[1] = 0; r[2] = 1; } }              // 3º amarelo acumulado
    }
    for (const [k, r] of Object.entries(novo)) { if (!su) { r[1] = 0; r[2] = 0; } if (!en) r[0] = 100; if (r[0] >= 99.5 && !r[1] && !r[2]) delete novo[k]; else r[0] = Math.round(r[0] * 10) / 10; }
    T.jog[id] = novo;
  },
  /** Fim da fase de grupos: os amarelos acumulados zeram para todos (quem foi suspenso e ainda não cumpriu continua suspenso). */
  zerarAmarelos() {
    const T = this.estado.torneio;
    for (const [id, j] of Object.entries(T.jog || {})) { for (const [k, r] of Object.entries(j)) { r[1] = 0; if (r[0] >= 99.5 && !r[2]) delete j[k]; } }
  },
  /** Relatório de quem NÃO é o árbitro da partida (o árbitro manda o dele junto com o resultado). */
  estadoDoJogo(id, rel) {
    const T = this.estado.torneio, j = this.jogoDe(id); if (!j || T.etapa !== 'jogo' || j.est[id] || !rel) return;
    this.aplicarRelatorio(id, rel); j.est[id] = true;
    this.verificarRodada(); this.publicar();
  },
  /** O Líder confere de tempos em tempos: técnico desconectado por muito tempo tem o jogo resolvido pela simulação. */
  iniciarVigiaJogos() {
    clearInterval(this.tJogos);
    this.tJogos = setInterval(() => {
      const E = this.estado, T = E && E.torneio; if (!this.souHost || !T || T.etapa !== 'jogo') return;
      const lim = ONLINE_CFG.JOGO_OFFLINE_S * 1000; let mudou = false;
      for (const j of T.jogos) {
        if (j.fim) continue;
        if (this.humanosDoJogo(j).some(id => this.parte(id).online)) { j.semHumano = 0; continue; }
        j.semHumano = j.semHumano || Date.now();
        if (Date.now() - j.semHumano < lim) continue;
        const times = OnlineTorneio.times(E, this.json, this.catalogo), porId = new Map(times.map(t => [t.partId, t])); Sim.calibrar(times);
        this.fecharJogo(j, OnlineTorneio.simular(porId.get(j.h), porId.get(j.a), OnlineTorneio.ehMata(T, T.rodada), Sim), true); mudou = true;
      }
      if (mudou || T.jogos.every(j => j.fim)) { this.verificarRodada(); this.publicar(); }
    }, 5000);
  },
};

export { Sala };
