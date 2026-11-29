import { ONLINE_CFG } from './online-config.js';

/* =============================================================================
   REDE DO MODO ONLINE: um "canal" por sala, com duas implementações de mesma interface
     - CanalSupabase : Supabase Realtime (Broadcast para as mensagens + Presence para saber quem está conectado)
     - CanalLocal    : simulação local (BroadcastChannel entre abas do mesmo navegador + batimento para a presença)

   Interface comum:
     await canal.conectar()            -> entra na sala (rejeita se o servidor recusar)
     canal.enviar(tipo, dados)         -> mensagem para TODOS os outros da sala (nunca volta para quem enviou)
     canal.aoReceber(fn)               -> fn(tipo, dados) para cada mensagem recebida
     canal.aoPresenca(fn)              -> fn(Set de ids conectados, incluindo o próprio)
     canal.sair()                      -> sai da sala e avisa os outros
   Toda regra de jogo fica em online-sala.js: aqui só se transporta JSON.

   Observação sobre limites do Supabase (plano Free): 100 mensagens/s no projeto, 256 KB por Broadcast e no máximo
   5 atualizações de Presence por cliente a cada 30 s. Por isso a Presence é usada UMA vez (track ao entrar) e todo o
   estado da sala anda por Broadcast.
   ============================================================================= */

const EVENTO = 'm';                         // um único evento Broadcast; o tipo real vai dentro do payload

/* Orçamento de mensagens por segundo (por navegador, somando todos os canais abertos): só as "fotos" do lance
   (tipo 'snap') são descartáveis. Eventos, estado da sala, ações e a foto final do lance nunca são cortados. */
let janelaIni = 0, janelaQtd = 0;
function foiOrcado(tipo, dados) {
  if (tipo !== 'snap' || (dados && (dados.f || (dados.k && dados.k.length)))) return false;   // foto final e fotos com chute passam sempre
  const agora = performance.now();
  if (agora - janelaIni >= 1000) { janelaIni = agora; janelaQtd = 0; }
  if (janelaQtd >= ONLINE_CFG.ORCAMENTO_MSG_S) return true;
  janelaQtd++; return false;
}

/* -------------------------------- Supabase -------------------------------- */
let clienteSupabase = null;
/** Cria (uma vez) o cliente supabase-js, baixado sob demanda do CDN em ES Module. */
async function cliente() {
  if (clienteSupabase) return clienteSupabase;
  const { createClient } = await import(ONLINE_CFG.SUPABASE_JS);
  clienteSupabase = createClient(ONLINE_CFG.SUPABASE_URL.trim(), ONLINE_CFG.SUPABASE_ANON_KEY.trim(), {
    auth: { persistSession: false, autoRefreshToken: false },
    realtime: { params: { eventsPerSecond: 40 } },   // folga do limitador do cliente; quem controla o fluxo é o orçamento abaixo
  });
  return clienteSupabase;
}

