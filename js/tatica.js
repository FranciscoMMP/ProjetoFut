import { Tactics, Util } from './motor-campo.js';
import { Aparencia, Cores } from './render-sprites.js';
import { miniCamisa } from './camisa.js';
import { Elenco, Liga, Central, Uniformes, Clubes } from './campeonato.js';
import { game } from './main.js';
import { Som } from './audio.js';
import { chaveJ } from './identidade.js';
import { Lesao } from './lesao.js';
import { DESC, fatorDias } from './descanso.js';
import { idadeDe } from './potencial.js';
import { Taticas, TS } from './taticas-salvas.js';

/* =============================================================================
   SISTEMA TÁTICO DO CAMPEONATO
     Tatica : REGRAS, sem DOM. Vagas de cada formação (4-3-3, 4-4-2, 4-2-3-1, 4-1-4-1, 3-5-2, 3-4-3, 5-3-2), escalação automática, penalidade por
              improviso fora de posição (inclusive dentro da defesa: LD, LE e ZAG, pelo campo posicaoDetalhada do JSON), fôlego/energia (desgaste por minuto e recuperação entre rodadas), postura
              (Equilibrada / Ofensiva / Defensiva), atributos EFETIVOS usados pela simulação minuto a minuto e pelos
              lances no campo, e (de)serialização do estado tático no save do campeonato (localStorage).
     Painel : tela TÁTICA & ELENCO. Abre na Central, no pré-jogo (tela de uniformes) e durante a transmissão
              (botão TÁTICA / SUBSTITUIR, com o relógio pausado). Até 5 substituições por partida.

   Os jogadores do elenco (Liga.L[i].elenco) são objetos únicos por sessão: a escalação só marca neles a vaga
   ocupada (slotKey, slotPos, vaga). A energia (0 a 100) também fica no próprio jogador.
   Nada aqui mexe na física da bola, nos controles nem nos sprites.
   ============================================================================= */

const GRUPOS = ['GOL', 'DEF', 'MEI', 'ATA'];
/** Posição exigida por cada função tática da formação. */
const VAGA = { GK: 'GOL', LB: 'DEF', RB: 'DEF', CB: 'DEF', LWB: 'MEI', RWB: 'MEI', DM: 'MEI', CM: 'MEI', AM: 'MEI', LM: 'MEI', RM: 'MEI', LW: 'ATA', RW: 'ATA', ST: 'ATA' };
/**
 * Ordem de preenchimento das vagas na escalação automática (no 4-3-3 é a mesma ordem histórica). Meias pelos lados (alas e meias
 * abertos) vêm depois dos centrais: quando faltam meias, o improviso cai na ala (lateral/ponta), que é o mais natural.
 */
const PRIOR = { GK: 0, LB: 1, RB: 2, CB: 3, DM: 4, CM: 6, AM: 7, LWB: 7.5, LM: 7.5, RWB: 7.6, RM: 7.6, ST: 8, LW: 9, RW: 10 };
/** Critério de escolha para cada função (escalação automática dos bots e remanejamento ao trocar a formação). */
const CRIT = {
  GK: p => p.ovr, CB: p => p.marcacao, DM: p => p.marcacao, CM: p => p.ovr, AM: p => p.ovr,
  ST: p => p.forca + p.posicionamento + p.ovr,
};
const critDe = pos => CRIT[pos] || (p => p.velocidade);              // laterais, alas, meias abertos e pontas: velocidade
/** Atributo característico de cada função (usado na "melhor escalação", junto com o OVR e a energia). */
const PAPEL = { GK: 'reflexo', CB: 'marcacao', DM: 'marcacao', CM: 'posicionamento', AM: 'drible', ST: 'posicionamento' };
/** Camisas da escalação padrão (4-3-3). Reservas recebem 12, 13... na ordem do JSON. */
const NUM_433 = { 'GK|0': 1, 'RB|0.85': 2, 'LB|-0.85': 3, 'CB|-0.3': 4, 'CB|0.3': 5, 'DM|0': 6, 'RW|0.85': 7, 'CM|-0.4': 8, 'ST|0': 9, 'CM|0.4': 10, 'LW|-0.85': 11 };
/**
 * Posição DETALHADA (campo posicaoDetalhada do JSON): GOL, ZAG, LD, LE, MEI, ATA. Só a defesa é desmembrada: as vagas de
 * lateral pedem o lado certo e a de zagueiro pede zagueiro. JSON antigo (sem o campo) = sem distinção dentro da defesa.
 */
const DETALHADAS = ['GOL', 'ZAG', 'LD', 'LE', 'MEI', 'ATA'];
const VAGA_DET = { LB: 'LE', RB: 'LD', CB: 'ZAG' };
/** Alas e meias abertos (vagas de MEI): o lateral do MESMO lado faz a função quase sem perda. */
const LADO_ALA = { LWB: 'LE', LM: 'LE', RWB: 'LD', RM: 'LD' };
/**
 * Rendimento dentro da defesa fora da posição detalhada, e do lateral na ala do seu lado.
 * LATERAL_NA_ALA = formações de 4 ou 5 defensores (a ala é do meio-campo: −5% para o lateral).
 * LATERAL_NA_ALA3 = formações de 3 zagueiros: a ala É a função do lateral (e do meia aberto), sem penalidade.
 */
const FATOR_DET = { LATERAL_TROCADO: 0.9, LATERAL_ZAGUEIRO: 0.85, LATERAL_NA_ALA: 0.95, LATERAL_NA_ALA3: 1 };
/** Ordem de exibição na lista de reservas. */
const ORDEM_DET = ['GOL', 'ZAG', 'LD', 'LE', 'DEF', 'MEI', 'ATA'];
/** Atributos mostrados na ficha do jogador (Tática & Elenco), na ordem do JSON. */
const FICHA_ATTR = [['forca', 'Força'], ['curva', 'Curva'], ['velocidade', 'Velocidade'], ['drible', 'Drible'],
                    ['posicionamento', 'Posicionamento'], ['marcacao', 'Marcação'], ['reflexo', 'Reflexo'], ['folego', 'Fôlego']];
/** Atributos que caem com o cansaço (os demais só sofrem com o improviso). */
const ENERGIA_ATTR = new Set(['velocidade', 'drible', 'marcacao', 'reflexo']);

