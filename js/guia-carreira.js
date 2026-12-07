/* =============================================================================
   GUIA DA CARREIRA (botão "?" do topo)
   Percorre as telas do manager destacando cada área com um balão explicativo. Tocar em qualquer lugar avança.
   Não executa nenhuma ação do jogo: só troca de aba/subaba para mostrar e devolve a tela como estava ao sair.
   Para mudar o roteiro, edite PASSOS. Um passo cujo elemento não existe no momento (ex.: entre temporadas) é pulado.
   ============================================================================= */

/** { aba, sub, sel (seletor dentro de #carr; sem sel = balão no centro), titulo, texto, troca (balão que anuncia a mudança de aba),
 *    so ('cel' ou 'desk': passo de um só tipo de tela, para a numeração não pular) } */
const PASSOS = [
  { aba: 'inicio', titulo: 'Guia da carreira', texto: 'Você é o técnico: joga as partidas, monta o time, negocia jogadores e responde à diretoria. Toque em qualquer lugar para avançar.' },
  { sel: '.pf-cc__id', titulo: 'Seu clube', texto: 'Divisão, posição na tabela e se a janela de transferências está aberta ou fechada.' },
  { sel: '.pf-cc__fund', titulo: 'Orçamento', texto: '<b>Verba de transferência</b> paga as contratações. <b>Folga salarial</b> é quanto ainda cabe de salário por ano. Em vermelho, a folha estourou.' },
  { sel: '.pf-cr-tabs .pf-osg', titulo: 'As quatro abas', texto: 'Início, Elenco, Mercado e Competições. Vamos passar por cada uma.' },

  { aba: 'inicio', sel: '.pf-cr-tabs [data-v="inicio"]', titulo: 'Aba Início', texto: 'Começamos pela aba <b>Início</b>: o dia a dia do clube, com o próximo jogo, os seus jogos, a diretoria e o elenco.' },
  { aba: 'inicio', sel: '.pf-qsum', titulo: 'Resumo', texto: 'Posição, campanha, <b>confiança da diretoria</b> e <b>energia</b> dos titulares, num olhar.' },
  { aba: 'inicio', sub: 'jogo', sel: '[aria-labelledby="h-prox"]', titulo: 'Próxima partida', texto: 'Adversário, data, dias de descanso e energia do time antes do jogo.' },
  { aba: 'inicio', sub: 'jogo', sel: '[aria-labelledby="h-prox"] .cr-acts', titulo: 'Avançar, jogar ou simular', texto: '<b>Avançar</b> passa os dias até o jogo (e para se chegar uma proposta). No dia, <b>Jogar partida</b> leva você aos lances e <b>Simular</b> resolve sem jogar.' },
  { aba: 'inicio', sub: 'jogo', sel: '[aria-labelledby="h-prox"] [data-a="tat"]', titulo: 'Escalação & Tática', texto: 'Escolha os titulares, a formação e a postura. Faça isso antes de cada jogo.' },
  { aba: 'inicio', sub: 'clube', sel: '.cr-dir', titulo: 'Diretoria', texto: 'A <b>meta da temporada</b> e a <b>confiança</b>. Maus resultados geram cobrança, depois ultimato, e você pode ser demitido. A reputação é a sua, como técnico.' },
  { aba: 'inicio', sub: 'clube', sel: '.cr-dir ~ *', titulo: 'Situação do elenco', texto: 'Lesionados, suspensos, pendurados e titulares cansados aparecem aqui.' },
  { aba: 'inicio', sel: '[aria-labelledby="h-tab"] .pf-legend', so: 'desk', titulo: 'Classificação', texto: 'A tabela da sua divisão. As cores marcam as vagas em torneios, o acesso e o rebaixamento.' },
  { aba: 'inicio', sub: 'jogos', sel: '.cr-cal', titulo: 'Calendário', texto: 'Os próximos jogos de liga e copas. Muitos jogos seguidos cansam o elenco. Ao lado ou abaixo ficam os últimos resultados.' },

  { aba: 'elenco', sub: 'principal', sel: '.pf-cr-tabs [data-v="elenco"]', troca: true, titulo: 'Aba Elenco', texto: 'Agora estamos na aba <b>Elenco</b>, onde você cuida dos jogadores: o time <b>principal</b> e a <b>base</b>.' },
  { aba: 'elenco', sub: 'principal', sel: '[aria-labelledby="h-tt"]', titulo: 'Tática em uso', texto: 'A formação e a postura em uso, com o botão para mudar a escalação. Quem está cansado ou fora de posição rende menos.' },
  { aba: 'elenco', sub: 'principal', sel: '.pf-qsum', titulo: 'Saúde do elenco', texto: 'Tamanho do elenco, força média (<b>OVR</b>), energia e quantos estão aptos. Com o elenco cheio, é preciso liberar vaga para contratar.' },
  { aba: 'elenco', sub: 'principal', sel: '.pf-qtool', titulo: 'Filtros e ordem', texto: 'Filtre por posição e ordene por OVR, energia ou valor. Ordenar por energia ajuda a decidir quem poupar.' },
  { aba: 'elenco', sub: 'principal', sel: '.pf-qlist > li', titulo: 'Jogadores', texto: 'Toque num jogador para ver a ficha: colocar à venda, emprestar, tornar intransferível ou dispensar (dispensar custa rescisão).' },
  { aba: 'elenco', sub: 'base', sel: '.pf-msub [data-v="base"]', troca: true, titulo: 'Elenco › Base', texto: 'Ainda no Elenco, passamos para a área <b>Base</b>.' },
  { aba: 'elenco', sub: 'base', sel: '[aria-labelledby="y-h"]', titulo: 'Categoria de base', texto: 'Garotos que evoluem a cada temporada. <b>Suba</b> os promissores para o elenco principal: quem chega aos 20 anos sem subir é liberado.' },

  { aba: 'mercado', sub: 'comprar', sel: '.pf-cr-tabs [data-v="mercado"]', troca: true, titulo: 'Aba Mercado', texto: 'Agora estamos na aba <b>Mercado</b>, de contratações, vendas e dinheiro.' },
  { aba: 'mercado', sub: 'comprar', sel: '.pf-msub', titulo: 'Mercado', texto: 'Três áreas: <b>Comprar</b>, <b>Propostas</b> e <b>Finanças</b>.' },
  { aba: 'mercado', sub: 'comprar', sel: '.pf-mwin2', titulo: 'Janela de transferências', texto: 'Negociações só acontecem com a janela aberta. As finanças ficam sempre disponíveis.' },
  { aba: 'mercado', sub: 'comprar', sel: '.pf-mfil', filtros: true, titulo: 'Buscar reforços', texto: 'Procure por nome, origem, posição, OVR mínimo e idade máxima. No celular, escolha as opções e toque em <b>Ver jogadores</b>; o botão <b>Filtros</b> traz a pesquisa de volta.' },
  { aba: 'mercado', sub: 'comprar', sel: '.pf-mcard', filtros: false, titulo: 'Negociar', texto: 'O cartão compara o jogador com o seu elenco e avisa se cabe no orçamento. Em <b>Negociar</b> você oferece valor e salário, ou pede empréstimo. <b>POT</b> é o teto estimado.' },
  { aba: 'mercado', sub: 'ofertas', sel: '.pf-msub [data-v="ofertas"]', troca: true, titulo: 'Mercado › Propostas', texto: 'Ainda no Mercado, passamos para a área <b>Propostas</b>.' },
  { aba: 'mercado', sub: 'ofertas', sel: '[aria-labelledby="o-h"]', titulo: 'Propostas', texto: 'Ofertas de outros clubes pelos seus jogadores: aceite, recuse ou faça contraproposta. Quem está à venda atrai mais propostas, com valor menor.' },
  { aba: 'mercado', sub: 'financas', sel: '.pf-msub [data-v="financas"]', troca: true, titulo: 'Mercado › Finanças', texto: 'Agora a área <b>Finanças</b>, a última do Mercado.' },
  { aba: 'mercado', sub: 'financas', sel: '.pf-fstats', titulo: 'Finanças', texto: 'Verba, orçamento e folha salarial, folga e reputação. Os orçamentos são renovados a cada temporada, conforme a divisão e o desempenho.' },

  { aba: 'comp', sel: '.pf-cr-tabs [data-v="comp"]', troca: true, titulo: 'Aba Competições', texto: 'Agora estamos na aba <b>Competições</b>.' },
  { aba: 'comp', sel: '.pf-msub--comp', so: 'desk', titulo: 'Competições', texto: 'Acompanhe as Séries A, B e C, a Copa do Brasil, a Libertadores e a Sul-Americana. A estrela marca a sua divisão.' },
  { aba: 'comp', sel: '.cr-comp-sel', so: 'cel', titulo: 'Campeonato', texto: 'Escolha entre as Séries A, B e C, a Copa do Brasil, a Libertadores e a Sul-Americana. A estrela marca a sua divisão.' },
  { aba: 'comp', sel: '.cr-comp-vistas', titulo: 'Tabela, rodadas e artilharia', texto: 'A <b>tabela</b>, os jogos de cada <b>rodada</b> (passadas e futuras) e os <b>artilheiros</b>. Nas copas, os confrontos aparecem por fase.' },
  { aba: 'inicio', sel: '[data-a="guia"]', titulo: 'Pronto!', texto: 'Voltamos para a aba <b>Início</b>. Para rever este guia, toque no <b>?</b> a qualquer momento. Boa temporada!' },
];

