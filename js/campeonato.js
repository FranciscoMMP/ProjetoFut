import { Aparencia, Cores, Sprites, Visual, desenharJogador } from './render-sprites.js';
import { Rnd, Gen } from './motor-campo.js';
import { Som } from './audio.js';
import { game, openMenu } from './main.js';
import { Tatica, Painel } from './tatica.js';
import { registrarUniformes } from './clubes-visual.js';
import { Base } from './base.js';
import { Lesao } from './lesao.js';
import { sortearCartoes } from './cartoes.js';
import { POT } from './potencial.js';
import { chaveJ, atribuirIds } from './identidade.js';
import { AJUSTE_FOLEGO } from './fisico.js';
import { registrarCartoes as registrarCartoesClube } from './saude.js';
import { miniCamisa } from './camisa.js';
import { topo, cartaoClube, cabeca } from './casca.js';

/* =============================================================================
   MODO TEMPORADA ÚNICA: BRASILEIRÃO SÉRIE A, B OU C (OFFLINE, 38 RODADAS)
   Tudo aqui é DADOS e REGRAS: não toca na física, nos controles, na IA da zaga nem nos sprites.
     Clubes    : identidade visual (sigla, cores e padrão do uniforme) de cada clube.
     Dados     : carrega brasileirao2026.json (fetch; guarda cópia no localStorage; aceita arquivo escolhido à mão).
     Elenco    : monta o elenco completo de cada clube (tamanho livre) e a escalação na formação (vagas em tatica.js),
                 converte os atributos EFETIVOS (energia + improviso) nos atributos do jogo (game.attr) e veste os bonecos.
     Sim       : simula as partidas entre bots (Poisson por força de ataque x defesa) com autores dos gols.
     Liga      : calendário turno e returno (método do círculo), tabela, artilharia e persistência em localStorage
                 (inclui o estado tático do seu clube: formação, postura, titulares e energia de cada jogador).
   Sistema tático (fôlego, energia, formações, postura, improviso e substituições): tatica.js.
   ============================================================================= */

/* ------------------------------ Identidade dos clubes ------------------------------ */
const Clubes = {
  /**
   * Identidade dos clubes com DOIS uniformes, nas cores reais da temporada 2026: t = titular (camisa 1), r = reserva (camisa 2).
   * a/b/c = cores da camisa (principal/detalhe/terceira, opcional); pad = padrão (lisa | vertical | horizontal | faixa | peito | peito2 | tricolor);
   * cal = calção; mei = meião.
   */
  VIS: {
    'Flamengo':             { sg: 'FLA', t: { a: '#dc2626', b: '#111827', pad: 'horizontal', cal: '#111827', mei: '#111827' },
                             r: { a: '#f8fafc', b: '#dc2626', pad: 'peito', cal: '#f8fafc', mei: '#f8fafc' } },
    'Palmeiras':            { sg: 'PAL', t: { a: '#15803d', b: '#f8fafc', pad: 'lisa', cal: '#f8fafc', mei: '#15803d' },
                             r: { a: '#f8fafc', b: '#15803d', pad: 'lisa', cal: '#f8fafc', mei: '#f8fafc' } },
    'Cruzeiro':             { sg: 'CRU', t: { a: '#1d4ed8', b: '#f8fafc', pad: 'lisa', cal: '#f8fafc', mei: '#f8fafc' },
                             r: { a: '#f8fafc', b: '#1d4ed8', pad: 'lisa', cal: '#f8fafc', mei: '#f8fafc' } },
    'São Paulo':            { sg: 'SAO', t: { a: '#f8fafc', b: '#dc2626', c: '#111827', pad: 'peito2', cal: '#f8fafc', mei: '#f8fafc' },
                             r: { a: '#dc2626', b: '#f8fafc', c: '#111827', pad: 'tricolor', cal: '#111827', mei: '#111827' } },
    'Athletico Paranaense': { sg: 'CAP', t: { a: '#111827', b: '#dc2626', pad: 'faixa', cal: '#111827', mei: '#111827' },
                             r: { a: '#f8fafc', b: '#dc2626', pad: 'lisa', cal: '#f8fafc', mei: '#f8fafc' } },
    'Bahia':                { sg: 'BAH', t: { a: '#f8fafc', b: '#1d4ed8', pad: 'lisa', cal: '#1d4ed8', mei: '#f8fafc' },
                             r: { a: '#1d4ed8', b: '#f8fafc', c: '#dc2626', pad: 'tricolor', cal: '#f8fafc', mei: '#f8fafc' } },
    'Atlético Mineiro':     { sg: 'CAM', t: { a: '#f8fafc', b: '#111827', pad: 'vertical', cal: '#111827', mei: '#f8fafc' },
                             r: { a: '#f8fafc', b: '#111827', pad: 'lisa', cal: '#f8fafc', mei: '#f8fafc' } },
    'Red Bull Bragantino':  { sg: 'RBB', t: { a: '#f8fafc', b: '#dc2626', pad: 'faixa', cal: '#f8fafc', mei: '#f8fafc' },
                             r: { a: '#111827', b: '#7f1d1d', pad: 'vertical', cal: '#111827', mei: '#111827' } },
    'Vitória':              { sg: 'VIT', t: { a: '#111827', b: '#dc2626', pad: 'vertical', cal: '#111827', mei: '#dc2626' },
                             r: { a: '#f8fafc', b: '#dc2626', pad: 'lisa', cal: '#f8fafc', mei: '#f8fafc' } },
    'Botafogo':             { sg: 'BOT', t: { a: '#111827', b: '#f8fafc', pad: 'vertical', cal: '#111827', mei: '#f8fafc' },
                             r: { a: '#111827', b: '#f8fafc', pad: 'lisa', cal: '#111827', mei: '#111827' } },
    'Corinthians':          { sg: 'COR', t: { a: '#f8fafc', b: '#111827', pad: 'lisa', cal: '#111827', mei: '#f8fafc' },
                             r: { a: '#111827', b: '#f8fafc', pad: 'lisa', cal: '#f8fafc', mei: '#111827' } },
    'Grêmio':               { sg: 'GRE', t: { a: '#0ea5e9', b: '#111827', c: '#f8fafc', pad: 'tricolor', cal: '#111827', mei: '#f8fafc' },
                             r: { a: '#f8fafc', b: '#0284c7', pad: 'lisa', cal: '#f8fafc', mei: '#f8fafc' } },
    'Mirassol':             { sg: 'MIR', t: { a: '#facc15', b: '#15803d', pad: 'lisa', cal: '#15803d', mei: '#facc15' },
                             r: { a: '#f8fafc', b: '#15803d', pad: 'lisa', cal: '#f8fafc', mei: '#f8fafc' } },
    'Internacional':        { sg: 'INT', t: { a: '#dc2626', b: '#f8fafc', pad: 'lisa', cal: '#f8fafc', mei: '#dc2626' },
                             r: { a: '#f8fafc', b: '#dc2626', pad: 'lisa', cal: '#f8fafc', mei: '#f8fafc' } },
    'Remo':                 { sg: 'REM', t: { a: '#1e3a8a', b: '#f8fafc', pad: 'lisa', cal: '#f8fafc', mei: '#1e3a8a' },
                             r: { a: '#f1ede2', b: '#1e3a8a', pad: 'lisa', cal: '#1e3a8a', mei: '#f1ede2' } },
    'Chapecoense':          { sg: 'CHA', t: { a: '#16a34a', b: '#f8fafc', pad: 'vertical', cal: '#f8fafc', mei: '#16a34a' },
                             r: { a: '#f8fafc', b: '#16a34a', pad: 'lisa', cal: '#16a34a', mei: '#f8fafc' } },
    'Santos':               { sg: 'SAN', t: { a: '#f8fafc', b: '#111827', pad: 'lisa', cal: '#f8fafc', mei: '#f8fafc' },
                             r: { a: '#111827', b: '#f8fafc', pad: 'vertical', cal: '#111827', mei: '#111827' } },
    'Vasco':                { sg: 'VAS', t: { a: '#111827', b: '#f8fafc', pad: 'faixa', cal: '#111827', mei: '#111827' },
                             r: { a: '#f8fafc', b: '#111827', pad: 'faixa', cal: '#f8fafc', mei: '#f8fafc' } },
    'Fluminense':           { sg: 'FLU', t: { a: '#7f1d1d', b: '#f8fafc', c: '#15803d', pad: 'tricolor', cal: '#f8fafc', mei: '#f8fafc' },
                             r: { a: '#f8fafc', b: '#7f1d1d', pad: 'lisa', cal: '#f8fafc', mei: '#f8fafc' } },
    'Coritiba':             { sg: 'CFC', t: { a: '#f8fafc', b: '#16a34a', pad: 'peito', cal: '#111827', mei: '#f8fafc' },
                             r: { a: '#16a34a', b: '#f8fafc', pad: 'vertical', cal: '#f8fafc', mei: '#16a34a' } },
  },
  /** Visual do clube: sigla, cores do titular (a, b... usados nas faixas da interface) e os dois uniformes em kits[0] / kits[1].
   *  Se o nome não estiver na tabela (JSON com outros clubes), gera sigla e cores a partir do nome. */
  visual(nome) {
    const v = this.VIS[nome];
    if (v) return { sg: v.sg, ...v.t, kits: [v.t, v.r] };
    const h = Aparencia.hash(nome), pal = ['#dc2626', '#15803d', '#1d4ed8', '#facc15', '#111827', '#f97316', '#f8fafc'];
    const a = pal[h % pal.length], b = pal[(h >> 3) % pal.length] === a ? '#f8fafc' : pal[(h >> 3) % pal.length];
    const t = { a, b, pad: ['lisa', 'vertical', 'horizontal', 'faixa'][h % 4], cal: '#111827', mei: a };
    const claro = Cores.lum(a) > 0.55, r = { a: claro ? '#111827' : '#f8fafc', b: a, pad: 'lisa', cal: claro ? '#111827' : '#f8fafc', mei: claro ? '#111827' : '#f8fafc' };
    return { sg: nome.replace(/[^A-Za-zÀ-ú]/g, '').slice(0, 3).toUpperCase(), ...t, kits: [t, r] };
  },
  esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
};
/** Uniformes dos clubes das Séries B/C e da Conmebol (clubes-visual.js); os da Série A, acima, não são sobrescritos. */
registrarUniformes(Clubes.VIS);