const Tatica = {
  FORMACOES: ['4-3-3', '4-4-2', '4-2-3-1', '4-1-4-1', '3-5-2', '3-4-3', '5-3-2'],
  PADRAO: '4-3-3',
  MAX_SUBS: 5,
  DESGASTE: 0.58,                 // % de energia por minuto de um jogador de fôlego médio na postura equilibrada (antes do fator de fôlego)
  DESC_FORM: {
    '4-3-3': '1 GOL, 4 DEF, 3 MEI, 3 ATA. Amplitude: os pontas jogam bem abertos, colados na linha lateral, e atacam o espaço.',
    '4-4-2': '1 GOL, 4 DEF, 4 MEI, 2 ATA. Dupla de ataque próxima e meio-campo compacto, com os meias abertos mais por dentro.',
    '3-5-2': '1 GOL, 3 DEF, 5 MEI, 2 ATA. Presença central forte e alas que se projetam pelos lados e fazem ultrapassagens. As alas aceitam laterais ou meias, sem penalidade.',
    '4-2-3-1': '1 GOL, 4 DEF, 5 MEI, 1 ATA. Dois volantes protegem a defesa e o meia de ligação joga atrás de um centroavante isolado. Pontas abertos pelo meio-campo.',
    '4-1-4-1': '1 GOL, 4 DEF, 5 MEI, 1 ATA. Um volante de proteção e quatro meias em linha, com um único atacante. Time compacto, que chega ao ataque com os meias.',
    '3-4-3': '1 GOL, 3 DEF, 4 MEI, 3 ATA. Ataque com três e meias abertos que ocupam o corredor inteiro. As alas aceitam laterais ou meias, sem penalidade; a defesa fica exposta.',
    '5-3-2': '1 GOL, 5 DEF, 3 MEI, 2 ATA. Cinco na defesa, com alas que apoiam pelos lados; time fechado que chega menos ao ataque. Aqui as alas são vagas de meio-campo: o lateral rende 5% a menos.',
  },
  /**
   * Postura tática. lances = multiplicador dos lances jogáveis do seu time; golContra = chance de gol do rival nos minutos
   * narrados; ritmo = desgaste de energia; chOpp / chUs = frequência de chances narradas de cada lado; simEu / simEle =
   * pontos de ataque somados a cada lado quando a partida é só simulada. A parte do CAMPO fica em Tactics.POSTURA (motor-campo.js).
   */
  POSTURAS: {
    equilibrada: { nome: 'Equilibrada', lances: 1, golContra: 1, ritmo: 1, chOpp: 1, chUs: 1, simEu: 0, simEle: 0,
                   desc: 'Ritmo padrão: consumo normal de energia e equilíbrio entre criar chances e proteger a defesa.' },
    ofensiva:    { nome: 'Ofensiva', lances: 1.3, golContra: 1.4, ritmo: 1.3, chOpp: 1.5, chUs: 1.4, simEu: 4, simEle: 5,
                   desc: 'Mais lances de ataque e mais gente projetada na frente, mas a defesa fica exposta ao contra-ataque e o time cansa bem mais rápido.' },
    defensiva:   { nome: 'Defensiva', lances: 0.7, golContra: 0.55, ritmo: 0.8, chOpp: 0.55, chUs: 0.6, simEu: -4, simEle: -8,
                   desc: 'Time fechado: o rival cria muito menos e a energia rende mais, mas você ganha menos lances e tem menos gente no ataque.' },
  },
  GRUPOS,

  /* -------------------------------- Expulsões -------------------------------- */
  /**
   * Jogador expulso fica no "slot" como um BURACO (p.expulso = true): não joga, não cansa, não aparece nos lances nem na narração.
   * O setor do buraco pesa: EXPOSICAO = quanto o rival passa a chegar (zaga desfalcada é o pior caso); REDUCAO = quanto o
   * próprio ataque perde. Cada expulsão multiplica (dois expulsos = efeito em dobro). Dá para mover o buraco de setor
   * trocando o expulso de posição com outro titular na Tática & Elenco.
   */
  EXPOSICAO: { DEF: 1.45, MEI: 1.3, ATA: 1.12, GOL: 1.6 },
  REDUCAO: { ATA: 0.72, MEI: 0.82, DEF: 0.92, GOL: 1 },
  expulsos(L) { return L.tit.filter(p => p.expulso); },
  /** Só quem ainda está em campo (se o grupo inteiro foi expulso, devolve o grupo para as médias não zerarem). */
  ativos(lst) { const a = lst.filter(p => !p.expulso); return a.length ? a : lst; },
  exposicao(L) { return this.expulsos(L).reduce((f, p) => f * (this.EXPOSICAO[p.vaga] || 1), 1); },
  reducaoAtaque(L) { return this.expulsos(L).reduce((f, p) => f * (this.REDUCAO[p.vaga] || 1), 1); },
  /** Zera o estado de UMA partida (expulsão e cartões recebidos no jogo); a disciplina acumulada fica no save. */
  limparPartida(L) { for (const p of L.elenco) { p.expulso = false; p.cj = null; p.lesaoJogo = false; } },

  /* ---------------------------------- Vagas ---------------------------------- */
  _slots: new Map(),
  /** Vagas da formação: goleiro + as 10 posições de Tactics.FORMATIONS. key = "função|lado" (a mesma chave usada pelos lances). */
  slots(form) {
    let s = this._slots.get(form);
    if (!s) {
      const f = Tactics.FORMATIONS[form];
      // Formação de 3 defensores (3-5-2, 3-4-3): as alas são vagas de lateral-meia, sem penalidade. Com 4 ou 5 defensores (o 5-3-2
      // também tem 3 zagueiros, mais 2 alas na defesa), a ala segue sendo do meio-campo e o lateral rende menos.
      const tres = form.split('-')[0] === '3';
      s = [{ key: 'GK|0', pos: 'GK', x: 0, rd: 4, vaga: 'GOL', rot: 'GOL', ala3: false },
           ...f.map(([pos, x, rd]) => ({ key: pos + '|' + x, pos, x, rd, vaga: VAGA[pos] || 'MEI', rot: Tactics.LABEL[pos] || pos, ala3: tres && !!LADO_ALA[pos] }))];
      this._slots.set(form, s);
    }
    return s;
  },
  /** Vagas na ordem de preenchimento (meias centrais da direita para a esquerda, como na escalação original). */
  ordem(form) {
    return this.slots(form).slice().sort((a, b) => (PRIOR[a.pos] ?? 6) - (PRIOR[b.pos] ?? 6) || (a.pos === 'CM' ? b.x - a.x : a.x - b.x));
  },

  /* ---------------------------------- Fôlego ---------------------------------- */
  /** Fôlego (1-99) do JSON; sem o campo (save/JSON antigo), calcula a partir do OVR, da velocidade e da posição (determinístico). */
  folego(p) {
    if (Number.isFinite(p.folego)) return Util.clamp(Math.round(p.folego), 1, 99);
    const h = Aparencia.hash(p.nome) % 17 - 8, ovr = p.ovr || 60;
    if (p.posicao === 'GOL') return Util.clamp(Math.round(48 + 0.28 * ovr + h * 0.6), 40, 85);
    const bonus = { DEF: 4, MEI: 9, ATA: 0 }[p.posicao] || 0;
    return Util.clamp(Math.round(18 + 0.36 * ovr + 0.24 * (p.velocidade || ovr) + bonus + h), 35, 97);
  },

  /* ------------------------------- Improvisação ------------------------------- */
  /** Fator de rendimento de um jogador da posição natural `nat` jogando numa vaga `vaga`. */
  fatorImprov(nat, vaga) {
    if (!vaga || nat === vaga) return 1;
    if (vaga === 'GOL') return 0.45;                                    // jogador de linha no gol: penalidade severa
    if (nat === 'GOL') return 0.55;                                     // goleiro na linha
    return Math.abs(GRUPOS.indexOf(nat) - GRUPOS.indexOf(vaga)) === 1 ? 0.8 : 0.7;   // setor vizinho -20%, defesa <-> ataque -30%
  },
  /** Posição detalhada do jogador (null no JSON antigo ou com valor desconhecido). */
  det(p) { return DETALHADAS.includes(p.posicaoDetalhada) ? p.posicaoDetalhada : null; },
  /** Rótulo da posição para a interface: LD, LE e ZAG em vez de DEF quando o JSON traz a posição detalhada. */
  rotPos(p) { return this.det(p) || p.posicao; },
  /** Rótulo da vaga: LD, LE e ZAG nas vagas da defesa; o grupo nas demais. */
  rotVaga(vaga, slotPos) { return VAGA_DET[slotPos] || vaga; },
  /**
   * Fator de rendimento do jogador p numa vaga (grupo `vaga`, função `slotPos`).
   * Grupos diferentes: as regras de sempre (fatorImprov), exceto o lateral na ala/meia aberto do seu lado (−5%).
   * Dentro da defesa: lateral do outro lado −10%; lateral de zagueiro ou zagueiro de lateral −15%.
   * ala3 = a vaga é ala de uma formação com 3 zagueiros: o lateral do mesmo lado joga ali sem perda (como o meia).
   */
  fator(p, vaga, slotPos, ala3 = false) {
    if (!vaga) return 1;
    const d = this.det(p);
    if (p.posicao === vaga) {
      const dv = VAGA_DET[slotPos];
      if (!dv || !d || d === dv) return 1;
      return d !== 'ZAG' && dv !== 'ZAG' ? FATOR_DET.LATERAL_TROCADO : FATOR_DET.LATERAL_ZAGUEIRO;
    }
    if (p.posicao === 'DEF' && vaga === 'MEI' && d && LADO_ALA[slotPos] === d) return ala3 ? FATOR_DET.LATERAL_NA_ALA3 : FATOR_DET.LATERAL_NA_ALA;
    return this.fatorImprov(p.posicao, vaga);
  },
  improv(p) { return this.fator(p, p.vaga, p.slotPos, p.slotAla3); },
  /** Etiqueta do alerta de improviso (null = está na posição). grave = vermelho; senão, amarelo. */
  rotuloImprov(p) {
    const f = this.improv(p); if (f >= 1) return null;
    const pct = Math.round((1 - f) * 100);
    if (p.vaga === 'GOL') return { txt: `Goleiro improvisado (−${pct}%)`, curto: `NO GOL −${pct}%`, grave: true };
    return { txt: `Improvisado como ${this.rotVaga(p.vaga, p.slotPos)} (−${pct}%)`, curto: `IMPROV. −${pct}%`, grave: pct >= 30 };
  },

  /* ---------------------------------- Energia ---------------------------------- */
  /** Rendimento pela energia: inteiro até 60%, cai até 85% em 35% e despenca no estado crítico (abaixo de 35%). */
  fatorEnergia(e) {
    e = Util.clamp(e == null ? 100 : e, 0, 100);
    if (e >= 60) return 1;
    if (e >= 35) return 0.85 + 0.15 * (e - 35) / 25;
    return 0.62 + 0.23 * e / 35;
  },
  estadoEnergia(e) { return e < 35 ? 'crit' : e < 60 ? 'baixa' : ''; },
  /** Atributo efetivo k (forca, curva, velocidade, drible, posicionamento, marcacao, reflexo) com improviso e cansaço. */
  ef(p, k) {
    const base = Number.isFinite(p[k]) ? p[k] : 50;
    return base * this.improv(p) * (ENERGIA_ATTR.has(k) ? this.fatorEnergia(p.energia) : 1);
  },
  /** OVR efetivo (força do time): improviso inteiro + cansaço parcial (só parte dos atributos cai com a energia). */
  ovrEf(p) { return p.ovr * this.improv(p) * (0.35 + 0.65 * this.fatorEnergia(p.energia)); },
  fatorCampo(p, k) { return this.improv(p) * (ENERGIA_ATTR.has(k) ? this.fatorEnergia(p.energia) : 1); },
  /**
   * Fator INDIVIDUAL de um jogador no campo, relativo à média dos companheiros de linha. O time inteiro já entra com os
   * atributos efetivos (game.attr); este fator só diferencia o cansado/improvisado do companheiro inteiro, sem contar duas vezes.
   */
  relativo(p, L, k) {
    if (!p || !L || !L.tit) return 1;
    const lin = L.tit.filter(q => q.vaga !== 'GOL' && !q.expulso);
    const med = lin.reduce((s, q) => s + this.fatorCampo(q, k), 0) / (lin.length || 1);
    return Util.clamp(this.fatorCampo(p, k) / (med || 1), 0.55, 1.3);
  },
  /** Idade do jogador na temporada do jogo (data de nascimento do JSON; sem ela, 26 anos). */
  idade(p) { return idadeDe(p); },
  /**
   * Efeito da IDADE no cansaço. Até os 27 anos é neutro; depois o desgaste por minuto cresce de forma acelerada
   * (30 anos ≈ +9%, 33 ≈ +25%, 36 ≈ +50%, teto +75%). Cada jogador tem ainda uma "condição física" individual fixa (±8%),
   * então um de 30 anos pode cansar menos que um de 29: a idade pesa na média, mas não é regra rígida.
   */
  fatorIdadeGasto(a) { const d = Math.max(0, a - 27); return Math.min(1.75, 1 + 0.015 * d + 0.0045 * d * d); },
  condicao(p) { return 1 + ((Aparencia.hash(p.nome) % 17) - 8) / 100; },
  /** Recuperação entre rodadas pela idade: igual até os 30 anos; depois cai ~1,8% por ano (piso 78%). */
  fatorRecuperacao(a) { return a <= 30 ? 1 : Math.max(0.78, 1 - 0.018 * (a - 30)); },
  /** Desgaste por minuto: fôlego alto cansa bem mais devagar; postura ofensiva acelera; goleiro quase não cansa; a idade (e a condição individual) acelera. */
  gastoPorMin(p, postura) {
    const k = 1.6 - 1.2 * Util.clamp(p.folego, 1, 99) / 100, P = this.POSTURAS[postura] || this.POSTURAS.equilibrada;
    return this.DESGASTE * k * P.ritmo * (p.vaga === 'GOL' ? 0.35 : 1) * this.fatorIdadeGasto(this.idade(p)) * this.condicao(p);
  },
  /**
   * Energia média de um jogador que é titular toda rodada no ritmo normal (jogos de bots, onde o cansaço não é acompanhado):
   * simula algumas rodadas de desgaste e recuperação e devolve a média durante o jogo. O piso de 50% representa o rodízio do técnico.
   */
  energiaMedia(p) {
    const g = this.gastoPorMin(p, 'equilibrada') * 90, rec = this.recuperacao(p); let ini = 100;
    for (let i = 0; i < 8; i++) ini = Math.min(100, Math.max(0, ini - g) + rec);
    return Util.clamp((ini + Math.max(0, ini - g)) / 2, 50, 100);
  },
  recuperacao(p) { return (30 + 0.2 * p.folego) * this.fatorRecuperacao(this.idade(p)); },
  desgastar(L, postura, min = 1, ruido = true) {
    for (const p of L.tit) if (!p.expulso) p.energia = Math.max(0, p.energia - this.gastoPorMin(p, postura) * min * (ruido ? 0.85 + Math.random() * 0.3 : 1));
  },
  /**
   * Recuperação por DIAS DE DESCANSO (descanso.js): `recuperacao(p)` é o que o jogador recupera em 7 dias; com 3 ou 4 dias é cerca de metade, e uma
   * folga maior recupera um pouco mais (teto de 1,5x). Vale para todo o elenco (quem não jogou também descansa).
   */
  recuperarDias(L, dias) { const f = fatorDias(dias); for (const p of L.elenco) p.energia = Math.min(100, p.energia + this.recuperacao(p) * f); },
  /** Recuperação de uma semana (um jogo por semana, como antes do calendário com dias). */
  recuperar(L) { this.recuperarDias(L, DESC.REF_DIAS); },
  /** Intervalo: fôlego extra para quem está em campo. */
  intervalo(L) { for (const p of L.tit) if (!p.expulso) p.energia = Math.min(100, p.energia + 3); },

  /* ---------------------------- Escalação do time ---------------------------- */
  /** Coloca cada jogador do mapa (chave da vaga -> jogador) na sua vaga e recalcula tudo o que depende da escalação. */
  escalar(L, form, mapa) {
    for (const p of L.elenco) { p.slotKey = null; p.slotPos = null; p.vaga = null; p.slotAla3 = false; }
    L.form = form; L.slots = new Map(); L.tit = [];
    for (const s of this.slots(form)) {
      const p = mapa.get(s.key);
      p.slotKey = s.key; p.slotPos = s.pos; p.vaga = s.vaga; p.slotAla3 = s.ala3;
      L.slots.set(s.key, p); L.tit.push(p);
    }
    L.gk = L.slots.get('GK|0');
    L.ata = L.tit.filter(p => p.vaga === 'ATA'); L.mei = L.tit.filter(p => p.vaga === 'MEI'); L.def = L.tit.filter(p => p.vaga === 'DEF');
    this.recalc(L);
    if (L.kitJogo) Elenco.pintar(L);                                     // durante a partida: quem vai para o gol veste a camisa de goleiro
  },
  /**
   * Overall, ataque e defesa do time com os valores EFETIVOS (energia + improviso), só com quem está em campo, e -4% por
   * expulsão (inferioridade numérica). Com todos inteiros e ninguém expulso = valores originais.
   */
  recalc(L) {
    const M = (l, f) => l.length ? l.reduce((s, p) => s + f(p), 0) / l.length : 0, o = p => this.ovrEf(p), A = l => this.ativos(l);
    const inf = 1 - 0.04 * this.expulsos(L).length;
    L.ovr = M(A(L.tit), o);
    L.ataque = (0.6 * M(A(L.ata), o) + 0.4 * M(A(L.mei), o)) * inf;
    L.defesa = (0.55 * M(A(L.def), o) + 0.30 * (L.gk ? o(L.gk) : 0) + 0.15 * M(A(L.mei), o)) * inf;
  },
  /**
   * Escalação automática: 1ª passada põe nas vagas quem é da posição (pelo critério da função); 2ª passada completa as vagas
   * que sobraram com o improviso de MENOR penalidade. valor(slot, jogador) define o "melhor" (padrão: critério da função).
   */
  auto(form, pool, valor = (s, p) => critDe(s.pos)(p)) {
    const livres = [...pool], mapa = new Map(), pend = [];
    const tira = p => livres.splice(livres.indexOf(p), 1);
    const melhorDe = (s, lst) => lst.slice().sort((a, b) => valor(s, b) - valor(s, a))[0];
    for (const s of this.ordem(form)) {
      const c = livres.filter(p => this.fator(p, s.vaga, s.pos, s.ala3) === 1);        // na posição (inclusive o lado do lateral)
      if (c.length) { const p = melhorDe(s, c); tira(p); mapa.set(s.key, p); } else pend.push(s);
    }
    for (const s of pend) {
      const best = Math.max(...livres.map(p => this.fator(p, s.vaga, s.pos, s.ala3)));
      const p = melhorDe(s, livres.filter(q => this.fator(q, s.vaga, s.pos, s.ala3) === best)); tira(p); mapa.set(s.key, p);
    }
    return mapa;
  },
  /** Nota de um jogador para uma vaga: OVR + atributo da função, pesando a energia atual. */
  valorVaga(s, p) { return (0.75 * p.ovr + 0.25 * (p[PAPEL[s.pos] || 'velocidade'] || p.ovr)) * (0.4 + 0.6 * this.fatorEnergia(p.energia)); },
  /** Melhor escalação do elenco inteiro para a formação atual (suspensos e lesionados ficam de fora). */
  /** Não pode jogar agora: suspenso ou lesionado. */
  indisp(p) { return !!p.suspenso || p.lesionado > 0; },
  melhor(L) {
    this.escalar(L, L.form, this.auto(L.form, L.elenco.filter(p => !this.indisp(p)), (s, p) => this.valorVaga(s, p)));
  },
  /**
   * Suspensão: tira da escalação quem está suspenso e põe no lugar o melhor reserva disponível da MESMA posição da vaga
   * (sem ninguém da posição, o improviso de menor penalidade). Os outros titulares continuam onde estavam.
   * Devolve as trocas feitas [{ sai, entra }] para avisar o usuário.
   */
  cobrirSuspensos(L) {
    const fora = L.tit.filter(p => this.indisp(p)); if (!fora.length) return [];
    const mapa = new Map(L.slots), livres = L.elenco.filter(p => !p.slotKey && !this.indisp(p)), trocas = [];
    for (const sai of fora) {
      const s = this.slots(L.form).find(q => q.key === sai.slotKey); if (!livres.length) break;
      const best = Math.max(...livres.map(p => this.fator(p, s.vaga, s.pos, s.ala3)));
      const entra = livres.filter(p => this.fator(p, s.vaga, s.pos, s.ala3) === best).sort((a, b) => this.valorVaga(s, b) - this.valorVaga(s, a))[0];
      livres.splice(livres.indexOf(entra), 1); mapa.set(s.key, entra); trocas.push({ sai, entra });
    }
    this.escalar(L, L.form, mapa);
    return trocas;
  },
  numerar(L) {
    const usados = new Set();
    for (const p of L.tit) { p.num = NUM_433[p.slotKey] || null; if (p.num) usados.add(p.num); }
    let n = 12;
    for (const p of L.elenco) if (!p.num) { while (usados.has(n)) n++; p.num = n; usados.add(n); }
  },
  trocarPosicoes(L, a, b) { const m = new Map(L.slots); m.set(a.slotKey, b); m.set(b.slotKey, a); this.escalar(L, L.form, m); },
  substituir(L, sai, entra) { const m = new Map(L.slots); m.set(sai.slotKey, entra); this.escalar(L, L.form, m); },
  /** Troca de formação mantendo os 11 em campo: cada um vai para a vaga que mais combina com a sua posição. */
  mudarFormacao(L, form) { if (this.FORMACOES.includes(form)) this.escalar(L, form, this.auto(form, L.tit)); },

  /* ----------------------------- Partida e save ----------------------------- */
  lerEnergias(L, S) {
    const en = (S && S.energia) || {};
    for (const p of L.elenco) { const e = en[chaveJ(p)] ?? en[p.nome]; p.energia = Number.isFinite(e) ? Util.clamp(e, 0, 100) : 100; }   // (p.nome: save antigo)
  },
  /** Aplica o estado tático salvo (formação, postura, titulares e energias) no clube do usuário; sem save válido, usa a escalação padrão. */
  carregar(L, S) { this.lerEnergias(L, S); this.restaurar(L, S && S.tat); },
  /** Põe em campo a formação, a postura e os titulares de `t` (formato de serializar), sem mexer nas energias. */
  restaurar(L, t) {
    const nomes = new Map(L.elenco.map(p => [chaveJ(p), p])), porNome = new Map(L.elenco.map(p => [p.nome, p]));
    let form = this.PADRAO, mapa = null;
    if (t && this.FORMACOES.includes(t.form) && t.tit) {
      const usados = new Set(); mapa = new Map();
      for (const s of this.slots(t.form)) {
        const p = nomes.get(t.tit[s.key]) || porNome.get(t.tit[s.key]);
        if (!p || usados.has(p)) { mapa = null; break; }
        usados.add(p); mapa.set(s.key, p);
      }
      if (mapa) form = t.form;
    }
    if (!mapa) mapa = this.auto(form, L.elenco.filter(p => p.titular));
    L.postura = t && this.POSTURAS[t.postura] ? t.postura : 'equilibrada';
    this.escalar(L, form, mapa);
  },
  serializar(L) { return { form: L.form, postura: L.postura || 'equilibrada', tit: Object.fromEntries([...L.slots].map(([k, p]) => [k, chaveJ(p)])) }; },
  energias(L) { return Object.fromEntries(L.elenco.map(p => [chaveJ(p), Math.round(p.energia * 10) / 10])); },
  /** Rival volta inteiro (o cansaço de uma partida não pode vazar para a simulação das rodadas seguintes). */
  resetarRival(L) { for (const p of L.elenco) p.energia = 100; this.recalc(L); },
  prepararPartida(us, op, S) { this.limparPartida(us); this.limparPartida(op); this.lerEnergias(us, S); this.recalc(us); this.resetarRival(op); },
  /** Fim da partida. `dias` = recuperação a aplicar já (7 = uma semana, o padrão); null = não recuperar agora (o calendário da carreira recupera com Liga.passarDias). */
  fimPartida(us, op, dias = DESC.REF_DIAS) { this.limparPartida(us); this.limparPartida(op); if (dias !== null) this.recuperarDias(us, dias); this.recalc(us); this.resetarRival(op); },
  resumo(L) {
    const t = this.ativos(L.tit);
    return { energia: Math.round(t.reduce((s, p) => s + p.energia, 0) / t.length), cansados: t.filter(p => p.energia < 60).length,
             criticos: t.filter(p => p.energia < 35).length, improv: t.filter(p => this.improv(p) < 1).length };
  },
};

