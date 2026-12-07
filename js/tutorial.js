import { CFG, M, Tactics, Scenarios, TRAIN_ATTR } from './motor-campo.js';

/* =============================================================================
   TUTORIAL GUIADO (dentro do Treino)
   Cada etapa é um cenário comum do motor com um campo extra `tut`, que liga as regras da etapa:
     semGoleiro / defParada / matesParados : tiram o goleiro e congelam zagueiros e companheiros
     semMira     : não deixa puxar o estilingue (etapas só de corrida)
     bolaCalma   : bola parada no centro da tela de contato (mais fácil de acertar)
     impedimento : desenha a linha de impedimento
     esperaToque : lance congelado até o primeiro toque do jogador
   Ganchos chamados pelo motor: passo(), recebeu(), cancelou() e desenhar().
   Para criar uma etapa nova basta acrescentar um item em ETAPAS.
   ============================================================================= */

const cx = () => CFG.FIELD.w / 2;
const toque = () => window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
const VERDE = '#86efac', VERMELHO = '#fca5a5';
const GOL_CANTO = () => ({ x0: cx() + 0.6 * M, x1: cx() + CFG.GOAL.w / 2 });   // metade direita do gol

const at = (num, x, y, pos) => ({ num, x, y, pos });
/** Barreira de bonecos parados, centrada em (x, y). */
const barreira = (x, y, n, gap = 1.4 * M) => Array.from({ length: n }, (_, i) => at(3 + i, x + (i - (n - 1) / 2) * gap, y, 'CB'));

/** Cenário montado à mão (sem formação tática). */
const cena = (attackers, defenders = []) => ({ attackers, defenders, holdY: 1e9, tac: null, attract: null, setPiece: false });