/* ------------------------------- Carga do JSON -------------------------------- */
const Dados = {
  ARQ: { A: 'brasileirao2026.json', B: 'brasileirao2026-serie-b.json', C: 'brasileirao2026-serie-c.json' },
  /** Série dos dados carregados em `json` (null = `json` veio do mundo da carreira, via Liga.prepararDivisao). */
  divisao: 'A', json: null,
  get URL() { return this.ARQ[this.divisao || 'A']; },
  get KEY() { return 'nst_dados_v1' + (this.divisao && this.divisao !== 'A' ? '_' + this.divisao : ''); },
  /** Aceita o arquivo se tiver clubes em número par (>= 4) e 11 titulares em cada um. */
  validar(j) {
    return !!j && Array.isArray(j.clubes) && j.clubes.length >= 4 && j.clubes.length % 2 === 0 &&
      j.clubes.every(c => c && c.nome && Array.isArray(c.jogadores) && c.jogadores.filter(p => p.titular).length === 11);
  },
  guardar(j) { this.json = j; try { localStorage.setItem(this.KEY, JSON.stringify(j)); } catch (_) {} },
  /** 1) tenta buscar o arquivo ao lado do jogo; 2) usa a cópia guardada no navegador; senão devolve false (a tela pede o arquivo). */
  async carregar(divisao = 'A') {
    if (this.divisao !== divisao) { this.divisao = divisao; this.json = null; }
    try { const r = await fetch(this.URL, { cache: 'no-cache' }); if (r.ok) { const j = await r.json(); if (this.validar(j)) { this.guardar(j); return true; } } } catch (_) {}
    try { const s = localStorage.getItem(this.KEY); if (s) { const j = JSON.parse(s); if (this.validar(j)) { this.json = j; return true; } } } catch (_) {}
    return false;
  },
  usarTexto(txt) { try { const j = JSON.parse(txt); if (!this.validar(j)) return false; this.guardar(j); return true; } catch (_) { return false; } },
};

/* ----------------------------------- Elenco ----------------------------------- */
/**
 * Cada clube tem o ELENCO completo do JSON e uma escalação de 11 nas vagas da formação (tatica.js). Cada titular ocupa um
 * "slot" da formação (chave = função + lado, ex.: 'LB|-0.85'); é por essa chave que o cenário de cada lance encontra o jogador real.
 * Bots jogam sempre no 4-3-3 com os 11 titulares do JSON; o seu clube usa a escalação salva em Tática & Elenco.
 */
const Elenco = {
  FORM: '4-3-3',
  chave(pos, slotX) { return pos + '|' + slotX; },
  mean(l, f) { return l.length ? l.reduce((s, p) => s + f(p), 0) / l.length : 0; },
  /** "Giorgian de Arrascaeta" -> "Arrascaeta" (nome curto do rótulo em campo); com até 2 palavras a narração usa o nome inteiro. */
  curto(nome) {
    const p = nome.trim().split(/\s+/), suf = /^(jr\.?|júnior|junior|filho|neto|sobrinho|\(\d+\))$/i; let k = p.length - 1;
    if (k > 0 && suf.test(p[k])) k--;
    return p[k];
  },
  falado(nome) { const p = nome.trim().split(/\s+/); return p.length <= 2 ? nome.trim() : this.curto(nome); },

  /** Monta o clube: elenco completo (com fôlego e energia), escalação padrão no 4-3-3 com os titulares do JSON, camisas e forças. */
  montar(clube, idx) {
    const vis = Clubes.visual(clube.nome);
    const bonus = AJUSTE_FOLEGO[Liga.divisao] || 0;                        // divisão inferior: bônus de fôlego (fisico.js) para o desgaste médio ser igual nas três séries
    const elenco = clube.jogadores.map(p => ({ ...p, folego: Math.min(99, Tatica.folego(p) + bonus), nomeFalado: this.falado(p.nome), rot: this.curto(p.nome), clube: idx,
                                               energia: 100, num: null, slotKey: null, slotPos: null, vaga: null }));
    const L = { idx, nome: clube.nome, sg: vis.sg, vis, elenco, postura: 'equilibrada' };
    Tatica.escalar(L, this.FORM, Tatica.auto(this.FORM, elenco.filter(p => p.titular)));
    Tatica.numerar(L);
    return L;
  },
  /** Jogador do time para um slot do cenário (pos = função, x = lado na formação). */
  porSlot(L, pos, x) { return L.slots.get(this.chave(pos, x)) || null; },

  /**
   * Converte o elenco nos atributos do jogo (os mesmos nove sliders), sempre com os valores EFETIVOS (energia + improviso):
   * os cinco ofensivos vêm dos atacantes (60%) e meias (40%) do SEU time; Marcação e Reflexo vêm da zaga/volantes e do goleiro
   * do ADVERSÁRIO; Ataque do Adversário e Sua Defesa saem das mesmas fórmulas do jogo.
   */
  attr(us, op) {
    const M = this.mean.bind(this), c = v => Math.max(1, Math.min(99, Math.round(v))), E = (p, k) => Tatica.ef(p, k), A = l => Tatica.ativos(l);
    const off = (L, k) => 0.6 * M(A(L.ata), p => E(p, k)) + 0.4 * M(A(L.mei), p => E(p, k)), marc = L => 0.7 * M(A(L.def), p => E(p, 'marcacao')) + 0.3 * M(A(L.mei), p => E(p, 'marcacao'));
    const atk = L => 0.2 * off(L, 'forca') + 0.2 * off(L, 'curva') + 0.2 * off(L, 'velocidade') + 0.25 * off(L, 'drible') + 0.15 * off(L, 'posicionamento');
    const inf = L => 1 - 0.05 * Tatica.expulsos(L).length;                        // com um a menos, cada um cobre mais campo e rende menos
    const iu = inf(us), io = inf(op);
    return { force: c(off(us, 'forca') * iu), curve: c(off(us, 'curva') * iu), speed: c(off(us, 'velocidade') * iu), dribble: c(off(us, 'drible') * iu), pos: c(off(us, 'posicionamento') * iu),
             reflex: c(E(op.gk, 'reflexo')), mark: c(marc(op) * io), oatk: c(atk(op) * io), mdef: c((0.6 * marc(us) + 0.4 * E(us.gk, 'reflexo')) * iu) };
  },
  /**
   * Quantidade de lances jogáveis da partida: compara o overall do SEU ataque com o overall da DEFESA adversária (+ sorte,
   * sorteada uma vez por partida) e aplica a postura (ofensiva = mais lances, defensiva = menos). 2 a 10.
   */
  qtdLances(us, op, sorte = Rnd.r(-1.3, 1.3), postura = 'equilibrada') {
    const dif = us.ataque - op.defesa, mul = (Tatica.POSTURAS[postura] || Tatica.POSTURAS.equilibrada).lances;
    return Math.max(2, Math.min(10, Math.round((5 + dif * 0.22 + sorte) * mul)));
  },

  /* ----- Uniformes ----- */
  dist(h1, h2) { const a = Cores.rgb(h1), b = Cores.rgb(h2); return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); },
  NOMES_KIT: ['Titular', 'Reserva'],
  /** Uniforme i (0 = titular, 1 = reserva) do clube, no formato que os sprites usam. */
  kit(L, i) { const v = L.vis.kits[i] || L.vis.kits[0]; return { camisaPrimaria: v.a, camisaSecundaria: v.b, ...(v.c ? { camisaTerciaria: v.c } : {}), padrao: v.pad, calcao: v.cal, meiao: v.mei }; },
  /** Camisas parecidas demais para jogar uma contra a outra (mesma régua usada para os goleiros). */
  choque(k1, k2) { return this.dist(k1.camisaPrimaria, k2.camisaPrimaria) < 110; },
  /** Sugestão automática: mandante de titular; visitante de titular, ou de reserva se a titular confundir. */
  sugestao(casa, fora) { return { casa: 0, fora: this.choque(this.kit(casa, 0), this.kit(fora, 0)) && !this.choque(this.kit(casa, 0), this.kit(fora, 1)) ? 1 : 0 }; },
  GOLEIROS: ['#f97316', '#a3e635', '#22d3ee', '#f43f5e', '#facc15', '#a855f7'],
  kitGol(cor) { return { camisaPrimaria: cor, camisaSecundaria: '#111827', padrao: 'faixa', calcao: '#111827', meiao: cor, luva: '#f8fafc', mangaLonga: true, goleiro: true }; },
  /** Veste os dois times com os uniformes escolhidos (esc = { us: 0|1, op: 0|1 }); goleiros em cores diferentes dos dois. */
  vestir(us, op, esc = { us: 0, op: 0 }) {
    const ku = this.kit(us, esc.us), ko = this.kit(op, esc.op);
    us.kitJogo = ku; op.kitJogo = ko;                                          // placar da transmissão usa as cores do uniforme em campo
    const livres = this.GOLEIROS.filter(c => this.dist(c, ku.camisaPrimaria) > 110 && this.dist(c, ko.camisaPrimaria) > 110);
    us.kitGolJogo = this.kitGol(livres[1] || this.GOLEIROS[1]); op.kitGolJogo = this.kitGol(livres[0] || this.GOLEIROS[0]);
    this.pintar(us); this.pintar(op);
  },
  /** Aparência de TODO o elenco (reservas também, para entrarem já vestidos); quem está no gol usa a camisa de goleiro. */
  pintar(L) { for (const p of L.elenco) p.visual = this.visual(p, p.slotPos === 'GK' ? L.kitGolJogo : L.kitJogo); },
  visual(p, kit) {
    const a = p.aparencia || {}, gol = !!kit.goleiro;
    return { pele: a.pele, cabeloEstilo: Aparencia.ESTILOS.includes(a.cabeloEstilo) ? a.cabeloEstilo : 'curto', cabeloCor: a.cabeloCor, barba: !!a.barba,
             uniforme: { ...kit, chuteira: gol ? '#111827' : Aparencia.CHUTEIRAS[Aparencia.hash(p.nome) % Aparencia.CHUTEIRAS.length] } };
  },
};