const GuiaCarreira = {
  el: null, ui: null, i: 0, antes: null, espera: 0, t: 0,
  PASSOS,

  aberto() { return !!this.el && !this.el.hidden; },

  criar() {
    if (this.el) return;
    const el = this.el = document.createElement('div'); el.id = 'guia'; el.hidden = true;
    el.innerHTML = `<div class="guia-foco" aria-hidden="true"></div>
      <div class="guia-balao" role="dialog" aria-modal="true" aria-labelledby="guia-tt" aria-describedby="guia-tx">
        <div class="guia-topo"><h3 id="guia-tt"></h3><span class="guia-n"></span></div><p id="guia-tx" aria-live="polite"></p>
        <div class="guia-bts"><button type="button" data-g="sair">Sair do guia</button><button type="button" data-g="voltar">Voltar</button><button type="button" class="ok" data-g="avancar">Próximo</button></div></div>`;
    document.body.appendChild(el);
    el.addEventListener('click', e => {
      e.stopPropagation();
      if (performance.now() - this.t < 250) return;                     // evita pular dois passos num toque duplo
      const b = e.target.closest('[data-g]'), a = b ? b.dataset.g : 'avancar';
      if (a === 'sair') return this.fechar();
      this.ir(this.i + (a === 'voltar' ? -1 : 1), a === 'voltar' ? -1 : 1);
    });
    document.addEventListener('keydown', e => {
      if (!this.aberto()) return;
      if (e.key === 'Escape') this.fechar();
      else if (e.key === 'ArrowRight') this.ir(this.i + 1, 1);
      else if (e.key === 'ArrowLeft') this.ir(this.i - 1, -1);
    });
    addEventListener('resize', () => { if (this.aberto()) this.posicionar(); });
  },

  /** Abre o guia sobre o painel `ui` (o objeto Carr). */
  abrir(ui) {
    this.criar(); this.ui = ui;
    this.antes = { aba: ui.aba, sub: { ...ui.sub }, filtros: ui.filtrosAbertos };
    const tela = matchMedia('(max-width:559px)').matches ? 'cel' : 'desk';
    this.passos = PASSOS.filter(p => !p.so || p.so === tela);
    ui.sel = null; ui.neg = null; ui.confirma = null; ui.render(true);
    this.el.hidden = false; this.ir(0, 1);
  },
  fechar() {
    if (!this.aberto()) return;
    this.el.hidden = true; clearTimeout(this.espera);
    const ui = this.ui; ui.aba = this.antes.aba; ui.sub = this.antes.sub; ui.filtrosAbertos = this.antes.filtros; ui.render(); ui.rolarTopo();
  },

  /** Troca para a aba do passo (se preciso) e devolve o elemento a destacar (null = centro; undefined = não existe). */
  preparar(p) {
    const ui = this.ui;
    if (p.aba && (ui.aba !== p.aba || (p.sub && ui.sub[p.aba] !== p.sub))) {
      ui.aba = p.aba; if (p.sub) ui.sub[p.aba] = p.sub;
      ui.render(); ui.rolarTopo();
    }
    // no celular, os cartões de jogador só aparecem com os filtros fechados; a busca é mostrada com eles abertos
    if (p.filtros !== undefined && ui.filtrosAbertos !== p.filtros) { ui.filtrosAbertos = p.filtros; ui.render(true); }
    if (!p.sel) return null;
    const alvo = ui.el.querySelector(p.sel);
    return alvo && alvo.getClientRects().length ? alvo : undefined;
  },
  ir(i, dir) {
    if (i < 0) return;
    const total = this.passos.length;
    if (i >= total) return this.fechar();
    const p = this.passos[i], alvo = this.preparar(p);
    if (alvo === undefined) return this.ir(i + dir, dir);
    this.i = i; this.t = performance.now(); this.alvo = alvo;
    const q = s => this.el.querySelector(s);
    q('#guia-tt').textContent = p.titulo; q('#guia-tx').innerHTML = p.texto; q('.guia-n').textContent = `${i + 1}/${total}`;
    q('.guia-balao').classList.toggle('troca', !!p.troca);
    q('[data-g="voltar"]').style.visibility = i ? '' : 'hidden';
    q('[data-g="avancar"]').textContent = i === total - 1 ? 'Concluir' : 'Próximo';
    if (alvo) {                                                     // centraliza só se sobrar lugar para o balão; senão leva o alvo ao topo
      const balao = q('.guia-balao'); balao.style.width = Math.min(360, this.el.clientWidth - 20) + 'px';
      const cabeCentrado = alvo.offsetHeight / 2 + balao.offsetHeight + 30 < innerHeight / 2;
      alvo.scrollIntoView({ block: cabeCentrado ? 'center' : 'start', inline: 'nearest' });
    }
    this.posicionar();
    clearTimeout(this.espera); this.espera = setTimeout(() => this.posicionar(), 380);   // depois das animações de entrada da aba
  },
  /** Põe o destaque sobre o alvo e o balão abaixo, acima ou no rodapé, onde couber. */
  posicionar() {
    const foco = this.el.querySelector('.guia-foco'), balao = this.el.querySelector('.guia-balao');
    const W = this.el.clientWidth, H = this.el.clientHeight, m = 10, bw = Math.min(360, W - 2 * m);
    balao.style.width = bw + 'px';
    const bh = balao.offsetHeight;
    balao.classList.remove('acima', 'abaixo');
    if (!this.alvo || !this.alvo.isConnected) {
      foco.style.cssText = `left:${W / 2}px;top:${H / 2}px;width:0;height:0;border-width:0`;
      balao.style.left = (W - bw) / 2 + 'px'; balao.style.top = Math.max(m, (H - bh) / 2) + 'px'; return;
    }
    const r = this.alvo.getBoundingClientRect(), pad = 5;
    const x0 = Math.max(2, r.left - pad), x1 = Math.min(W - 2, r.right + pad);
    const y0 = Math.max(2, r.top - pad);
    // dentro de um bloco com rolagem própria (celular), o destaque termina onde o bloco termina, sem cobrir as abas de baixo
    const bloco = this.alvo.closest('.pf-qlist, #b-res, .cr-corpo, .cr-pane'), area = bloco && bloco.getBoundingClientRect();
    let y1 = Math.min(H - 2, r.bottom + pad, area && area.height ? area.bottom + 2 : Infinity);
    if (y1 - y0 > H - bh - 3 * m) y1 = Math.max(y0 + 80, H - bh - 3 * m);          // área grande: destaca o começo e deixa espaço para o balão
    foco.style.cssText = `left:${x0}px;top:${y0}px;width:${x1 - x0}px;height:${y1 - y0}px`;
    const x = Math.max(m, Math.min(W - bw - m, (x0 + x1) / 2 - bw / 2));
    let y;
    if (y1 + 14 + bh <= H - m) { y = y1 + 14; balao.classList.add('abaixo'); }
    else if (y0 - 14 - bh >= m) { y = y0 - 14 - bh; balao.classList.add('acima'); }
    else y = H - bh - m;
    balao.style.left = x + 'px'; balao.style.top = y + 'px';
    balao.style.setProperty('--seta', Math.max(18, Math.min(bw - 18, (x0 + x1) / 2 - x)) + 'px');
  },
};

export { GuiaCarreira };
