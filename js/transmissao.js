import { Rnd, Tactics, Scenarios, CFG, Util, Game, Gen } from './motor-campo.js';
import { Liga, Elenco, Sim } from './campeonato.js';
import { syncSliders } from './main.js';
import { Cores, Estadio } from './render-sprites.js';
import { Som } from './audio.js';
import { Tatica, Painel } from './tatica.js';
import { Lesao } from './lesao.js';
import { Disputa } from './penaltis.js';

/* =============================================================================
   TRANSMISSÃO: narração (Ctx + bancos de frases), relógio da partida, minuto a minuto, cartões, gols do adversário,
   aviso do lance decisivo -> campo em tela cheia -> resultado de volta ao feed, placar/HUD e fim de jogo.
   No campeonato, também o lado tático da partida: desgaste de energia a cada minuto, postura pesando nas chances
   de cada lado, substituições e mudanças táticas registradas na linha do tempo (as regras ficam em tatica.js).
   Os métodos de TransmissaoMetodos são da classe Game (usam this = o jogo); instalarTransmissao(Game) os copia para o protótipo.
   ============================================================================= */

/* ----------------------- Narração: contexto com nomes reais ----------------------- */
/**
 * Sorteia nomes reais dos titulares para as frases. Sem campeonato (treino/amistoso) devolve "camisa N" e "seu time" / "Adversário".
 * Fichas das frases: {U} {u} seu clube | {O} {o} clube adversário | {ua} {um} {ud} {ug} {up} atacante/meia/zagueiro/goleiro/qualquer jogador do SEU time |
 * {oa} {om} {od} {og} {op} idem do adversário (um dígito no fim, ex. {um2}, pede outro jogador) | {S} {A} {C} {T} {R} nomes dados pelo jogo.
 * Os grupos (ata/mei/def/gk/tit) são lidos na hora: depois de uma substituição o jogador que entrou já aparece nas frases.
 */