/* ------------------------- Partidas entre bots (simulação) ------------------------- */
const Sim = {
  K: 0.05,                    // sensibilidade: cada ponto de overall de vantagem muda ~5% a média de gols
  BASE_CASA: 1.38, BASE_FORA: 1.12,   // média de gols por jogo (soma ~2,5, com mando de campo)
  media: { atk: 75, def: 74 },
  calibrar(Ls) { this.media = { atk: Elenco.mean(Ls, l => l.ataque), def: Elenco.mean(Ls, l => l.defesa) }; },
  /** Gols esperados de quem ataca (atk) contra quem defende (def). */
  lambda(atk, def, casa) {
    const l = (casa ? this.BASE_CASA : this.BASE_FORA) * Math.exp(this.K * ((atk - this.media.atk) - (def - this.media.def)));
    return Math.max(0.2, Math.min(4.5, l));
  },
  poisson(l) { const L = Math.exp(-l); let k = 0, p = 1; do { k++; p *= Math.random(); } while (p > L && k < 12); return k - 1; },
  /** Autor do gol: sorteio ponderado por posição (atacante > meia > zagueiro) e overall. */
  autor(L) {
    const w = { ST: 1.6, LW: 1.1, RW: 1.1, AM: 0.8, LM: 0.6, RM: 0.6, CM: 0.5, LWB: 0.25, RWB: 0.25, DM: 0.22, LB: 0.12, RB: 0.12, CB: 0.14, GK: 0 };
    const ps = Tatica.ativos(L.tit).map(p => ({ p, w: (w[p.slotPos] || 0.1) * Math.pow(p.ovr / 75, 4) * (0.7 + 0.3 * p.forca / 75) }));
    let r = Math.random() * ps.reduce((s, o) => s + o.w, 0);
    for (const o of ps) { r -= o.w; if (r <= 0) return o.p; }
    return ps[0].p;
  },
  /**
   * Joga uma partida (h = time da casa, a = visitante, como lineups). aj = { h, a }: pontos de ataque somados a cada lado
   * (postura do usuário quando ele só simula a partida). Devolve { hg, ag, g:[[minuto, 'h'|'a', autor]], cartoes: { clube: [{ nome, am, verm }] } }.
   */
  jogo(h, a, aj = {}) {
    const hg = Math.min(8, this.poisson(this.lambda(h.ataque + (aj.h || 0), a.defesa, true))), ag = Math.min(8, this.poisson(this.lambda(a.ataque + (aj.a || 0), h.defesa, false))), g = [];
    for (let i = 0; i < hg; i++) g.push([Rnd.i(1, 90), 'h', this.autor(h).nome]);
    for (let i = 0; i < ag; i++) g.push([Rnd.i(1, 90), 'a', this.autor(a).nome]);
    g.sort((u, v) => u[0] - v[0]);
    // Cartões do jogo simulado (amarelos acumulam, vermelho suspende), no mesmo formato da transmissão: valem para os DOIS times
    const cartoes = { [h.idx]: sortearCartoes(h.tit), [a.idx]: sortearCartoes(a.tit) };
    return { hg, ag, g, cartoes };
  },
};