/* =============================================================================
   TELA TÁTICA & ELENCO
   Toque num titular e depois num reserva = troca (na partida, conta como substituição). Toque em dois titulares = trocam
   de vaga (não conta). Formação e postura mudam na hora. Funciona com mouse e toque (tudo é botão).
   ============================================================================= */
const $ = id => document.getElementById(id);
const esc = s => Clubes.esc(s);
const barra = e => `<span class="tt-en ${Tatica.estadoEnergia(e)}" title="Energia ${e}%"><i style="width:${e}%"></i></span>`;
/**
 * Ícones de cartão no card do jogador. São três símbolos diferentes para não confundir:
 *   - PENDURADO (2 amarelos acumulados em jogos diferentes): dois cartões amarelos sobrepostos;
 *   - cartão recebido NESTA partida: um cartão com borda branca + o minuto (amarelo ou vermelho);
 *   - SUSPENSO (cumpre a próxima partida): etiqueta vermelha escrita SUSPENSO.
 */
const cartoes = (p, vivo) => {
  let h = '';
  if (vivo && p.cj && p.cj.verm != null) h += `<span class="cj" title="Expulso nesta partida aos ${p.cj.verm}'"><i class="cj-c verm"></i>${p.cj.verm}'</span>`;
  else if (vivo && p.cj && p.cj.am != null) h += `<span class="cj" title="Amarelo nesta partida aos ${p.cj.am}'"><i class="cj-c am"></i>${p.cj.am}'</span>`;
  if (p.amarelos >= 2) h += '<i class="pend" title="Pendurado: 2 amarelos acumulados. O próximo amarelo tira o jogador da partida seguinte."></i>';
  return h ? `<span class="tt-cards">${h}</span>` : '';
};