/** Etapas na ordem. `dica` recebe o verbo do aparelho (toque/clique). */
const ETAPAS = [
  { titulo: 'Correr', sub: 'Vá até o círculo amarelo',
    dica: v => `${v} no gramado, dentro do círculo amarelo. O jogador com a bola corre até lá.`,
    regras: { semGoleiro: true, defParada: true, semMira: true },
    cena: () => cena([at(10, cx(), 30 * M, 'CM')]),
    alvos: () => [{ x: cx() - 5 * M, y: 23 * M }] },

  { titulo: 'Conduzir', sub: 'Passe pelos 3 círculos',
    dica: v => `${v} e segure, arrastando pelo gramado, para guiar a corrida. Passe pelos círculos na ordem. A barrinha acima do jogador é o fôlego: correndo ela cai.`,
    regras: { semGoleiro: true, defParada: true, semMira: true },
    cena: () => cena([at(10, cx(), 30 * M, 'CM')]),
    alvos: () => [{ x: cx() + 6 * M, y: 25 * M }, { x: cx(), y: 19 * M }, { x: cx() - 6 * M, y: 25 * M }] },

  { titulo: 'Mirar e desistir', sub: 'Puxe da bola e volte',
    dica: () => 'Arraste a partir da bola (o tempo para enquanto você mira), puxe para longe e depois volte para o círculo em volta da bola antes de soltar. Assim a jogada é cancelada.',
    regras: { semGoleiro: true, defParada: true },
    cena: () => cena([at(10, cx(), 24 * M, 'CM')]) },

  { titulo: 'Passe', sub: 'Toque para o camisa 9 e decida',
    dica: () => 'Funciona como um estilingue: arraste da bola PARA TRÁS, no sentido oposto ao companheiro, até aparecer o anel nele. Solte e depois toque no meio da bola grande.',
    regras: { semGoleiro: true, defParada: true, matesParados: true, bolaCalma: true },
    cena: () => cena([at(10, cx(), 27 * M, 'CM'), at(9, cx() + 7 * M, 20 * M, 'ST')], [at(4, cx() - 11 * M, 10 * M, 'CB')]),
    receptor: 9,
    // 2ª parte: depois do domínio o tempo fica parado até o jogador correr ou tocar de novo
    decidir: v => `Dominou! Agora o camisa 9 é você. Numa partida, o tempo para por menos de 2 segundos para decidir. Aqui ele espera: ${v.toLowerCase()} no gramado para correr, ou arraste da bola para tocar ou chutar.` },

  { titulo: 'Impedimento', sub: 'Ache o companheiro em posição legal',
    dica: () => 'O camisa 9 está IMPEDIDO: passou da linha da defesa (anel vermelho). Toque a bola para o camisa 11, que está em posição legal.',
    regras: { semGoleiro: true, defParada: true, matesParados: true, bolaCalma: true, impedimento: true },
    cena: () => cena([at(10, cx(), 27 * M, 'CM'), at(11, cx() - 8 * M, 21 * M, 'LW'), at(9, cx() + 8 * M, 10 * M, 'ST')], [at(4, cx(), 16 * M, 'CB')]),
    receptor: 11 },

  { titulo: 'Chute no canto', sub: 'Acerte o lado direito do gol',
    dica: () => 'Arraste da bola para trás e solte: quanto mais puxar, mais forte. Mire na área amarela do gol e toque no meio da bola grande.',
    regras: { semGoleiro: true, defParada: true, bolaCalma: true },
    cena: () => cena([at(10, cx(), 17 * M, 'ST')]),
    gol: (g, x) => x >= GOL_CANTO().x0 || 'A bola precisa entrar na área amarela',
    zona: GOL_CANTO },

  { titulo: 'Chute com efeito', sub: 'Contorne o marcador',
    dica: () => 'Solte o estilingue e toque na LATERAL da bola grande: a bola faz a curva. Contorne o marcador e faça o gol com efeito.',
    regras: { semGoleiro: true, defParada: true, bolaCalma: true },
    cena: () => cena([at(10, cx(), 18 * M, 'ST')], barreira(cx(), 13 * M, 1)),
    gol: g => Math.abs(g.contato.mx) >= 0.3 || 'Toque mais para o lado da bola grande' },

  { titulo: 'Bola por cima', sub: 'Falta: encubra a barreira',
    dica: () => 'Falta! A barreira fica a mais de 9,15 m. Puxe com força e toque na parte de BAIXO da bola grande para ela subir (em cima, ela sai rasteira). Faça o gol por cima da barreira.',
    regras: { semGoleiro: true, defParada: true, bolaCalma: true },
    // bola parada a 22 m do gol; barreira a 9,4 m da bola (a regra pede no mínimo 9,15 m)
    cena: () => ({ ...cena([at(10, cx(), 22 * M, 'ST')], barreira(cx(), 12.6 * M, 4).map(d => ({ ...d, wall: true }))), setPiece: true }),
    gol: g => g.contato.my >= 0.25 || 'Toque mais embaixo na bola grande' },

  { titulo: 'Pênalti', sub: 'Agora tem goleiro',
    dica: () => 'Bola parada: o batedor não corre. Arraste para escolher o canto e a força, depois escolha o ponto de contato.',
    regras: {},
    cena: () => Scenarios.make('penalti'),
    gol: () => true },

  { titulo: 'Valendo', sub: '3 atacantes x 1 zagueiro e goleiro',
    dica: v => `O lance só começa no seu primeiro toque, então olhe com calma. Junte tudo: ${v.toLowerCase()} para correr, arraste da bola para passar ou chutar. Os companheiros procuram espaço sozinhos. Faça o gol!`,
    regras: { impedimento: true, esperaToque: true },
    cena: () => Tactics.assemble({ bx: cx(), by: 28 * M, na: 3, nd: 1, line: 16 * M, comp: 0.5, lat: 0.6,
      carrier: ['CM', 'AM', 'DM'], aBonus: { ST: 6, W: 5, AM: 3, WM: 3, CM: 2 }, dBonus: { CB: 8 } }),
    gol: () => true },
];

