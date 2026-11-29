/* =============================================================================
   CONFIGURAÇÃO DO MODO ONLINE (Lobby + Snake Draft)
   -----------------------------------------------------------------------------
   1) Crie um projeto no Supabase (supabase.com) e copie, em Project Settings > API Keys:
        - Project URL                -> SUPABASE_URL   (ex.: https://abcdefgh.supabase.co)
        - anon / publishable key     -> SUPABASE_ANON_KEY
      A chave "anon"/"publishable" foi feita para ficar no navegador: ela não dá acesso de administrador.
      NUNCA coloque aqui a "service_role"/"secret" key.
   2) O modo online usa só Realtime Broadcast + Presence (canais públicos): não precisa criar tabela nenhuma.
   3) Sem URL/chave (ou com ?local=1 na URL), o jogo roda em SIMULAÇÃO LOCAL: a sala vive no navegador e as
      outras abas do mesmo navegador entram como outros técnicos (BroadcastChannel). Bom para testar bots e draft.
   Guia completo: docs/online-supabase.md
   ============================================================================= */

const ONLINE_CFG = {
  /* ----- Servidor (Supabase Realtime) ----- */
  SUPABASE_URL: 'https://irkrwyqglvpswanclodw.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_YeRKqLulF2Og_Kp9iYIoWw_rfjRxw3A',
  /** Cliente oficial supabase-js v2 em ES Module (só é baixado quando o modo Supabase está em uso).
   *  Alternativa se o jsDelivr estiver fora: 'https://esm.sh/@supabase/supabase-js@2' */
  SUPABASE_JS: 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm',
  /** 'auto' = Supabase se URL e chave estiverem preenchidas, senão simulação local | 'supabase' | 'local' */
  MODO: 'auto',
  /** Prefixo do nome do canal Realtime de cada sala (o código da sala vem depois). */
  PREFIXO_CANAL: 'nst-sala-',

  /* ----- Sala ----- */
  TAM_CODIGO: 5,                // código curto (sem 0/O, 1/I/L para não confundir na hora de ditar)
  MIN_HUMANOS: 1,               // humanos prontos necessários para o Líder iniciar (o resto vira bot)
  NOME_MAX: 18,
  ESPERA_ENTRAR_MS: 6000,       // quanto tempo esperar a resposta do Líder ao entrar numa sala
  REENVIO_OLA_MS: 1500,         // reenvia o pedido de entrada enquanto espera
  HOST_AUSENTE_MS: 8000,        // Líder sumiu por esse tempo: o próximo humano da sala assume (migração de Líder)
  SAIR_LOBBY_MS: 15000,         // humano desconectado no lobby por esse tempo perde a vaga (o clube volta a ficar livre)

  /* ----- Simulação local (BroadcastChannel entre abas) ----- */
  LOCAL_PING_MS: 2000,
  LOCAL_TIMEOUT_MS: 6500,

  /* ----- Snake Draft ----- */
  TIMER_ESCOLHA_S: 20,          // tempo do humano para escolher entre as 4 opções
  OFFLINE_ESCOLHA_MS: 3000,     // humano desconectado: o sistema escolhe por ele depois desse tempo
  BOT_ESCOLHA_MS: 600,          // bot escolhe rápido para não atrasar salas de 16/20 times
  OPCOES_POR_ESCOLHA: 4,
  /**
   * Teto de OVR do sorteio dos 9 reservas (Opção B). Base: o JSON tem OVR 60-84, mediana 69, titulares ~73,5 e reservas ~66,5.
   * Com 70, os reservas saem em média ~65 (banco de verdade, abaixo dos titulares draftados, ~74) e sobra jogador em todas
   * as posições mesmo na sala de 20 times (com 68 faltariam goleiros e laterais). Se faltar, o sorteio completa com os de
   * menor OVR acima do teto e avisa na tela.
   */
  RESERVA_OVR_MAX: 70,

  /* ----- Central do Torneio ----- */
  /** Tempo para ajustar o time inicial depois do draft; quem não marcar PRONTO até o fim fica pronto automaticamente. */
  PREP_TORNEIO_S: 120,
  /** Central entre as rodadas seguintes (todos prontos antes disso: a rodada já começa). */
  PREP_RODADA_S: 60,

  /* ----- Partidas ----- */
  /** Escolha de uniforme (todos ao mesmo tempo; o mandante tem prioridade e o visitante não pode escolher uma camisa que choca). */
  UNIFORME_S: 15,
  /** Técnico desconectado no meio de uma partida: depois desse tempo o Líder resolve o jogo por simulação. */
  JOGO_OFFLINE_S: 45,
  /** Pausas táticas de cada time numa partida entre dois técnicos, e duração de cada uma. */
  PAUSAS_POR_TIME: 3, PAUSA_S: 20,
  /* ----- Tráfego das partidas entre dois técnicos (plano Free do Supabase: 100 mensagens/s no projeto todo) -----
     Quem joga o lance manda "fotos" do campo; quem assiste interpola. Menos fotos por segundo = menos mensagens. */
  SNAP_HZ: 8,                   // fotos por segundo de quem joga (era 12). Entre 6 e 10 fica bom com a interpolação
  SNAP_PARADO_MS: 400,          // se nada mudou, só manda uma foto "de vida" a cada tanto (em vez de 1/SNAP_HZ)
  SNAP_EPS: 0.8,                // deslocamento mínimo (em unidades do campo) para considerar que algo se moveu
  ORCAMENTO_MSG_S: 18,          // teto de fotos por segundo por navegador (fotos extras são descartadas; eventos nunca)
  ATRASO_MIN_MS: 200,           // atraso mínimo de quem assiste (buffer contra oscilação da internet)
  ATRASO_MAX_MS: 520,           // atraso máximo (o buffer cresce sozinho quando a conexão está instável)
  EXTRAPOLA_MAX_MS: 260,        // se a próxima foto atrasar, projeta o movimento pela velocidade até esse limite
};

/** O modo Supabase está configurado (URL + chave preenchidas)? */
function supabaseConfigurado() {
  return /^https:\/\/.+/.test(ONLINE_CFG.SUPABASE_URL.trim()) && ONLINE_CFG.SUPABASE_ANON_KEY.trim().length > 20;
}

/** Modo de rede em uso: 'supabase' ou 'local'. ?local=1 na URL força a simulação local. */
function modoRede() {
  let forcarLocal = false;
  try { forcarLocal = new URLSearchParams(location.search).get('local') === '1'; } catch (_) {}
  if (forcarLocal || ONLINE_CFG.MODO === 'local') return 'local';
  if (ONLINE_CFG.MODO === 'supabase') return 'supabase';
  return supabaseConfigurado() ? 'supabase' : 'local';
}

export { ONLINE_CFG, modoRede, supabaseConfigurado };