/** Cor do número sobre a camisa (escura em camisa clara, clara em camisa escura). */
const corNum = hex => { try { return Cores.lum(hex) > 0.55 ? '#0A0F0C' : '#F8FAFC'; } catch (_) { return '#0A0F0C'; } };
const estiloNum = hex => { const c = corNum(hex), o = c === '#0A0F0C' ? '#F8FAFC' : '#0A0F0C'; return `color:${c};text-shadow:0 0 2px ${o},0 0 2px ${o},0 0 3px ${o}`; };
/** Camisa do goleiro (amarela) ou do time, em pixel art, com as cores reais do clube. */
const camisaDe = (L, gk, cls = '') => {
  const v = gk ? { a: '#F59E0B', b: '#0A0F0C', pad: 'lisa', cal: '#0A0F0C' } : (L.vis || { a: '#F8FAFC', b: '#111827', pad: 'lisa', cal: '#111827' });
  return miniCamisa(v).replace('class="pf-kit"', `class="pf-kit ${cls}"`);
};
const FAM_POS = { GOL: 'gol', ZAG: 'def', LD: 'lat', LE: 'lat', DEF: 'def', MEI: 'mei', ATA: 'ata' };
const selo = p => `<em class="pf-pb pf-pb--${FAM_POS[Tatica.rotPos(p)] || 'mei'}">${Tatica.rotPos(p)}</em>`;
const enBar = (e, cls = '') => `<span class="pf-en ${cls}" role="img" aria-label="Energia ${e}%"><i class="${e >= 70 ? 'hi' : e >= 40 ? 'mid' : 'lo'}" style="width:${e}%"></i></span>`;
const enCls = e => e >= 70 ? 'en-hi' : e >= 40 ? 'en-mid' : 'en-lo';
const ico = d => `<svg class="pf-ico" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICO_CAMISA = '<path d="M8 3 3 6 1 11l4 2 1-2v10h12V11l1 2 4-2-2-5-5-3c-1 2-7 2-8 0z"/>';
const ICO_CAMPO = '<rect x="2" y="5" width="20" height="14"/><path d="M12 5v14M2 9h3v6H2M22 9h-3v6h3"/><circle cx="12" cy="12" r="2.5"/>';
const ICO_BOLA = '<circle cx="12" cy="12" r="9.5"/><path d="m12 7.5 4 2.9-1.5 4.6h-5L8 10.4z"/><path d="M12 7.5V2.5M16 10.4l5-1.6M14.5 15l3 4M9.5 15l-3 4M8 10.4 3 8.8"/>';
const ICO_APITO = '<circle cx="8" cy="14" r="5"/><path d="M11 9h11v5h-8M4 6 2 4M8 6V3"/>';

const Painel = {
  el: $('tatica'), volta: 'central', sel: null, ver: null, msg: '', msgTipo: '',
  /**
   * Contexto externo (modo online): { L(): time, salvar(L), aoFechar(), eyebrow, rotuloFechar, aoVivo }. null = campeonato offline (padrão).
   * aoVivo = true: partida online em andamento (trocas contam como substituição e entram na narração, como no campeonato).
   * Só abrirOnline() liga o contexto; qualquer outra abertura (Central, uniformes, transmissão) volta para o campeonato.
   */
  ctx: null,
  aberta() { return this.el.classList.contains('show'); },
  L() { return this.ctx ? this.ctx.L() : Liga.L[Liga.S.user]; },
  /** Grava o estado tático: no campeonato, no save da liga; no online, manda para a sala. */
  salvar() { if (this.ctx) this.ctx.salvar(this.L()); else Liga.salvarTatica(); },
  /** A partida do usuário desta rodada está rolando (mudanças viram substituições/mudanças táticas na narração). */
  aoVivo() { if (this.ctx) return !!this.ctx.aoVivo; const m = game.match; return !!(Liga.S && game.lineups && game.tj && m && !m.over && m.fx && m.fx === (Liga.avulso || Liga.jogoDoUsuario())); },   // avulso = jogo de copa
  /** Pode abrir pela transmissão? Só com o relógio correndo ou no respiro entre lances (nunca no aviso de lance ou no campo). */
  podeAbrirNoJogo() { const m = game.match; return this.aoVivo() && game.view === 'broadcast' && (m.phase === 'run' || m.phase === 'pause'); },
  expulso(p) { return !!p.expulso; },

  /** volta: 'central' | 'kits' (pré-jogo) | 'jogo' (transmissão, relógio pausado) | 'online' (preparação do torneio online). */
  abrir(volta = 'central') {
    this.ctrlAberto = false;                                  // Formação e postura começam recolhidas
    if (volta !== 'online') this.ctx = null;
    if (!this.ctx && (!Liga.S || !Liga.L.length)) return;
    if (volta === 'jogo' && !this.podeAbrirNoJogo()) return;
    this.volta = volta; this.sel = null; this.alvo = null; this.ver = null; this.msg = ''; this.msgTipo = '';
    this.tsMsg = null; this.tsRen = null; this.tsDel = null; this.tsRenTxt = null;
    this.inicial = this.aoVivo() ? new Set([...this.L().slots.values()].map(p => p.nome)) : null;   // quem começou no campo: as substituições ao vivo só se efetivam ao fechar
    if (volta === 'central') Central.ocultar(); else if (volta === 'kits') Uniformes.ocultar();
    game.menuOpen = true; game.input.cancel();                      // menuOpen pausa o relógio da transmissão
    this.el.innerHTML = '';                                   // tela recém-aberta: os painéis entram com animação
    this.el.classList.add('show'); this.render(); this.el.scrollTop = 0;
  },
  /** Abre a tela para um time de fora do campeonato (modo online). */
  abrirOnline(ctx) { this.ctx = ctx; this.abrir('online'); },
  /** Substituições feitas nesta abertura (ainda pendentes): jogadores em campo que não começaram nele. */
  novos() { return this.inicial ? [...this.L().slots.values()].filter(p => !this.inicial.has(p.nome)).length : 0; },
  /** Ao fechar: cada jogador que entrou/saiu vira uma substituição de verdade (contador, "já saiu" e narração). */
  efetivarSubs() {
    if (!this.inicial) return;
    const L = this.L(), tj = game.tj, atuais = new Set([...L.slots.values()].map(p => p.nome));
    const saem = [...this.inicial].filter(n => !atuais.has(n)).map(n => L.elenco.find(p => p.nome === n)).filter(Boolean);
    const entram = [...atuais].filter(n => !this.inicial.has(n)).map(n => L.elenco.find(p => p.nome === n)).filter(Boolean);
    this.inicial = null;
    for (let i = 0; i < Math.min(saem.length, entram.length); i++) {
      tj.subs++; tj.saiu.add(saem[i].nome);
      game.aposMudancaTatica('sub', `SUBSTITUIÇÃO: Sai ${saem[i].nomeFalado}, entra ${entram[i].nomeFalado}.`);
    }
    this.salvar();
  },
  /** Titular machucado que ainda está em campo (o jogo só volta depois de substituí-lo). */
  lesionadoEmCampo() { const L = this.L(); return L.tit.find(p => p.lesaoPendente && p.lesionado > 0 && !p.expulso) || null; },
  fechar() {
    if (this.aoVivo() && this.volta === 'jogo') {
      const ml = this.lesionadoEmCampo();
      if (ml) { this.avisar(`${ml.nomeFalado} está lesionado e não pode continuar: substitua-o (toque nele e escolha um reserva) para voltar ao jogo.`, 'err'); return this.render(); }
    }
    this.efetivarSubs();
    this.el.classList.remove('show'); this.sel = null; this.alvo = null;
    if (this.volta === 'online') { const c = this.ctx; if (c) { this.salvar(); this.ctx = null; c.aoFechar(); } }   // solta o time online (a Central volta a ler a liga)
    else if (this.volta === 'central') Central.mostrar();
    else if (this.volta === 'kits') Uniformes.reabrir();
    else { game.menuOpen = false; game.input.cancel(); }
  },
  avisar(txt, tipo = '') { this.msg = txt; this.msgTipo = tipo; },

  /* ----- Ações ----- */
  /** Quem está em cada ponta da seleção: { t:'tit', k } | { t:'res', n } -> jogador. */
  jog(x) { const L = this.L(); return !x ? null : x.t === 'tit' ? L.slots.get(x.k) : L.elenco.find(q => q.nome === x.n); },
  /** Escolha de jogadores: 1º toque = ficha dele; 2º toque (outro jogador) = comparação na ficha, com botão para confirmar a troca. */
  escolher(x) {
    const A = this.sel, B = this.jog(x), nome = B && B.nome; this.ver = nome; this.msg = ''; this.msgTipo = '';   // (ver = quem aparece na ficha; abaixo volta para o 1º quando o 2º é solto)
    if (!A) { this.sel = x; this.alvo = null; return this.render(); }
    const same = (u, v) => u.t === v.t && (u.t === 'tit' ? u.k === v.k : u.n === v.n);
    if (same(A, x)) { this.sel = null; this.alvo = null; return this.render(); }                 // toque de novo no mesmo: solta
    if (this.alvo && same(this.alvo, x)) { this.alvo = null; this.ver = (this.jog(A) || {}).nome || null; return this.render(); }             // toque no comparado: volta só para a ficha do primeiro
    if (A.t === 'res' && x.t === 'res') { this.sel = x; this.alvo = null; return this.render(); }   // dois reservas não trocam entre si: passa a seleção
    this.alvo = x; this.render();
  },
  tocarTitular(k) { const p = this.L().slots.get(k); if (p) this.escolher({ t: 'tit', k }); },
  tocarReserva(n) {
    const r = this.L().elenco.find(q => q.nome === n); if (!r || r.slotKey) return;
    this.escolher({ t: 'res', n });
  },
  cancelarTroca() { if (this.alvo && this.sel) this.ver = (this.jog(this.sel) || {}).nome || null; else this.sel = null; this.alvo = null; this.msg = ''; this.render(); },   // com comparação aberta, cancelar volta à ficha do 1º jogador (que segue selecionado)
  /** Motivo pelo qual a troca selecionada não pode ser feita ('' = pode). */
  checarTroca(A, B) {
    const L = this.L(), vivo = this.aoVivo(), tj = game.tj;
    const [a, b] = [this.jog(A), this.jog(B)]; if (!a || !b) return 'Seleção inválida.';
    if (A.t === 'tit' && B.t === 'tit') {
      if (a.expulso && b.expulso) return 'Os dois foram expulsos: não há quem cobrir a vaga.';
      if ((a.expulso && b.vaga === 'GOL') || (b.expulso && a.vaga === 'GOL')) return 'O goleiro não pode sair do gol para cobrir a vaga do expulso.';
      return '';
    }
    const sai = A.t === 'tit' ? a : b, entra = A.t === 'tit' ? b : a;
    if (entra.suspenso) return `${entra.nomeFalado} está suspenso e não pode jogar esta partida.`;
    if (entra.lesionado > 0) return `${entra.nomeFalado} está lesionado (${entra.lesao ? entra.lesao.tipo.toLowerCase() : 'lesão'}) e não pode jogar.`;
    if (vivo) {
      if (this.expulso(sai)) return sai.lesaoJogo ? `${sai.nomeFalado} se lesionou e não há como substituí-lo: o time segue com um a menos.` : `${sai.nomeFalado} foi expulso: não pode ser substituído.`;
      if (tj.saiu.has(entra.nome)) return `${entra.nomeFalado} já foi substituído nesta partida e não pode voltar.`;
      if (this.inicial) {
        const delta = (this.inicial.has(entra.nome) ? 0 : 1) - (this.inicial.has(sai.nome) ? 0 : 1);
        if (tj.subs + this.novos() + delta > Tatica.MAX_SUBS) return `Limite de ${Tatica.MAX_SUBS} substituições (contando as que você já fez nesta tela). Desfaça uma para trocar outro jogador.`;
      }
    }
    return '';
  },
  /** Botão "Confirmar": executa a troca que a ficha está comparando. */
  confirmarTroca() {
    const A = this.sel, B = this.alvo; if (!A || !B) return;
    const erro = this.checarTroca(A, B); if (erro) { this.avisar(erro, 'err'); return this.render(); }
    const [a, b] = [this.jog(A), this.jog(B)];
    if (A.t === 'tit' && B.t === 'tit') this.trocarTitulares(a, b);
    else this.substituir(A.t === 'tit' ? a : b, A.t === 'tit' ? b : a);
    this.sel = null; this.alvo = null; this.ver = null; this.render();
  },
  erro(txt) { this.sel = null; this.avisar(txt, 'err'); },
  substituir(sai, entra) {
    if (!sai || !entra) return;
    const L = this.L(), vivo = this.aoVivo(), tj = game.tj;
    const erro = this.checarTroca({ t: 'tit', k: sai.slotKey }, { t: 'res', n: entra.nome }); if (erro) return this.erro(erro);
    Tatica.substituir(L, sai, entra); this.sel = null; this.alvo = null;
    this.salvar();                                                    // ao vivo: contador e narração só entram ao fechar (efetivarSubs); dá para desfazer até lá
    const imp = Tatica.rotuloImprov(entra);
    this.avisar(`Sai ${sai.nomeFalado}, entra ${entra.nomeFalado}${imp ? ' — ' + imp.txt.toLowerCase() : ''}.` + (vivo ? ` Substituições: ${tj.subs + this.novos()}/${Tatica.MAX_SUBS}. Valem ao fechar esta tela; toque no jogador que saiu para desfazer.` : ''), imp ? 'warn' : 'ok');
    Som.apito('curto');
  },
  /** Inverte dois titulares. Com um expulso, o outro passa a cobrir a vaga dele e o buraco muda de setor (o goleiro não sai do gol). */
  trocarTitulares(a, b) {
    const L = this.L(), vivo = this.aoVivo(), ea = a.expulso, eb = b.expulso;
    if (ea && eb) return this.erro('Os dois foram expulsos: não há quem cobrir a vaga.');
    if ((ea && b.vaga === 'GOL') || (eb && a.vaga === 'GOL')) return this.erro('O goleiro não pode sair do gol para cobrir a vaga do expulso.');
    const cobre = ea ? b : eb ? a : null, exp = ea ? a : eb ? b : null;
    Tatica.trocarPosicoes(L, a, b); this.sel = null;
    if (cobre) {
      if (vivo) game.aposMudancaTatica('tat', `MUDANÇA TÁTICA: ${cobre.nomeFalado} vai cobrir a vaga de ${exp.nomeFalado}, expulso. O buraco passa para ${exp.vaga === 'ATA' ? 'o ataque' : exp.vaga === 'MEI' ? 'o meio-campo' : 'a defesa'}.`);
      this.salvar();
      return this.avisar(`${cobre.nomeFalado} cobre a vaga do expulso. O time joga com o buraco no ${exp.vaga === 'ATA' ? 'ataque (o rival chega menos, você cria menos)' : exp.vaga === 'MEI' ? 'meio-campo' : 'setor defensivo (o rival chega bem mais)'}.`, 'ok');
    }
    if (vivo) game.aposMudancaTatica('tat', `MUDANÇA TÁTICA: ${a.nomeFalado} e ${b.nomeFalado} trocam de posição.`);
    this.salvar();
    const imp = [a, b].map(p => Tatica.rotuloImprov(p) && p.nomeFalado).filter(Boolean);
    this.avisar(`${a.nomeFalado} e ${b.nomeFalado} trocaram de posição.` + (imp.length ? ` Fora de posição: ${imp.join(' e ')}.` : ''), imp.length ? 'warn' : 'ok');
  },
  formacao(f) {
    const L = this.L(); if (f === L.form || !Tatica.FORMACOES.includes(f)) return;
    Tatica.mudarFormacao(L, f); this.sel = null;
    if (this.aoVivo()) game.aposMudancaTatica('tat', `MUDANÇA TÁTICA: {U} passa a jogar no ${f}.`);
    this.salvar();
    const n = Tatica.resumo(L).improv;
    this.avisar(`Formação ${f}. ` + (n ? `${n} jogador${n > 1 ? 'es' : ''} fora de posição: traga reservas da posição certa para tirar a penalidade.` : 'Todos na posição de origem.'), n ? 'warn' : 'ok');
  },
  postura(k) {
    const L = this.L(); if (k === L.postura || !Tatica.POSTURAS[k]) return;
    L.postura = k;
    if (this.aoVivo()) {
      const txt = { ofensiva: 'MUDANÇA TÁTICA: {U} se lança ao ataque (postura ofensiva).', defensiva: 'MUDANÇA TÁTICA: {U} recua as linhas e se fecha (postura defensiva).',
                    equilibrada: 'MUDANÇA TÁTICA: {U} volta a jogar equilibrado.' }[k];
      game.aposMudancaTatica('tat', txt);
    }
    this.salvar();
    this.avisar(`Postura ${Tatica.POSTURAS[k].nome}: ${Tatica.POSTURAS[k].desc}`, 'ok');
  },
  /* ----- Táticas salvas (taticas-salvas.js): salvar, aplicar, editar (atualizar), renomear e excluir; só fora de partida ----- */
  clubeTs() { return this.L().nome; },
  /** Lê os campos de texto da seção (o painel é redesenhado a cada ação). */
  tsAviso(txt, tipo = 'ok') { this.tsMsg = { txt, tipo }; },
  tsSalvarNova() {
    const L = this.L(), r = Taticas.salvar(this.clubeTs(), this.tsNome, L);
    if (!r.ok) return this.tsAviso(r.motivo, 'err');
    this.tsNome = ''; this.tsAtiva = r.t.id; this.tsAviso(`Tática "${r.t.nome}" salva: ${r.t.form} · ${Tatica.POSTURAS[r.t.postura].nome}.`);
  },
  tsAplicar(id) {
    if (this.aoVivo()) return; const L = this.L(), t = Taticas.listar(this.clubeTs()).find(x => x.id === id); if (!t) return;
    const r = Taticas.resolver(Tatica, L, t); if (!r) return this.tsAviso('Formação da tática não existe mais.', 'err');
    if (r.faltam) return this.tsAviso(`Jogadores insuficientes para o ${t.form}: faltam ${r.faltam}.`, 'err');
    L.postura = t.postura; Tatica.escalar(L, t.form, r.mapa); this.sel = null; this.alvo = null; this.ver = null; this.tsAtiva = id; this.salvar();
    this.tsAviso(`Tática "${t.nome}" aplicada (${t.form} · ${Tatica.POSTURAS[t.postura].nome}).` + (r.trocas.length ? ` Indisponíveis no esquema, entram: ${r.trocas.map(x => x.entra.nomeFalado).join(', ')}.` : ''), r.trocas.length ? 'warn' : 'ok');
  },
  tsAtualizar(id) {
    const r = Taticas.atualizar(this.clubeTs(), id, this.L()); if (!r.ok) return this.tsAviso(r.motivo, 'err');
    this.tsAtiva = id; this.tsAviso(`Tática "${r.t.nome}" atualizada com o esquema atual.`);
  },
  tsRenomear(id, nome) {
    const r = Taticas.renomear(this.clubeTs(), id, nome); if (!r.ok) return this.tsAviso(r.motivo, 'err');
    this.tsRen = null; this.tsAviso(`Renomeada para "${r.t.nome}".`);
  },
  tsExcluir(id) {
    const t = Taticas.listar(this.clubeTs()).find(x => x.id === id), r = Taticas.excluir(this.clubeTs(), id); this.tsDel = null;
    if (!r.ok) return this.tsAviso(r.motivo, 'err'); if (this.tsAtiva === id) this.tsAtiva = null; this.tsAviso(`Tática "${t ? t.nome : ''}" excluída.`);
  },
  /** Seção "Táticas salvas" (painel recolhível, abaixo de Formação e postura). Fora de partida apenas. */
  secaoTaticasSalvas(L, vivo) {
    if (vivo) return '';                                                   // durante a partida a seção nem aparece
    const lista = Taticas.listar(this.clubeTs()), ativa = lista.find(t => t.id === this.tsAtiva), igual = ativa && Taticas.igual(ativa, L), aberto = !!this.tsAberto;
    const cur = ativa ? `<b>${esc(ativa.nome)}</b>${igual ? '' : ' · alterada'}` : `${lista.length} salva${lista.length === 1 ? '' : 's'}`;
    const msg = this.tsMsg ? `<p class="pf-tmsg ${this.tsMsg.tipo}" role="status">${esc(this.tsMsg.txt)}</p>` : '';
    const item = t => {
      const eh = t.id === this.tsAtiva, alt = eh && !Taticas.igual(t, L), esta = Taticas.igual(t, L);
      if (this.tsRen === t.id) return `<li class="pf-ts__it is-edit"><input class="pf-ts__in" id="t-ts-ren" type="text" maxlength="${TS.NOME_MAX}" value="${esc(this.tsRenTxt != null ? this.tsRenTxt : t.nome)}" aria-label="Novo nome da tática" data-ts="ren">
        <div class="pf-ts__bt"><button type="button" class="pf-btn pf-btn--green" data-a="ts-ren-ok" data-id="${t.id}">Salvar nome</button><button type="button" class="pf-btn-alt" data-a="ts-ren-x">Cancelar</button></div></li>`;
      if (this.tsDel === t.id) return `<li class="pf-ts__it is-del"><p class="pf-ts__q">Excluir <b>${esc(t.nome)}</b>? Não dá para desfazer.</p>
        <div class="pf-ts__bt"><button type="button" class="pf-btn pf-btn--red" data-a="ts-del-ok" data-id="${t.id}">Excluir</button><button type="button" class="pf-btn-alt" data-a="ts-del-x">Cancelar</button></div></li>`;
      return `<li class="pf-ts__it${eh ? ' is-on' : ''}"><div class="pf-ts__id"><b class="pf-ts__n">${esc(t.nome)}</b><span class="pf-ts__m">${esc(t.form)} · ${esc(Tatica.POSTURAS[t.postura] ? Tatica.POSTURAS[t.postura].nome : '')}${esta ? ' · <i class="pf-ts__tag">em uso</i>' : alt ? ' · <i class="pf-ts__tag pf-ts__tag--alt">editando: alterada</i>' : ''}</span></div>
        <div class="pf-ts__bt"><button type="button" class="pf-btn-alt" data-a="ts-apl" data-id="${t.id}"${esta ? ' disabled' : ''}>Aplicar</button>
          <button type="button" class="pf-btn-alt pf-btn-alt--amber" data-a="ts-upd" data-id="${t.id}"${esta ? ' disabled' : ''} title="Grava o esquema que está em campo agora por cima desta tática">Atualizar</button>
          <button type="button" class="pf-btn-alt" data-a="ts-ren" data-id="${t.id}">Renomear</button>
          <button type="button" class="pf-btn-alt" data-a="ts-del" data-id="${t.id}">Excluir</button></div></li>`;
    };
    return `<section class="pf-panel pf-ctrl pf-ts${aberto ? ' is-open' : ''}" aria-label="Táticas salvas">
      <button type="button" class="pf-ctrl__tg" data-a="ts-tg" aria-expanded="${aberto}" aria-controls="t-ts-body">
        <span class="pf-ctrl__tt">${ico(ICO_CAMISA)}Táticas<span class="pf-ctrl__e"> salvas</span></span><span class="pf-ctrl__cur">${cur}</span><i class="pf-ctrl__chev" aria-hidden="true"></i></button>
      <div class="pf-ctrl__body pf-ts__body" id="t-ts-body"${aberto ? '' : ' hidden'}>${`
        <div class="pf-ts__new"><input class="pf-ts__in" id="t-ts-nome" type="text" maxlength="${TS.NOME_MAX}" placeholder="Nome da tática (ex.: Pressão alta)" value="${esc(this.tsNome || '')}" aria-label="Nome da nova tática" data-ts="nome">
          <button type="button" class="pf-btn pf-btn--green" data-a="ts-nova">Salvar esquema atual</button></div>
        <p class="pf-ctrl__dica">Guarda a formação <b>${esc(L.form)}</b>, a postura <b>${esc(Tatica.POSTURAS[L.postura || 'equilibrada'].nome)}</b> e os 11 titulares de agora. Para editar uma tática: aplique, mude o time e toque em <b>Atualizar</b>.</p>
        ${msg}${lista.length ? `<ul class="pf-ts__list">${lista.map(item).join('')}</ul>` : '<p class="pf-ctrl__dica">Nenhuma tática salva ainda.</p>'}`}</div></section>`;
  },
  automatica() {
    const L = this.L(); if (this.aoVivo()) return;
    Tatica.melhor(L); this.sel = null; this.salvar();
    this.avisar(`Escalação automática no ${L.form}: os melhores de cada posição, pesando a energia de cada um.`, 'ok');
  },

  /* ----- Desenho ----- */
  /** Posição do card no campinho (seu gol embaixo): x = lado da formação, y = profundidade ao defender. */
  posCampo(s) {
    if (s.pos === 'GK') return { left: 50, top: 91 };
    return { left: Util.clamp(50 + s.x * 41, 11, 89), top: Util.clamp(78 - (s.rd - 20) * 1.6, 8, 84) };
  },
  render() {
    const L = this.L(), vivo = this.aoVivo(), m = game.match, tj = game.tj, R = Tatica.resumo(L), post = L.postura || 'equilibrada';
    const sel = this.sel, selP = sel && sel.t === 'tit' ? L.slots.get(sel.k) : null, selR = sel && sel.t === 'res' ? L.elenco.find(q => q.nome === sel.n) : null;
    const alv = this.alvo, alvoP = alv && alv.t === 'tit' ? L.slots.get(alv.k) : null, alvoR = alv && alv.t === 'res' ? L.elenco.find(q => q.nome === alv.n) : null;   // 2º jogador da comparação
    const eyebrow = vivo ? (this.ctx && this.ctx.eyebrow ? `${this.ctx.eyebrow}` : `AO VIVO · ${String(Math.min(90, m.minute)).padStart(2, '0')}'`)
                         : this.ctx ? this.ctx.eyebrow : `PRÉ-JOGO · ${Liga.acabou ? 'CAMPEONATO ENCERRADO' : 'RODADA ' + (Liga.S.round + 1)}`;
    const rotFechar = vivo && this.volta === 'jogo' ? 'Voltar ao jogo' : (this.ctx && this.ctx.rotuloFechar) || 'Salvar escalação';
    const M = (l, f) => l.length ? l.reduce((s, p) => s + f(p), 0) / l.length : 0, meio = M(Tatica.ativos(L.mei || []), p => Tatica.ovrEf(p));

    /* ----- Campinho: 11 titulares com mini-camisa (data-k = vaga, mesmo gancho de antes) ----- */
    const chip = s => {
      const p = L.slots.get(s.key), imp = Tatica.rotuloImprov(p), ex = vivo && this.expulso(p), en = Math.round(p.energia), gk = s.pos === 'GK';
      const c0 = this.posCampo(s), pos = { left: c0.left, top: gk ? 89 : 11 + (c0.top - 8) * (59 / 76) };   // abre o espaço entre as linhas para caber o card com nome, OVR e energia
      const fit = selR && Tatica.fator(selR, s.vaga, s.pos, s.ala3) === 1;
      const ovr = imp ? Math.round(p.ovr * Tatica.improv(p)) : p.ovr, noJogo = vivo && p.cj ? (p.cj.verm != null ? 'verm' : p.cj.am != null ? 'am' : '') : '';
      const cls = 'pf-chip' + (selP === p ? ' is-sel' : '') + (alvoP === p ? ' is-alvo' : '') + (ex ? ' is-exp' : '') + (fit ? ' is-fit' : '') + (imp ? (imp.grave ? ' is-grave' : ' is-imp') : '');
      const cartao = p.amarelos >= 2 ? '<i class="pf-flag pf-flag--card pend" title="Pendurado: 2 amarelos acumulados"></i>' : noJogo ? `<i class="pf-flag pf-flag--card ${noJogo === 'verm' ? 'verm' : 'pend'}" title="Cartão nesta partida"></i>` : '';
      return `<button type="button" class="${cls}" data-k="${esc(s.key)}" style="left:${pos.left}%;top:${pos.top}%" aria-pressed="${selP === p || alvoP === p}"
          aria-label="${esc(`${s.rot}: ${p.nome}, ${Tatica.rotPos(p)}, OVR ${ovr}, energia ${en}%${imp ? ', ' + imp.txt : ''}${p.amarelos >= 2 ? ', pendurado' : ''}`)}">
        <span class="pf-chip__kit">${camisaDe(L, gk)}<b class="pf-chip__num" style="${estiloNum(gk ? '#F59E0B' : L.vis.a)}">${p.num}</b>${ex ? '<i class="pf-flag pf-flag--exp">EXP</i>' : imp ? '<i class="pf-flag pf-flag--imp" title="Improvisado">!</i>' : ''}${cartao}</span>
        <span class="pf-chip__name">${esc(p.rot)}</span>
        <span class="pf-chip__row">${selo(p)}<b class="${imp ? 'is-down' : ''}" title="OVR ${p.ovr}">${ovr}</b></span>${enBar(en)}
      </button>`;
    };

    /* ----- Banco de reservas (data-n = nome, mesmo gancho de antes) ----- */
    const res = L.elenco.filter(p => !p.slotKey).sort((a, b) => ORDEM_DET.indexOf(Tatica.rotPos(a)) - ORDEM_DET.indexOf(Tatica.rotPos(b)) || b.ovr - a.ovr);
    const linhaRes = p => {
      const saiu = vivo && tj.saiu.has(p.nome), en = Math.round(p.energia), bloq = saiu || Tatica.indisp(p);
      const fit = selP && !bloq ? (Tatica.fator(p, selP.vaga, selP.slotPos, selP.slotAla3) === 1 ? ' is-fit' : ' is-nofit') : '';
      const cj = [p.amarelos >= 2 ? '<i title="Pendurado: 2 amarelos acumulados"></i>' : ''].join('');
      return `<li><button type="button" class="pf-bench__row${selR === p ? ' is-sel' : ''}${alvoR === p ? ' is-alvo' : ''}${bloq ? ' is-out' : ''}${fit}" data-n="${esc(p.nome)}" ${bloq ? 'disabled' : ''}>
        ${selo(p)}<span class="pf-bench__name">${esc(p.nome)}${cj ? `<span class="pf-bench__cards">${cj}</span>` : ''}${p.suspenso ? '<small>SUSPENSO · cumpre esta rodada</small>' : p.lesionado > 0 ? `<small class="pf-les">LESIONADO · ${esc(p.lesao ? p.lesao.tipo : 'lesão')} · volta em ${Lesao.fmtDias(p.lesionado)}</small>` : saiu ? '<small>JÁ SAIU</small>' : p.retorno != null && p.retorno < 3 ? '<small class="pf-les pf-les--ret">VOLTOU DE LESÃO · risco maior</small>' : ''}</span>
        <span class="pf-bench__ovr">${p.ovr}</span>${enBar(en)}<em class="pf-bench__pct ${enCls(en)}">${en}%</em>
        <span class="pf-swap">${selR === p ? 'Marcado' : alvoR === p ? 'Comparando' : selP && !bloq ? 'Comparar' : 'Ver'}</span></button></li>`;
    };

    const btnSeg = (a, itens, atual, cls = '') => `<div class="pf-seg ${cls}" role="group">${itens.map(([v, txt]) => `<button type="button" class="pf-seg__btn" data-a="${a}" data-v="${v}" aria-pressed="${v === atual}">${txt}</button>`).join('')}</div>`;
    const dica = vivo
      ? `Substituições: <b>${tj.subs + this.novos()} de ${Tatica.MAX_SUBS}</b>. Toque em um jogador para ver a ficha e em outro para comparar; confirme na ficha. As substituições só valem ao fechar esta tela e dá para desfazê-las até lá. Inverter titulares, trocar a formação ou a postura não conta como substituição.`
      : 'Toque em um jogador para ver a ficha e em outro para comparar; confirme a troca na ficha. Antes do jogo as trocas são livres.';
    const msg = this.msg || dica;
    const nSubs = vivo ? tj.subs + this.novos() : 0, subs = vivo ? `<span class="pf-subs${nSubs >= Tatica.MAX_SUBS ? ' is-full' : ''}" id="t-subs">Subs: <b>${nSubs}/${Tatica.MAX_SUBS}</b></span>` : '';
    // redesenho com a tela já aberta não repete a animação de entrada; na comparação, o lugar da ficha é guardado (no celular ela flutua)
    const jaAberta = !!this.el.querySelector('.pf-tact'), comparando = !!(this.sel && this.alvo);
    const altFicha = comparando ? this.el.querySelector('.pf-a-sheet')?.offsetHeight || 0 : 0;
    this.el.innerHTML = `<main class="pf-tact${jaAberta ? ' is-parada' : ''}${comparando ? ' is-comparando' : ''}">
      <div class="pf-tacttop"><button class="pf-foot__btn pf-back" id="t-back" type="button" data-a="fechar">‹ ${vivo && this.volta === 'jogo' ? 'Voltar ao jogo' : 'Voltar'}</button>
        <button class="pf-btn pf-btn--green" id="t-save" type="button" data-a="fechar">${esc(rotFechar)}</button></div>
      <div class="pf-tactgrid">
        <div class="pf-a-title"><section class="pf-panel pf-tbar" aria-labelledby="h-tact">
          <header class="pf-panel__head pf-panel__head--gold"><h2 id="h-tact">${ico(ICO_CAMISA)}Escalação &amp; Tática</h2>
            <div class="pf-badges"><span class="pf-fbadge" id="t-form">${esc(L.form)}</span>${subs}</div></header>
          <div class="pf-tctx">${eyebrow}</div>
          <div class="pf-tstats">
            <div class="pf-tcell pf-tcell--ovr"><span>OVR efetivo</span><b id="t-ovr">${L.ovr.toFixed(1)}</b></div>
            <div class="pf-tcell pf-tcell--ice"><span>Ataque</span><b id="t-ata">${Math.round(L.ataque)}</b></div>
            <div class="pf-tcell pf-tcell--ice"><span>Meio</span><b id="t-mei">${Math.round(meio)}</b></div>
            <div class="pf-tcell pf-tcell--ice"><span>Defesa</span><b id="t-def">${Math.round(L.defesa)}</b></div>
            <div class="pf-tcell pf-tcell--en${R.criticos ? ' is-alert' : ''}"><span>Energia média</span><b id="t-en">${R.energia}%</b></div>
            <div class="pf-tcell pf-tcell--imp${R.improv ? ' is-alert' : ''}" id="t-impcell"><span>Improvisados</span><b id="t-imp">${R.improv}</b></div>
          </div></section></div>
        <div class="pf-a-ctrl"><section class="pf-panel pf-ctrl${this.ctrlAberto ? ' is-open' : ''}" aria-label="Formação e postura">
          <button type="button" class="pf-ctrl__tg" data-a="ctrl" aria-expanded="${!!this.ctrlAberto}" aria-controls="t-ctrl-body">
            <span class="pf-ctrl__tt">${ico(ICO_CAMPO)}Formação<span class="pf-ctrl__e"> e postura</span></span>
            <span class="pf-ctrl__cur"><b>${esc(L.form)}</b> · ${esc(Tatica.POSTURAS[post].nome)}</span><i class="pf-ctrl__chev" aria-hidden="true"></i></button>
          <div class="pf-ctrl__body" id="t-ctrl-body"${this.ctrlAberto ? '' : ' hidden'}>
            <div><h3>${ico(ICO_CAMPO)}Formação</h3>${btnSeg('form', Tatica.FORMACOES.map(f => [f, f]), L.form, 'pf-seg--forms')}<p class="pf-ctrl__d">${Tatica.DESC_FORM[L.form]}</p></div>
            <div><h3>${ico(ICO_APITO)}Postura em campo</h3>${btnSeg('post', Object.entries(Tatica.POSTURAS).map(([k, v]) => [k, v.nome]), post, 'pf-seg--3')}<p class="pf-ctrl__d">${Tatica.POSTURAS[post].desc}</p>
              ${vivo ? '' : '<button type="button" class="pf-btn-alt pf-ctrl__auto" data-a="auto" style="margin-top:12px">Escalação automática</button>'}</div>
            <p class="pf-ctrl__dica">${dica}</p>
          </div>
          ${this.msg ? `<p class="pf-tmsg ${this.msgTipo}" role="status">${esc(msg)}</p>` : ''}
        </section>${this.secaoTaticasSalvas(L, vivo)}</div>
        <div class="pf-a-pitch"><section class="pf-panel" aria-labelledby="h-fld">
          <header class="pf-panel__head pf-panel__head--green"><h2 id="h-fld">${ico(ICO_BOLA)}Titulares</h2><span class="pf-panel__tag">${esc(L.form)} · gol embaixo</span></header>
          <div class="pf-fp" id="t-fp"><svg class="pf-fp__lines" viewBox="0 0 100 148" preserveAspectRatio="none" aria-hidden="true"><rect x="3" y="3" width="94" height="142"/><path d="M3 74h94"/><circle cx="50" cy="74" r="11"/>
            <path d="M28 3v18h44V3M28 145v-18h44v18M39 3v8h22V3M39 145v-8h22v8"/><path d="M41 25a10 6 0 0 0 18 0M41 123a10 6 0 0 1 18 0"/></svg>
            <div id="t-chips">${Tatica.slots(L.form).map(chip).join('')}</div></div></section></div>
        <div class="pf-a-sheet"${altFicha ? ` style="min-height:${altFicha}px"` : ''}><section class="pf-panel pf-sheet" aria-labelledby="h-sheet">${this.ficha(L, vivo)}</section></div>
        <div class="pf-a-bench"><section class="pf-panel" aria-labelledby="h-bench">
          <header class="pf-panel__head pf-panel__head--ink"><h2 id="h-bench">${ico(ICO_APITO)}Banco de reservas</h2><span class="pf-panel__tag" id="t-benchcount">${res.length}</span></header>
          <ol class="pf-bench" id="t-bench">${res.map(linhaRes).join('')}</ol></section></div>
      </div>
      <details class="pf-rules"><summary>Regras de improviso, energia e cartões</summary>
        <h5>Improvisação</h5><p>−20% em setor vizinho (DEF↔MEI, MEI↔ATA), −30% entre defesa e ataque, goleiro improvisado −55%. Na defesa: lateral do outro lado −10%, lateral de zagueiro (ou o contrário) −15%; lateral na ala do seu lado −5%.</p>
        <h5>Energia</h5><p>Abaixo de 60% o jogador perde velocidade, drible, marcação e reflexo; abaixo de 35% fica crítico. Fôlego alto cansa mais devagar; depois dos 28 anos o jogador cansa mais rápido e recupera pior entre as rodadas.</p>
        <h5>Cartões</h5><p>Cartão amarelo no canto da camisa = pendurado (2 amarelos acumulados: o 3º suspende). 2 amarelos no mesmo jogo = expulsão. Expulso não pode ser substituído e cumpre suspensão na rodada seguinte.</p>
        <h5>Substituições</h5><p>Até ${Tatica.MAX_SUBS} por partida, com o relógio pausado. Trocar formação, postura ou inverter titulares não conta. Expulso deixa um buraco: mova-o trocando de posição com outro titular.</p>
      </details>
    </main>`;
  },

  /**
   * Ficha do jogador tocado por último (titular ou reserva): posição, idade, OVR e os 8 atributos. Fica sempre no mesmo
   * lugar e com a mesma altura (sem jogador, mostra a dica), para a lista não pular entre um toque e outro de uma troca.
   * Em campo, o valor efetivo (improviso + cansaço) aparece ao lado quando for menor que o do jogador inteiro.
   */
  ficha(L, vivo) {
    if (this.sel && this.alvo) return this.comparar(L, vivo);
    const cab = `<header class="pf-panel__head pf-panel__head--ice"><h2 id="h-sheet">${ico(ICO_CAMISA)}Ficha do jogador</h2>`;
    const p = this.ver ? L.elenco.find(q => q.nome === this.ver) : null;
    if (!p) return `${cab}</header><p class="pf-sheet__empty" aria-live="polite">Toque em um jogador (titular ou reserva) para ver os atributos dele.</p>`;
    const idade = Tatica.idade(p);                                      // idade na temporada do jogo (a mesma que pesa no cansaço e nas lesões)
    const emCampo = !!p.slotKey, imp = emCampo ? Tatica.rotuloImprov(p) : null, en = Math.round(p.energia);
    const ovrEf = emCampo ? Math.round(Tatica.ovrEf(p)) : p.ovr, gk = emCampo ? p.slotPos === 'GK' : p.posicao === 'GOL';
    const nivel = v => v >= 80 ? 'a' : v >= 70 ? 'b' : v >= 60 ? 'c' : 'd';
    const linha = ([k, rot]) => {
      const v = Number.isFinite(p[k]) ? Math.round(p[k]) : 0;
      const ef = emCampo && k !== 'folego' ? Math.round(Tatica.ef(p, k)) : v;
      return `<div class="pf-attr"><span>${rot}</span><span class="pf-attr__bar"><i class="${nivel(v)}" style="width:${Util.clamp(v, 0, 99)}%"></i></span><b>${v}${ef < v ? `<small title="Valor em campo agora (improviso e cansaço)">${ef}</small>` : ''}</b></div>`;
    };
    const onde = emCampo ? `Titular · ${Tatica.slots(L.form).find(s => s.key === p.slotKey).rot}` : 'Reserva';
    const tags = (imp ? `<span class="pf-tag pf-tag--imp">! ${esc(imp.txt)}</span>` : '') + (p.amarelos >= 2 ? '<span class="pf-tag pf-tag--card"><i></i>Pendurado</span>' : '') + (p.suspenso ? '<span class="pf-tag pf-tag--imp">Suspenso</span>' : '') + (p.lesionado > 0 ? `<span class="pf-tag pf-tag--imp">Lesionado: ${esc(p.lesao ? p.lesao.tipo : 'lesão')} (${p.lesionado} jogo${p.lesionado > 1 ? 's' : ''})</span>` : '') + (p.retorno != null && p.retorno < 3 ? '<span class="pf-tag pf-tag--card"><i></i>Voltou de lesão: risco maior</span>' : '') + (idade >= 31 ? '<span class="pf-tag pf-tag--card"><i></i>Veterano: cansa mais rápido</span>' : '');
    return `${cab}<button type="button" class="pf-sheet__x" data-a="ficha-x" aria-label="Fechar ficha">×</button></header>
      <div class="pf-sheet__body" aria-live="polite">
        <div class="pf-sheet__top">
          <div class="pf-sheet__kit">${camisaDe(L, gk)}<b style="${estiloNum(gk ? '#F59E0B' : L.vis.a)}">${p.num != null ? p.num : ''}</b></div>
          <div><h3 class="pf-sheet__name">${esc(p.nome)}</h3><div class="pf-sheet__meta">${selo(p)}<span class="pf-sheet__role">${esc(onde)}${idade != null ? ' · <b>' + idade + ' anos</b>' : ''}</span></div></div>
          <div class="pf-ovrbox"><span>OVR</span><b>${p.ovr}</b>${emCampo && ovrEf < p.ovr ? `<small title="OVR em campo agora (improviso e cansaço)">em campo ${ovrEf}</small>` : ''}</div>
        </div>
        <div class="pf-sheet__en"><span>Energia</span>${enBar(en, 'pf-en--lg')}<b class="${enCls(en)}">${en}%</b></div>
        ${tags ? `<div class="pf-sheet__tags">${tags}</div>` : ''}
        <div class="pf-attrs">${FICHA_ATTR.map(linha).join('')}</div>
      </div>`;
  },

  /** Ficha em modo COMPARAÇÃO: os dois jogadores lado a lado, com o efeito da troca e o botão de confirmar. */
  comparar(L, vivo) {
    const A = this.sel, B = this.alvo, a = this.jog(A), b = this.jog(B);
    const cab = `<header class="pf-panel__head pf-panel__head--ice"><h2 id="h-sheet">${ico(ICO_CAMISA)}Comparar jogadores</h2></header>`;
    if (!a || !b) return `${cab}<p class="pf-sheet__empty">Seleção inválida.</p>`;
    const tt = A.t === 'tit' && B.t === 'tit', erro = this.checarTroca(A, B);
    const sai = tt ? a : (A.t === 'tit' ? a : b), entra = tt ? b : (A.t === 'tit' ? b : a);
    const emCampo = p => !!p.slotKey, gk = p => (emCampo(p) ? p.slotPos === 'GK' : p.posicao === 'GOL');
    const en = p => Math.round(p.energia);
    // OVR do jogador na vaga do outro (improviso pesa): mostra o efeito real da troca
    const naVaga = (p, v) => Math.round(p.ovr * Tatica.fator(p, v.vaga, v.slotPos, v.slotAla3));
    const cartao = p => `<div class="pf-cmp__p"><div class="pf-sheet__kit">${camisaDe(L, gk(p))}<b style="${estiloNum(gk(p) ? '#F59E0B' : L.vis.a)}">${p.num != null ? p.num : ''}</b></div>
      <h3 class="pf-sheet__name">${esc(p.nomeFalado || p.nome)}</h3><div class="pf-sheet__meta">${selo(p)}<span class="pf-sheet__role">${emCampo(p) ? 'Titular' : 'Reserva'}</span></div>
      <div class="pf-ovrbox"><span>OVR</span><b>${p.ovr}</b></div></div>`;
    const linha = (rot, va, vb, fmt = v => v) => `<div class="pf-cmprow"><b class="${va > vb ? 'win' : va < vb ? 'lose' : ''}">${fmt(va)}</b><span>${rot}</span><b class="${vb > va ? 'win' : vb < va ? 'lose' : ''}">${fmt(vb)}</b></div>`;
    const num = (p, k) => Number.isFinite(p[k]) ? Math.round(p[k]) : 0;
    const efA = naVaga(a, b), efB = naVaga(b, a);
    const efeito = tt
      ? `<p class="pf-cmp__fx"><b>${esc(a.nomeFalado)}</b> vai para a vaga de ${esc(b.nomeFalado)} (OVR em campo <b>${efA}</b>) e <b>${esc(b.nomeFalado)}</b> para a de ${esc(a.nomeFalado)} (<b>${efB}</b>).</p>`
      : `<p class="pf-cmp__fx"><b>${esc(entra.nomeFalado)}</b> entra no lugar de <b>${esc(sai.nomeFalado)}</b>: OVR em campo <b>${naVaga(entra, sai)}</b> (${sai.ovr} do titular).</p>`;
    const rotOk = tt ? 'Confirmar troca de posições' : 'Confirmar substituição';
    return `${cab}<div class="pf-sheet__body pf-cmp" aria-live="polite">
      <div class="pf-cmp__top">${cartao(a)}<span class="pf-cmp__vs">VS</span>${cartao(b)}</div>
      <div class="pf-cmprows">${linha('Energia', en(a), en(b), v => v + '%')}${FICHA_ATTR.map(([k, r]) => linha(r, num(a, k), num(b, k))).join('')}</div>
      ${efeito}
      ${erro ? `<p class="pf-tmsg err" role="alert">${esc(erro)}</p>` : ''}
      <div class="pf-cmp__btns"><button type="button" class="pf-btn pf-btn--green" data-a="conf"${erro ? ' disabled' : ''}>${rotOk}</button>
        <button type="button" class="pf-btn-alt" data-a="cancel">Cancelar</button></div></div>`;
  },

  /** Linha de alertas do time para o Gerenciamento do time (Central): improvisados, cansados, suspensos e pendurados. */
  alertas() {
    const L = this.L(), R = Tatica.resumo(L), nomes = l => l.map(p => esc(p.nomeFalado)).join(', ');
    const susp = L.elenco.filter(p => p.suspenso), pend = L.elenco.filter(p => p.amarelos >= 2 && !p.suspenso);
    const les = L.elenco.filter(p => p.lesionado > 0), ret = L.tit.filter(p => p.retorno != null && p.retorno < 3);
    const itens = [R.improv ? `<b>${R.improv}</b> titular${R.improv > 1 ? 'es' : ''} fora de posição` : '', R.cansados ? `<b>${R.cansados}</b> titular${R.cansados > 1 ? 'es' : ''} abaixo de 60% de energia` : '',
                   susp.length ? `Suspenso${susp.length > 1 ? 's' : ''}: <b>${nomes(susp)}</b>` : '', pend.length ? `Pendurado${pend.length > 1 ? 's' : ''}: <b>${nomes(pend)}</b>` : '',
                   les.length ? `Lesionado${les.length > 1 ? 's' : ''}: <b>${les.map(p => `${esc(p.nomeFalado)} (${Lesao.fmtDias(p.lesionado)})`).join(', ')}</b>` : '', ret.length ? `Recém-recuperado${ret.length > 1 ? 's' : ''} em campo (risco maior): <b>${nomes(ret)}</b>` : '',
                   ...(Liga.avisoSusp || []).map(t => `${esc(t.entra.nomeFalado)} entra no lugar de ${esc(t.sai.nomeFalado)}`)].filter(Boolean);
    return itens.length ? itens.join(' · ') : `Energia média <b>${R.energia}%</b> · titulares descansados e todos na posição de origem.`;
  },

  /** Card resumido da Central do Campeonato. */
  cartaoCentral() {
    const L = this.L(), R = Tatica.resumo(L), P = Tatica.POSTURAS[L.postura || 'equilibrada'];
    const nomes = l => l.map(p => esc(p.nomeFalado)).join(', ');
    const susp = L.elenco.filter(p => p.suspenso), pend = L.elenco.filter(p => p.amarelos >= 2 && !p.suspenso);
    const les = L.elenco.filter(p => p.lesionado > 0);
    const alerta = [R.improv ? `${R.improv} titular${R.improv > 1 ? 'es' : ''} fora de posição` : '', R.cansados ? `${R.cansados} titular${R.cansados > 1 ? 'es' : ''} abaixo de 60% de energia` : '',
                    susp.length ? `<span class="tt-susp">Suspenso${susp.length > 1 ? 's' : ''}: ${nomes(susp)}</span>` : '',
                    pend.length ? `<i class="pend"></i> Pendurado${pend.length > 1 ? 's' : ''}: ${nomes(pend)}` : '',
                    les.length ? `Lesionado${les.length > 1 ? 's' : ''}: ${les.map(p => `${esc(p.nomeFalado)} (${Lesao.fmtDias(p.lesionado)})`).join(', ')}` : '',
                    ...(Liga.avisoSusp || []).map(t => `${esc(t.entra.nomeFalado)} entra no lugar de ${esc(t.sai.nomeFalado)}`)]
      .filter(Boolean).join(' · ');
    return `<h3>Escalação &amp; Tática <span class="badge casa">${L.form}</span></h3><div class="lg-pad">
      <div class="tt-mini"><div><span>Formação</span><b>${L.form}</b></div><div><span>Postura</span><b>${P.nome}</b></div>
        <div class="${R.cansados ? 'warn' : ''}"><span>Energia média</span><b>${R.energia}%</b></div><div class="${R.improv ? 'warn' : ''}"><span>Improvisados</span><b>${R.improv}</b></div></div>
      <p class="lg-msg">${alerta || 'Titulares descansados e todos na posição de origem.'}</p>
      <button type="button" class="btn" data-a="tat">Abrir Escalação &amp; Tática</button></div>`;
  },
};