/* ------------------------ Campeonato: calendário, tabela, save ------------------------ */
const Liga = {
  /** Divisão do campeonato em jogo ('A', 'B' ou 'C'): define o bônus de fôlego do elenco (fisico.js). Modo carreira muda isto antes de montar os elencos. */
  divisao: 'A',
  KEY: 'nst_liga_v1',
  S: null,          // estado salvo: { v, user, round, nomes, fx: [rodada][jogo] = { h, a, hg, ag, g }, tat: {form, postura, tit}, energia: {nome: %},
                    //                 disc: {clube: {nome: {am: amarelos acumulados, susp: jogos de suspensão}}}, les: {clube: {nome: {fora, tipo, grau, ret, n}}} (lesões, ver lesao.js) }
  avisoSusp: [],    // trocas automáticas da última rodada no seu time (suspenso sai, reserva entra), para o card da Central
  L: [],            // times (lineups) na ordem do JSON
  /** Monta os times a partir do JSON carregado e calibra a simulação (com as escalações padrão, todos descansados). */
  prepararDados() {
    if (Dados.divisao) this.divisao = Dados.divisao;                            // campeonato simples: a série é a do arquivo carregado
    const ano = ((Dados.json.campeonato || '').match(/\d{4}/) || [])[0]; if (ano) POT.ANO_PADRAO = +ano;   // ano da temporada: base da idade dos jogadores (cansaço e lesões)
    atribuirIds(Dados.json);                                                 // todo jogador do JSON ganha id estável (idempotente)
    this.L = Dados.json.clubes.map((c, i) => Elenco.montar(c, i)); Sim.calibrar(this.L);
  },

  /**
   * Turno e returno pelo método do círculo (tabela de Berger): n clubes -> 2(n-1) rodadas de n/2 jogos.
   * Mando alternado como no futebol de verdade: nenhum clube joga mais de DUAS seguidas em casa ou fora (nem na virada de turno),
   * cada um faz metade dos jogos em casa e o returno espelha o turno (mandos invertidos). O returno começa pelo espelho da 2ª rodada
   * e termina com o da 1ª: assim a virada não cria 3 jogos seguidos com o mesmo mando nem repete adversário em rodadas seguidas.
   */
  calendario(n) {
    const R = n - 1, emb = Gen.shuffle(Array.from({ length: n }, (_, i) => i)), turno = [];
    for (let r = 0; r < R; r++) {
      const rod = [r % 2 === 0 ? { h: R, a: r } : { h: r, a: R }];                 // o clube fixo do círculo alterna casa/fora a cada rodada
      for (let i = 1; i < n / 2; i++) {
        const x = (r + i) % R, y = (r - i + R) % R;
        rod.push(i % 2 === 1 ? { h: x, a: y } : { h: y, a: x });
      }
      turno.push(rod.map(j => ({ h: emb[j.h], a: emb[j.a] })));                     // embaralha quais clubes ocupam cada posição
    }
    const mk = j => ({ h: j.h, a: j.a, hg: null, ag: null, g: [] });
    const returno = turno.map(rd => rd.map(j => ({ h: j.a, a: j.h })));
    return [...turno, ...returno.slice(1), returno[0]].map(rd => rd.map(mk));
  },
  /** Maior sequência de jogos seguidos com o mesmo mando (casa ou fora) de qualquer clube na tabela. */
  maiorSequencia(fx, n) {
    let pior = 0;
    for (let t = 0; t < n; t++) {
      let run = 0, ult = null;
      for (const rd of fx) { const j = rd.find(f => f.h === t || f.a === t); if (!j) continue; const c = j.h === t; run = c === ult ? run + 1 : 1; ult = c; pior = Math.max(pior, run); }
    }
    return pior;
  },

  novo(user) {
    this.S = { v: 2, div: this.divisao, user, round: 0, nomes: this.L.map(l => l.nome), fx: this.calendario(this.L.length), les: {}, lesDias: true, disc: {}, criado: Date.now() };
    Tatica.carregar(this.L[user], this.S);                                     // escalação padrão, todos com 100% de energia
    this.aplicarDisciplina();
  },
  /* ----- Disciplina: cartões acumulados e suspensões (todos os clubes) ----- */
  /** Estado de disciplina (S.disc) é indexado pelo ID do jogador: { [id]: { am: amarelos acumulados, susp: jogos de suspensão } }. */
  /**
   * Marca em cada elenco quem está suspenso (p.suspenso), quantos amarelos acumula (p.amarelos) e quem está lesionado (p.lesionado), e tira os indisponíveis da escalação:
   * no seu clube, o titular suspenso dá lugar ao melhor reserva da posição (o resto da sua escalação não muda); os bots voltam
   * à escalação padrão e cobrem os suspensos do mesmo jeito. Salva o estado tático.
   */
  aplicarDisciplina() {
    this.avisoSusp = [];
    for (const L of this.L) {
      const d = this.S.disc || {};
      for (const p of L.elenco) { const r = d[chaveJ(p)]; p.suspenso = !!(r && r.susp > 0); p.amarelos = r ? r.am : 0; }
      Lesao.marcarElenco(this.S, L);                                       // lesionados (p.lesionado) também ficam de fora, como os suspensos
      if (L.idx === this.S.user) this.avisoSusp = Tatica.cobrirSuspensos(L);
      else { Tatica.escalar(L, Elenco.FORM, Tatica.auto(Elenco.FORM, L.elenco.filter(p => p.titular))); Tatica.cobrirSuspensos(L); }
    }
    this.salvarTatica();
  },
  /**
   * Fim da rodada: quem estava suspenso cumpriu (todos os clubes jogam toda rodada); depois entram os cartões desta partida:
   * expulsão = fora da próxima rodada (os amarelos que viraram vermelho não acumulam); amarelo soma 1 e o 3º em jogos
   * diferentes suspende da próxima rodada e zera a contagem. cartoes = { clube: [{ id, nome, am, verm }] }.
   */
  registrarCartoes(cartoes) {
    for (const r of Object.values(this.S.disc || {})) if (r.susp > 0) r.susp--;
    const d = this.S.disc || (this.S.disc = {});
    for (const lst of Object.values(cartoes || {})) {
      for (const c of lst) {
        const k = c.id || c.nome, r = d[k] || (d[k] = { am: 0, susp: 0 });
        if (c.verm) r.susp = 1;
        else if (c.am) { r.am++; if (r.am >= 3) { r.am = 0; r.susp = 1; } }
      }
    }
  },
  /** Grava o campeonato simples. No modo carreira (S.calendario) NÃO grava aqui (a carreira tem o save dela, no Armazem): só avisa o orquestrador. */
  salvar() {
    if (this.S && this.S.calendario) { if (this.aoSalvar) this.aoSalvar(); return; }
    try { localStorage.setItem(this.KEY, JSON.stringify(this.S)); } catch (_) {}
  },
  aoSalvar: null,       // modo carreira: chamado quando a tática/energia do usuário mudou (a ponte guarda na carreira)
  aoConcluir: null,     // modo carreira: chamado quando a partida do usuário (liga ou copa) termina em campo; recebe o jogo (fx)
  /*
   * Escalação salva x escalação da partida: substituições, formação e postura mudadas COM O JOGO ROLANDO valem só para aquele jogo.
   * No apito inicial a escalação salva é guardada aqui; até o fim, é ela que vai para o save, e no fim volta para o time.
   * `S` identifica o campeonato: se ele for remontado, a trava antiga deixa de valer.
   */
  travada: null,
  travarEscalacao() { this.travada = { S: this.S, tat: Tatica.serializar(this.L[this.S.user]) }; },
  escalacaoTravada() { return this.travada && this.travada.S === this.S ? this.travada.tat : null; },
  liberarEscalacao() { const t = this.escalacaoTravada(); this.travada = null; if (t) Tatica.restaurar(this.L[this.S.user], t); },
  /** Grava o estado tático do seu clube (formação, postura, titulares e energias) junto com o campeonato. */
  salvarTatica() {
    if (!this.S || !this.L[this.S.user]) return;
    const L = this.L[this.S.user];
    this.S.tat = this.escalacaoTravada() || Tatica.serializar(L); this.S.energia = Tatica.energias(L);
    this.salvar();
  },
  /**
   * Save v1 guardava disciplina, lesões, energia e escalação por NOME do jogador (dentro de cada clube). Converte para a chave de identidade
   * (id) usando os elencos já montados. Jogador que não for achado (saiu do JSON) é descartado; sem id, o nome continua valendo como chave.
   * Altera `o` no lugar e o marca como v2.
   */
  migrarV1(o) {
    const nomeParaChave = i => { const L = this.L[i], m = new Map(); if (L) for (const p of L.elenco) m.set(p.nome, chaveJ(p)); return m; };
    const disc = {}, les = {};
    for (const [i, mapa] of Object.entries(o.disc || {})) { const m = nomeParaChave(+i); for (const [nome, r] of Object.entries(mapa)) if (m.has(nome)) disc[m.get(nome)] = r; }
    for (const [i, mapa] of Object.entries(o.les || {})) { const m = nomeParaChave(+i); for (const [nome, r] of Object.entries(mapa)) if (m.has(nome)) les[m.get(nome)] = r; }
    const mu = nomeParaChave(o.user);
    if (o.energia) o.energia = Object.fromEntries(Object.entries(o.energia).filter(([n]) => mu.has(n)).map(([n, e]) => [mu.get(n), e]));
    if (o.tat && o.tat.tit) o.tat.tit = Object.fromEntries(Object.entries(o.tat.tit).map(([k, n]) => [k, mu.get(n) || n]));
    o.disc = disc; o.les = les; o.v = 2;
  },
  /** Lê o campeonato salvo; descarta se o elenco/JSON mudou de clubes ou o arquivo estiver corrompido. */
  carregar() {
    try {
      const s = localStorage.getItem(this.KEY); if (!s) return false;
      const o = JSON.parse(s), n = this.L.length;
      if (o && (o.div || 'A') !== this.divisao) return false;                  // save de outra série
      if (o && o.v === 1) this.migrarV1(o);                                    // save com chaves por NOME -> chaves por ID
      Lesao.migrarParaDias(o);                                                 // save com lesões contadas em jogos -> dias
      if (!o || o.v !== 2 || !Array.isArray(o.fx) || o.fx.length !== 2 * (n - 1) || o.fx.some(r => r.length !== n / 2) || o.nomes.join('|') !== this.L.map(l => l.nome).join('|') || !(o.user >= 0 && o.user < n)) return false;
      if (o.round === 0 && this.maiorSequencia(o.fx, n) > 2) o.fx = this.calendario(n);   // save antigo sem jogos: tabela nova
      this.S = o; delete o.base;                                               // temporada única não tem base: só o elenco principal (limpa saves antigos)
      Tatica.carregar(this.L[o.user], o);                          // save antigo sem tática: escalação padrão e 100% de energia
      this.aplicarDisciplina();                                                // save antigo sem disciplina: ninguém suspenso
      return true;
    } catch (_) { return false; }
  },
  /** Apaga o save e remonta os elencos (a escalação do clube antigo não pode sobrar na memória). */
  reiniciar() { try { localStorage.removeItem(this.KEY); } catch (_) {} this.S = null; if (Dados.json) this.prepararDados(); },
  /** Resumo do campeonato salvo para o menu (lido direto do localStorage, sem precisar dos elencos). null = não há save. */
  resumoSalvo() {
    try {
      const o = JSON.parse(localStorage.getItem(this.KEY) || 'null');
      if (!o || (o.v !== 1 && o.v !== 2) || !Array.isArray(o.fx) || !Array.isArray(o.nomes) || !o.nomes[o.user]) return null;
      // Classificação geral (mesmos critérios de tabela(): pontos, vitórias, saldo, gols pró, nome) para mostrar a posição no menu
      const t = o.nomes.map((nome, i) => ({ i, nome, P: 0, V: 0, GP: 0, GC: 0 }));
      for (const r of o.fx) for (const f of r) if (f.hg !== null) {
        const H = t[f.h], A = t[f.a];
        H.GP += f.hg; H.GC += f.ag; A.GP += f.ag; A.GC += f.hg;
        if (f.hg > f.ag) { H.V++; H.P += 3; } else if (f.hg < f.ag) { A.V++; A.P += 3; } else { H.P++; A.P++; }
      }
      t.sort((u, v) => v.P - u.P || v.V - u.V || (v.GP - v.GC) - (u.GP - u.GC) || v.GP - u.GP || u.nome.localeCompare(v.nome, 'pt-BR'));
      const pts = t.find(x => x.i === o.user).P, pos = t.findIndex(x => x.i === o.user) + 1;
      return { clube: o.nomes[o.user], div: o.div || 'A', rodada: Math.min(o.round + 1, o.fx.length), total: o.fx.length, pts, pos, acabou: o.round >= o.fx.length };
    } catch (_) { return null; }
  },
  get total() { return this.S.fx.length; },
  get acabou() { return this.S.round >= this.S.fx.length; },
  feito(f) { return f.hg !== null; },
  /** Jogo do usuário na rodada r (padrão: a rodada atual). */
  jogoDoUsuario(r = this.S.round) { return (this.S.fx[r] || []).find(f => f.h === this.S.user || f.a === this.S.user) || null; },

  /**
   * Prepara o campeonato de UMA divisão (A, B ou C) a partir do JSON dessa divisão ({ clubes: [{ nome, jogadores }] }, ex.: mundo.ligaJSON()).
   * Monta os elencos com o bônus de fôlego da divisão. Use antes de novoCarreira().
   */
  prepararDivisao(json, divisao) {
    Dados.json = json; Dados.divisao = null; this.divisao = divisao; this.prepararDados();
  },
  /**
   * MODO CARREIRA: começa o campeonato do usuário com o calendário e o estado de saúde do MUNDO. `liga` = { nomes, fx } de competicoes.js (fx
   * com nomes de clube); `saude` = mundo.saude, cujos mapas de lesões e cartões (por id de jogador) passam a ser os MESMOS do campeonato.
   * Com `S.calendario` ligado: as outras partidas são simuladas pelo calendário (saude.js), não por aqui; a recuperação de energia e das lesões
   * vem de Liga.passarDias() com os dias reais até o próximo jogo.
   */
  novoCarreira(user, liga, saude, tat = null) {
    this.S = { v: 2, user, round: 0, nomes: this.L.map(l => l.nome), fx: this.fixturesDeNomes(liga), les: saude.les, lesDias: true, disc: saude.disc, calendario: true, criado: Date.now(),
               energia: { ...saude.energia }, tat };
    const r = this.S.fx.findIndex(rd => rd.some(f => (f.h === user || f.a === user) && f.hg === null)); this.S.round = r < 0 ? this.S.fx.length : r;     // próxima rodada do usuário
    Tatica.carregar(this.L[user], this.S); this.aplicarDisciplina(); Base.iniciar();
  },
  /** Converte os jogos de competicoes.js (nomes de clube) para o formato do campeonato (índices). */
  fixturesDeNomes(liga) {
    const idx = new Map(this.L.map((l, i) => [l.nome, i]));
    return liga.fx.map(rd => rd.map(j => ({ h: idx.get(j.h), a: idx.get(j.a), hg: j.hg, ag: j.ag, g: j.g ? [...j.g] : [] })));
  },
  /** Copia os placares já jogados pelo calendário (competicoes.js) para a tabela do campeonato do usuário (menos o jogo do próprio usuário). */
  importarResultados(liga) {
    const idx = new Map(this.L.map((l, i) => [l.nome, i]));
    liga.fx.forEach((rd, k) => rd.forEach((j, n) => {
      const f = this.S.fx[k] && this.S.fx[k].find(x => x.h === idx.get(j.h) && x.a === idx.get(j.a)); if (!f || f.hg !== null || j.hg === null) return;
      f.hg = j.hg; f.ag = j.ag; f.g = j.g ? [...j.g] : [];
    }));
  },
  /**
   * Registra o resultado da partida do usuário e SIMULA os outros jogos da rodada (bots). Avança a rodada e salva.
   * g = gols [[minuto, 'h'|'a', autor]]; cartoes = cartões da partida do usuário (ver registrarCartoes). Devolve o índice da rodada.
   */
  concluirRodada(fx, hg, ag, g, cartoes = {}, ja = []) {
    if (fx.avulso) return this.concluirAvulso(fx, hg, ag, g, cartoes);
    const r = this.S.round; if (this.feito(fx)) return r;
    fx.hg = hg; fx.ag = ag; fx.g = g;
    if (this.S.calendario) {                                                 // modo carreira: os outros jogos vêm do calendário; aqui só o jogo do usuário
      const ids = new Set([...this.L[fx.h].elenco, ...this.L[fx.a].elenco].map(p => chaveJ(p)));
      registrarCartoesClube(this.S, Object.values(cartoes).flat(), ids);       // cada clube cumpre a suspensão no SEU jogo (não a cada rodada de todos)
      const opp = fx.h === this.S.user ? fx.a : fx.h;                          // lesões do adversário (bot) neste jogo; as do usuário já foram sorteadas na partida
      Lesao.rolarPartida(this.S, this.L[opp], p => Tatica.energiaMedia(p));
      this.S.round = r + 1; this.aplicarDisciplina();
      if (this.aoConcluir) this.aoConcluir(fx);
      return r;
    }
    const todos = { ...cartoes }, rolar = [];                                // cartões de TODOS os jogos da rodada (os dos bots vêm da simulação)
    for (const f of this.S.fx[r]) {
      if (f !== fx && !this.feito(f)) { const s = Sim.jogo(this.L[f.h], this.L[f.a]); f.hg = s.hg; f.ag = s.ag; f.g = s.g; Object.assign(todos, s.cartoes); }
      for (const i of [f.h, f.a]) if (!ja.includes(i)) rolar.push(i);        // `ja`: clubes cujas lesões já foram sorteadas (na transmissão ou na simulação do usuário)
    }
    this.S.round = r + 1;
    for (const i of rolar) Lesao.rolarPartida(this.S, this.L[i], p => Tatica.energiaMedia(p));   // lesões dos jogos simulados (bots), com o cansaço típico de um titular
    if (!this.S.calendario) Lesao.passarDias(this.S);                        // campeonato simples: a rodada passou, 7 dias (no modo carreira o calendário chama Liga.passarDias)
    this.registrarCartoes(todos); this.aplicarDisciplina();                 // suspensões e lesões viram indisponibilidade; escalações da próxima rodada (salva)
    return r;
  },
  /**
   * MODO CARREIRA, jogo de COPA do usuário em campo: monta o adversário (clube do mundo, `clube` = { nome, divisao, elenco }) como um time EXTRA no fim de
   * Liga.L e devolve o jogo avulso (mesmo formato dos jogos da liga, com `avulso: true`), pronto para Uniformes.abrir(fx) / startLeagueMatch(fx).
   * O time extra só existe durante a partida (removerAvulso). Não mexe na rodada da liga.
   */
  montarAvulso(clube, casa) {
    this.removerAvulso();
    const div = this.divisao; this.divisao = clube.divisao || 'A';                // o bônus de fôlego depende da divisão do adversário
    const idx = this.L.length; this.L.push(Elenco.montar({ nome: clube.nome, jogadores: clube.elenco }, idx)); this.divisao = div;
    this.L[idx].avulso = true; this.L[idx].estrangeiro = !!clube.estrangeiro;   // estrangeiro: elenco só para a partida (sem lesões/cartões guardados)
    const u = this.S.user;
    return (this.avulso = { h: casa ? u : idx, a: casa ? idx : u, hg: null, ag: null, g: [], avulso: true });
  },
  /** Tira o time extra do jogo de copa (a tabela e as telas da liga voltam a ter só os clubes da divisão). */
  removerAvulso() { while (this.L.length && this.L[this.L.length - 1].avulso) this.L.pop(); this.avulso = null; },
  /** Fim de um jogo de copa do usuário: placar, cartões dos dois clubes (suspensões) e lesões do adversário. Não avança a rodada da liga. */
  concluirAvulso(fx, hg, ag, g, cartoes = {}) {
    fx.hg = hg; fx.ag = ag; fx.g = g;
    const opp = fx.h === this.S.user ? fx.a : fx.h, fora = this.L[opp].estrangeiro;
    const ids = new Set((fora ? this.L[this.S.user].elenco : [...this.L[fx.h].elenco, ...this.L[fx.a].elenco]).map(p => chaveJ(p)));
    registrarCartoesClube(this.S, Object.values(cartoes).flat().filter(c => ids.has(c.id || c.nome)), ids);
    if (!fora) Lesao.rolarPartida(this.S, this.L[opp], p => Tatica.energiaMedia(p));
    this.aplicarDisciplina();
    if (this.aoConcluir) this.aoConcluir(fx);
    return -1;
  },
  /**
   * Dias de recuperação a aplicar ao fim da partida do usuário: 7 no campeonato simples (uma rodada por semana). No modo carreira
   * (S.calendario ligado) devolve null: quem recupera é o calendário, com os dias reais até o próximo jogo (Liga.passarDias).
   */
  diasDeRecuperacao() { return this.S && this.S.calendario ? null : 7; },
  /**
   * O calendário avançou `dias` dias até o próximo jogo do usuário: o elenco descansa proporcionalmente (3 dias = cerca de metade de uma semana),
   * as lesões do clube se aproximam da cura e a tática é salva. No modo carreira só o clube do usuário passa por aqui (os outros: saude.js).
   */
  passarDias(dias) {
    if (!this.S || dias <= 0) return;
    const eu = this.L[this.S.user];
    Tatica.recuperarDias(eu, dias);
    Lesao.passarDias(this.S, dias, this.S.calendario ? new Set(eu.elenco.map(p => chaveJ(p))) : null);
    this.aplicarDisciplina(); Tatica.recalc(eu); this.salvarTatica();
  },
  /** Joga a partida do usuário só por simulação (sem entrar no campo): a postura pesa no placar e os titulares se desgastam. */
  simularUsuario() {
    const fx = this.jogoDoUsuario(); if (!fx) return -1;
    const u = this.S.user, eu = this.L[u], P = Tatica.POSTURAS[eu.postura] || Tatica.POSTURAS.equilibrada, casa = fx.h === u;
    const s = Sim.jogo(this.L[fx.h], this.L[fx.a], casa ? { h: P.simEu, a: P.simEle } : { h: P.simEle, a: P.simEu });
    Lesao.rolarPartida(this.S, eu, p => Math.max(0, p.energia - Tatica.gastoPorMin(p, eu.postura) * 45), Math.random, { ritmos: { [u]: P.ritmo } });   // lesões do SEU time (energia média do jogo)
    Tatica.desgastar(eu, eu.postura, 90, false); const dr = this.diasDeRecuperacao(); if (dr !== null) Tatica.recuperarDias(eu, dr); Tatica.recalc(eu); this.salvarTatica();
    return this.concluirRodada(fx, s.hg, s.ag, s.g, s.cartoes, [u]);
  },
  /** Classificação: Pontos, Vitórias, Saldo de Gols, Gols Pró (e nome, só para não oscilar). */
  tabela() {
    const t = this.L.slice(0, this.S.nomes.length).map((l, i) => ({ i, P: 0, J: 0, V: 0, E: 0, D: 0, GP: 0, GC: 0, SG: 0 }));      // (o adversário avulso de uma copa não entra na tabela)
    for (const rod of this.S.fx) for (const f of rod) {
      if (!this.feito(f)) continue;
      const H = t[f.h], A = t[f.a];
      H.J++; A.J++; H.GP += f.hg; H.GC += f.ag; A.GP += f.ag; A.GC += f.hg;
      if (f.hg > f.ag) { H.V++; A.D++; H.P += 3; } else if (f.hg < f.ag) { A.V++; H.D++; A.P += 3; } else { H.E++; A.E++; H.P++; A.P++; }
    }
    for (const x of t) x.SG = x.GP - x.GC;
    return t.sort((u, v) => v.P - u.P || v.V - u.V || v.SG - u.SG || v.GP - u.GP || this.L[u.i].nome.localeCompare(this.L[v.i].nome, 'pt-BR'));
  },
  /** Artilharia: soma os gols de todas as partidas (derivada do histórico, por isso nunca fica fora de sincronia). */
  artilharia() {
    const mapa = new Map();
    for (const rod of this.S.fx) for (const f of rod) for (const [, lado, nome] of f.g) {
      const clube = lado === 'h' ? f.h : f.a, k = clube + '|' + nome, o = mapa.get(k) || { clube, nome, gols: 0 };
      o.gols++; mapa.set(k, o);
    }
    return [...mapa.values()].sort((u, v) => v.gols - u.gols || this.L[u.clube].nome.localeCompare(this.L[v.clube].nome, 'pt-BR') || u.nome.localeCompare(v.nome, 'pt-BR'));
  },
  /** Últimos n resultados de um clube ('V' | 'E' | 'D'), do mais antigo ao mais recente. */
  forma(i, n = 5) {
    const r = [];
    for (const rod of this.S.fx) for (const f of rod) {
      if (!this.feito(f) || (f.h !== i && f.a !== i)) continue;
      const pro = f.h === i ? f.hg : f.ag, contra = f.h === i ? f.ag : f.hg;
      r.push(pro > contra ? 'V' : pro < contra ? 'D' : 'E');
    }
    return r.slice(-n);
  },
};

