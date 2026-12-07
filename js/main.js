import { instalarTransmissao } from './transmissao.js';
import { ligarInstalacao } from './instalar.js';
import { ligarVertical } from './vertical.js';
import { Game } from './motor-campo.js';
import { Central, Escolha, Uniformes, Liga, Clubes, continuarCampeonato, novoCampeonato } from './campeonato.js';
import { miniCamisa } from './camisa.js';
import { Painel } from './tatica.js';
import { Som } from './audio.js';
import { Online } from './online-lobby.js';
import { Carr, EscolhaCarreira } from './carreira-ui.js';
import { Treino, Ajustes } from './treino.js';
import { Tutorial } from './tutorial.js';

/* =============================================================================
   NEW STAR TREINEIROS — ponto de entrada (ES Modules)
     motor-campo.js     : configuração, física, jogadores, táticas, gerador de lances, classe Game (campo) e Input
     render-sprites.js  : cores, aparência, sprites pixel art, animação e Renderer (campo, câmera, HUD do canvas)
     transmissao.js     : narração, relógio, minuto a minuto, transição transmissão <-> campo, placar e fim de jogo
     campeonato.js      : dados do Brasileirão, elencos, simulação dos bots, tabela/calendário e telas Central/Escolha/Uniformes
     tatica.js          : sistema tático (fôlego/energia, formações, postura, improviso, substituições) e tela Tática & Elenco
     online-*.js        : modo online (config Supabase, rede, sala/Líder, telas do lobby e do draft, ponte para o torneio)
     snake-draft.js     : regras do snake draft (ordem, 4 opções com piso de qualidade, bots, sorteio dos reservas)
     treino.js          : configurações de gameplay salvas (treino + amistoso), tipos de lance do treino e painel CONFIGURAR
     main.js (este)     : instala a transmissão no Game, cria o jogo e liga os botões e o menu

   Os módulos se importam entre si (ciclos), o que é seguro porque nenhum usa o outro no topo do arquivo, só dentro de
   funções/métodos chamados depois que tudo carregou. Ao editar, mantenha essa regra (ou mova o valor para o módulo que o usa).
   ============================================================================= */

instalarTransmissao(Game);                   // métodos da transmissão entram no protótipo antes de criar o jogo

/* ------------------------------- Inicialização ----------------------------- */
const game = new Game(document.getElementById('game'), document.getElementById('stage'));

// Configurações de gameplay (sliders, formações, ajudas, tipos de lance) moram no painel do Treino: js/treino.js
Treino.instalar(game);
Object.assign(game.attr, Ajustes.attr); Ajustes.aplicar(game);

/** Reflete as configurações salvas no painel (chamado ao entrar no campeonato/online, que usam o elenco real). */
function syncSliders() {
  Treino.sincronizarUI();
  if (game.match) game.refreshStatus();
}
const ZOOMS = [[1, 'Normal'], [1.3, 'Perto'], [1.6, 'Mais perto']];
function applyZoom(z) {
  const r = game.renderer; r.zoom = z; r.resize(); r.snapCamera(game);
  const lbl = (ZOOMS.find(q => q[0] === z) || ZOOMS[0])[1];
  document.getElementById('zoom').innerHTML = '<svg class="i" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L20 20M10.5 8v5M8 10.5h5"/></svg> <span class="lbl-l">Zoom: </span>' + lbl;
  try { localStorage.setItem('nst_zoom', String(z)); } catch (_) {}
}
document.getElementById('zoom').addEventListener('click', () => {
  const i = ZOOMS.findIndex(q => q[0] === game.renderer.zoom);
  applyZoom(ZOOMS[(i + 1) % ZOOMS.length][0]);
});
{ const z0 = game.renderer.zoom; applyZoom(ZOOMS.some(q => q[0] === z0) ? z0 : 1); }

// Barra do treino: Configurar (abre o painel e pausa), Repetir (mesmo lance, sem contar) e Novo lance / Pular lance
document.getElementById('t-cfg').addEventListener('click', () => Treino.abrir());
document.getElementById('reset').addEventListener('click', () => game.fullReset());
document.getElementById('next').addEventListener('click', () => game.skipPlay());
document.getElementById('e-new').addEventListener('click', () => {
  if (game.online && game.online.voltar) return game.online.voltar();       // torneio online: volta para a Central do Torneio
  if (game.lineups) Central.mostrar(); else game.newMatch();
});

