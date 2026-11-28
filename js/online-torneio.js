import { Elenco, Clubes, Liga } from './campeonato.js';
import { Tatica } from './tatica.js';
import { embaralhar } from './snake-draft.js';

/* =============================================================================
   PONTE PARA O TORNEIO ONLINE (etapa seguinte)
   Converte o estado da sala (chaves draftadas + táticas) nos MESMOS objetos de time ("lineups") que o campeonato
   offline usa (Elenco.montar / Tatica.*). Assim a próxima etapa (tabela, chaveamento, partidas, Sim.jogo) reaproveita
   tudo o que já existe sem tocar no modo Campeonato.

   Pontos de integração:
     OnlineTorneio.times(estado, json, catalogo)  -> todos os times da sala, na ordem de estado.part (humanos e bots)
     estado.torneio                                -> estrutura gerada no fim do draft (ver gerar): rodadas dos pontos
                                                      corridos, grupos sorteados com potes e a chave do mata-mata
     OnlineTorneio.jogosDaRodada(torneio, r)       -> jogos da rodada r (0 = 1ª) em qualquer formato
     OnlineTorneio.registrarProximaEtapa(fn)       -> fn({ estado, times, json, souLider }) roda em cada navegador quando
                                                      a preparação acaba (todos prontos ou fim dos 2 minutos)
     estado.cfg.formato / estado.cfg.vagas         -> 'mata' | 'pontos' | 'grupos' e 4 | 8 | 16 | 20
     estado.cfg.turnos                             -> 'unico' | 'returno' (pontos corridos e jogos dentro de cada grupo)
     OnlineTorneio.calendario(ids, turnos)         -> rodadas de todos contra todos com a MESMA lógica do campeonato
                                                      offline (método do círculo, mando alternado, returno espelhado)
   ============================================================================= */

const FORMATOS = {
  mata:   { nome: 'Mata-Mata', desc: 'Chave eliminatória em jogo único: perdeu, está fora. O chaveamento é sorteado no fim do draft.' },
  pontos: { nome: 'Pontos Corridos', desc: 'Todos contra todos; o campeão é quem somar mais pontos.' },
  grupos: { nome: 'Fase de Grupos + Mata-Mata', desc: 'Grupos de 4 times sorteados com potes por força (OVR); os 2 melhores de cada grupo avançam para o mata-mata em jogo único.' },
};
/** Trava inteligente: formatos liberados para cada quantidade de times. */
const FORMATOS_POR_VAGAS = { 4: ['mata', 'pontos'], 8: ['mata', 'pontos', 'grupos'], 16: ['mata', 'pontos', 'grupos'], 20: ['pontos'] };
const VAGAS = [4, 8, 16, 20];
/** Turnos da fase de todos contra todos (Pontos Corridos inteiro ou cada grupo da Fase de Grupos). Mata-mata puro não usa. */
const TURNOS = {
  unico:   { nome: 'Turno único', desc: 'Cada time enfrenta os outros uma vez; o mando é alternado entre as rodadas.' },
  returno: { nome: 'Turno e returno', desc: 'Ida e volta como no Campeonato offline: o returno espelha o turno com os mandos invertidos.' },
};
const FORMATOS_COM_TURNOS = ['pontos', 'grupos'];
/** Desgaste entre rodadas (só humanos; bots sempre jogam descansados). fator = quanto da recuperação normal do campeonato offline vale. */
const DESGASTES = {
  off:    { nome: 'Sem desgaste', fator: 0, desc: 'Todo mundo começa cada rodada com 100% de energia (o cansaço só vale dentro da partida).' },
  normal: { nome: 'Normal', fator: 1, desc: 'Como no Campeonato offline: entre uma rodada e outra o elenco recupera de 36% a 50%. Quem joga 90 minutos no limite começa a próxima abaixo de 100%.' },
  pesado: { nome: 'Pesado', fator: 0.6, desc: 'Recuperação de cerca de 60% da normal: o cansaço acumula e o rodízio de reservas passa a importar.' },
};
/** Suspensões: vermelho tira da próxima rodada; 3 amarelos acumulados (em jogos diferentes) também. Vale só para humanos. */
const SUSPENSOES = {
  on:  { nome: 'Ligadas', desc: 'Expulsão suspende da rodada seguinte e o 3º amarelo acumulado também. Na Fase de Grupos os amarelos zeram na virada para o mata-mata.' },
  off: { nome: 'Desligadas', desc: 'Cartões só valem dentro da partida em que saem.' },
};
const RESERVAS_MODOS = {
  draft:   { nome: 'Draft completo', curto: '20 rodadas', desc: 'Os 20 jogadores (11 titulares + 9 reservas) saem do snake draft, sem trava de posição.' },
  sorteio: { nome: 'Titulares no draft + sorteio', curto: '11 rodadas', desc: 'O draft tem 11 rodadas; no fim, o sistema sorteia 9 reservas por time (1 GOL, 2 ZAG, 1 LE, 1 LD, 2 MEI, 2 ATA).' },
};