/* =============================================================================
   TELAS DO CAMPEONATO: ESCOLHA DO CLUBE E CENTRAL DO CAMPEONATO
   Só HTML/CSS por cima do jogo (nada de canvas aqui). Enquanto uma delas está aberta, game.menuOpen = true (o relógio não anda).
   ============================================================================= */
const $id = id => document.getElementById(id);
const esc = Clubes.esc;
const kit = (v, cls = '') => miniCamisa(v).replace('class="pf-kit"', `class="pf-kit ${cls}"`);   // mini-camisa pixel art do clube (cores reais)
const strip = v => `<i class="strip2" style="--a:${v.a};--b:${v.b}"></i>`;
const nomeDe = i => `<span class="full">${esc(Liga.L[i].nome)}</span><span class="sg">${esc(Liga.L[i].sg)}</span>`;

/* ------------------------------- Escolha do clube ------------------------------- */
const Escolha = {
  el: $id('pick'), body: $id('pk-body'), go: $id('pk-go'), info: $id('pk-sel'), sel: null,
  aberta() { return this.el.classList.contains('show'); },
  ocultar() { this.el.classList.remove('show'); },
  abrir() { Central.ocultar(); $id('menu').classList.remove('show'); game.menuOpen = true; game.input.cancel(); this.el.classList.add('show'); this.el.scrollTop = 0; },
  /** Botões Série A / B / C (marca a série carregada). */
  series() {
    $id('pk-series').innerHTML = ['A', 'B', 'C'].map(d => `<button type="button" class="cr-pill${Dados.divisao === d ? ' on' : ''}" data-serie="${d}" aria-pressed="${Dados.divisao === d}">Série ${d}</button>`).join('');
  },
  /** Troca a série antes de começar: carrega o arquivo dela e remonta a lista de clubes (o save, se houver, não é tocado aqui). */
  async trocar(divisao) {
    if (divisao === Dados.divisao && Dados.json) return;
    this.carregando(divisao);
    const ok = await Dados.carregar(divisao);
    if (Dados.divisao !== divisao || !this.aberta()) return;                    // a pessoa já escolheu outra série ou saiu da tela
    if (!ok) return this.erroDados();
    Liga.prepararDados(); this.mostrar();
  },
  /** Lista os 20 clubes (do mais forte ao mais fraco pelo overall médio dos titulares). */
  mostrar() {
    this.abrir(); this.sel = null; this.go.disabled = true; this.info.textContent = 'Toque em um clube para escolher'; this.series();
    const ordem = Liga.L.slice().sort((a, b) => b.ovr - a.ovr);
    this.body.innerHTML = `<div class="pk-grid">${ordem.map((L, k) => `
      <button type="button" class="pk-card" data-i="${L.idx}" style="--a:${L.vis.a};--b:${L.vis.b};--i:${k}" aria-pressed="false">
        <span class="pk-rank">${k + 1}º</span>
        <span class="pk-kit">${kit(L.vis, '')}</span>
        <span class="pk-id"><b class="pk-n">${esc(L.nome)}</b><i class="pk-sg">${esc(L.sg)}</i></span>
        <span class="pk-ovr"><b>${L.ovr.toFixed(1)}</b><small>OVR</small></span>
        <span class="pk-st"><span>Ataque <b>${Math.round(L.ataque)}</b></span><span>Defesa <b>${Math.round(L.defesa)}</b></span></span>
      </button>`).join('')}</div>`;
  },
  escolher(i) {
    this.sel = i; const L = Liga.L[i], craque = L.tit.slice().sort((a, b) => b.ovr - a.ovr)[0];
    for (const b of this.body.querySelectorAll('.pk-card')) { const on = +b.dataset.i === i; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
    this.info.innerHTML = `<b>${esc(L.nome)}</b> · OVR ${L.ovr.toFixed(1)} · craque ${esc(craque.nome)} (${craque.ovr})`;
    this.go.disabled = false;
  },
  iniciar() { if (this.sel === null) return; Liga.novo(this.sel); this.ocultar(); Central.mostrar(); },
  carregando(divisao) { this.abrir(); this.sel = null; this.go.disabled = true; this.info.textContent = ''; this.series(); this.body.innerHTML = `<p class="lg-msg">Carregando elencos da Série ${divisao}...</p>`; },
  /** Sem o JSON (ex.: página aberta direto do disco): pede o arquivo uma vez; a cópia fica guardada no navegador. */
  erroDados() {
    this.abrir(); this.sel = null; this.go.disabled = true; this.info.textContent = ''; this.series();
    this.body.innerHTML = `<div class="lg-card"><h3>Elencos não encontrados</h3><div class="lg-pad">
      <p class="lg-msg">Não consegui abrir <b>${Dados.URL}</b> ao lado do jogo. Se você abriu o <b>index.html</b> direto da pasta, o navegador bloqueia a leitura.
      Escolha o arquivo uma vez (ele fica guardado neste navegador) ou rode o jogo por um servidor local / GitHub Pages.</p>
      <label class="btn" for="pk-file">Escolher ${Dados.URL}</label><input id="pk-file" type="file" accept=".json,application/json" hidden>
      <p class="lg-msg" id="pk-err"></p>
      <button type="button" class="btn alt sm" data-a="menu">Voltar ao menu</button></div></div>`;
  },
};
Escolha.el.addEventListener('click', e => {
  const s = e.target.closest('[data-serie]'); if (s) return Escolha.trocar(s.dataset.serie);
  const c = e.target.closest('.pk-card'); if (c) return Escolha.escolher(+c.dataset.i);
  if (e.target.closest('#pk-go')) return Escolha.iniciar();
  if (e.target.closest('[data-a="menu"]')) openMenu();
});
Escolha.el.addEventListener('change', async e => {
  if (e.target.id !== 'pk-file') return;
  const f = e.target.files[0]; if (!f) return;
  if (!Dados.usarTexto(await f.text())) { $id('pk-err').textContent = 'Arquivo inválido: preciso de 20 clubes com 11 titulares cada.'; return; }
  Liga.prepararDados(); if (Liga.carregar()) Central.mostrar(); else Escolha.mostrar();
});

/* ------------------------------- Central do Campeonato ------------------------------- */
const Central = {
  el: $id('liga'), ver: 0, armado: null, aba: 'jogo',   // aba aberta da Central (só apresentação)
  aberta() { return this.el.classList.contains('show'); },
  ocultar() { this.el.classList.remove('show'); },
  /** A partida do usuário nesta rodada já está rolando (dá para retomar sem perder o placar). */
  emAndamento() { const fx = Liga.jogoDoUsuario(); return !!(fx && game.lineups && game.match && !game.match.over && game.match.fx === fx); },
  aoCarreira: null,   // modo carreira: a ponte põe aqui a função que abre o painel do manager (a Central do campeonato simples não é usada)
  mostrar() {
    if (Liga.S && Liga.S.calendario && this.aoCarreira) return this.aoCarreira();
    Escolha.ocultar(); $id('menu').classList.remove('show'); game.menuOpen = true; game.input.cancel();
    this.ver = Liga.acabou ? Liga.total - 1 : Math.max(0, Liga.S.round - 1);       // placar: última rodada concluída (ou a 1ª, antes de jogar)
    this.el.classList.add('show'); this.render(); this.el.scrollTop = 0;
  },
  jogar() {
    const fx = Liga.jogoDoUsuario(); if (!fx) return;
    if (this.emAndamento()) { this.ocultar(); game.menuOpen = false; game.input.cancel(); return; }   // retomar: uniformes já escolhidos
    Uniformes.abrir(fx);                                                                              // antes de cada partida: escolher os uniformes
  },
  simular() { if (this.emAndamento() || Liga.acabou) return; Liga.simularUsuario(); this.mostrar(); },

  /* ----- Desenho (Etapa 2: tema de estádio; classes pf-* em css/liga.css). Os cliques usam data-a (play, sim, menu, tat, reset, prev, next). ----- */
  render() {
    const S = Liga.S, me = Liga.L[S.user], tab = Liga.tabela(), pos = i => tab.findIndex(t => t.i === i) + 1;
    const fx = Liga.jogoDoUsuario(), and = this.emAndamento(), fim = Liga.acabou, feitas = Math.min(S.round, Liga.total);
    const jogou = tab.find(t => t.i === S.user).J > 0, rodada = fim ? Liga.total : S.round + 1;
    const nomeCamp = (Dados.json && Dados.json.campeonato) || 'Campeonato', ano = (nomeCamp.match(/\d{4}/) || [''])[0];
    const titulo = `Brasileirão Série ${Liga.divisao}`;
    const taca = '<svg class="pf-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10v5a5 5 0 0 1-10 0z"/><path d="M7 5H3v2a4 4 0 0 0 4 4M17 5h4v2a4 4 0 0 1-4 4"/><path d="M12 13v4M8 21h8M9 17h6v4H9z"/></svg>';
    const camisa = '<svg class="pf-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3 3 6 1 11l4 2 1-2v10h12V11l1 2 4-2-2-5-5-3c-1 2-7 2-8 0z"/></svg>';
    const apito = '<svg class="pf-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="14" r="5"/><path d="M11 9h11v5h-8M4 6 2 4M8 6V3"/></svg>';
    // Um quadrado por rodada: verde = vitória, branco = empate, vermelho = derrota (resultado do SEU jogo naquela rodada); vazio = ainda por jogar
    const resRod = k => { const f = Liga.jogoDoUsuario(k); if (!f || !Liga.feito(f)) return ''; const pro = f.h === Liga.S.user ? f.hg : f.ag, contra = f.h === Liga.S.user ? f.ag : f.hg; return pro > contra ? 'v' : pro < contra ? 'd' : 'e'; };
    const NOME_RES = { v: 'vitória', e: 'empate', d: 'derrota' };
    const barra = Array.from({ length: Liga.total }, (_, k) => { const r = resRod(k); return `<i class="${r ? 'r-' + r : ''}${k === Liga.S.round && !fim ? ' now' : ''}" title="Rodada ${k + 1}${r ? ': ' + NOME_RES[r] : ''}"></i>`; }).join('');

    let prox = '';
    if (fx) {
      const casa = fx.h === S.user, op = Liga.L[casa ? fx.a : fx.h];
      prox = `<div class="pf-nextstrip" aria-label="Próximo confronto">
        <div class="pf-nextstrip__top"><span class="pf-nextstrip__lbl">${and ? 'Em andamento' : 'Próximo'} · <b>Rodada ${rodada}</b></span>
          <span class="pf-venue${casa ? '' : ' pf-venue--away'}"><i></i>${casa ? 'Em casa' : 'Fora de casa'}</span></div>
        <div class="pf-nextstrip__vs">${kit(me.vis, 'pf-kit--md')}<b>${esc(me.sg)}</b><span class="pf-nextstrip__x">×</span><b>${esc(op.sg)}</b>${kit(op.vis, 'pf-kit--md')}<em>${esc(op.nome)}</em></div></div>
        <div class="pf-hubhead__acts${and ? ' pf-hubhead__acts--one' : ''}">
          <button class="pf-btn pf-btn--play" id="liga-jogar" type="button" data-a="play"><span class="pf-btn__lbl">${and ? 'Retomar partida' : 'Jogar partida'}</span></button>
          ${and ? '' : `<button class="pf-btn-alt pf-btn-alt--amber" id="liga-simular" type="button" data-a="sim" aria-label="Simular minha partida">${apito}Simular</button>`}
        </div>`;
    }
    const final = fim ? this.final(tab, pos) : '';
    const meu = tab.find(t => t.i === S.user);
    this.el.innerHTML = `<main class="pf-cr pf-cr--central">
      <div class="pf-cr-head">${topo(`Temporada${ano ? ' ' + ano : ''}`)}${cartaoClube({ visual: me.vis, nome: me.nome,
        linha: `${esc(titulo)} · ${jogou ? pos(me.idx) + 'º lugar' : 'estreia'} · <b>${fim ? 'Encerrado' : `Rodada ${rodada} de ${Liga.total}`}</b>`,
        fundos: [['Pontos', `${meu.P}`], ['OVR do time', me.ovr.toFixed(1).replace('.', ',')]] })}</div>
      <div class="pf-cr-body"><div class="pf-wrap"><div class="pf-hubgrid">
        <div class="pf-a-head"><div class="pf-stack"><section class="pf-panel pf-prox" aria-labelledby="h-club">
          ${cabeca('gold', taca, fim ? 'Temporada encerrada' : 'Próxima partida', `Série ${Liga.divisao}`, 'h-club')}
          <div class="pf-prox__body">
            <div class="pf-round"><div class="pf-round__lbl">${fim ? 'Campeonato encerrado · ' : 'Rodada '}<b>${fim ? Liga.total : rodada}</b> de ${Liga.total}</div>
              <div class="pf-round__bar" style="grid-template-columns:repeat(${Liga.total},1fr)" role="progressbar" aria-valuemin="0" aria-valuemax="${Liga.total}" aria-valuenow="${feitas}" aria-label="Progresso da temporada">${barra}</div></div>
            ${prox}
          </div></section>${final}</div></div>
        <div class="pf-a-team">${this.equipe(me)}</div>
        <div class="pf-a-table"><section class="pf-panel pf-table" aria-labelledby="h-table">
          <header class="pf-panel__head pf-panel__head--green"><h2 id="h-table">${taca}Classificação</h2><span class="pf-panel__tag">Série ${Liga.divisao}</span></header>
          ${this.classificacao(tab)}</section></div>
        <div class="pf-a-res"><section class="pf-panel" aria-labelledby="h-res">${this.placar()}</section></div>
        <div class="pf-a-sc"><section class="pf-panel pf-scorers" aria-labelledby="h-sc">${this.artilharia()}</section></div>
      </div></div></div>
    </main>`;
    Som.atualizarBotoes();
  },

  /** Gerenciamento do time: prévia tática (11 titulares reais no campo), formação, OVR e setores. Abre Tática & Elenco. */
  equipe(L) {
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
    const alerta = Painel.alertas();
    return `<section class="pf-panel pf-team" aria-labelledby="h-team">
      <header class="pf-panel__head pf-panel__head--ice"><h2 id="h-team">${'<svg class="pf-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3 3 6 1 11l4 2 1-2v10h12V11l1 2 4-2-2-5-5-3c-1 2-7 2-8 0z"/></svg>'}Gerenciamento do time</h2></header>
      <div class="pf-team__body">
        <svg class="pf-formpitch" viewBox="0 0 200 120" shape-rendering="crispEdges" role="img" aria-label="Formação ${esc(L.form)} com os 11 titulares">${faixas}
          <path d="M100 2v116M2 2h196v116H2z" fill="none" stroke="#F8FAFC" stroke-opacity=".55" stroke-width="1.5"/><circle cx="100" cy="60" r="14" fill="none" stroke="#F8FAFC" stroke-opacity=".55" stroke-width="1.5"/>
          <path d="M2 30h24v60H2M198 30h-24v60h24" fill="none" stroke="#F8FAFC" stroke-opacity=".55" stroke-width="1.5"/>${dots}</svg>
        <div class="pf-team__stats">
          <div class="pf-formbox"><span class="pf-formbox__lbl">Formação</span><b class="pf-formbox__v">${esc(L.form)}</b></div>
          <div class="pf-ovr"><span class="pf-ovr__lbl">OVR</span><b class="pf-ovr__v">${L.ovr.toFixed(1)}</b></div>
          <div class="pf-sectors"><div class="pf-sector"><span>Ataque</span><b>${Math.round(L.ataque)}</b></div><div class="pf-sector"><span>Meio</span><b>${Math.round(meio)}</b></div><div class="pf-sector"><span>Defesa</span><b>${Math.round(L.defesa)}</b></div></div>
        </div>
        <p class="pf-team__alert${R.improv || R.cansados ? ' is-warn' : ''}">${alerta}</p>
        <button class="pf-btn-alt pf-btn-alt--ice" id="liga-tatica" type="button" data-a="tat">${'<svg class="pf-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3 3 6 1 11l4 2 1-2v10h12V11l1 2 4-2-2-5-5-3c-1 2-7 2-8 0z"/></svg>'}Escalação &amp; Tática</button>
      </div></section>`;
  },

  /** Zona da posição k (0 = líder) conforme a série: A (G4, G6, Z4), B (acesso, Z4), C (acesso). */
  zona(k, n) {
    const d = Liga.divisao;
    if (k < 4) return 'g4';
    if (d === 'A' && k < 6) return 'g6';
    return d !== 'C' && k >= n - 4 ? 'z4' : 'n';
  },
  /** Tabela completa (20 times): zonas da série e destaque do clube do usuário. */
  classificacao(tab) {
    const n = tab.length, u = Liga.S.user;
    const rows = tab.map((t, k) => {
      const L = Liga.L[t.i], z = this.zona(k, n), eu = t.i === u;
      return `<li class="pf-tr${eu ? ' is-me' : ''}" style="--i:${k}" tabindex="0" aria-label="${k + 1}º ${esc(L.nome)}, ${t.P} ponto${t.P === 1 ? '' : 's'}"${eu ? ' aria-current="true"' : ''}>
        <span class="pf-td pf-pos pf-pos--${z}">${k + 1}</span>
        <span class="pf-td pf-club">${kit(L.vis, 'pf-kit--sm')}<b class="pf-club__code">${esc(L.sg)}</b><span class="pf-club__name">${esc(L.nome)}</span></span>
        <span class="pf-td pf-pts">${t.P}</span><span class="pf-td">${t.J}</span><span class="pf-td">${t.V}</span>
        <span class="pf-td pf-x">${t.E}</span><span class="pf-td pf-x">${t.D}</span><span class="pf-td pf-x">${t.GP}</span><span class="pf-td pf-x">${t.GC}</span>
        <span class="pf-td">${t.SG > 0 ? '+' : ''}${t.SG}</span></li>`;
    }).join('');
    const sw = (z, t) => `<span><i class="pf-sw pf-sw--${z}"></i>${t}</span>`;
    const legenda = Liga.divisao === 'A' ? sw('g4', 'G4 · Libertadores') + sw('g6', 'G6') + sw('z4', 'Z4 · Rebaixamento')
      : Liga.divisao === 'B' ? sw('g4', 'G4 · Acesso à Série A') + sw('z4', 'Z4 · Rebaixamento') : sw('g4', 'G4 · Acesso à Série B');
    return `<div class="pf-legend" aria-label="Legenda das zonas">${legenda}</div>
      <div class="pf-th" aria-hidden="true"><span>#</span><span>Clube</span><span>Pts</span><span>J</span><span>V</span><span class="pf-x">E</span><span class="pf-x">D</span><span class="pf-x">GP</span><span class="pf-x">GC</span><span>SG</span></div>
      <ol class="pf-tbody">${rows}</ol>`;
  },

  /** Troca de rodada: redesenha SÓ o painel "Placar da rodada" (o resto da Central, a rolagem e as animações não são tocados). */
  atualizarPlacar() {
    const sec = this.el.querySelector('.pf-a-res > section');
    if (!sec) return this.render();
    const foco = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.a : null;
    sec.innerHTML = this.placar();
    if (foco) { const b = sec.querySelector(`[data-a="${foco}"]:not([disabled])`); if (b) b.focus({ preventScroll: true }); }   // o teclado continua na seta usada
  },
  /** Placar da rodada (com os autores dos gols); as setas navegam entre as rodadas (data-a prev / next). */
  placar() {
    const r = this.ver, rod = Liga.S.fx[r].slice(), u = Liga.S.user;
    rod.sort((a, b) => (b.h === u || b.a === u) - (a.h === u || a.a === u));
    const gols = (f, lado) => {
      const m = new Map(); for (const [min, l, nome] of f.g) if (l === lado) m.set(nome, [...(m.get(nome) || []), min + "'"]);
      return [...m].map(([n, ms]) => `${esc(Elenco.falado(n))} ${ms.join(' ')}`).join('<br>');
    };
    const rows = rod.map((f, k) => {
      const done = Liga.feito(f), mine = f.h === u || f.a === u, H = Liga.L[f.h], A = Liga.L[f.a];
      return `<li class="pf-resitem"><div class="pf-res${mine ? ' is-me' : ''}" style="--i:${k}">
        <span class="pf-res__t${done && f.hg > f.ag ? ' is-win' : ''}">${kit(H.vis, 'pf-kit--sm')}<b class="pf-club__code">${esc(H.sg)}</b></span>
        <span class="pf-res__s${done ? '' : ' is-pend'}">${done ? `${f.hg}<em>x</em>${f.ag}` : '<em>x</em>'}</span>
        <span class="pf-res__t pf-res__t--a${done && f.ag > f.hg ? ' is-win' : ''}"><b class="pf-club__code">${esc(A.sg)}</b>${kit(A.vis, 'pf-kit--sm')}</span></div>
        ${done && f.g.length ? `<div class="pf-res__g"><span>${gols(f, 'h')}</span><span>${gols(f, 'a')}</span></div>` : ''}</li>`;
    }).join('');
    const jogada = Liga.S.round > r;
    return `<header class="pf-panel__head pf-panel__head--ink"><h2 id="h-res">${'<svg class="pf-ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>'}Placar da rodada</h2></header>
      <div class="pf-resnav"><button type="button" class="pf-btn-alt" data-a="prev" ${r === 0 ? 'disabled' : ''} aria-label="Rodada anterior">‹</button>
        <div class="pf-resnav__t">Rodada ${r + 1}<small>${jogada ? 'encerrada' : r === Liga.S.round ? 'a jogar' : 'a disputar'}</small></div>
        <button type="button" class="pf-btn-alt" data-a="next" ${r >= Liga.total - 1 ? 'disabled' : ''} aria-label="Próxima rodada">›</button></div>
      <ul class="pf-reslist">${rows}</ul>`;
  },

  artilharia() {
    const a = Liga.artilharia().slice(0, 10);
    const cab = `<header class="pf-panel__head pf-panel__head--gold"><h2 id="h-sc">${'<svg class="pf-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="m12 7.5 4 2.9-1.5 4.6h-5L8 10.4z"/></svg>'}Artilharia</h2><span class="pf-panel__tag">Top 10</span></header>`;
    if (!a.length) return `${cab}<p class="pf-msg">Nenhum gol marcado ainda.</p>`;
    return `${cab}<ol class="pf-sclist">${a.map((o, k) => {
      const L = Liga.L[o.clube];
      return `<li class="pf-sc${o.clube === Liga.S.user ? ' is-me' : ''}" style="--i:${k}"><span class="pf-sc__pos">${k + 1}</span>
        <span class="pf-sc__who">${kit(L.vis, 'pf-kit--sm')}<b>${esc(o.nome)}</b><em>${esc(L.sg)}</em></span><span class="pf-sc__g">${o.gols}</span></li>`;
    }).join('')}</ol>`;
  },

  final(tab, pos) {
    const camp = Liga.L[tab[0].i], eu = pos(Liga.S.user), art = Liga.artilharia()[0];
    const d = Liga.divisao, z = this.zona(eu - 1, tab.length);
    const feito = z === 'z4' ? `Rebaixado para a Série ${d === 'A' ? 'B' : 'C'}.` : z === 'g4' ? (d === 'A' ? 'Vaga na Libertadores!' : `Acesso à Série ${d === 'B' ? 'A' : 'B'} conquistado!`) : '';
    return `<section class="pf-panel pf-final"><header class="pf-panel__head pf-panel__head--gold"><h2>Campeonato encerrado</h2></header><div class="pf-final__body">
      <p>Campeão: <b>${esc(camp.nome)}</b>${tab[0].i === Liga.S.user ? ' (você!)' : ''}. Seu clube terminou em <b>${eu}º</b> lugar com ${tab[eu - 1].P} pontos.${feito ? ` <b>${feito}</b>` : ''}</p>
      ${art ? `<p>Artilheiro: <b>${esc(art.nome)}</b> (${esc(Liga.L[art.clube].nome)}), ${art.gols} gols.</p>` : ''}</div></section>`;
  },
};
Central.el.addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b || b.disabled) return;
  switch (b.dataset.a) {
    case 'play': Central.jogar(); break;
    case 'sim': Central.simular(); break;
    case 'menu': openMenu(); break;
    case 'tat': Painel.abrir('central'); break;
    case 'aba':                                                       // troca de aba sem refazer a tela (mantém a rolagem)
      Central.aba = b.dataset.aba;
      Central.el.querySelectorAll('.lg-tab').forEach(t => t.classList.toggle('on', t === b));
      Central.el.querySelectorAll('.lg-pane').forEach(p => p.classList.toggle('on', p.dataset.aba === Central.aba));
      break;
    case 'prev': Central.ver = Math.max(0, Central.ver - 1); Central.atualizarPlacar(); break;
    case 'next': Central.ver = Math.min(Liga.total - 1, Central.ver + 1); Central.atualizarPlacar(); break;
  }
});