// ----- Transmissão ao vivo (ETAPA 7): velocidade, status e simular resto (amistoso) -----
// (o botão TÁTICA / SUBSTITUIR do campeonato é ligado em tatica.js)
document.getElementById('bc-speed').addEventListener('click', e => { const b = e.target.closest('button'); if (b && !game.online) { game.speed = +b.dataset.s; game._hudKey = ''; } });
document.getElementById('bc-status').addEventListener('click', () => document.getElementById('bc-stpanel').classList.toggle('show'));
document.getElementById('bc-sim').addEventListener('click', () => game.quickSim());
document.getElementById('bc-menu').addEventListener('click', () => openMenu());

// ----- Menu principal (treino / lances de partida) -----
const menuEl = document.getElementById('menu');
/** Alguma tela do campeonato por cima do jogo (com ela aberta o relógio não anda). */
const telaAberta = () => Carr.aberta() || EscolhaCarreira.aberta() || Central.aberta() || Escolha.aberta() || Uniformes.aberta() || Painel.aberta() || Online.aberta() || Treino.aberto();
function openMenu() {
  game.menuOpen = true; game.input.cancel();
  const tela = telaAberta();
  // "Continuar" só aparece com um treino/partida pausado pelo botão Menu (nunca por cima da Central ou da escolha do clube)
  const canResume = !tela && game.started && !(game.mode === 'match' && game.match.over);
  document.getElementById('m-cont').style.display = canResume ? '' : 'none';
  document.getElementById('m-cont-t').textContent = game.mode === 'train' ? 'Continuar treino' : 'Continuar partida';
  ligaMenu(true);                              // o card do Brasileirão abre sempre com Continuar / Novo campeonato visíveis
  carreiraMenu(true);                          // idem para o card da Carreira
  menuEl.classList.add('show');
}
/** Card do Brasileirão 2026 no menu: save (mini-camisa + posição), Continuar (se houver save) e Novo (com aviso de perda do save). */
const $m = id => document.getElementById(id);
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function ligaMenu(aberto) {
  const r = Liga.resumoSalvo();
  $m('m-liga').setAttribute('aria-expanded', aberto ? 'true' : 'false');
  const card = $m('m-liga').closest('.mode');
  card.classList.toggle('aberto', aberto); card.classList.toggle('tem-save', !!r);
  $m('m-liga-op').hidden = !aberto; $m('m-liga-aviso').hidden = true;
  $m('m-liga-cont').hidden = !r; $m('m-liga-save').hidden = !r || !aberto;
  $m('m-liga-vazio').hidden = !!r || !aberto;
  if (r) {
    const fase = r.acabou ? 'Campeonato encerrado' : `Rodada ${r.rodada} de ${r.total}`;
    const txt = `${r.clube} · ${r.acabou ? 'campeonato encerrado' : 'rodada ' + r.rodada + ' de ' + r.total} · ${r.pts} ponto${r.pts === 1 ? '' : 's'}`;
    $m('m-liga-info').textContent = fase; $m('m-liga-perde').textContent = txt;
    // mini-camisa com o uniforme titular real do clube (Clubes.VIS, temporada 2026)
    $m('m-liga-save').innerHTML =
      `<div class="pf-save__kitbox">${miniCamisa(Clubes.visual(r.clube), r.clube)}</div>` +
      `<div><div class="pf-save__club">${esc(r.clube)}</div>` +
      `<div class="pf-save__meta">${fase} · ${r.pos}º lugar · ${r.pts} pt${r.pts === 1 ? '' : 's'}</div></div>`;
  } else $m('m-liga-save').textContent = '';
}
/** Card da Carreira no menu: save (mini-camisa, divisão, ano), Continuar (se houver save) e Nova carreira (com aviso de perda do save). */
function carreiraMenu(aberto) {
  const r = Carr.resumoSalvo(), card = $m('m-carr').closest('.mode');
  card.classList.toggle('aberto', aberto); card.classList.toggle('tem-save', !!r);
  $m('m-carr-op').hidden = !aberto; $m('m-carr-aviso').hidden = true;
  $m('m-carr-cont').hidden = !r; $m('m-carr-save').hidden = !r || !aberto; $m('m-carr-vazio').hidden = !!r || !aberto;
  if (r) {
    const fase = r.fase === 'jogando' ? `Série ${r.divisao} · ${r.ano}${r.pos ? ' · ' + r.pos + 'º lugar' : ''}` : `Entre temporadas · ${r.ano}`;
    $m('m-carr-info').textContent = fase; $m('m-carr-perde').textContent = `${r.clube} · ${fase}`;
    $m('m-carr-save').innerHTML = `<div class="pf-save__kitbox">${miniCamisa(Clubes.visual(r.clube), r.clube)}</div><div><div class="pf-save__club">${esc(r.clube)}</div><div class="pf-save__meta">${fase}</div></div>`;
  } else $m('m-carr-save').textContent = '';
}
/** Fecha as telas da carreira (ao entrar em outro modo). */
const fecharCarreira = () => { Carr.ocultar(); EscolhaCarreira.ocultar(); };
function closeMenu() { game.menuOpen = telaAberta(); menuEl.classList.remove('show'); }
document.getElementById('menu-btn').addEventListener('click', openMenu);
document.getElementById('m-cont').addEventListener('click', closeMenu);
/** Entra no Treino: etapa = null abre o treino livre; 0 começa o tutorial. */
function entrarTreino(etapa) {
  fecharCarreira(); Central.ocultar(); Escolha.ocultar(); Online.ocultar(); Treino.fechar();
  game.tutorialIdx = etapa; game.startTraining(); closeMenu();
}