Painel.el.addEventListener('click', e => {
  const b = e.target.closest('[data-a],[data-k],[data-n]'); if (!b || b.disabled) return;
  if (b.dataset.k) return Painel.tocarTitular(b.dataset.k);
  if (b.dataset.n) return Painel.tocarReserva(b.dataset.n);
  switch (b.dataset.a) {
    case 'fechar': Painel.fechar(); break;
    case 'conf': Painel.confirmarTroca(); break;
    case 'cancel': Painel.cancelarTroca(); break;
    case 'ctrl': Painel.ctrlAberto = !Painel.ctrlAberto; Painel.render(); break;                // recolhe/expande Formação e Postura (só apresentação)
    case 'form': Painel.formacao(b.dataset.v); Painel.render(); break;
    case 'post': Painel.postura(b.dataset.v); Painel.render(); break;
    case 'auto': Painel.automatica(); Painel.render(); break;
    case 'ts-tg': Painel.tsAberto = !Painel.tsAberto; Painel.render(); break;
    case 'ts-nova': Painel.tsSalvarNova(); Painel.render(); break;
    case 'ts-apl': Painel.tsAplicar(b.dataset.id); Painel.render(); break;
    case 'ts-upd': Painel.tsAtualizar(b.dataset.id); Painel.render(); break;
    case 'ts-ren': Painel.tsRen = b.dataset.id; Painel.tsRenTxt = null; Painel.tsDel = null; Painel.render(); { const i = document.getElementById('t-ts-ren'); if (i) { i.focus(); i.select(); } } break;
    case 'ts-ren-ok': Painel.tsRenomear(b.dataset.id, (document.getElementById('t-ts-ren') || {}).value); Painel.render(); break;
    case 'ts-ren-x': Painel.tsRen = null; Painel.render(); break;
    case 'ts-del': Painel.tsDel = b.dataset.id; Painel.tsRen = null; Painel.render(); break;
    case 'ts-del-ok': Painel.tsExcluir(b.dataset.id); Painel.render(); break;
    case 'ts-del-x': Painel.tsDel = null; Painel.render(); break;
    case 'ficha-x': Painel.ver = null; Painel.render(); break;
  }
});
// Campos de texto das táticas salvas: guardam o que foi digitado (o painel é redesenhado a cada ação) e Enter confirma
Painel.el.addEventListener('input', e => { const t = e.target; if (t.dataset && t.dataset.ts === 'nome') Painel.tsNome = t.value; else if (t.dataset && t.dataset.ts === 'ren') Painel.tsRenTxt = t.value; });
Painel.el.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || !e.target.dataset || !e.target.dataset.ts) return; e.preventDefault();
  if (e.target.dataset.ts === 'nome') { Painel.tsSalvarNova(); Painel.render(); } else if (Painel.tsRen) { Painel.tsRenomear(Painel.tsRen, e.target.value); Painel.render(); }
});
// Botão TÁTICA / SUBSTITUIR da transmissão (pausa o cronômetro enquanto a tela está aberta)
$('bc-tat').addEventListener('click', () => { if (game.online && game.online.abrirTatica) game.online.abrirTatica(); else Painel.abrir('jogo'); });

export { Tatica, Painel };