/** Regras e ganchos de uma etapa. O estado do lance fica em game.tutE (zerado a cada carregamento). */
function regrasDaEtapa(etapa) {
  const alvos = etapa.alvos ? etapa.alvos() : [];
  const sucesso = (g, texto = 'BOA!') => { g.tutE.ok = true; g.finish(texto, VERDE, '', 1.3); };
  const falha = (g, motivo) => g.finish('TENTE DE NOVO', VERMELHO, motivo, 1.8);

  return {
    ...etapa.regras,

    /** Um passo da física: confere os objetivos da etapa. */
    passo(g, h) {
      const E = g.tutE, b = g.ball;
      if (E.dominou) {                                             // já dominou: vale qualquer decisão (correr, tocar ou chutar)
        if (!g.locked && (g.player.target || b.state !== 'carried')) {
          E.acao = (E.acao || 0) + h;
          if (E.acao > (b.state === 'carried' ? 0.9 : 0.4)) sucesso(g, b.state === 'carried' ? 'BOA, SAIU JOGANDO!' : 'BOA DECISÃO!');
        }
        if (g.scored) E.ok = true;
        return;
      }
      if (g.scored && !E.avaliado) {                               // a bola acabou de entrar
        E.avaliado = true;
        const r = etapa.gol ? etapa.gol(g, b.x) : 'Nesta etapa o objetivo não é chutar';
        E.ok = r === true;
        g.msg = E.ok ? { text: 'GOL! BOA!', color: '#facc15', sub: '', age: 0 }
          : { text: 'TENTE DE NOVO', color: VERMELHO, sub: r, age: 0 };
        return;
      }
      if (g.locked) return;
      const alvo = alvos[E.k];
      if (alvo && Math.hypot(g.player.x - alvo.x, g.player.y - alvo.y) < 1.5 * M) {
        if (++E.k >= alvos.length) sucesso(g);
      }
      // bola solta e parada sem ninguém: o lance não acabaria sozinho
      const parada = b.state === 'free' && b.z < 1 && Math.hypot(b.vx, b.vy) < 20;
      E.parada = parada ? E.parada + h : 0;
      if (E.parada > 0.8) falha(g, 'A bola ficou sem dono');
    },

    /** Um atacante dominou a bola. */
    recebeu(g, a) {
      if (g.tutE.dominou || etapa.receptor == null || a.num !== etapa.receptor) return;
      if (!etapa.decidir) return sucesso(g, 'BELO PASSE!');
      g.tutE.dominou = true;                                       // o motor segura o tempo de decisão enquanto isto estiver ligado
      g.$('tip').textContent = `Domínio — ${etapa.decidir(toque() ? 'Toque' : 'Clique')}`;
    },

    /** O jogador puxou o estilingue e voltou para cancelar. */
    cancelou(g) {
      if (etapa.titulo === 'Mirar e desistir' && !g.locked) sucesso(g, 'CANCELADO!');
    },

    /** Marcações no gramado (coordenadas do mundo, antes dos jogadores). */
    desenhar(ctx, g, t) {
      const E = g.tutE, pulso = 0.5 + 0.5 * Math.sin(t / 220);
      ctx.save();
      alvos.forEach((a, i) => {
        if (i < E.k) return;
        const atual = i === E.k;
        ctx.fillStyle = atual ? `rgba(250,204,21,${0.2 + 0.2 * pulso})` : 'rgba(248,250,252,.12)';
        ctx.strokeStyle = atual ? '#facc15' : 'rgba(248,250,252,.6)'; ctx.lineWidth = atual ? 3 : 2;
        ctx.beginPath(); ctx.arc(a.x, a.y, 1.5 * M, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.font = '800 16px system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        if (alvos.length > 1) ctx.fillText(String(i + 1), a.x, a.y);
      });
      if (etapa.zona) {
        const z = etapa.zona(), d = CFG.GOAL.depth;
        ctx.fillStyle = `rgba(250,204,21,${0.35 + 0.25 * pulso})`; ctx.strokeStyle = '#facc15'; ctx.lineWidth = 2.5;
        ctx.fillRect(z.x0, -d, z.x1 - z.x0, d + M); ctx.strokeRect(z.x0, -d, z.x1 - z.x0, d + M);
      }
      ctx.restore();
    },
  };
}

const Tutorial = {
  total: ETAPAS.length,
  ETAPAS,

  /** Cenário completo da etapa i (usado por Treino.proximo). */
  cenario(game, i) {
    const etapa = ETAPAS[i];
    Object.assign(game.attr, TRAIN_ATTR);
    return {
      holdY: 1e9, attract: null, setPiece: false,             // padrões (o cenário da etapa pode trocar)
      ...etapa.cena(),
      type: 'treino',
      name: `${i + 1}/${ETAPAS.length} · ${etapa.titulo.toUpperCase()}`,
      sub: etapa.sub,
      tacLabel: 'Tutorial',
      tip: `${etapa.titulo} — ${etapa.dica(toque() ? 'Toque' : 'Clique')}`,
      tut: regrasDaEtapa(etapa),
    };
  },
};

export { Tutorial };