/* ------------------------------- Uniformes da partida ------------------------------- */
/** Antes de cada partida do campeonato: o usuário escolhe o uniforme (titular/reserva) do seu time e do adversário. */
const Uniformes = {
  el: $id('kits'), fx: null, esc: null,
  aberta() { return this.el.classList.contains('show'); },
  ocultar() { this.el.classList.remove('show'); },
  /** Volta da tela Tática & Elenco aberta no pré-jogo (as escolhas de uniforme continuam as mesmas). */
  reabrir() { if (!this.fx) return Central.mostrar(); this.el.classList.add('show'); game.menuOpen = true; game.input.cancel(); },
  abrir(fx) {
    const u = Liga.S.user, casa = fx.h === u, us = Liga.L[u], op = Liga.L[casa ? fx.a : fx.h], sug = Elenco.sugestao(Liga.L[fx.h], Liga.L[fx.a]);
    this.fx = fx; this.esc = { us: casa ? sug.casa : sug.fora, op: casa ? sug.fora : sug.casa };
    Central.ocultar(); this.el.classList.add('show'); this.el.scrollTop = 0; game.menuOpen = true; game.input.cancel();
    this.render(us, op, casa);
  },
  /** Boneco do jogo (o craque do time) vestindo o uniforme, desenhado pelo mesmo renderizador do campo. */
  boneco(cv, L, kit) {
    const p = L.tit.filter(q => q.slotPos !== 'GK').sort((a, b) => b.ovr - a.ovr)[0], dpr = Math.min(window.devicePixelRatio || 1, 3);
    const w = cv.clientWidth || 88, h = cv.clientHeight || 104; cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    const ctx = cv.getContext('2d'), s = (h * dpr) / (Sprites.H * Sprites.PX) * 0.95;
    ctx.setTransform(s, 0, 0, s, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
    const j = { x: (w * dpr / s) / 2, y: (h * dpr / s) * 0.83 - Sprites.PES_DY, facing: Math.PI / 2, visual: Elenco.visual(p, kit), estadoAnim: Object.assign(Visual.novoEstado(), { dir: 4 }) };   // dir 4 = de frente para a câmera
    desenharJogador(ctx, j);
  },
  render(us, op, casa) {
    // Cada time mostra as DUAS opções de uniforme (camisa + calção + meião reais do clube) num boneco grande desenhado pelo renderizador do campo.
    const OPC = [['1 · Titular', 'Mandante'], ['2 · Reserva', 'Visitante']];
    const lado = (L, k, quem, mando) => `<section class="kt-time" data-lado="${k}">
        <h3>${strip(L.vis)}<b>${esc(L.nome)}</b><small>${quem}</small><em class="kt-mando kt-mando--${mando === 'Mandante' ? 'h' : 'a'}">${mando}</em></h3>
        <div class="kt-ops">${[0, 1].map(i => { const v = Elenco.kit(L, i); return `<button type="button" class="kt-op" data-lado="${k}" data-i="${i}" aria-pressed="false" aria-label="${esc(L.nome)}: uniforme ${OPC[i][0]} / ${OPC[i][1]}">
          <canvas class="kt-cv" data-lado="${k}" data-i="${i}" aria-hidden="true"></canvas>
          <span class="kt-n">${OPC[i][0]} <small>/ ${OPC[i][1]}</small></span>
          <span class="kt-c">${[['Camisa', v.camisaPrimaria], ['Calção', v.calcao], ['Meião', v.meiao]].map(([r, c]) => `<span class="kt-sw"><i style="background:${c || '#F8FAFC'}"></i>${r}</span>`).join('')}</span></button>`; }).join('')}</div>
      </section>`;
    this.el.innerHTML = `<div class="lg-wrap kt-wrap">
      <header class="kt-head"><span class="lg-eyebrow">Rodada ${Liga.S.round + 1}</span><h2>Uniformes da <span>partida</span></h2></header>
      <div class="kt-grid">${(() => { const meu = lado(us, 'us', 'Seu time', casa ? 'Mandante' : 'Visitante'), deles = lado(op, 'op', 'Adversário', casa ? 'Visitante' : 'Mandante');
        return casa ? meu + deles : deles + meu; })()}</div>                                    <!-- mandante sempre à esquerda, visitante à direita -->
      <div class="kt-aviso" id="kt-aviso" role="status" hidden><span><b>Cores parecidas em campo.</b> As camisas escolhidas podem se confundir durante os lances.</span>
        <button type="button" class="btn alt sm" data-a="auto">Trocar automaticamente</button></div>
      <div class="kt-foot"><button type="button" class="btn alt" data-a="voltar">Voltar</button>
        <button type="button" class="btn lg-play" data-a="ok">Começar partida</button></div>
    </div>`;
    this.L = { us, op }; this.marcar();
    for (const cv of this.el.querySelectorAll('.kt-cv')) { const L = this.L[cv.dataset.lado]; this.boneco(cv, L, Elenco.kit(L, +cv.dataset.i)); }
  },
  /** Destaca a escolha atual de cada lado e avisa (sem bloquear) se as duas camisas escolhidas são parecidas demais. */
  marcar() {
    for (const b of this.el.querySelectorAll('.kt-op')) { const on = +b.dataset.i === this.esc[b.dataset.lado]; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
    const av = this.el.querySelector('#kt-aviso'); if (av && this.L) av.hidden = !Elenco.choque(Elenco.kit(this.L.us, this.esc.us), Elenco.kit(this.L.op, this.esc.op));
  },
  /** Troca automática: mantém a escolha do usuário se der, senão muda o adversário, e por último o próprio time. */
  trocarAuto() {
    const { us, op } = this.L, ok = (a, b) => !Elenco.choque(Elenco.kit(us, a), Elenco.kit(op, b)), u = this.esc.us, o = this.esc.op;
    const alt = [[u, 1 - o], [1 - u, o], [1 - u, 1 - o]].find(([a, b]) => ok(a, b)); if (alt) { this.esc.us = alt[0]; this.esc.op = alt[1]; }
    this.marcar();
  },
  confirmar() {
    const fx = this.fx; if (!fx) return;
    this.ocultar(); game.startLeagueMatch(fx, { ...this.esc }); game.menuOpen = false; game.input.cancel();
  },
};
Uniformes.el.addEventListener('click', e => {
  const op = e.target.closest('.kt-op'); if (op) { Uniformes.esc[op.dataset.lado] = +op.dataset.i; return Uniformes.marcar(); }
  const b = e.target.closest('[data-a]'); if (!b) return;
  if (b.dataset.a === 'voltar') { Uniformes.ocultar(); Central.mostrar(); }
  if (b.dataset.a === 'tat') Painel.abrir('kits');
  if (b.dataset.a === 'auto') Uniformes.trocarAuto();
  if (b.dataset.a === 'ok') Uniformes.confirmar();
});

/** Menu > Continuar campeonato: abre a Central do campeonato salvo (se o save não servir mais, cai na escolha do clube). */
function continuarCampeonato() {
  if (Liga.S && !Liga.S.calendario) return Central.mostrar();
  if (Liga.S) { Liga.S = null; if (game.lineups) { game.sairLiga(); game.started = false; game.newMatch(); } }   // a Liga em memória era a da carreira
  iniciarCampeonato();
}

/** Menu > Novo campeonato: apaga o save (o menu já pediu confirmação), sai de uma partida do campeonato em andamento e abre a escolha do clube. */
async function novoCampeonato() {
  Liga.reiniciar();
  if (game.lineups) { game.sairLiga(); game.started = false; game.newMatch(); }
  const ok = await carregarSemPiscar('A');                 // a escolha abre na Série A; dá para trocar na própria tela
  if (!ok) return Escolha.erroDados();
  Liga.prepararDados();
  Escolha.mostrar();
}

/** Tela de carregamento no visual novo (estádio): cobre o jogo enquanto os elencos são lidos, sem expor a tela de jogo vazia nem a escolha de clube antiga. */
const Carregando = {
  el: null,
  criar() {
    if (this.el) return this.el;
    const st = document.createElement('style');
    st.textContent = `@keyframes pf-load-spin{to{transform:rotate(360deg)}}
      .pf-loading{position:fixed;inset:0;z-index:9999;display:none;flex-direction:column;align-items:center;justify-content:center;gap:18px;color:#F8FAFC;text-align:center;padding:24px;
        background:repeating-linear-gradient(90deg,#0F2418 0 48px,#0A1A11 48px 96px);font-family:'Barlow Condensed','Barlow',system-ui,sans-serif}
      .pf-loading.show{display:flex}
      .pf-loading__ball{width:56px;height:56px;border:6px solid rgba(248,250,252,.18);border-top-color:#FACC15;border-radius:50%;animation:pf-load-spin .8s linear infinite}
      .pf-loading__t{font-weight:800;font-size:26px;letter-spacing:.08em;text-transform:uppercase}
      .pf-loading__s{font-size:14px;letter-spacing:.06em;color:rgba(248,250,252,.65);font-family:'Barlow',system-ui,sans-serif}
      @media (prefers-reduced-motion:reduce){.pf-loading__ball{animation-duration:2.4s}}`;
    document.head.appendChild(st);
    const el = document.createElement('div'); el.className = 'pf-loading'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
    el.innerHTML = '<div class="pf-loading__ball" aria-hidden="true"></div><div class="pf-loading__t">Carregando temporada</div><div class="pf-loading__s">Preparando os elencos do Brasileirão…</div>';
    document.body.appendChild(el); return (this.el = el);
  },
  mostrar() { this.criar().classList.add('show'); },
  ocultar() { if (this.el) this.el.classList.remove('show'); },
};

/** Carrega os elencos atrás da tela de carregamento nova (ela some no mesmo instante em que a Central/escolha abre). */
async function carregarSemPiscar(divisao) {
  Carregando.mostrar();
  try { return await Dados.carregar(divisao); } finally { Carregando.ocultar(); }
}

/** Carrega os elencos e abre a Central (campeonato salvo) ou a escolha do clube (primeira vez). */
async function iniciarCampeonato() {
  const salvo = Liga.resumoSalvo();
  if (!(await carregarSemPiscar(salvo ? salvo.div : 'A'))) return Escolha.erroDados();
  Liga.prepararDados();
  if (Liga.carregar()) Central.mostrar(); else Escolha.mostrar();
}

/** Liga a Base ao campeonato (evita importação circular: ela só usa estes módulos dentro de funções). */
Base.ligar({ Liga, Elenco, Tatica, aoFechar: () => Central.mostrar() });

export { Clubes, Elenco, Liga, Sim, Central, Escolha, Uniformes, Dados, iniciarCampeonato, continuarCampeonato, novoCampeonato };