class CanalSupabase {
  constructor(codigo, eu) { this.codigo = codigo; this.eu = eu; this.ch = null; this.fnMsg = () => {}; this.fnPres = () => {}; }
  aoReceber(fn) { this.fnMsg = fn; }
  aoPresenca(fn) { this.fnPres = fn; }
  async conectar() {
    const sb = await cliente();
    this.ch = sb.channel(ONLINE_CFG.PREFIXO_CANAL + this.codigo, {
      config: { broadcast: { self: false, ack: false }, presence: { key: this.eu.id, enabled: true } },
    });
    this.ch.on('broadcast', { event: EVENTO }, ({ payload }) => { if (payload && payload.t) this.fnMsg(payload.t, payload.d); });
    this.ch.on('presence', { event: 'sync' }, () => this.fnPres(new Set(Object.keys(this.ch.presenceState()))));
    await new Promise((ok, falha) => {
      let feito = false;
      const t = setTimeout(() => { if (!feito) { feito = true; falha(new Error('O servidor não respondeu. Confira a internet e a configuração do Supabase.')); } }, 12000);
      this.ch.subscribe(async (status, err) => {
        if (status === 'SUBSCRIBED') {
          if (!feito) { feito = true; clearTimeout(t); ok(); }
          try { await this.ch.track({ id: this.eu.id, ts: Date.now() }); } catch (_) {}   // 1 track por conexão (limite de Presence)
        } else if ((status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') && !feito) {
          feito = true; clearTimeout(t);
          falha(new Error('Não foi possível entrar no canal da sala' + (err && err.message ? ': ' + err.message : '.')));
        }
      });
    });
  }
  enviar(tipo, dados) {
    if (!this.ch) return;
    if (tipo === 'snap') {
      if (foiOrcado(tipo, dados)) return;
      // contrapressão: se a fila do WebSocket já está represada (internet lenta), pular a foto é melhor que atrasar todas
      try { const c = this.ch.socket && this.ch.socket.conn; if (c && c.bufferedAmount > 24000 && !(dados && dados.f)) return; } catch (_) {}
    }
    this.ch.send({ type: 'broadcast', event: EVENTO, payload: { t: tipo, d: dados } }).catch(() => {});
  }
  sair() {
    if (!this.ch) return;
    try { this.enviar('tchau', { id: this.eu.id }); } catch (_) {}
    const ch = this.ch; this.ch = null;
    setTimeout(() => { try { ch.unsubscribe(); if (clienteSupabase) clienteSupabase.removeChannel(ch); } catch (_) {} }, 150);
  }
}

/* --------------------------- Simulação local (abas) --------------------------- */
class CanalLocal {
  constructor(codigo, eu) {
    this.codigo = codigo; this.eu = eu; this.bc = null; this.fnMsg = () => {}; this.fnPres = () => {};
    this.vistos = new Map();                  // id -> último batimento recebido
    this.tPing = null; this.tVarre = null; this.chaveAnterior = '';
  }
  aoReceber(fn) { this.fnMsg = fn; }
  aoPresenca(fn) { this.fnPres = fn; }
  async conectar() {
    if (typeof BroadcastChannel === 'undefined') throw new Error('Este navegador não tem BroadcastChannel: a simulação local precisa de um navegador atual.');
    this.bc = new BroadcastChannel(ONLINE_CFG.PREFIXO_CANAL + this.codigo);
    this.bc.onmessage = e => {
      const m = e.data; if (!m || !m.t) return;
      if (m.t === 'ping') { this.marcar(m.d.id); return; }
      if (m.t === 'tchau') { this.vistos.delete(m.d.id); this.avisarPresenca(); }
      else if (m.d && m.d.id) this.marcar(m.d.id);          // qualquer mensagem com id também prova que a aba está viva
      this.fnMsg(m.t, m.d);
    };
    this.vistos.set(this.eu.id, Infinity);
    const ping = () => { try { this.bc.postMessage({ t: 'ping', d: { id: this.eu.id } }); } catch (_) {} };
    ping(); this.tPing = setInterval(ping, ONLINE_CFG.LOCAL_PING_MS);
    this.tVarre = setInterval(() => this.varrer(), 1000);
    this._sairAoFechar = () => this.sair();
    window.addEventListener('pagehide', this._sairAoFechar);
    this.avisarPresenca();
  }
  marcar(id) { const novo = !this.vistos.has(id); this.vistos.set(id, Date.now()); if (novo) this.avisarPresenca(); }
  varrer() {
    const lim = Date.now() - ONLINE_CFG.LOCAL_TIMEOUT_MS; let mudou = false;
    for (const [id, t] of this.vistos) if (t !== Infinity && t < lim) { this.vistos.delete(id); mudou = true; }
    if (mudou) this.avisarPresenca();
  }
  avisarPresenca() {
    const ids = [...this.vistos.keys()].sort(), chave = ids.join('|');
    if (chave === this.chaveAnterior) return;
    this.chaveAnterior = chave; this.fnPres(new Set(ids));
  }
  enviar(tipo, dados) {
    if (!this.bc) return;
    // structuredClone implícito do BroadcastChannel: manda uma cópia em JSON puro (igual ao que o Supabase faria)
    try { this.bc.postMessage({ t: tipo, d: JSON.parse(JSON.stringify(dados)) }); } catch (_) {}
  }
  sair() {
    if (!this.bc) return;
    try { this.bc.postMessage({ t: 'tchau', d: { id: this.eu.id } }); } catch (_) {}
    clearInterval(this.tPing); clearInterval(this.tVarre);
    window.removeEventListener('pagehide', this._sairAoFechar);
    try { this.bc.close(); } catch (_) {}
    this.bc = null;
  }
}

/** Cria o canal da sala no modo pedido ('supabase' | 'local'). eu = { id, nome }. */
function criarCanal(modo, codigo, eu) {
  return modo === 'supabase' ? new CanalSupabase(codigo, eu) : new CanalLocal(codigo, eu);
}

export { criarCanal };
