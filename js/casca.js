/**
 * casca.js — PEÇAS VISUAIS DAS TELAS DE GESTÃO (Carreira e Central do campeonato), no layout de ferramentas/decisivo-elenco-mercado.html.
 * Só monta HTML (estilos em css/gestao.css). Textos passados aqui já devem vir escapados, exceto `nome` e `titulo` em montarCasca().
 */
import { miniCamisa } from './camisa.js';

const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const svg = d => `<svg class="pf-ico" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
export const ICO_GESTAO = {
  campo: svg('<rect x="2" y="5" width="20" height="14"/><path d="M12 5v14M2 9h3v6H2M22 9h-3v6h3"/><circle cx="12" cy="12" r="2.5"/>'),
  mercado: svg('<path d="M6 4 2 6l1 4 2-1v9h8V9l2 1 1-4-4-2c-.7 1.4-5.3 1.4-6 0z"/><path d="M15.5 4.6 18 4l4 2-1 4-2-1v9h-4"/>'),
  bola: svg('<circle cx="12" cy="12" r="9.5"/><path d="m12 7.5 4 2.9-1.5 4.6h-5L8 10.4z"/><path d="M12 7.5V2.5M16 10.4l5-1.6M14.5 15l3 4M9.5 15l-3 4M8 10.4 3 8.8"/>'),
};

/** Quadro de número grande. tom: '' | 'gold' | 'em' | 'bad'. */
export const quadro = (rotulo, valor, tom = '', extra = '') => `<div class="pf-qstat${tom ? ' pf-qstat--' + tom : ''}"><small>${rotulo}</small><b>${valor}</b>${extra}</div>`;
/** Barra de 0 a 100. cor: '' (verde) | 'am' | 'rd' | 'gd'. */
export const barra = (pct, cor = '') => `<span class="pf-qbar"><i class="${cor}" style="width:${Math.max(0, Math.min(100, pct))}%"></i></span>`;
export const corEnergia = v => v >= 75 ? '' : v >= 50 ? 'am' : 'rd';
/** Cabeçalho de painel. cor: 'gold' | 'ice' | 'green' | 'ink'. */
export const cabeca = (cor, ico, titulo, etiqueta = '', id = '') => `<header class="pf-panel__head pf-panel__head--${cor}"><h2${id ? ` id="${id}"` : ''}>${ico}${titulo}</h2>${etiqueta ? `<span class="pf-panel__tag">${etiqueta}</span>` : ''}</header>`;
export const dpos = p => `<span class="pf-dpos" data-pos="${p}">${p}</span>`;
export const linhasKv = linhas => linhas.map(([r, v]) => `<div><span>${r}</span><b>${v}</b></div>`).join('');

/** Barra do topo: voltar, nome da tela e som. */
/** `guia` (só a carreira) acrescenta o botão "?". */
export const topo = (titulo, guia = false) => `<header class="pf-cr-top"><div class="pf-wrap"><button type="button" class="pf-ohb" data-a="menu" aria-label="Voltar à tela inicial">‹ Início</button><span class="t">${esc(titulo)}</span>${guia ? '<button type="button" class="pf-ohb pf-ohb--guia" data-a="guia" aria-label="Guia da carreira" title="Guia da carreira">?</button>' : ''}<button type="button" class="pf-ohb som-btn" aria-pressed="true">SOM: ON</button></div></header>`;
/** Cartão do clube. fundos: [[rótulo, valor, classe]] (o primeiro sai em ouro, o segundo em verde). */
export const cartaoClube = ({ visual, nome, linha, fundos }) => `<div class="pf-cr-club"><section class="pf-cc" aria-label="Seu clube"><span class="pf-cc__kit">${miniCamisa(visual)}</span>
  <div class="pf-cc__id"><h2>${esc(nome)}</h2><small>${linha}</small></div>
  <div class="pf-cc__fund">${fundos.map(([r, v, cls]) => `<div class="${cls || ''}"><span>${r}</span><b>${v}</b></div>`).join('')}</div></section></div>`;
/** Abas em controle segmentado. abas: [{ a, v, ico, rotulo, ativa, n }]. */
export const abasHtml = abas => `<nav class="pf-cr-tabs" aria-label="Seções"><div class="pf-wrap"><div class="pf-osg" role="group">${abas.map(t => `<button type="button" data-a="${t.a}" data-v="${t.v}" aria-pressed="${t.ativa}">${t.ico}${t.rotulo}${t.n ? ` <span class="nb">${t.n}</span>` : ''}</button>`).join('')}</div></div></nav>`;
/** Tela completa da carreira: topo, cartão do clube e abas fixos; só o corpo rola. */
export const montarCasca = ({ titulo, visual, nome, linha, fundos, abas, corpo, guia }) => `<main class="pf-cr">${topo(titulo, guia)}${cartaoClube({ visual, nome, linha, fundos })}
  ${abas ? abasHtml(abas) : ''}<div class="pf-cr-body"><div class="pf-wrap">${corpo}</div></div></main>`;