/** Nome da fase eliminatória pelo número de jogos. */
const NOME_FASE = { 1: 'Final', 2: 'Semifinal', 4: 'Quartas de final', 8: 'Oitavas de final' };
const LETRAS = 'ABCDEFGH';

let proximaEtapa = null;

const OnlineTorneio = {
  FORMATOS, FORMATOS_POR_VAGAS, VAGAS, RESERVAS_MODOS, TURNOS,

  /** Há desgaste/suspensão entre rodadas? (mata-mata puro é jogo único: não faz diferença.) */
  temDesgaste(formato) { return formato !== 'mata'; },
  energiaModo(cfg) { return DESGASTES[cfg && cfg.energia] ? cfg.energia : 'normal'; },
  suspensaoOn(cfg) { return !cfg || cfg.suspensoes !== 'off'; },
  /**
   * Aplica no time de um técnico o que ele carrega de rodadas anteriores (estado.torneio.jog[id][chave] = [energia, amarelos, jogos de suspensão]):
   * energia de cada jogador, amarelos acumulados, suspensos (saem da escalação, entra o melhor reserva da posição).
   */
  aplicarDesgaste(L, estado, id) {
    const T = estado.torneio, j = (T && T.jog && T.jog[id]) || {}, en = this.energiaModo(estado.cfg) !== 'off', su = this.suspensaoOn(estado.cfg) && this.temDesgaste(estado.cfg.formato);
    for (const p of L.elenco) {
      const r = j[p.chave];
      p.energia = en && r ? r[0] : 100; p.amarelos = su && r ? r[1] : 0; p.suspenso = !!(su && r && r[2] > 0);
    }
    if (L.tit.some(p => p.suspenso)) Tatica.cobrirSuspensos(L);
    Tatica.recalc(L);
    L.trocasSusp = L.elenco.filter(p => p.suspenso).map(p => p.nomeFalado);
  },

  /** O formato tem fase de todos contra todos (e por isso o seletor de turnos)? */
  temTurnos(formato) { return FORMATOS_COM_TURNOS.includes(formato); },
  /** Rodadas da fase de todos contra todos: Pontos Corridos com N times, ou cada grupo de 4 na Fase de Grupos. 0 = mata-mata puro. */
  rodadasTurnos(cfg) {
    if (!this.temTurnos(cfg.formato)) return 0;
    const n = cfg.formato === 'grupos' ? 4 : cfg.vagas;
    return (n - 1) * (cfg.turnos === 'unico' ? 1 : 2);
  },
  /**
   * Calendário de todos contra todos para os participantes `ids` (número par), reaproveitando Liga.calendario do campeonato
   * offline: tabela de Berger, nenhum time com mais de 2 jogos seguidos com o mesmo mando, returno espelhado (começa pelo
   * espelho da 2ª rodada e termina com o da 1ª). Turno único = só as n-1 rodadas do turno.
   * Devolve [rodada][jogo] = { h: id mandante, a: id visitante, hg: null, ag: null, g: [] }.
   */
  calendario(ids, turnos = 'returno') {
    const fx = Liga.calendario(ids.length), rod = turnos === 'unico' ? fx.slice(0, ids.length - 1) : fx;
    return rod.map(r => r.map(j => ({ ...j, h: ids[j.h], a: ids[j.a] })));
  },

  /**
   * Monta o time de um participante a partir das chaves draftadas (e sorteadas), no formato do campeonato offline.
   * Nomes repetidos dentro do mesmo elenco (ex.: dois "Gabriel") ganham a sigla do clube de origem, porque a tela
   * Tática & Elenco e o save identificam o jogador pelo nome. A escalação inicial é a MELHOR do elenco inteiro
   * no 4-3-3 (Tatica.melhor); se o humano já salvou uma tática, ela é aplicada por cima.
   */
  montarTime(estado, part, idx, json, catalogo) {
    const chaves = (estado.elencos && estado.elencos[part.id]) || [];
    const sorteados = new Set((estado.sorteio && estado.sorteio.porTime[part.id]) || []);
    const jogs = chaves.map(k => { const e = catalogo.get(k); return { ...e.p, chave: k, clubeOrigem: e.ci, titular: !sorteados.has(k) }; });
    const vezes = {}; for (const p of jogs) vezes[p.nome] = (vezes[p.nome] || 0) + 1;
    for (const p of jogs) if (vezes[p.nome] > 1) { p.nomeOriginal = p.nome; p.nome = `${p.nome} (${Clubes.visual(json.clubes[p.clubeOrigem].nome).sg})`; }
    const clube = json.clubes[part.clube] || { nome: part.nome };
    const L = Elenco.montar({ nome: clube.nome, jogadores: jogs }, idx);
    for (const p of L.elenco) if (p.nomeOriginal) { p.rot = Elenco.curto(p.nomeOriginal); p.nomeFalado = Elenco.falado(p.nomeOriginal); }
    L.partId = part.id; L.tecnico = part.nome; L.bot = part.tipo === 'bot'; L.clubeIdx = part.clube;
    Tatica.melhor(L);
    const t = estado.taticas && estado.taticas[part.id];
    if (t) this.aplicarTatica(L, t);
    this.aplicarDesgaste(L, estado, part.id);
    for (const p of L.elenco) p.titular = !!p.slotKey;
    Tatica.numerar(L);
    return L;
  },
  /** Todos os times da sala, na ordem de estado.part. */
  times(estado, json, catalogo) { return estado.part.map((p, i) => this.montarTime(estado, p, i, json, catalogo)); },

  /** Tática no formato da sala: titulares por CHAVE do jogador (único na sala), não por nome. */
  serializar(L) {
    return { form: L.form, postura: L.postura || 'equilibrada', tit: Object.fromEntries([...L.slots].map(([slot, p]) => [slot, p.chave])) };
  },
  aplicarTatica(L, t) {
    const porChave = new Map(L.elenco.map(p => [p.chave, p]));
    const tit = {}; for (const [slot, k] of Object.entries(t.tit || {})) { const p = porChave.get(k); if (p) tit[slot] = p.nome; }
    Tatica.carregar(L, { tat: { form: t.form, postura: t.postura, tit }, energia: {} });   // inválida: volta para o automático
  },
  /** Tática padrão de um bot: melhor escalação no 4-3-3, postura equilibrada. */
  taticaPadrao(estado, part, idx, json, catalogo) { return this.serializar(this.montarTime(estado, part, idx, json, catalogo)); },
  /** O Líder confere a tática recebida: formação conhecida, 11 vagas da formação e só jogadores do próprio elenco, sem repetir. */
  validarTatica(t, chaves) {
    if (!t || !Tatica.FORMACOES.includes(t.form) || !Tatica.POSTURAS[t.postura] || !t.tit) return false;
    const vagas = Tatica.slots(t.form).map(s => s.key), meus = new Set(chaves), usados = new Set();
    for (const v of vagas) { const k = t.tit[v]; if (!meus.has(k) || usados.has(k)) return false; usados.add(k); }
    return Object.keys(t.tit).length === vagas.length;
  },

  /* ============================ ESTRUTURA DO TORNEIO ============================ */
  /**
   * Gera o torneio no fim do draft (só o Líder chama; o resultado vai para estado.torneio e chega igual para todos).
   *   pontos : { rodadas: [rodada][jogo] }                                    (calendário do campeonato offline)
   *   mata   : { chave: { fases: [{ nome, jogos }] } }                        (chave sorteada, jogo único)
   *   grupos : { grupos: [{ nome, ids, rodadas }], chave }                    (potes por OVR; 1º x 2º cruzado)
   * Cada jogo da chave tem casa/fora = vaga: { id } | { venc: [fase, jogo] } | { grupo, pos }.
   * forca = { id: OVR do time titular } (para os potes da fase de grupos).
   */
  gerar(cfg, ids, forca) {
    const formato = cfg.formato, turnos = cfg.turnos || 'returno';
    const T = { formato, turnos, rodada: 0 };
    if (formato === 'pontos') T.rodadas = this.calendario(embaralhar(ids), turnos);
    else if (formato === 'mata') T.chave = this.chaveMata(embaralhar(ids));
    else {
      T.grupos = this.sortearGrupos(ids, forca).map((g, k) => ({ nome: LETRAS[k], ids: g, rodadas: this.calendario(g, turnos) }));
      T.chave = this.chaveGrupos(T.grupos.length);
    }
    return T;
  },
  /** Sorteio com potes: os times são ordenados pelo OVR e divididos em 4 potes; cada grupo recebe 1 time de cada pote. */
  sortearGrupos(ids, forca) {
    const G = ids.length / 4, ord = ids.slice().sort((a, b) => (forca[b] || 0) - (forca[a] || 0));
    const grupos = Array.from({ length: G }, () => []);
    for (let pote = 0; pote < 4; pote++) embaralhar(ord.slice(pote * G, pote * G + G)).forEach((id, k) => grupos[k].push(id));
    return grupos;
  },
  /** Fases seguintes da chave: o vencedor do jogo 2j encara o do jogo 2j+1. */
  completarChave(fases) {
    while (fases[fases.length - 1].jogos.length > 1) {
      const f = fases.length - 1, n = fases[f].jogos.length / 2;
      fases.push({ nome: NOME_FASE[n] || `Fase de ${n * 2}`, jogos: Array.from({ length: n }, (_, j) => this.jogo({ venc: [f, 2 * j] }, { venc: [f, 2 * j + 1] })) });
    }
    return { fases };
  },
  jogo(casa, fora) { return { casa, fora, hg: null, ag: null, venc: null }; },
  chaveMata(ids) {
    const n = ids.length / 2;
    return this.completarChave([{ nome: NOME_FASE[n] || `Fase de ${ids.length}`, jogos: Array.from({ length: n }, (_, j) => this.jogo({ id: ids[2 * j] }, { id: ids[2 * j + 1] })) }]);
  },
  /** Mata-mata depois dos grupos: 1º de um grupo contra o 2º do grupo vizinho; 1º e 2º do mesmo grupo em lados opostos da chave. */
  chaveGrupos(G) {
    const cruz = G === 2 ? [[0, 1], [1, 0]] : [[0, 1], [2, 3], [1, 0], [3, 2]];
    const jogos = cruz.map(([a, b]) => this.jogo({ grupo: a, pos: 1 }, { grupo: b, pos: 2 }));
    return this.completarChave([{ nome: NOME_FASE[jogos.length], jogos }]);
  },
  /** Texto de uma vaga ainda sem time: "1º Grupo A", "Vencedor Semifinal 2". */
  rotuloVaga(v, T) {
    if (v.grupo != null) return `${v.pos}º Grupo ${LETRAS[v.grupo]}`;
    if (v.venc) return `Vencedor ${T.chave.fases[v.venc[0]].nome} ${v.venc[1] + 1}`;
    return '';
  },
  /** Total de rodadas do torneio (fase de pontos/grupos + fases do mata-mata). */
  totalRodadas(T) {
    const liga = T.rodadas ? T.rodadas.length : T.grupos ? T.grupos[0].rodadas.length : 0;
    return liga + (T.chave ? T.chave.fases.length : 0);
  },
  /** Jogos da rodada r em qualquer formato: [{ h, a, grupo?, fase? }] (h/a = id ou null se a vaga ainda não tem time). */
  jogosDaRodada(T, r) {
    if (T.rodadas) return (T.rodadas[r] || []).map(j => ({ h: j.h, a: j.a, hg: j.hg, ag: j.ag }));
    const liga = T.grupos ? T.grupos[0].rodadas.length : 0;
    if (T.grupos && r < liga) return T.grupos.flatMap(g => g.rodadas[r].map(j => ({ h: j.h, a: j.a, hg: j.hg, ag: j.ag, grupo: g.nome })));
    const f = T.chave && T.chave.fases[r - liga]; if (!f) return [];
    return f.jogos.map((j, i) => ({ h: j.casa.id || null, a: j.fora.id || null, hg: j.hg, ag: j.ag, pen: j.pen, fase: f.nome, n: i + 1, vh: j.casa, va: j.fora }));
  },
  /** Nome da rodada r para a tela ("Rodada 3", "Grupos · rodada 2", "Semifinal"). */
  nomeRodada(T, r) {
    if (T.rodadas) return `Rodada ${r + 1}`;
    const liga = T.grupos ? T.grupos[0].rodadas.length : 0;
    if (T.grupos && r < liga) return `Fase de grupos · rodada ${r + 1}`;
    return (T.chave.fases[r - liga] || {}).nome || '';
  },
  /** Classificação (mesmos critérios do campeonato offline: pontos, vitórias, saldo, gols pró) de ids com as rodadas jogadas. */
  classificacao(ids, rodadas, nome = id => id) {
    const t = new Map(ids.map(id => [id, { id, P: 0, J: 0, V: 0, E: 0, D: 0, GP: 0, GC: 0, SG: 0 }]));
    for (const r of rodadas) for (const f of r) {
      if (f.hg == null) continue;
      const H = t.get(f.h), A = t.get(f.a);
      H.J++; A.J++; H.GP += f.hg; H.GC += f.ag; A.GP += f.ag; A.GC += f.hg;
      if (f.hg > f.ag) { H.V++; A.D++; H.P += 3; } else if (f.hg < f.ag) { A.V++; H.D++; A.P += 3; } else { H.E++; A.E++; H.P++; A.P++; }
    }
    for (const x of t.values()) x.SG = x.GP - x.GC;
    return [...t.values()].sort((u, v) => v.P - u.P || v.V - u.V || v.SG - u.SG || v.GP - u.GP || String(nome(u.id)).localeCompare(String(nome(v.id)), 'pt-BR'));
  },

  /* ============================ RODADAS: RESULTADOS E AVANÇO ============================ */
  /** Quantas rodadas tem a fase de pontos/grupos (0 no mata-mata puro). */
  rodadasDeLiga(T) { return T.rodadas ? T.rodadas.length : T.grupos ? T.grupos[0].rodadas.length : 0; },
  /** A rodada r é de mata-mata (jogo único com prorrogação e pênaltis)? */
  ehMata(T, r) { return !!T.chave && r >= this.rodadasDeLiga(T); },
  /** Os próprios objetos de jogo da rodada r, na mesma ordem de jogosDaRodada (para gravar o resultado). */
  refsDaRodada(T, r) {
    if (T.rodadas) return T.rodadas[r] || [];
    const liga = this.rodadasDeLiga(T);
    if (T.grupos && r < liga) return T.grupos.flatMap(g => g.rodadas[r]);
    const f = T.chave && T.chave.fases[r - liga]; return f ? f.jogos : [];
  },
  /** Vencedor de um jogo de mata-mata (placar, ou pênaltis se empatou). */
  vencedorDe(h, a, j) {
    if (j.hg == null) return null;
    if (j.hg !== j.ag) return j.hg > j.ag ? h : a;
    return j.pen ? (j.pen.h > j.pen.a ? h : a) : h;
  },
  /** Grava o resultado { hg, ag, pen?, g? } no jogo i da rodada r. No mata-mata calcula o vencedor. */
  gravar(T, r, i, h, a, res) {
    const j = this.refsDaRodada(T, r)[i]; if (!j) return;
    j.hg = res.hg; j.ag = res.ag; j.g = res.g || [];
    if (this.ehMata(T, r)) { j.pen = res.pen || null; j.venc = this.vencedorDe(h, a, j); }
  },
  /** Depois de fechar a rodada r: preenche as vagas da chave (classificados dos grupos, vencedores) e devolve o campeão se acabou. */
  avancar(T, r) {
    const liga = this.rodadasDeLiga(T), nome = id => id;
    if (T.grupos && r === liga - 1) {                                    // fim dos grupos: 1º e 2º de cada um entram na chave
      const tab = T.grupos.map(g => this.classificacao(g.ids, g.rodadas, nome));
      for (const j of T.chave.fases[0].jogos) for (const v of [j.casa, j.fora]) if (v.grupo != null) v.id = tab[v.grupo][v.pos - 1].id;
    }
    if (T.chave && r >= liga) {
      const f = r - liga, F = T.chave.fases, prox = F[f + 1];
      if (prox) for (const j of prox.jogos) for (const v of [j.casa, j.fora]) if (v.venc && v.venc[0] === f) v.id = F[f].jogos[v.venc[1]].venc;
      if (!prox) return F[f].jogos[0].venc;
    }
    if (T.rodadas && r === T.rodadas.length - 1) return this.classificacao(T.rodadas[0].flatMap(j => [j.h, j.a]), T.rodadas, nome)[0].id;
    return null;
  },
  /** Jogo de dois bots (ou sem técnico presente): resolve pela força, com prorrogação e pênaltis no mata-mata. */
  simular(h, a, ko, Sim) {
    const r = Sim.jogo(h, a);
    if (!ko || r.hg !== r.ag) return r;
    const et = Sim.jogo(h, a); const ge = [Math.floor(et.hg / 3 + Math.random() * 0.8), Math.floor(et.ag / 3 + Math.random() * 0.8)];
    r.hg += ge[0]; r.ag += ge[1];
    for (let k = 0; k < ge[0]; k++) r.g.push([Math.floor(91 + Math.random() * 29), 'h', Sim.autor(h).nome]);
    for (let k = 0; k < ge[1]; k++) r.g.push([Math.floor(91 + Math.random() * 29), 'a', Sim.autor(a).nome]);
    if (r.hg === r.ag) {
      let ph = 0, pa = 0, n = 0;
      const q = (t, o) => Math.max(0.6, Math.min(0.85, 0.75 + (t.ataque - o.defesa) / 400));
      for (; n < 5; n++) { if (Math.random() < q(h, a)) ph++; if (Math.random() < q(a, h)) pa++; }
      while (ph === pa) { if (Math.random() < q(h, a)) ph++; if (Math.random() < q(a, h)) pa++; }
      r.pen = { h: ph, a: pa };
    }
    return r;
  },

  registrarProximaEtapa(fn) { proximaEtapa = typeof fn === 'function' ? fn : null; },
  temProximaEtapa() { return !!proximaEtapa; },
  /** Chamado em cada navegador quando a preparação termina (todos prontos ou fim do cronômetro). */
  iniciar(estado, json, catalogo, souLider = false) {
    if (!proximaEtapa) return false;
    proximaEtapa({ estado, times: this.times(estado, json, catalogo), json, souLider });
    return true;
  },
};

export { OnlineTorneio, FORMATOS, FORMATOS_POR_VAGAS, VAGAS, RESERVAS_MODOS, TURNOS, DESGASTES, SUSPENSOES };
