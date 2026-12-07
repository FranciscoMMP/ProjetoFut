/* =============================================================================
   INSTALAR NA TELA INICIAL (PWA)
   Android/PC (Chrome, Edge): usa o convite nativo, guardado pelo script do <head> em window.convitePWA.
   Onde não há convite (iPhone/iPad, Firefox etc.): mostra o passo a passo.
   Sem service worker de propósito: o jogo sempre carrega a versão mais nova do site (precisa de internet).
   ============================================================================= */
const instalado = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const ehIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const passos = itens => `<ul>${itens.map(t => `<li>${t}</li>`).join('')}</ul>`;
function instrucoes() {
  if (ehIOS()) return passos(['Abra o jogo no <b>Safari</b>.', 'Toque em <b>Compartilhar</b> (quadrado com uma seta para cima).', 'Escolha <b>Adicionar à Tela de Início</b> e confirme.'])
    + '<p><b>Atenção:</b> no iPhone, o aplicativo instalado guarda os jogos separado do Safari. Campeonatos e carreiras já salvos no navegador não aparecem nele.</p>';
  return passos(['Abra o menu do navegador (<b>⋮</b> ou <b>≡</b>).', 'Escolha <b>Instalar aplicativo</b> ou <b>Adicionar à tela inicial</b>.', 'Confirme. O ícone do Decisivo aparece junto dos outros aplicativos.']);
}

/** Liga o botão do menu. `modal(titulo, corpo, botoes)` é a janela já usada pelo menu. */
function ligarInstalacao(botao, modal) {
  if (!botao) return;
  const esconder = () => { botao.hidden = true; };
  if (instalado()) return esconder();
  addEventListener('appinstalled', () => { window.convitePWA = null; esconder(); });
  botao.addEventListener('click', async () => {
    const convite = window.convitePWA;
    if (!convite) return modal('Instalar o Decisivo', instrucoes(), [['Entendi', 'pf-btn', () => {}]]);
    window.convitePWA = null;                                   // o convite só pode ser usado uma vez
    convite.prompt();
    const { outcome } = await convite.userChoice;
    if (outcome === 'accepted') esconder();
  });
}

export { ligarInstalacao };
