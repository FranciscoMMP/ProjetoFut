/* =============================================================================
   SÓ NA VERTICAL (celular)
   O app instalado no Android já trava em pé pelo manifest ("orientation": "portrait"). O navegador comum e o iPhone
   não deixam travar a tela: nesses casos um aviso cobre o jogo e `game.girar` pausa lance e relógio até desvirar.
   Vale só para celulares (toque e lado menor da tela abaixo de 600 px); PC e tablet seguem livres.
   ============================================================================= */
const celular = () => matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;
/** Usa a orientação do APARELHO: o teclado virtual encolhe a janela e não pode contar como "deitado". */
const deitado = () => screen.orientation && screen.orientation.type
  ? screen.orientation.type.startsWith('landscape')
  : matchMedia('(orientation: landscape)').matches;

function ligarVertical(game) {
  const el = document.createElement('div');
  el.id = 'girar'; el.hidden = true; el.setAttribute('role', 'alert');
  el.innerHTML = `<svg viewBox="0 0 64 64" aria-hidden="true"><rect x="20" y="8" width="24" height="48" rx="4"/><path d="M29 49h6"/></svg>
    <b>Vire o celular</b><p>O Decisivo é jogado na vertical. O jogo fica pausado até você desvirar.</p>`;
  document.body.appendChild(el);
  const conferir = () => {
    const virar = celular() && deitado();
    if (virar === !el.hidden) return;
    el.hidden = !virar; game.girar = virar;
    if (virar) { game.input.cancel(); if (document.activeElement) document.activeElement.blur(); }
  };
  if (screen.orientation) screen.orientation.addEventListener('change', conferir);
  addEventListener('orientationchange', conferir);
  addEventListener('resize', conferir);
  conferir();
}

export { ligarVertical };