class Ctx {
  constructor(us, op) { this.us = us || null; this.op = op || null; }
  club(lado, minus) {
    const L = lado === 'us' ? this.us : this.op;
    if (L) return L.nome;
    return lado === 'us' ? (minus ? 'seu time' : 'Seu time') : (minus ? 'o Adversário' : 'Adversário');
  }
  /** Jogador sorteado: papel a (ataque), m (meio), d (defesa), g (goleiro), p (qualquer de linha). `fora` = nomes que NÃO podem repetir na mesma frase. */
  jog(lado, papel, fora) {
    const L = lado === 'us' ? this.us : this.op;
    if (!L) return papel === 'g' ? 'o goleiro' : 'camisa ' + Rnd.i(2, 11);
    const campo = l => (l || []).filter(p => !p.expulso);                    // expulso some da narração
    let pool = papel === 'a' ? campo(L.ata) : papel === 'm' ? campo(L.mei) : papel === 'd' ? campo(L.def) : papel === 'g' ? [L.gk] : campo(L.tit).filter(p => p.slotPos !== 'GK');
    if (!pool.length) pool = campo(L.tit).filter(p => p.slotPos !== 'GK');
    if (!pool.length) pool = [L.gk];
    if (fora && fora.size) {                                                  // não repete nome na mesma frase: se o grupo acabou, amplia para o time todo
      const livres = pool.filter(p => !fora.has(p.nomeFalado));
      if (livres.length) return Rnd.pick(livres).nomeFalado;
      if (papel !== 'g') { const todos = campo(L.tit).filter(p => p.slotPos !== 'GK' && !fora.has(p.nomeFalado)); if (todos.length) return Rnd.pick(todos).nomeFalado; }
    }
    return Rnd.pick(pool).nomeFalado;
  }
  /** Goleiro. */
  goleiro(lado) { return this.jog(lado, 'g'); }
  /** Troca as fichas {..} de um modelo de frase. `ex` traz nomes definidos pelo jogo (autor do gol, quem desarmou...). */
  fmt(t, ex = {}) {
    const memo = {}, usados = new Set(Object.values(ex));
    const s = t.replace(/\{(\w+)\}/g, (_, k) => {
      if (k in ex) return ex[k];
      if (k === 'U') return this.club('us'); if (k === 'u') return this.club('us', true);
      if (k === 'O') return this.club('op'); if (k === 'o') return this.club('op', true);
      const m = /^([uo])([amdgp])\d?$/.exec(k); if (!m) return '';
      if (memo[k]) return memo[k];
      const nm = this.jog(m[1] === 'u' ? 'us' : 'op', m[2], usados);
      usados.add(nm); return (memo[k] = nm);
    });
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
}

/* ------------------------ Narração da transmissão (ETAPA 7 + nomes) ------------------------ */
/** Bancos de frases do minuto a minuto (ver as fichas em Ctx). Passes, infiltrações, desarmes da zaga, defesas, cartões, escanteios e gols. */
const Narracao = {
  US: ['{ua} recebe de {um} e tenta a infiltração, mas a zaga fecha o espaço.', '{um} e {um2} trocam passes no meio-campo e não acham linha de passe.',
       '{U} sobe a marcação e {um} pressiona a saída de bola.', '{ua} tenta o drible em cima de {od} e perde a bola.',
       'Lançamento de {um} para {ua}, mas {od} antecipa e afasta.', '{ud} sai jogando com calma e acha {um} no círculo central.',
       'Boa triangulação entre {um}, {ua} e {ua2}, mas a bola volta para trás.', '{ua} se infiltra pela meia-esquerda e {od} faz a cobertura.',
       '{um} arrisca o passe em profundidade e a defesa corta.', 'Cruzamento de {ud} para a área e {od} rebate de cabeça.'],
  OPP: ['{oa} tenta ligação direta para {oa2}, mas {ud} afasta.', '{O} troca passes sem perigo e {om} recua a bola para {od}.', '{om} erra o passe e entrega a bola para {um}.',
        '{O} pressiona a saída de bola, mas {ud} resolve.', 'Bola longa de {od} e {ug} sai do gol para ficar com ela.', '{oa} cruza na área e {ud} afasta sem dificuldade.',
        '{om} tenta o chute de longe e {um} bloqueia.', '{oa} recebe de costas, gira, e a zaga fecha rápido.'],
  MID: ['Jogo truncado no meio-campo: {um} e {om} disputam cada bola.', 'A bola não para com ninguém: disputa intensa no círculo central.', 'Equilíbrio total, os times se estudam.',
        'Jogo corrido, mas nenhum dos times cria perigo.', 'A torcida empurra e a bola rola sem dono no meio.'],
  DESARME_US: ['{ud} chega firme em {oa} e recupera a bola para {U}.', '{ud} desarma {oa} com um carrinho limpo!', '{ud} faz o corte providencial e evita o perigo.'],
  DESARME_OPP: ['{od} desarma {ua} na entrada da área.', '{od} chega antes de {ua} e afasta o perigo.', '{od} faz o desarme firme em {um} e o contra-ataque nasce.'],
  FOUL_US: ['{um} derruba {oa} no meio-campo. O árbitro apita.', 'Entrada forte de {ud} em {oa}, falta marcada.'],
  FOUL_OPP: ['Falta de {od} em {ua}! O árbitro marca.', '{om} derruba {um} e o juiz paralisa o jogo.', 'Falta dura de {od}. {U} ganha fôlego.'],
  YELLOW: ['Cartão amarelo para {X}! Entrada atrasada em {Y}.', 'Amarelo para {X} por reclamação.', 'Cartão amarelo para {X}! Falta por trás em {Y}.', '{X} é advertido com o cartão amarelo.'],
  SECOND_US: 'Segundo amarelo e EXPULSÃO de {X}! {U} fica com um a menos.',
  SECOND_OPP: 'Segundo amarelo e EXPULSÃO de {X}! {U} joga com um a mais.',
  RED_US: 'EXPULSO! {X} leva o vermelho direto. {U} fica com um a menos!',
  RED_OPP: 'EXPULSO! {X} vê o vermelho direto. {U} joga com um a mais!',
  CORNER_US: ['A zaga desvia o cruzamento de {um} e a bola sai pela linha de fundo: escanteio para {u}.', 'Escanteio para {u}! {ua} força o corte e {ug} fica de olho.'],
  CORNER_OPP: ['Escanteio para {o}. {ud} afasta de cabeça.', '{o} ganha escanteio, mas {ug} sai bem e fica com a bola.'],
  SAVE: ['{ug} salta e defende a finalização de {oa} no canto! Que reflexo!', 'DEFESAÇA de {ug}! {oa} bate forte e ele espalma para escanteio.', '{oa} chuta cruzado e {ug} faz a defesa com os pés!'],
  OPP_MISS: ['{oa} chuta de longe e a bola passa perto da trave!', 'Cabeçada de {oa} vai por cima do gol.', '{oa} finaliza mal e a bola sai pela linha de fundo.'],
  US_WASTE: ['{ua} arrisca de longe e a bola vai por cima.', '{og} faz boa defesa em chute de {ua}.', 'Finalização de {um} é bloqueada por {od}.', 'Chute de fora da área de {um} passa rente à trave!'],
  OPP_GOAL: ['Chute cruzado de {S}, sem chance para {ug}.', 'Contra-ataque rápido: {A} lança e {S} finaliza com categoria.', 'Cabeceio firme de {S} depois do cruzamento de {A}.',
             'Falha na marcação de {ud} e {S} bate com liberdade no canto.', 'Bomba de fora da área de {S}, no ângulo!'],
  /** Postura ofensiva: a defesa fica exposta (contra-ataques do rival). */
  CONTRA_OPP: ['{U} adiantado demais: {oa} puxa o contra-ataque e {ud} precisa parar com falta.', 'Com {u} todo no ataque, {O} sai em velocidade e {ug} salva no último instante!',
               'Bola nas costas de {ud}! {oa} aproveita o espaço deixado pela postura ofensiva, mas finaliza mal.'],
  OPP_GOAL_CONTRA: ['Contra-ataque mortal! Com {u} adiantado, {A} lança e {S} sai livre para marcar.', 'A defesa de {u} estava exposta: {S} recebe nas costas e não perdoa {ug}.'],
  /** Expulsão no seu time: o setor do buraco fica exposto (frase escolhida pelo setor do expulso). */
  BURACO: { DEF: ['Com a zaga desfalcada, {oa} entra livre pela vaga do expulso e {ug} sai para abafar!', '{O} explora o buraco na defesa de {u}: {oa} recebe sem marcação e chuta para fora.'],
            MEI: ['Sem um homem no meio, {U} não consegue fechar: {om} conduz livre e acha {oa}.', '{O} rouba no meio-campo desfalcado e sai em velocidade.'],
            ATA: ['{U} com um a menos na frente: a bola volta rápido para o campo de defesa.'] },
  EXPULSO_US: { DEF: 'A zaga de {U} fica com um a menos e exposta. Dá para cobrir a vaga em TÁTICA / SUBSTITUIR.',
                MEI: 'O meio-campo de {U} fica com um a menos: o rival vai chegar mais. Dá para mudar em TÁTICA / SUBSTITUIR.',
                ATA: '{U} fica com um a menos no ataque: vai ser mais difícil criar chances.' },
  /** Postura defensiva: time fechado. */
  FECHADO_US: ['{U} fechado em duas linhas: {ud} e {ud2} anulam a jogada de {oa}.', 'Bloco baixo de {u}: {O} roda a bola sem encontrar espaço.', '{um} recua para ajudar a marcação e {u} se protege.'],
  /** Aviso de "é a sua chance!" por tipo de lance ({C} = quem está com a bola). */
  HEAD: {
    contra: '{C} sai em CONTRA-ATAQUE perigoso! É a sua chance!', entrada: '{C} recebe na entrada da área! É a sua chance!', parada: 'FALTA PERIGOSA a favor! {C} vai para a cobrança. É a sua chance!',
    ponta: '{C} recebe aberto na ponta e vai cruzar. É a sua chance!', fechada: '{O} se fecha na área, mas a bola está com {C}! É a sua chance!', posicional: '{U} domina a posse e {C} acha o espaço! É a sua chance!',
    escanteio: 'ESCANTEIO a favor! {C} vai à bola, área cheia. É a sua chance!', penalti: 'PÊNALTI! {C} pega a bola. É a sua chance!', um_x_um: 'CARA A CARA com {og}! {C} está sozinho. É a sua chance!',
    costas: '{C} recebe nas costas da zaga! É a sua chance!', roubada: '{C} rouba a bola no ataque! É a sua chance!', lado: '{C} acumula pelo lado com os companheiros! É a sua chance!',
    fundo: '{C} chega à linha de fundo! É a sua chance!', rebote: 'A bola sobrou para {C} na entrada da área! É a sua chance!', bloco: '{C} tem espaço para o chute de fora! É a sua chance!',
    isolado: '{C} fica no mano a mano com o lateral na ponta! É a sua chance!', diagonal: '{C} conduz e o companheiro ataca o espaço em diagonal! É a sua chance!',
    longe: 'A bola rola para {C}, livre na meia-lua! É a sua chance!', cabeca: '{C} vai cruzar, o centroavante está na área! É a sua chance!',
    pressao: '{U} pressiona e {C} rouba no meio-campo! É a sua chance!', goleiro: '{og} saiu do gol e a bola sobrou para {C}! É a sua chance!',
    arremesso: 'Lateral perto da área: {C} vai cobrar na área! É a sua chance!', curto: 'Escanteio curto ensaiado: {C} vai à bola! É a sua chance!',
    faltaponta: 'Falta pela ponta! {C} vai levantar na área. É a sua chance!',
  },
  /** Resultado do lance jogado: chave = mensagem do jogo. */
  RES: {
    'DEFENDEU!': ['save', 'DEFENDEU! {og} faz a defesa e segura o placar.'],
    'PARA FORA!': ['miss', 'PARA FORA! {S} finaliza e a bola passa longe do gol... que chance!'],
    'IMPEDIMENTO!': ['flag', 'IMPEDIMENTO! {R} estava adiantado. O bandeirinha levanta a bandeira e anula a jogada.'],
    'DESARMADO!': ['miss', 'DESARMADO! {T} chega firme e rouba a bola de {C}.'],
    'TEMPO ESGOTADO!': ['miss', 'A jogada esfria: {C} demorou e a defesa se reorganizou.'],
    'TOQUE DUPLO!': ['flag', 'TOQUE DUPLO de {C}! O árbitro anula a cobrança.'],
    'BOLA PERDIDA!': ['miss', 'BOLA PERDIDA! A jogada de {C} passou do limite e morreu.'],
    'PÊNALTI PERDIDO!': ['miss', 'PÊNALTI PERDIDO! {C} chutou errado...'],
  },
  GOL_US: { abre: 'GOLAÇO! {S} abre o placar para {u}!', empata: 'GOLAÇO! {S} empata a partida!', diminui: 'GOL! {S} diminui a desvantagem!', frente: 'GOLAÇO! {S} coloca {u} na frente!', amplia: 'GOL! {S} amplia a vantagem!' },
};

/* ------------------- Cores dos lances na narração (cada time com a sua, texto de alto contraste) ------------------- */
const FUNDO_FEED = '#111417', TEXTO_CLARO = '#ffffff', TEXTO_ESCURO = '#0b0d0f';
/** Luminância relativa e razão de contraste (WCAG 2.x). */
const lumRel = hex => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; const [r, g, b] = Cores.rgb(hex); return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const contraste = (a, b) => { const x = lumRel(a), y = lumRel(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const distCor = (a, b) => { const p = Cores.rgb(a), q = Cores.rgb(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
/**
 * Cor da faixa dos lances de um time — SEMPRE uma cor do próprio uniforme em campo (cands, em ordem: camisa, detalhe, 3ª cor, calção).
 * Usa a 1ª cor que não se pareça com a do outro time (evitar); se nenhuma servir, a mais diferente delas.
 * Cor escura que some no fundo da narração (camisa preta, por exemplo) continua sendo a cor do time, mas ganha contorno (ol) na cor
 * do próprio uniforme mais visível. Texto branco ou quase preto, o de maior contraste com a faixa.
 */
function corDoTime(cands, evitar) {
  const cs = [...new Set(cands.filter(Boolean))];
  const bg = (evitar ? cs.find(c => distCor(c, evitar) >= 130) || cs.slice().sort((a, b) => distCor(b, evitar) - distCor(a, evitar))[0] : cs[0]) || '#4b5563';
  const fg = contraste(bg, TEXTO_CLARO) >= contraste(bg, TEXTO_ESCURO) ? TEXTO_CLARO : TEXTO_ESCURO;
  const someNoFundo = contraste(bg, FUNDO_FEED) < 1.45;
  const realce = someNoFundo ? (cs.filter(c => c !== bg).sort((a, b) => contraste(b, FUNDO_FEED) - contraste(a, FUNDO_FEED))[0] || '#e5e7eb') : null;
  return { bg, fg, bd: realce || Cores.tint(bg, lumRel(bg) > 0.35 ? -0.35 : 0.4), ol: realce || 'transparent' };
}

/* ------------------------------ Métodos da transmissão (classe Game) ------------------------------ */
class TransmissaoMetodos {
  /* ----- Campeonato na partida: começar, uniformes/siglas, placar com mando, registro do resultado ----- */
  /**
   * Começa a partida do usuário na rodada: energias (seu time como ficou na rodada anterior, rival inteiro), uniformes,
   * formação/postura salvas em Tática & Elenco, atributos efetivos do elenco e a transmissão.
   */
  startLeagueMatch(fx, esc) {
    const eu = Liga.S.user, us = Liga.L[eu], op = Liga.L[fx.h === eu ? fx.a : fx.h];
    Liga.liberarEscalacao();
    Tatica.prepararPartida(us, op, Liga.S);
    Liga.travarEscalacao();                                                  // o que mudar durante o jogo não altera a escalação salva
    Elenco.vestir(us, op, esc || { us: 0, op: 0 });
    this.lineups = { us, op }; this.cx = new Ctx(us, op); this.fora = fx.a === eu; this.fxAtual = fx;
    this.tj = { subs: 0, saiu: new Set(), cansados: new Set() };            // estado tático da partida: substituições feitas e quem já saiu
    this.atualizarVazios();                                                   // ninguém expulso no começo
    Tactics.forms.us = us.form; Tactics.forms.opp = Elenco.FORM; Tactics.postura = us.postura || 'equilibrada';
    for (const [id, k] of [['s-fa', 'us'], ['s-fd', 'opp']]) document.getElementById(id).value = Tactics.forms[k];
    this.forceScn = 'rand'; Scenarios.forceN = 0; this.showAids = false; document.getElementById('s-aids').checked = false;
    this.stash = null; Object.assign(this.attr, Elenco.attr(us, op)); syncSliders();
    document.body.classList.remove('train'); document.body.classList.add('liga'); this.$('cfg').classList.remove('open');
    this.mode = 'match'; this.started = true; this.$('next').textContent = 'Pular lance';
    this.mostrarTimes();
    this.newMatch(); this.match.fx = fx;
  }
  /** Volta ao modo sem campeonato (treino/amistoso): nomes e uniformes genéricos. Partida abandonada não deixa cansaço "fantasma". */
  sairLiga() {
    if (this.disputa) { this.disputa.cancelar(); this.disputa = null; }
    if (this.online && this.online.encerrar) this.online.encerrar();
    this.online = null;
    const L = this.lineups;
    if (L && Liga.S) { Liga.liberarEscalacao(); Tatica.limparPartida(L.us); Tatica.limparPartida(L.op); Tatica.lerEnergias(L.us, Liga.S); Tatica.recalc(L.us); Tatica.resetarRival(L.op); }
    this.lineups = null; this.tj = null; Tactics.postura = 'equilibrada'; this.atualizarVazios();
    this.cx = new Ctx(); this.fora = false; this.fxAtual = null; document.body.classList.remove('liga'); this.mostrarTimes();
  }
  /** Siglas e cores de cada lado nos placares (quem joga em casa fica à esquerda). */
  mostrarTimes() {
    const L = this.lineups;
    const cor = t => t.kitJogo ? { a: t.kitJogo.camisaPrimaria, b: t.kitJogo.camisaSecundaria } : { a: t.vis.a, b: t.vis.b };
    const eu = L ? { sg: L.us.sg, ...cor(L.us), nome: L.us.nome } : { sg: 'MEU', a: '#facc15', b: '#15803d', nome: 'Meu Time' };
    const rv = L ? { sg: L.op.sg, ...cor(L.op), nome: L.op.nome } : { sg: 'ADV', a: '#dc2626', b: '#f8fafc', nome: 'Adversário' };
    const [l, r] = this.fora ? [rv, eu] : [eu, rv], lEu = !this.fora;
    this.$('tv-ln').textContent = l.sg; this.$('tv-rn').textContent = r.sg;
    for (const [id, t] of [['tv-ls', l], ['tv-rs', r]]) { const s = this.$(id); s.style.setProperty('--a', t.a); s.style.setProperty('--b', t.b); const pn = s.parentNode; pn.style.setProperty('--tc', t.a);
      pn.style.setProperty('--tf', Cores.lum(t.a) > 0.55 ? '#0A0F0C' : '#F8FAFC');                                        // texto legível sobre a cor do clube
      pn.style.setProperty('--tb', Elenco.dist(t.a, t.b) > 90 ? t.b : '#F8FAFC'); }               // faixa lateral: 2ª cor da camisa (ou branco se for parecida)   // --tc: brilho na cor do time atrás do nome
    this.$('tv-l').title = l.nome; this.$('tv-r').title = r.nome;
    this.$('tv-l').className = 'tv-team home ' + (lEu ? 'me' : 'rv'); this.$('tv-r').className = 'tv-team away ' + (lEu ? 'rv' : 'me');
    this.$('h-l').textContent = L ? l.sg : (lEu ? 'MEU TIME' : 'ADVERSÁRIO'); this.$('h-r').textContent = L ? r.sg : (lEu ? 'ADVERSÁRIO' : 'MEU TIME');
    this.$('h-l').className = lEu ? 'us' : 'op'; this.$('h-r').className = lEu ? 'op' : 'us';
    const kc = t => t && t.kitJogo ? [t.kitJogo.camisaPrimaria, t.kitJogo.camisaSecundaria, t.kitJogo.camisaTerciaria, t.kitJogo.calcao] : null;
    const cu = corDoTime(kc(L && L.us) || [eu.a, eu.b]), co = corDoTime(kc(L && L.op) || [rv.a, rv.b], cu.bg), fd = this.$('bc-feed');
    for (const [k, c] of [['us', cu], ['op', co]]) for (const p of ['bg', 'fg', 'bd', 'ol']) fd.style.setProperty(`--${k}-${p}`, c[p]);   // usadas por .ev.t-us / .ev.t-op
    // Estádio do MANDANTE: torcida e decoração com as cores tradicionais (camisa titular) de cada clube
    const tradicao = (t, a, b) => t ? { sg: t.sg, cores: [t.vis.a, t.vis.b, t.vis.c].filter(Boolean) } : { sg: a, cores: b };
    const meu = tradicao(L && L.us, 'MEU', ['#facc15', '#15803d']), deles = tradicao(L && L.op, 'ADV', ['#dc2626', '#f8fafc']);
    const [casa, fora] = this.fora ? [deles, meu] : [meu, deles];
    Estadio.montar(casa, fora);
    this.$('bc-head').style.setProperty('--torcida', `url(${Estadio.cfg.torCasa[0].toDataURL()})`);   // fundo do placar da transmissão
  }
  /** [gols da esquerda, gols da direita] nos placares. */
  lr() { const m = this.match; return this.fora ? [m.away, m.home] : [m.home, m.away]; }
  /** "Flamengo 2 x 1 Vasco" (campeonato) ou "MEU TIME 2 x 1 ADVERSÁRIO". */
  placarTxt() {
    const [l, r] = this.lr(), L = this.lineups;
    if (!L) return `MEU TIME ${l} x ${r} ADVERSÁRIO`;
    const [a, b] = this.fora ? [L.op, L.us] : [L.us, L.op];
    return `${a.nome} ${l} x ${r} ${b.nome}`;
  }
  /** Cartões da partida por clube ({ clube: [{ nome, am, verm }] }), lidos antes de limpar o estado do jogo. */
  cartoesDaPartida() {
    const out = {};
    for (const T of [this.lineups.us, this.lineups.op])
      out[T.idx] = T.elenco.filter(p => p.cj).map(p => ({ id: p.id, nome: p.nome, am: p.cj.am != null, verm: p.cj.verm != null }));
    return out;
  }
  /** Campeonato: grava o resultado e os cartões (suspensões), simula os outros 9 jogos da rodada (bots) e salva. */
  registrarLiga(cartoes) {
    const m = this.match, fx = m.fx, casa = fx.h === Liga.S.user;
    const g = m.log.slice().sort((a, b) => a.min - b.min).map(e => [Math.max(1, Math.min(this.durMin(), e.min)), (e.us === casa) ? 'h' : 'a', e.scorer || 'Autor não informado']);
    if (m.pen) fx.pen = { eu: m.pen.eu, ele: m.pen.ele };                                  // decisão por pênaltis em campo (copas): a carreira respeita
    Liga.concluirRodada(fx, casa ? m.home : m.away, casa ? m.away : m.home, g, cartoes, [fx.h, fx.a]);   // lesões dos dois times já foram sorteadas minuto a minuto
  }

  /* ----- Sistema tático durante a partida (campeonato) ----- */
  /** Vagas vazias (expulsos) de cada lado, para o gerador de lances não colocar ninguém nelas (Tactics.vazios). */
  atualizarVazios() {
    const L = this.lineups, vz = T => new Set(T ? T.tit.filter(p => p.expulso).map(p => p.slotKey) : []);
    Tactics.vazios.us = vz(L && L.us); Tactics.vazios.opp = vz(L && L.op);
  }
  /**
   * Depois de uma expulsão no campeonato: o time fica com um a menos (forças, atributos e lances recalculados) e o buraco fica
   * no setor do expulso. O rival (bot) recompõe a zaga trazendo um atacante; no seu time a narração avisa e você decide.
   */
  aposExpulsao(side, p, min, motivo) {
    const L = this.lineups, T = side === 'us' ? L.us : L.op;
    if (side === 'opp' && p.vaga === 'DEF') {
      const a = Tatica.ativos(T.ata).find(q => !q.expulso);
      if (a && !a.expulso) { Tatica.trocarPosicoes(T, p, a); this.feed(min, 'tat', '', this.cx.fmt(`{O} se reorganiza: ${a.nomeFalado} recua para cobrir a defesa e o time fica com um a menos no ataque.`), false, 'op'); }
    }
    if (side === 'us' && motivo !== 'lesao') this.feed(min, 'tat', '', this.cx.fmt(Narracao.EXPULSO_US[p.vaga] || Narracao.EXPULSO_US.MEI), false, 'us');
    this.atualizarVazios(); Tatica.recalc(T); Object.assign(this.attr, Elenco.attr(L.us, L.op));
    this.ajustarPlano(); this._hudKey = ''; this.refreshStatus();
    if (side === 'us') this.forcarTatica(motivo === 'lesao'
      ? `LESÃO: ${p.nomeFalado} não pode continuar e não há substituição possível. Reorganize o time e toque em "Voltar ao jogo".`
      : `EXPULSÃO: ${p.nomeFalado} está fora. Reorganize o time (formação, postura, cobertura do setor) e toque em "Voltar ao jogo".`);
  }
  /**
   * Abre sozinha a Tática & Elenco quando o SEU time perde um jogador em campo (expulsão, ou lesão com troca automática).
   * Offline o relógio fica parado enquanto a tela está aberta; online (contra bot ou outro técnico) quem decide é o controlador
   * da partida, que abre a tela por tempo limitado SEM gastar um dos tempos técnicos. Nada acontece em simulações silenciosas.
   */
  forcarTatica(texto) {
    if (this._quiet || !this.lineups || !this.tj || !this.match || this.match.simulated || this.match.over) return;
    if (this.online) { if (this.online.taticaForcada) this.online.taticaForcada(texto); return; }
    if (Painel.aberta()) { Painel.avisar(texto, 'warn'); Painel.render(); return; }       // já aberta (ex.: intervalo): só avisa
    Painel.abrir('jogo'); if (!Painel.aberta()) return;                                   // fora da transmissão (lance do usuário) não abre
    Painel.avisar(texto, 'warn'); Painel.render();
  }
  /**
   * Lesões minuto a minuto (campeonato): cada jogador em campo tem uma chance pequena, multiplicada pelo cansaço de AGORA,
   * pela idade, pela volta recente de lesão e pela postura (regras em lesao.js). No máximo 2 lesões por time e jogo.
   */
  sortearLesoes(min) {
    const L = this.lineups, m = this.match, cont = m.lesoes || (m.lesoes = { us: 0, op: 0 });
    for (const side of ['us', 'op']) {
      const T = L[side], post = side === 'us' ? Tactics.postura : 'equilibrada', ritmo = (Tatica.POSTURAS[post] || Tatica.POSTURAS.equilibrada).ritmo;
      if (cont[side] >= 2) continue;
      for (const p of T.tit) {
        if (p.expulso) continue;
        const pr = Lesao.riscoMinuto(p, { energia: p.energia, ritmo, entrada: Lesao.entrada(Liga.S, p) });
        if (Math.random() < pr) { this.lesionar(side, T, p, min); break; }
      }
    }
  }
  /**
   * Um jogador se machuca: a lesão é gravada no campeonato (fica fora os próximos jogos) e ele deixa o campo.
   * Se ainda há substituições (limite de 5) e alguém no banco, entra o reserva mais adequado à vaga; senão o time segue com um a menos.
   */
  lesionar(side, T, p, min) {
    const m = this.match, L = this.lineups, cx = this.cx, t = side === 'us' ? 'us' : 'op', g = Lesao.gravidade(p);
    Lesao.registrar(Liga.S, p, g); (m.lesoes || (m.lesoes = { us: 0, op: 0 }))[side]++;
    p.lesionado = g.dias; p.lesao = { tipo: g.tipo, grau: g.grau };
    const saiu = side === 'us' ? this.tj.saiu : (m.saiuOp || (m.saiuOp = new Set())), feitas = side === 'us' ? this.tj.subs : (m.subsOp || 0);
    const slot = Tatica.slots(T.form).find(s => s.key === p.slotKey);
    const banco = T.elenco.filter(q => !q.slotKey && !Tatica.indisp(q) && !q.expulso && !saiu.has(q.nome));
    const fim = `${g.tipo.toLowerCase()}, fora por ${Lesao.fmtDias(g.dias)}`;
    Som.apito('curto');
    const interativo = side === 'us' && !this._quiet && !this.online && !!this.tj && !m.simulated && !m.over;
    if (interativo && slot && banco.length && feitas < Tatica.MAX_SUBS) {
      // SEU time: o jogo para e o jogador machucado FICA no campo até você tirá-lo na Tática (não há troca automática).
      p.lesaoPendente = true;
      const texto = `LESÃO: ${p.nomeFalado} sente e não consegue continuar (${fim}). O jogo está parado: substitua-o para voltar.`;
      this.feed(min, 'tat', '', cx.fmt(texto), false, 'us'); this.refreshStatus();
      this.forcarTatica(texto);
    } else if (slot && banco.length && feitas < Tatica.MAX_SUBS) {
      const melhor = Math.max(...banco.map(q => Tatica.fator(q, slot.vaga, slot.pos, slot.ala3)));
      const entra = banco.filter(q => Tatica.fator(q, slot.vaga, slot.pos, slot.ala3) === melhor).sort((a, b) => Tatica.valorVaga(slot, b) - Tatica.valorVaga(slot, a))[0];
      saiu.add(p.nome);
      if (side === 'us') this.tj.subs++; else m.subsOp = feitas + 1;
      Tatica.substituir(T, p, entra);
      const texto = `LESÃO: ${p.nomeFalado} sente e não consegue continuar (${fim}). Entra ${entra.nomeFalado}.`;
      if (side === 'us') { this.aposMudancaTatica('sub', texto); this.forcarTatica(`${texto} Confira o time e toque em "Voltar ao jogo".`); }
      else { this.atualizarVazios(); Tatica.recalc(T); Object.assign(this.attr, Elenco.attr(L.us, L.op)); this.feed(min, 'sub', '', cx.fmt(`LESÃO no {O}: ${p.nomeFalado} deixa o campo (${fim}). Entra ${entra.nomeFalado}.`), false, 'op'); this.ajustarPlano(); this._hudKey = ''; this.refreshStatus(); }
    } else {
      p.expulso = true; p.lesaoJogo = true;                                          // sem substituição possível: o time joga com um a menos (o buraco pesa no setor dele)
      this.feed(min, 'tat', '', cx.fmt(`LESÃO: ${p.nomeFalado} se machuca (${fim}) e {${side === 'us' ? 'U' : 'O'}} segue com um a menos: ${feitas >= Tatica.MAX_SUBS ? 'não há mais substituições' : 'não há quem substituí-lo'}.`), false, t);
      this.aposExpulsao(side, p, min, 'lesao');
    }
  }
  /**
   * Um minuto de jogo: todos em campo perdem energia (seu time no ritmo da postura escolhida, o rival no ritmo normal),
   * as forças dos times e os atributos do jogo são recalculados com os valores efetivos e, abaixo de 35%, a narração avisa.
   */
  minutoTatico(min, quiet) {
    const L = this.lineups; if (!L || !this.match) return;
    Tatica.desgastar(L.us, Tactics.postura, 1); Tatica.desgastar(L.op, 'equilibrada', 1);
    if (this.match.fx && Liga.S && !this.online) { this._quiet = !!quiet; try { this.sortearLesoes(min); } finally { this._quiet = false; } }   // campeonato: o cansaço de agora alimenta o risco de lesão (simulação silenciosa não abre telas)
    Tatica.recalc(L.us); Tatica.recalc(L.op);
    Object.assign(this.attr, Elenco.attr(L.us, L.op));
    if (!quiet && this.tj && !this.online) { const ml = L.us.tit.find(q => q.lesaoPendente && q.lesionado > 0 && !q.expulso); if (ml && !Painel.aberta()) this.forcarTatica(`LESÃO: ${ml.nomeFalado} está machucado e precisa sair. Substitua-o para voltar ao jogo.`); }   // a tela não abriu no ato (lance rolando): insiste
    if (quiet || !this.tj) return;
    for (const p of L.us.tit) if (p.energia < 35 && !this.tj.cansados.has(p.nome)) {
      this.tj.cansados.add(p.nome);
      this.feed(min, 'tat', '', `${p.nomeFalado} está no limite físico (energia ${Math.round(p.energia)}%) e rende bem menos. Hora de pensar numa substituição.`, false, 'us');
    }
  }
  /**
   * Depois de uma mudança na Tática & Elenco durante a partida: formação/postura passam a valer no motor dos lances,
   * forças e atributos são recalculados, os lances que faltam são reajustados e a mudança entra na linha do tempo.
   */
  aposMudancaTatica(cls, texto) {
    const L = this.lineups, m = this.match; if (!L || !m) return;
    Tactics.forms.us = L.us.form; Tactics.postura = L.us.postura || 'equilibrada';
    const sel = this.$('s-fa'); if (sel) sel.value = Tactics.forms.us;
    this.atualizarVazios();                                                   // o buraco do expulso pode ter mudado de setor
    Tatica.recalc(L.us); Object.assign(this.attr, Elenco.attr(L.us, L.op));
    if (this.online && this.online.taticaMudou) this.online.taticaMudou(); else this.ajustarPlano();   // online: o controlador avisa o rival e replaneja os lances
    if (texto) {
      const t = this.cx.fmt(texto);
      this.feed(m.minute, cls, '', t, false, 'us');
      if (cls === 'sub') m.subsLog.push({ min: m.minute, text: t });
    }
    this._hudKey = ''; this.refreshStatus();
  }
  /**
   * Reajusta os lances jogáveis que ainda faltam conforme a postura e a força atual do time: a quantidade alvo é a da partida
   * inteira proporcional ao tempo restante. Só acrescenta ou retira lances (os já sorteados continuam onde estavam).
   */
  ajustarPlano() {
    const m = this.match, L = this.lineups; if (!L || !m || m.over || m.simulated || m.dur === 120) return;     // na prorrogação os lances já sorteados ficam
    const ini = m.minute + 2, fim = 87;
    // expulsões: cada buraco no SEU time tira chances (mais no ataque); buraco no rival abre chances (mais na zaga dele)
    const exp = Tatica.reducaoAtaque(L.us) * (1 + 0.6 * (Tatica.exposicao(L.op) - 1));
    const total = Elenco.qtdLances(L.us, L.op, m.sorte, Tactics.postura), alvo = Math.round(total * exp * Util.clamp((fim - m.minute) / (fim - 3), 0, 1));
    const livre = min => min >= ini && min <= fim && !(min >= 44 && min <= 46) && m.plan.every(p => Math.abs(p.min - min) > 3);
    for (let t = 0; m.plan.length < alvo && t < 80; t++) {
      const min = Rnd.i(ini, fim); if (!livre(min)) continue;
      const type = this.nextType(); if (type === 'penalti') this.penPlanned = true;
      m.plan.push({ min, type });
    }
    while (m.plan.length > alvo) m.plan.splice(Rnd.i(0, m.plan.length - 1), 1);
    m.plan.sort((a, b) => a.min - b.min); this.lastType = null;
    m.total = m.plays + m.plan.length;
  }

  /** MODO LANCES DE PARTIDA: devolve os atributos escolhidos pelo jogador e começa uma partida nova. */
  startMatch() {
    this.sairLiga();
    if (this.aoAmistoso) this.aoAmistoso();                                   // configurações de gameplay salvas no Treino (js/treino.js)
    else if (this.stash) { Object.assign(this.attr, this.stash); this.stash = null; }
    this.stash = null;
    this.mode = 'match'; this.started = true;
    document.body.classList.remove('train'); this.$('next').textContent = 'Pular lance';
    this.newMatch();
  }

  /* ----- Partida: TRANSMISSÃO AO VIVO + lances jogáveis (ETAPA 7) ----- */
  /**
   * Dois modos alternados (this.view):
   *   'broadcast' : tela de transmissão (texto minuto a minuto). O campo fica escondido; o motor da física fica PAUSADO.
   *   'play'      : o canvas do campo em tela cheia, para você jogar um dos 4-6 lances decisivos da partida.
   * Fases da transmissão (match.phase): 'run' (relógio correndo) | 'pause' (intervalo / respiro após o lance) |
   * 'prompt' (aviso "É a sua chance!", 1 s) | 'play' (jogando no campo) | 'final' (apito final) | 'end' (resumo).
   */
  newMatch() {
    if (this.disputa) { this.disputa.cancelar(); this.disputa = null; }
    this.match = this.freshMatch();
    this.lastType = null; this._hudKey = '';
    this.$('end').classList.remove('show');
    this.$('bc-feed').innerHTML = ''; this.$('bc-stpanel').classList.remove('show');
    this.match.plan = this.planPlays(); this.match.total = this.match.plan.length;
    this.loadScenario(Scenarios.make(this.match.plan[0].type));      // só para o motor ter um estado válido; o lance de verdade é sorteado ao jogar
    this.view = 'broadcast'; this.setBroadcastUI(true);
    this.feed(0, 'info', '', this.lineups
      ? `${this.online ? this.online.rotulo : 'RODADA ' + (Liga.S.round + 1)} · COMEÇA O JOGO! ${this.lineups.us.nome} e ${this.lineups.op.nome}, ${this.fora ? 'fora de casa' : 'em casa'}. ${this.lineups.us.nome} no ${this.lineups.us.form}, postura ${Tatica.POSTURAS[Tactics.postura].nome.toLowerCase()}. A bola rola no estádio lotado...`
      : 'COMEÇA O JOGO! A bola rola no estádio lotado...');
    if (this.started) Som.apito('curto');                         // apito inicial
  }
  /** Estado de uma partida nova. rhythm = "ritmo" da partida (sorteado), usado só na estimativa de equilíbrio; sorte = parte aleatória da quantidade de lances. */
  freshMatch() {
    const g = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());   // normal(0,1)
    return { minute: 0, clock: 0, phase: 'run', pauseT: 0, after: null, cur: null, promptEl: null, plan: [], total: 0, goalsUs: 0,
             cards: { us: { y: 0, r: 0 }, opp: { y: 0, r: 0 } },
             home: 0, away: 0, over: false, plays: 0, log: [], stats: {}, simulated: false, rhythm: Math.exp(0.4 * g()), g, scheduled: 0,
             amarelos: new Set(), expulsos: new Set(), fx: null, registrado: false, sorte: Rnd.r(-1.3, 1.3), subsLog: [] };
  }
  /** Sorteia os lances decisivos: um por "faixa" da partida (bem espalhados), nunca no intervalo, cada um com um tipo de cenário (pênalti raro, no máximo 1). */
  planPlays() {
    const n = this.lineups ? Elenco.qtdLances(this.lineups.us, this.lineups.op, this.match.sorte, Tactics.postura) : Rnd.i(CFG.BC_PLAYS[0], CFG.BC_PLAYS[1]), lo = 3, hi = 88, seg = (hi - lo) / n, plan = [];
    this.penPlanned = false;                                                     // pênalti: no máximo um por partida
    for (let k = 0; k < n; k++) {
      let min = Math.round(lo + (k + Rnd.r(0.15, 0.85)) * seg);
      if (min >= 44 && min <= 46) min = 47;
      if (plan.length && min <= plan[plan.length - 1].min + 3) min = plan[plan.length - 1].min + 4;
      min = Math.min(min, 87);
      const type = this.nextType(); this.lastType = type; if (type === 'penalti') this.penPlanned = true;
      plan.push({ min, type });
    }
    this.lastType = null;
    return plan;
  }
  /**
   * Chances do SEU time por minuto (só para a estimativa de equilíbrio mostrada nas Opções). Depende da força relativa
   * (seu ataque + sua defesa) x (ataque + defesa do adversário).
   */
  lanceRate(withRhythm = true) {
    const a = this.attr, atk = a.force * 0.2 + a.curve * 0.2 + a.speed * 0.2 + a.dribble * 0.25 + a.pos * 0.15, def = a.mark * 0.6 + a.reflex * 0.4;
    const us = 0.6 * atk + 0.4 * a.mdef, opp = 0.6 * a.oatk + 0.4 * def;
    const r = 0.155 * Math.exp(2.0 * (us - opp) / 100) * (withRhythm && this.match ? this.match.rhythm : 1);
    return Util.clamp(r, 0.03, 0.55);
  }
  /** Tipo do próximo lance no plano (pesos base: o placar ainda não existe). Pênalti no máximo um por partida. */
  nextType() {
    if (this.forceScn !== 'rand') return this.forceScn;
    return Scenarios.sortear(null, this.lastType, this.penPlanned);
  }
  /**
   * Na hora do lance, o tipo é sorteado de novo com o CONTEXTO da partida (placar, minuto e postura: Scenarios.pesos).
   * O pênalti planejado continua pênalti, e o sorteio na hora nunca cria um pênalti novo (a frequência fica a mesma).
   */
  tipoNaHora(cur, min) {
    if (this.forceScn !== 'rand') return this.forceScn;
    if (cur.type === 'penalti') return cur.type;
    const m = this.match, ctx = { saldo: m.home - m.away, min, postura: Tactics.postura };
    return Scenarios.sortear(ctx, this.lastType, true);
  }

  /* ----- Interface da transmissão ----- */
  /** Liga/desliga a tela de transmissão (fade). As configurações de gameplay ficam no painel do Treino (js/treino.js). */
  setBroadcastUI(on) {
    document.body.classList.toggle('bc-on', on);
    document.body.classList.toggle('mplay', !on && this.mode === 'match');
    this.input.cancel();
  }
  /** Acrescenta uma linha na narração (minuto + texto, ícone vetorial pela classe) e rola o feed. btn = bloco de lance decisivo; time = 'us' | 'op' pinta a linha com a cor do time. */
  feed(min, cls, _ico, text, btn, time) {
    const box = this.$('bc-feed'), row = document.createElement('div');
    row.className = 'ev ev-' + cls;
    const t = time || (cls === 'us' || cls === 'usgoal' ? 'us' : cls === 'opp' || cls === 'oppgoal' ? 'op' : null);   // de qual time é o lance
    if (t && !btn) row.classList.add('t-' + t);                                                                       // faixa na cor do time
    const mm = document.createElement('div'); mm.className = 'ev-min'; mm.textContent = String(Math.min(this.durMin(), min)).padStart(2, '0') + "'";
    const tx = document.createElement('div'); tx.className = 'ev-txt';
    const ic = Game.ICON[cls]; if (ic) { const sp = document.createElement('span'); sp.className = ic[0] === '<' ? 'ico' : 'cardsym ' + ic; if (ic[0] === '<') sp.innerHTML = ic; tx.append(sp); }
    tx.append(document.createTextNode(text));
    if (btn) {
      const top = document.createElement('div'); top.className = 'row'; top.append(mm, tx); row.append(top);
      const pr = document.createElement('div'); pr.className = 'prep';
      pr.innerHTML = '<span>Prepare-se · começa em <b class="cd">' + Math.ceil(CFG.BC_AUTO_DELAY) + '</b>s</span><i class="pbar"></i>';
      pr.querySelector('.pbar').style.setProperty('--d', CFG.BC_AUTO_DELAY + 's');
      row.append(pr); row.classList.add('live');           // sem botão: o campo abre sozinho quando a contagem termina
    } else row.append(mm, tx);
    box.appendChild(row);
    while (box.children.length > 220) box.removeChild(box.firstChild);
    const quick = this.match && this.match.simulated;
    box.scrollTo({ top: box.scrollHeight, behavior: quick ? 'auto' : 'smooth' });
    return row;
  }
  dropPrompt() {
    const m = this.match, row = m.promptEl; m.promptEl = null; if (!row) return;
    row.classList.remove('live'); for (const q of row.querySelectorAll('.bc-play,.prep')) q.remove();
  }
  teamTag(side) { return side === 'us' ? 'seu time' : 'Adversário'; }

  /* ----- Relógio da transmissão ----- */
  tickBroadcast(dt) {
    const m = this.match; if (!m || m.over) return;
    const sp = this.speed;
    if (m.phase === 'run') {
      m.clock = Math.min(this.durMin(), m.clock + dt * sp / CFG.BC_MIN_SEC);
      while (m.phase === 'run' && m.minute < Math.floor(m.clock)) { m.minute++; this.processMinute(m.minute); }
    } else if (m.phase === 'pause') {
      m.pauseT -= dt * sp;
      if (m.pauseT <= 0) { m.phase = 'run'; const f = m.after; m.after = null; if (f) f(); }
    } else if (m.phase === 'prompt') {
      m.pauseT -= dt; const cd = m.promptEl && m.promptEl.querySelector('.cd'); if (cd) cd.textContent = Math.max(1, Math.ceil(m.pauseT));
      if (m.pauseT <= 0) this.startPlay();          // transição automática (depois do tempo de preparo)
    } else if (m.phase === 'final') {
      m.pauseT -= dt; if (m.pauseT <= 0) { m.phase = 'end'; this.endMatch(); }
    }
  }
  processMinute(min) {
    const m = this.match;
    this.minutoTatico(min, false);                                  // campeonato: desgaste de energia de todos em campo
    if (min >= this.durMin()) return this.online && this.online.fimDoTempo ? this.online.fimDoTempo(min) : this.fimDoTempo();
    if (min === 45) return this.halfTime();
    if (min === 105 && m.dur === 120) return this.intervaloProrrogacao();
    if (m.plan.length && m.plan[0].min <= min) return this.promptPlay(min);
    this.minuteEvents(min, false);
  }
  /* ----- Mata-mata: prorrogação e pênaltis ----- */
  /** Fim do tempo (offline). Jogo que decide a vaga (fx.mata) e terminou empatado no agregado: prorrogação (se houver) e pênaltis. */
  fimDoTempo() {
    const m = this.match, k = m.fx && m.fx.mata;
    if (!k || k.agregado[0] + m.home !== k.agregado[1] + m.away) return this.finalWhistle();
    if (k.prorrogacao && m.dur !== 120) return this.prorrogar();
    this.iniciarDisputa(this.fora ? 'a' : 'h');
  }
  iniciarDisputa(meuLado) { this.disputa = new Disputa(this, meuLado); this.disputa.comecar(); }
  prorrogar() {
    const m = this.match; m.dur = 120; m.clock = 90; m.minute = 90; m.phase = 'pause'; m.pauseT = CFG.BC_HALF_PAUSE;
    this.feed(90, 'info', '', `FIM DO TEMPO NORMAL: ${this.placarTxt()}. Vai ter PRORROGAÇÃO: mais 30 minutos!`); Som.apito('intervalo');
    // lances extras: um terço dos da partida, nos 30 minutos a mais (pela força e pela postura, como no tempo normal)
    const n = Math.max(1, Math.round(Elenco.qtdLances(this.lineups.us, this.lineups.op, m.sorte, Tactics.postura) / 3));
    for (let k = 0, t = 0; k < n && t < 60; t++) {
      const min = Rnd.i(93, 118); if ((min >= 104 && min <= 106) || m.plan.some(p => Math.abs(p.min - min) < 4)) continue;
      m.plan.push({ min, type: this.nextType() }); k++;
    }
    m.plan.sort((a, b) => a.min - b.min); m.total = m.plays + m.plan.length;
    m.after = () => { this.feed(91, 'info', '', 'Rola a bola na PRORROGAÇÃO!'); Som.apito('curto'); };
  }
  intervaloProrrogacao() {
    const m = this.match; m.phase = 'pause'; m.pauseT = CFG.BC_HALF_PAUSE;
    this.feed(105, 'info', '', `Fim do 1º tempo da prorrogação: ${this.placarTxt()}.`); Som.apito('intervalo');
    m.after = () => { this.feed(106, 'info', '', 'Começa o 2º tempo da prorrogação!'); Som.apito('curto'); };
  }
  halfTime() {
    const m = this.match; m.clock = 45; m.phase = 'pause'; m.pauseT = CFG.BC_HALF_PAUSE;
    if (this.lineups) { Tatica.intervalo(this.lineups.us); Tatica.intervalo(this.lineups.op); }
    this.feed(45, 'info', '', `FIM DO PRIMEIRO TEMPO! Intervalo: ${this.placarTxt()}.`);
    Som.apito('intervalo');
    m.after = () => { this.feed(46, 'info', '', 'ROLA A BOLA para o segundo tempo!'); Som.apito('curto'); };
    this.abrirElencoIntervalo();
  }
  /**
   * Campeonato: no intervalo a tela Tática & Elenco abre sozinha (relógio pausado) para substituições, formação e postura.
   * Ao fechar ("Voltar ao jogo"), o respiro do intervalo termina normalmente e começa o 2º tempo.
   */
  abrirElencoIntervalo() {
    if (this.online) { if (this.online.intervalo) this.online.intervalo(); return; }
    if (!this.lineups || !this.tj || this.match.simulated) return;
    Painel.abrir('jogo'); if (!Painel.aberta()) return;
    const L = this.lineups.us, R = Tatica.resumo(L);
    Painel.avisar(`INTERVALO · ${this.placarTxt()}. Energia média do time ${R.energia}%, substituições ${this.tj.subs}/${Tatica.MAX_SUBS}. Ajuste o elenco e toque em "Voltar ao jogo" para o 2º tempo.`, 'ok');
    Painel.render();
  }
  finalWhistle() {
    const m = this.match, fim = this.durMin(); m.clock = fim; m.phase = 'final'; m.pauseT = 1.6;
    const r = m.home > m.away ? 'Vitória do seu time!' : m.home < m.away ? 'Vitória do Adversário.' : 'Tudo igual no placar.';
    const pen = m.pen ? ` Nos pênaltis: ${this.fora ? m.pen.ele : m.pen.eu} x ${this.fora ? m.pen.eu : m.pen.ele}.` : '';
    this.feed(fim, 'info', '', `FIM DE JOGO! Apita o árbitro: ${this.placarTxt()}.${pen} ${m.pen ? (m.pen.eu > m.pen.ele ? 'Seu time avança!' : 'O adversário avança.') : r}`); Som.apito('fim');
  }
  /** Duração da partida em minutos: 90, ou 120 com prorrogação (mata-mata). */
  durMin() { return (this.match && this.match.dur) || CFG.MATCH_MIN; }
  /**
   * MODO ONLINE: começa uma partida do torneio online (sem o save do Campeonato). us/op = times no formato do campeonato
   * (online-torneio.js), esc = uniformes { us, op }, ctrl = controlador (online-partida.js) que recebe o fim dos lances e da partida.
   */
  startOnlineMatch(us, op, esc, ctrl) {
    this.sairLiga();
    Tatica.limparPartida(us); Tatica.limparPartida(op);                          // a energia e as suspensões já vêm da sala (OnlineTorneio.aplicarDesgaste)
    Elenco.vestir(us, op, esc || { us: 0, op: 0 });
    this.lineups = { us, op }; this.cx = new Ctx(us, op); this.fora = !!ctrl.fora; this.fxAtual = null; this.online = ctrl;
    this.tj = { subs: 0, saiu: new Set(), cansados: new Set() };
    this.atualizarVazios();
    Tactics.forms.us = us.form; Tactics.forms.opp = op.form || Elenco.FORM; Tactics.postura = us.postura || 'equilibrada';
    for (const [id, k] of [['s-fa', 'us'], ['s-fd', 'opp']]) document.getElementById(id).value = Tactics.forms[k];
    this.forceScn = 'rand'; Scenarios.forceN = 0; this.showAids = false; document.getElementById('s-aids').checked = false;
    this.stash = null; Object.assign(this.attr, Elenco.attr(us, op)); syncSliders();
    document.body.classList.remove('train'); document.body.classList.add('liga'); this.$('cfg').classList.remove('open');
    this.mode = 'match'; this.started = true; this.speed = 1; this.$('next').textContent = 'Pular lance';
    this.mostrarTimes();
    this.newMatch();
    if (ctrl.aoComecar) ctrl.aoComecar(this.match);
    this.menuOpen = false; this.input.cancel();
  }

  /**
   * Eventos de um minuto sem lance jogável: gol do adversário (força do ataque dele x sua defesa, já com energia e improviso)
   * ou lances de narração. A postura muda o rumo: ofensiva expõe a defesa (mais gols e contra-ataques do rival), defensiva fecha o time.
   */
  minuteEvents(min, quiet) {
    const m = this.match, A = Util.lvl(this.attr.oatk), D = Util.lvl(this.attr.mdef), P = Tatica.POSTURAS[Tactics.postura] || Tatica.POSTURAS.equilibrada, L = this.lineups;
    // Expulsões: no campeonato pesa o SETOR do buraco (zaga desfalcada = o rival chega muito mais); no amistoso, só a contagem
    const expo = L ? Tatica.exposicao(L.us) * Tatica.reducaoAtaque(L.op) : Math.pow(1.35, m.cards.us.r) * Math.pow(0.7, m.cards.opp.r);
    const meuAtk = L ? Tatica.reducaoAtaque(L.us) : Math.pow(0.75, m.cards.us.r);
    let rate = 0.0035 + 0.026 * Math.pow(A, 1.6) * (1 - 0.5 * D);                   // mesma taxa de gol do adversário de antes
    rate *= expo * P.golContra;                                                       // expulsões e postura pesam
    if (Math.random() < 1 - Math.exp(-rate)) { this.oppGoal(min); return; }
    if (quiet || Math.random() > 0.6) return;                                         // nem todo minuto rende uma linha
    const of = !!L && Tactics.postura === 'ofensiva', df = !!L && Tactics.postura === 'defensiva';
    const buraco = L ? Tatica.expulsos(L.us).map(p => p.vaga).find(v => v === 'DEF' || v === 'MEI') || (Tatica.expulsos(L.us).length ? 'ATA' : null) : null;
    const kind = Gen.pick([['neutral', 40], ['tackle', 12], ['foul', 13], ['yellow', 7], ['corner', 8], ['oppchance', (4 + 12 * A) * P.chOpp * expo], ['uswaste', 7 * P.chUs * meuAtk], ['red', 0.35],
                           ['contra', of ? 6 : 0], ['fechado', df ? 7 : 0], ['buraco', buraco ? 8 * (expo - 0.9) : 0]]);
    const us = Rnd.chance(0.5), side = us ? 'us' : 'opp', cx = this.cx, say = arr => cx.fmt(Rnd.pick(arr));
    switch (kind) {
      case 'neutral': { const r = Math.random(); if (r < 0.4) this.feed(min, 'us', '', say(Narracao.US)); else if (r < 0.8) this.feed(min, 'opp', '', say(Narracao.OPP)); else this.feed(min, 'neutral', '', say(Narracao.MID)); break; }
      case 'tackle': this.feed(min, 'neutral', '', say(us ? Narracao.DESARME_US : Narracao.DESARME_OPP), false, us ? 'us' : 'op'); break;
      case 'foul': Som.apito('curto'); this.feed(min, 'neutral', '', say(us ? Narracao.FOUL_US : Narracao.FOUL_OPP), false, us ? 'us' : 'op'); break;
      case 'yellow': Som.apito('curto'); this.cartao(min, side, false); break;
      case 'red': Som.apito('curto'); this.cartao(min, side, true); break;
      case 'corner': this.feed(min, 'corner', '', say(us ? Narracao.CORNER_US : Narracao.CORNER_OPP), false, us ? 'us' : 'op'); break;
      case 'oppchance': if (Math.random() < 0.58) this.feed(min, 'save', '', say(Narracao.SAVE), false, 'op'); else this.feed(min, 'opp', '', say(Narracao.OPP_MISS)); break;
      case 'uswaste': this.feed(min, 'us', '', say(Narracao.US_WASTE)); break;
      case 'contra': this.feed(min, 'opp', '', say(Narracao.CONTRA_OPP)); break;
      case 'fechado': this.feed(min, 'neutral', '', say(Narracao.FECHADO_US), false, 'us'); break;
      case 'buraco': this.feed(min, 'opp', '', say(Narracao.BURACO[buraco] || Narracao.BURACO.MEI)); break;
    }
  }
  /**
   * Cartão com nome real. O 2º amarelo no mesmo jogo vira vermelho (expulsão); expulso não é punido de novo e sai de campo:
   * o time fica com um a menos (até 3 expulsões por time). No campeonato o cartão fica marcado no jogador (p.cj) para a
   * tela de tática e para a disciplina: expulsão suspende da próxima rodada; o 3º amarelo acumulado (pendurado) também.
   */
  cartao(min, side, direto) {
    const m = this.match, cx = this.cx, L = this.lineups && this.lineups[side === 'opp' ? 'op' : 'us'], c = m.cards[side], t = side === 'us' ? 'us' : 'op';
    let nome, key, p = null;
    if (L) { p = Rnd.pick(L.tit.filter(q => q.slotPos !== 'GK' && !q.expulso)); if (!p) return; nome = p.nomeFalado; key = side + p.nome; }
    else { const n = Rnd.i(2, 11); nome = 'camisa ' + n; key = side + n; }
    if (m.expulsos.has(key)) return;
    const dois = !direto && m.amarelos.has(key);
    if (direto || dois) {
      if (c.r >= 3) return;
      m.expulsos.add(key); c.r++; if (dois) c.y++;
      this.feed(min, 'red', '', cx.fmt(side === 'us' ? (dois ? Narracao.SECOND_US : Narracao.RED_US) : (dois ? Narracao.SECOND_OPP : Narracao.RED_OPP), { X: nome }) +
        (L ? ' Está fora da próxima rodada.' : ''), false, t);
      if (p) { p.expulso = true; p.cj = { ...(p.cj || {}), verm: min }; this.aposExpulsao(side, p, min); }
    } else {
      m.amarelos.add(key); c.y++;
      this.feed(min, 'yellow', '', cx.fmt(Rnd.pick(Narracao.YELLOW), { X: nome, Y: cx.jog(side === 'us' ? 'op' : 'us', 'p') }), false, t);
      if (p) {
        p.cj = { am: min };
        if (p.amarelos >= 2) this.feed(min, 'yellow', '', cx.fmt(`${nome} estava pendurado: com o 3º amarelo, desfalca {${side === 'us' ? 'U' : 'O'}} na próxima rodada.`), false, t);
      }
    }
  }
  /** Gol do adversário entre os seus lances: o autor é sorteado entre os titulares (atacantes têm mais chance). */
  oppGoal(min) {
    const m = this.match, cx = this.cx, L = this.lineups, S = L ? Sim.autor(L.op) : null, nome = S ? S.nomeFalado : cx.jog('op', 'a');
    let A = cx.jog('op', 'm'); if (A === nome) A = cx.jog('op', 'a');
    m.away++; Som.gol(false);
    m.log.push({ min, text: S ? `Gol de ${S.nome}` : 'Gol do Adversário', us: false, scorer: S ? S.nome : null });
    const banco = L && Tactics.postura === 'ofensiva' && Rnd.chance(0.6) ? Narracao.OPP_GOAL_CONTRA : Narracao.OPP_GOAL;   // defesa exposta pela postura ofensiva
    this.feed(min, 'oppgoal', '', `GOL DO ${cx.club('op').toUpperCase()}! ` + cx.fmt(Rnd.pick(banco), { S: nome, A }));
    this.flash('op'); const el = this.$('bc'); el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake');
  }

  /* ----- Lance decisivo: aviso na narração -> campo em tela cheia -> resultado volta para o feed ----- */
  promptPlay(min) {
    const m = this.match; m.cur = m.plan.shift(); m.cur.min = min;
    m.cur.type = this.tipoNaHora(m.cur, min); m.cur.spec = Scenarios.make(m.cur.type);   // o lance já nasce aqui: o aviso cita quem está com a bola
    const car = m.cur.spec.attackers[0], real = this.lineups ? Elenco.porSlot(this.lineups.us, car.pos, car.slot && car.slot.x) : null;
    m.phase = 'prompt'; m.pauseT = CFG.BC_AUTO_DELAY;
    m.promptEl = this.feed(min, 'chance', '', this.cx.fmt(Narracao.HEAD[m.cur.type] || 'É a sua chance!', { C: real ? real.nomeFalado : 'o camisa ' + car.num }), true);
  }
  startPlay() {
    const m = this.match; if (!m || m.phase !== 'prompt' || this.view !== 'broadcast') return;
    const type = this.forceScn !== 'rand' ? this.forceScn : m.cur.type;
    this.lastType = type; m.scheduled++;
    this.dropPrompt();
    this.loadScenario(m.cur.spec || Scenarios.make(type)); this.showBanner();
    m.phase = 'play'; this.view = 'play'; this.setBroadcastUI(false);                // o canvas abre (fade) e o motor volta a rodar
  }
  /** Texto + estilo da linha de resultado do lance (GOL!, DEFENDEU!, PARA FORA!, IMPEDIMENTO!, DESARMADO!...). */
  playResult(skipped, before) {
    const t = this.msg ? this.msg.text : '', cx = this.cx;
    const nm = e => e && e.real ? e.real.nomeFalado : e && e.num != null ? 'camisa ' + e.num : 'o atacante';
    const perto = this.defenders.slice().sort((u, v) => Math.hypot(u.x - this.player.x, u.y - this.player.y) - Math.hypot(v.x - this.player.x, v.y - this.player.y))[0];
    const ex = { S: nm(this.shooter || this.player), C: nm(this.player), T: nm(this.tackler || perto), R: nm(this.offsideP || this.player) };
    if (this.goalCounted) {
      const d = before.home - before.away;
      const k = before.home === 0 && before.away === 0 ? 'abre' : d === -1 ? 'empata' : d < -1 ? 'diminui' : d === 0 ? 'frente' : 'amplia';
      return { cls: 'usgoal', ico: '', text: cx.fmt(Narracao.GOL_US[k], ex) };
    }
    const R = Narracao.RES[t];
    if (R) return { cls: R[0], ico: '', text: cx.fmt(R[1], ex) };
    if (skipped || !t) return { cls: 'miss', ico: '⏭', text: 'A chance se perdeu e o jogo segue.' };
    return { cls: 'miss', ico: '', text: t + (this.msg.sub ? ' ' + this.msg.sub + '.' : '') };
  }
  onGoal() {
    if (this.goalCounted) return;
    this.goalCounted = true; Som.gol(true); if (this.mode === 'train') return;   // treino não mexe no placar
    if (this.disputa) return this.disputa.golNoLance();                           // disputa de pênaltis: não entra no placar da partida
    if (this.online && this.online.golNoLance) return this.online.golNoLance();   // online: o placar é do controlador (lance de quem)
    const m = this.match; m.home++; m.goalsUs++;
    const S = (this.shooter && this.shooter.real) || (this.player && this.player.real) || null;     // autor do gol (campeonato)
    this.goalLog = { min: m.minute + 1, text: S ? `Gol de ${S.nome}` : 'Gol do seu time!', us: true, scorer: S ? S.nome : null };
    m.log.push(this.goalLog); this.flash('us');
  }
  /** Fim do lance (mensagem exibida): registra, volta suavemente para a transmissão e continua do minuto onde parou. */
  afterPlay(skipped) {
    if (this.tutorial) { if (this.aoFimTutorial(skipped)) this.loadTrainingPlay(); return; }   // tutorial: avança ou repete a etapa
    if (this.mode === 'train') {                                  // treino: conta e já monta o próximo lance (loop contínuo)
      this.trainStats.plays++; if (this.goalCounted) this.trainStats.goals++;
      if (this.aoFimTreino) this.aoFimTreino(this.scn && this.scn.type, this.goalCounted, skipped);
      this.loadTrainingPlay(); return;
    }
    const m = this.match; if (m.over || this.view !== 'play') return;
    if (this.disputa) return this.disputa.fimDaCobranca();
    if (this.online && this.online.fimDoLance) return this.online.fimDoLance(skipped);   // online: o controlador registra e devolve à transmissão
    const before = { home: m.home - (this.goalCounted ? 1 : 0), away: m.away };
    const st = m.stats[this.scn.type] || (m.stats[this.scn.type] = { plays: 0, goals: 0 });
    st.plays++; if (this.goalCounted) st.goals++; m.plays++;
    const R = this.playResult(skipped, before);
    m.minute = Math.min(this.durMin() - 1, m.minute + 1); m.clock = m.minute;                // o lance consome 1 minuto
    this.cansacoDoLance();                                                                   // o que cada um correu no lance pesa na energia
    this.minutoTatico(m.minute, true);                                                       // ...e 1 minuto de energia
    this.resetTimer = 0; this.view = 'broadcast'; this.setBroadcastUI(true);
    this.feed(m.minute, R.cls, R.ico, R.text, false, 'us');               // resultado do SEU lance
    m.phase = 'pause'; m.pauseT = CFG.BC_RESULT_PAUSE; m.after = null;
  }
  /** Botão "Pular lance" (durante o campo). */
  skipPlay() {
    if (this.mode === 'train') { this.resetTimer = 0; this.afterPlay(true); return; }
    if (this.view !== 'play') return;
    if (this.disputa && this.disputa.semControle && !this.locked) return;   // a cobrança do adversário não pode ser pulada antes do fim
    this.resetTimer = 0; this.afterPlay(true);
  }
  endMatch() {
    const m = this.match; m.over = true; m.phase = 'end'; this.aim = null; this.strike = null;
    const win = m.home > m.away, draw = m.home === m.away;
    this.$('e-res').textContent = this.placarTxt();
    const vd = this.$('e-vd'); vd.textContent = win ? 'VITÓRIA!' : draw ? 'EMPATE' : 'DERROTA';
    vd.style.color = win ? '#86efac' : draw ? '#fde047' : '#fca5a5';
    this.$('e-plays').textContent = m.plays; this.$('e-goals').textContent = m.goalsUs; this.$('e-conc').textContent = m.away;
    this.$('e-note').textContent = m.simulated ? 'Parte dos lances foi simulada por fórmula de equilíbrio (não pela física do jogo).' : '';
    let rows = '<table><tr><th>Cenário</th><th>Lances</th><th>Gols</th></tr>';
    for (const k of Scenarios.TYPES) { const s = m.stats[k]; if (s) rows += `<tr><td>${Scenarios.LABEL[k]}</td><td>${s.plays}</td><td>${s.goals}</td></tr>`; }
    this.$('e-stats').innerHTML = m.plays ? rows + '</table>' : '';
    const gols = m.log.length
      ? m.log.slice().sort((a, b) => a.min - b.min).map(e => `<div style="color:${e.us ? '#86efac' : '#fca5a5'}">${e.min}' — ${e.text}</div>`).join('')
      : 'Sem gols na partida.';
    const subs = m.subsLog.map(e => `<div style="color:#9aa4ae">${e.min}' — ${e.text}</div>`).join('');
    this.$('e-log').innerHTML = gols + subs;
    if (this.online && !m.registrado) { m.registrado = true; this.online.fimDaPartida(m); }        // online: resultado vai para a sala
    this.$('e-new').textContent = this.online ? 'Voltar à Central do Torneio' : this.lineups ? 'Voltar à Central' : 'Jogar nova partida';
    const pen = m.pen ? ` (pênaltis ${this.fora ? m.pen.ele : m.pen.eu} x ${this.fora ? m.pen.eu : m.pen.ele})` : '';
    if (pen) { this.$('e-res').textContent += pen; vd.textContent = m.pen.eu > m.pen.ele ? 'CLASSIFICADO!' : 'ELIMINADO'; vd.style.color = m.pen.eu > m.pen.ele ? '#86efac' : '#fca5a5'; }
    if (this.lineups && m.fx && !m.registrado) {                                                   // campeonato: resultado + simulação dos outros jogos
      m.registrado = true;
      const cartoes = this.cartoesDaPartida();                                                  // antes de limpar o estado da partida
      Tatica.fimPartida(this.lineups.us, this.lineups.op, Liga.S ? Liga.diasDeRecuperacao() : 7); Liga.liberarEscalacao(); this.atualizarVazios(); Liga.salvarTatica();   // recuperação; volta a escalação salva; rival volta inteiro
      this.registrarLiga(cartoes);                                                              // resultado, suspensões e próxima rodada
    }
    this.$('end').classList.add('show');
  }
  /** Estimativa por fórmula (só para testar equilíbrio): chance de gol por tipo de lance. */
  estimateChance(type) {
    const a = this.attr, atk = a.force * 0.2 + a.curve * 0.2 + a.speed * 0.2 + a.dribble * 0.25 + a.pos * 0.15;
    const def = a.mark * 0.6 + a.reflex * 0.4;
    const base = { contra: 0.26, entrada: 0.14, parada: 0.13, ponta: 0.17, fechada: 0.08, posicional: 0.12, escanteio: 0.1, penalti: 0.76, um_x_um: 0.45,
                   costas: 0.22, roubada: 0.2, lado: 0.22, fundo: 0.15, rebote: 0.12, bloco: 0.1, isolado: 0.15, diagonal: 0.17, longe: 0.1,
                   cabeca: 0.14, pressao: 0.2, goleiro: 0.38, arremesso: 0.09, curto: 0.1, faltaponta: 0.11 }[type] || 0.12;
    return Util.clamp(base * Math.exp(2.2 * (atk - def) / 100), 0.02, 0.85);
  }
  /** Botão "Simular resto da partida": resolve o que falta (lances por fórmula) e vai direto ao resumo. */
  quickSim() {
    if (this.mode !== 'match' || this.view !== 'broadcast') return;
    if (this.match.over) this.newMatch();
    const m = this.match; m.simulated = true; m.after = null;
    const resolve = (cur, min) => {
      if (cur !== m.cur) cur.type = this.tipoNaHora(cur, min);                       // o lance já anunciado mantém o tipo
      const st = m.stats[cur.type] || (m.stats[cur.type] = { plays: 0, goals: 0 }); st.plays++; m.plays++;
      if (Math.random() < this.estimateChance(cur.type)) {
        const S = this.lineups ? Sim.autor(this.lineups.us) : null;
        st.goals++; m.home++; m.goalsUs++; m.log.push({ min, text: S ? `Gol de ${S.nome}` : 'Gol do seu time!', us: true, scorer: S ? S.nome : null });
        this.feed(min, 'usgoal', '', S ? this.cx.fmt('GOLAÇO! {S} marca para {u} (lance simulado).', { S: S.nomeFalado }) : 'GOLAÇO! Seu time marca (lance simulado).'); this.flash('us');
      }
    };
    if (m.phase === 'prompt') { this.dropPrompt(); resolve(m.cur, m.minute); }
    while (m.minute < this.durMin() - 1) {
      m.minute++; const min = m.minute;
      this.minutoTatico(min, true);
      if (min === 45) { this.feed(45, 'info', '', `FIM DO PRIMEIRO TEMPO! ${this.placarTxt()}.`); if (this.lineups) { Tatica.intervalo(this.lineups.us); Tatica.intervalo(this.lineups.op); } }
      if (m.plan.length && m.plan[0].min <= min) resolve(m.plan.shift(), min); else this.minuteEvents(min, true);
    }
    m.minute = this.durMin(); m.clock = this.durMin(); this.finalWhistle(); m.phase = 'end'; this.endMatch();
  }
  flash(side) {
    for (const id of ['h-score', 'bc-score']) { const el = this.$(id); el.classList.remove('flash-us', 'flash-op'); void el.offsetWidth; el.classList.add('flash-' + side); }
  }
  /** Chip de status (rodapé da transmissão) e painel retrátil com os números do time. */
  refreshStatus() {
    const m = this.match, a = this.attr; if (!m) return;
    const atk = Math.round(a.force * 0.2 + a.curve * 0.2 + a.speed * 0.2 + a.dribble * 0.25 + a.pos * 0.15), def = Math.round(a.mark * 0.6 + a.reflex * 0.4);
    const L = this.lineups, P = Tatica.POSTURAS[Tactics.postura] || Tatica.POSTURAS.equilibrada, subs = this.tj ? this.tj.subs : 0;
    const emCampo = `${11 - m.cards.us.r}x${11 - m.cards.opp.r}`;
    this.$('bc-status').textContent = L ? `${Tactics.forms.us} · ${P.nome} · Subs ${subs}/${Tatica.MAX_SUBS}${m.cards.us.r || m.cards.opp.r ? ' · ' + emCampo : ''} · Lances ${m.plays}`
                                        : `${Tactics.forms.us} · Lances jogados ${m.plays}`;          // o total sorteado fica escondido (surpresa)
    const c = m.cards;
    this.$('bc-stpanel').innerHTML = `<b>Seu time</b> ${Tactics.forms.us} × <b>Adv.</b> ${Tactics.forms.opp}<br>` +
      (L ? `Postura <b>${P.nome}</b> • Energia média <b>${Tatica.resumo(L.us).energia}%</b> • Substituições <b>${subs}/${Tatica.MAX_SUBS}</b> • Em campo <b>${emCampo}</b><br>` : '') +
      `Seu ATAQUE <b>${atk}</b> × DEFESA adv. <b>${def}</b> • ATAQUE adv. <b>${a.oatk}</b> × Sua DEFESA <b>${a.mdef}</b><br>` +
      `Lances decisivos jogados: <b>${m.plays}</b> • Gols marcados: <b>${m.goalsUs}</b><br>` +
      `Cartões, seu time: ${c.us.y} amarelo(s), ${c.us.r} vermelho(s) · Adversário: ${c.opp.y} amarelo(s), ${c.opp.r} vermelho(s)`;
  }
  updateHud() {
    if (this.tutorial) {
      const key = `U${this.tutorialIdx}`; if (key === this._hudKey) return; this._hudKey = key;
      this.$('t-hud').textContent = `Etapa ${this.tutorialIdx + 1} de ${this.tutorialTotal}`; return;
    }
    if (this.mode === 'train') {
      const ts = this.trainStats, key = `T${ts.plays}|${ts.goals}`; if (key === this._hudKey) return; this._hudKey = key;
      this.$('t-hud').textContent = `Lance ${ts.plays + 1} • Gols ${ts.goals}` + (ts.plays ? ` • ${Math.round(ts.goals / ts.plays * 100)}%` : ''); return;
    }
    const m = this.match, dur = this.durMin(), min = Math.min(dur, Math.floor(m.clock));
    // Online (inclusive contra bot): sem controle de velocidade, para o relógio de todos andar igual
    const ocultaVel = !!this.online, bcs = this.$('bc-speed');
    if (ocultaVel && this.speed !== 1) this.speed = 1;
    if (bcs.hidden !== ocultaVel) { bcs.hidden = ocultaVel; bcs.style.display = ocultaVel ? 'none' : ''; }
    const key = `${m.home}x${m.away}|${min}|${m.phase}|${this.speed}|${m.plays}|${m.cards.us.y}${m.cards.us.r}${m.cards.opp.y}${m.cards.opp.r}`;
    if (key === this._hudKey) return; this._hudKey = key;
    const [gl, gr] = this.lr(), sc = `${gl} x ${gr}`, sc2 = `${gl} - ${gr}`, pct = (min / dur * 100) + '%';
    this.$('h-score').textContent = sc; this.$('h-min').textContent = min + "'"; this.$('clockfill').style.width = pct;
    this.$('bc-score').textContent = sc2; this.$('bc-min').textContent = String(min).padStart(2, '0') + "'"; this.$('bc-fill').style.width = pct;
    for (const bt of this.$('bc-speed').children) bt.classList.toggle('on', +bt.dataset.s === this.speed);
    const rot = this.disputa ? 'PÊNALTIS' : this.online && this.online.periodo ? this.online.periodo(m, min) : null;
    this.$('bc-period').textContent = rot || (m.over || m.phase === 'final' || m.phase === 'end' ? 'FIM DE JOGO' : m.phase === 'prompt' || m.phase === 'play' ? ' SUA CHANCE'
                                    : m.phase === 'pause' && m.minute === 45 ? 'INTERVALO' : min > 90 ? 'PRORROGAÇÃO' : min < 45 ? '1º TEMPO' : '2º TEMPO');
    this.$('bc-tat').disabled = this.online && this.online.podeTatica ? !this.online.podeTatica(m) : !(this.lineups && !m.over && (m.phase === 'run' || m.phase === 'pause'));   // tática só com o relógio correndo ou no respiro
    this.refreshStatus();
  }
}

/** Ícones vetoriais de traço fino da narração (por classe da linha). Cartões são retângulos de cor (classe CSS). */
const ICON = (() => {
  const v = d => '<svg class="i" viewBox="0 0 24 24">' + d + '</svg>';
  const ball = v('<circle cx="12" cy="12" r="9"/><path d="M12 7.5l3.6 2.6-1.4 4.2H9.8l-1.4-4.2z"/>');
  const flag = v('<path d="M6 21V4M6 5h11l-2.5 3.5L17 12H6"/>');
  return { us: ball, opp: ball, neutral: v('<path d="M5 12h14M13 6l6 6-6 6"/>'), usgoal: ball, oppgoal: ball, yellow: 'y', red: 'r', corner: flag, flag,
           save: v('<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/>'), miss: v('<path d="M6 6l12 12M18 6L6 18"/>'),
           info: v('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'), chance: v('<path d="M5 6l6 6-6 6M12 6l6 6-6 6"/>'),
           sub: v('<path d="M7 20V5M3.5 8.5L7 5l3.5 3.5M17 4v15M13.5 15.5L17 19l3.5-3.5"/>'),
           tat: v('<rect x="5" y="4" width="14" height="17" rx="1"/><path d="M9 4V2.5h6V4M9 10h6M9 14h6M9 18h3"/>') };
})();
/** Copia os métodos da transmissão para Game.prototype (mesmos descritores: getters e não-enumeráveis) e define Game.ICON. */
function instalarTransmissao(Game) {
  for (const k of Object.getOwnPropertyNames(TransmissaoMetodos.prototype)) {
    if (k === 'constructor') continue;
    if (Object.prototype.hasOwnProperty.call(Game.prototype, k)) throw new Error('Método duplicado em Game: ' + k);
    Object.defineProperty(Game.prototype, k, Object.getOwnPropertyDescriptor(TransmissaoMetodos.prototype, k));
  }
  Game.ICON = ICON;
}

export { Ctx, Narracao, instalarTransmissao };
