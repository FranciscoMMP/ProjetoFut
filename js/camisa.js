/* =============================================================================
   DECISIVO — mini-camisa em pixel art (SVG 12x10) para a interface.
   Recebe o uniforme de um clube no mesmo formato de Clubes.VIS (campeonato.js):
     { a, b, c?, pad, cal }   a = cor principal · b = detalhe · c = terceira cor · pad = padrão · cal = calção
   Padrões: lisa | vertical | horizontal | faixa | peito | peito2 | tricolor.
   Devolve uma string SVG (sem dependência de CSS externo; o contorno claro vem da classe .pf-kit).
   ============================================================================= */

/** Silhueta: '.' = vazio · 'S' = camisa · 'M' = manga · 'G' = gola · 'C' = calção. Cada string é uma linha de 12 pixels. */
const MOLDE = [
  '...GG..GG...',
  '.MSSSSSSSSM.',
  'MMSSSSSSSSMM',
  'MMSSSSSSSSMM',
  'M.SSSSSSSS.M',
  '..SSSSSSSS..',
  '..SSSSSSSS..',
  '..CCCCCCCC..',
  '..CCC..CCC..',
  '..CCC..CCC..',
];

/** Cor do pixel (x, y) da camisa conforme o padrão do uniforme. */
function corDaCamisa(k, x, y, tipo) {
  const a = k.a, b = k.b || '#f8fafc', c = k.c || b;
  if (tipo === 'G') return b;                                          // gola sempre na cor de detalhe
  if (tipo === 'M') return a;                                          // mangas na cor principal
  switch (k.pad) {
    case 'vertical':   return (x >> 1) % 2 === 0 ? a : b;              // listras verticais de 2 px
    case 'horizontal': return y % 2 === 0 ? a : b;                     // listras horizontais
    case 'faixa':      return Math.abs(x - (2 + (y - 1) * 1.6)) < 1.3 ? b : a;   // faixa diagonal
    case 'peito':      return y === 3 || y === 4 ? b : a;              // faixa no peito
    case 'peito2':     return y === 3 || y === 5 ? b : a;              // duas faixas finas
    case 'tricolor':   return y <= 2 ? a : y <= 4 ? b : c;             // três bandas
    default:           return a;                                       // lisa
  }
}

/**
 * Gera a mini-camisa de um uniforme.
 * @param {{a:string,b?:string,c?:string,pad?:string,cal?:string}} kit uniforme do clube
 * @param {string} [rotulo] texto acessível (nome do clube)
 */
function miniCamisa(kit, rotulo = '') {
  const k = kit || { a: '#f8fafc', b: '#111827', pad: 'lisa', cal: '#111827' };
  let r = '';
  for (let y = 0; y < MOLDE.length; y++) for (let x = 0; x < 12; x++) {
    const t = MOLDE[y][x]; if (t === '.') continue;
    const cor = t === 'C' ? (k.cal || '#111827') : corDaCamisa(k, x, y, t);
    r += `<rect x="${x}" y="${y}" width="1" height="1" fill="${cor}"/>`;
  }
  const aria = rotulo ? `role="img" aria-label="Camisa do ${rotulo}"` : 'aria-hidden="true"';
  return `<svg class="pf-kit" viewBox="0 0 12 10" shape-rendering="crispEdges" ${aria}>${r}</svg>`;
}

export { miniCamisa };