// ----- Treino / Tutorial: escolha no menu, sugestão ao começar campeonato ou carreira e tela de conclusão -----
const tutEl = document.getElementById('tut-modal');
let seguirDepois = null;                       // modo que a pessoa ia começar quando aceitou o tutorial
game.tutorialTotal = Tutorial.total;

function modalTut(titulo, corpo, botoes, aoFechar) {
  document.getElementById('tut-tt').textContent = titulo;
  document.getElementById('tut-corpo').innerHTML = corpo;
  const pe = document.getElementById('tut-pe'); pe.textContent = '';
  for (const [texto, classe, acao] of botoes) {
    const b = document.createElement('button'); b.type = 'button'; b.className = classe; b.textContent = texto;
    b.addEventListener('click', () => { tutEl.hidden = true; acao(); }); pe.appendChild(b);
  }
  tutEl.aoFechar = aoFechar || null; tutEl.hidden = false; pe.firstChild.focus();
}
function fecharTut() { if (tutEl.hidden) return; tutEl.hidden = true; if (tutEl.aoFechar) tutEl.aoFechar(); }
tutEl.addEventListener('click', e => { if (e.target.closest('[data-tut="fechar"]')) fecharTut(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') fecharTut(); });

function escolherTreino() {
  modalTut('Treino', '<p><b>Tutorial:</b> aprenda a correr, passar, chutar e dar efeito, um passo de cada vez.</p><p><b>Treino livre:</b> lances em sequência, com ajustes em Configurar.</p>', [
    ['Tutorial', 'pf-btn', () => { seguirDepois = null; entrarTreino(0); }],
    ['Treino livre', 'pf-btn-alt', () => { seguirDepois = null; entrarTreino(null); }],
  ]);
}
/** Oferece o tutorial antes de começar um campeonato ou uma carreira. */
function sugerirTutorial(nome, seguir) {
  modalTut('Quer aprender a jogar?', `<p>O tutorial ensina os controles em poucos minutos. Ao terminar, você segue para ${nome}.</p>`, [
    ['Fazer o tutorial', 'pf-btn', () => { seguirDepois = { nome, seguir }; entrarTreino(0); }],
    ['Agora não', 'pf-btn-alt', seguir],
  ]);
}
function concluirTutorial() {
  game.menuOpen = true; game.input.cancel(); game.started = false;
  const depois = seguirDepois;
  const sair = () => { seguirDepois = null; openMenu(); };
  const botoes = [
    depois ? [`Começar ${depois.nome}`, 'pf-btn', () => { seguirDepois = null; openMenu(); depois.seguir(); }] : ['Treino livre', 'pf-btn', () => entrarTreino(null)],
    ['Refazer o tutorial', 'pf-btn-alt', () => entrarTreino(0)],
    ['Voltar ao menu', 'pf-btn-alt', sair],
  ];
  const secao = (titulo, itens) => `<h4>${titulo}</h4><ul>${itens.map(i => `<li>${i}</li>`).join('')}</ul>`;
  modalTut('Tutorial concluído!', '<p>Você já sabe o essencial. Veja o que mais aparece no jogo:</p>' +
    secao('Na partida', [
      'A partida é narrada em texto. Quando é a sua vez, aparece um bloco amarelo com a contagem <b>Prepare-se</b>: o lance começa sozinho em 3 segundos.',
      'O campo abre parado e espera até 10 segundos pelo seu primeiro toque.',
    ]) +
    secao('Nos lances', [
      'Companheiros procuram espaço sozinhos. A defesa e o goleiro são do jogo.',
      'Cruzamento forte na área e escanteio viram cabeçada automática.',
      'No lateral, arrasto curto sai no pé; longo vai para a cabeça.',
    ]) +
    secao('No campeonato', [
      'Escale os 11 e escolha formação e postura. Cansado ou fora de posição rende menos.',
      '<b>Tática / Substituir</b> pausa o relógio: até 5 substituições.',
    ]) +
    secao('No treino livre', [
      'Em <b>Configurar</b> você escolhe os tipos de lance e a dificuldade. Os ajustes também valem no Amistoso.',
    ]), botoes, sair);
}
/** Fim de uma etapa do tutorial. Devolve true se há um próximo lance para carregar. */
game.aoFimTutorial = pulou => {
  if (pulou || game.tutE.ok) game.tutorialIdx++;
  if (game.tutorialIdx < Tutorial.total) return true;
  game.tutorialIdx = Tutorial.total - 1;
  concluirTutorial(); return false;
};
document.getElementById('m-train').addEventListener('click', escolherTreino);
ligarInstalacao(document.getElementById('m-app'), modalTut);
document.getElementById('m-match').addEventListener('click', () => { fecharCarreira(); Central.ocultar(); Escolha.ocultar(); Online.ocultar(); Treino.fechar(); game.startMatch(); closeMenu(); });
// Modo online: lobby + snake draft (a sala continua conectada se você voltar ao menu)
$m('m-online').addEventListener('click', () => { fecharCarreira(); menuEl.classList.remove('show'); Online.abrir(); });
$m('m-liga-cont').addEventListener('click', () => { fecharCarreira(); menuEl.classList.remove('show'); Online.ocultar(); continuarCampeonato(); });
$m('m-liga-novo').addEventListener('click', () => {
  if (Liga.resumoSalvo()) { $m('m-liga-aviso').hidden = false; $m('m-liga-sim').focus(); }      // há save: confirma antes de apagar
  else sugerirTutorial('o Brasileirão', comecarLiga);
});
const comecarLiga = () => { fecharCarreira(); menuEl.classList.remove('show'); Online.ocultar(); novoCampeonato(); };
$m('m-liga-sim').addEventListener('click', () => sugerirTutorial('o Brasileirão', comecarLiga));
// Carreira: continuar (abre o painel do manager) e nova (escolha entre os 60 clubes)
$m('m-carr-cont').addEventListener('click', () => { menuEl.classList.remove('show'); Online.ocultar(); Central.ocultar(); Escolha.ocultar(); Carr.continuar(); });
$m('m-carr-novo').addEventListener('click', () => {
  if (Carr.resumoSalvo()) { $m('m-carr-aviso').hidden = false; $m('m-carr-sim').focus(); }
  else sugerirTutorial('a carreira', comecarCarreira);
});
// o save antigo só é apagado quando a pessoa de fato segue para a carreira nova (não ao entrar no tutorial)
const comecarCarreira = async () => { if (Carr.resumoSalvo()) await Carr.apagar(); menuEl.classList.remove('show'); Online.ocultar(); Central.ocultar(); Escolha.ocultar(); EscolhaCarreira.mostrar(); };
$m('m-carr-sim').addEventListener('click', () => sugerirTutorial('a carreira', comecarCarreira));
$m('m-carr-nao').addEventListener('click', () => { $m('m-carr-aviso').hidden = true; });
$m('m-liga-nao').addEventListener('click', () => { $m('m-liga-aviso').hidden = true; });


// ----- Áudio: efeitos 16 bits + torcida (destrava no 1º clique/toque); botões SOM: ON/OFF na transmissão e na Central -----
Som.init();
document.addEventListener('click', e => { if (e.target.closest('.som-btn')) Som.alternar(); });
Som.vigiar(() => game.started && game.mode === 'match' && !!game.match && !game.match.over && !game.menuOpen && !document.hidden);   // torcida só com a partida rolando

ligarVertical(game);                         // celular deitado: aviso e jogo pausado
openMenu();                                  // o jogo abre no menu inicial: Campeonato Brasileiro, Online, Amistoso e Treino
if (Online.temConvite()) { menuEl.classList.remove('show'); Online.abrir(); }   // link de convite (?sala=CODIGO) abre direto o lobby online

export { syncSliders, game, openMenu };
