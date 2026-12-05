/**
 * mercado.js — TRANSFERÊNCIAS, SALÁRIOS E ORÇAMENTOS DOS CLUBES (lógica pura, sem DOM).
 *
 * Trabalha sobre o MESMO "mundo" de virada.js ({ ano, clubes:[{nome, divisao, bot, elenco, base}], livres, usuario }).
 * Tudo em R$ milhões; salário e orçamento são ANUAIS. Não existe "receita" visível: cada clube tem só DOIS números, como no FIFA:
 *   orcSal : ORÇAMENTO SALARIAL do ano (soma dos salários do elenco não pode passar disso ao contratar/renovar)
 *   caixa  : ORÇAMENTO DE TRANSFERÊNCIA (dinheiro para comprar jogadores e pagar taxa de empréstimo; pode gastar tudo)
 * Campos novos (todos serializáveis):
 *   jogador : sal (salário anual), ctr (anos de contrato), janelaTroca/anoTroca, emp {dono, anos}, aVenda, aEmprestimo
 *   clube   : porte (1..10, TRADIÇÃO fixa), rep (reputação dinâmica ±2: sobe com bons resultados), desemp (resultado da última temporada, -1..1),
 *             orcSal, caixa, extraSal
 *   mundo   : mercado { contador, historico[] }, caixaEntrada[]
 *
 * DE ONDE VEM O DINHEIRO (no início de cada temporada, novoOrcamento)
 *   poder = tradição (porte) + reputação (rep, ver abaixo), de 1 a 10,5.
 *   alvo salarial   = BASE_SAL[divisão] × (1 + 15% por ponto de poder acima de 5) × (1 + 20% × resultado da última temporada) + extra de prêmio
 *   orçamento de transferência do ano = alvo salarial × 35%  (soma ao que sobrou, até 1,5× esse valor)
 *   O orçamento salarial caminha 60% da distância até o alvo a cada ano (suave: clube que sobe de divisão dá um salto, mas não de uma vez).
 *   Reputação: rep = 70% da anterior + 50% do resultado do ano. Quem faz boas temporadas vira "maior" (e o contrário).
 *   Resultado (-1..1): colocação na liga (campeão +0,8, lanterna -0,8) + copas + promoção (+0,3) ou rebaixamento (-0,3).
 *   Prêmios (premiarTemporada): 80% vai direto para o orçamento de transferência e 10% sobe o orçamento salarial do ano seguinte.
 *
 * COMO O CLUBE GRANDE NÃO COMPRA TODO MUNDO
 *   1. orçamento salarial e de transferência são finitos e só se renovam uma vez por ano;
 *   2. cada clube bot faz no máximo MAX_COMPRAS contratações por janela (1 delas pode ser "joia"), só contrata para MELHORAR o time
 *      (ganho mínimo sobre o pior titular da posição) e o elenco nunca passa de 33;
 *   3. vendedor cobra 35% a mais por titular, só vende se tiver substituto e vende no máximo 2 titulares por janela;
 *   4. bot nunca paga a um único jogador mais de 30% do orçamento salarial (o usuário pode, é escolha dele).
 *
 * COMO AS TRANSFERÊNCIAS FICAM REAIS (série C não leva titular da B, mesmo com dinheiro)
 *   - PRESTÍGIO do clube = nível do time + bônus da divisão + (poder − 5) × 0,5. O jogador decide por ele, não pelo dinheiro.
 *   - Titular de divisão superior NÃO desce de divisão (só veterano, 32+ anos). Dinheiro extra não vence essa regra.
 *   - Titular só aceita clube de prestígio parecido ou maior (tolerância pequena; salário maior e idade aumentam um pouco).
 *   - Titular só vai se tiver chance de jogar no clube novo. Reserva topa mais, mas não um clube MUITO inferior.
 *   - Jogador livre não vai para clube bem abaixo do nível dele.
 *
 * EMPRÉSTIMO (1 ou 2 temporadas): dono bot nunca empresta titular (reserva sim; jovem sem espaço e clube de prestígio menor ajudam, o 1º reserva
 *   atrapalha); jogador só aceita 2 temporadas se for jovem (≤ 27, quanto mais velho menos chance) e 34+ não sai emprestado. O tomador paga o
 *   salário inteiro + taxa (6% do valor por temporada). A resposta é sorteada UMA vez por janela e pagar taxa maior sobe a chance.
 * VENDA DO USUÁRIO: bots nunca tiram jogador do usuário sozinhos. Chegam OFERTAS na caixa de entrada (gerarOfertasUsuario): sem listar, só por
 *   quem melhoraria muito (até 3 compras e 2 empréstimos por janela); listado "à venda" o preço cai 20% e chegam propostas de mais clubes.
 */
import { idadeDe, potencialDe, rng, semente, normal, sortearPotencial } from './potencial.js';
import { V, nivel, definirTitulares } from './virada.js';
import { montarJogador } from './base.js';

/* ----------------------------- Constantes ajustáveis ----------------------------- */
export const M = {
  // valor de mercado e salário (curvas exponenciais no overall)
  V_BASE: 0.7, V_REF: 60, V_K: 0.197, V_MIN: 0.05,          // overall 60 ≈ R$ 0,7 mi; 70 ≈ 5 mi; 80 ≈ 36 mi; 84 ≈ 80 mi (antes de idade/posição)
  W_BASE: 0.4, W_K: 0.14, W_MIN: 0.06,                       // overall 60 ≈ R$ 0,4 mi/ano; 70 ≈ 1,6 mi; 80 ≈ 6,6 mi
  // orçamentos (R$ mi por ano) — o mesmo "motor" para todo clube; muda só por divisão, poder do clube e resultados
  BASE_SAL: { A: 46, B: 30, C: 16 },                          // orçamento salarial de um clube de poder 5 e resultado neutro, por divisão
  TRANSF_RAZAO: 0.35, CAIXA_MAX: 1.5, REPASSE_VENDA: 0.9,     // verba de transferência anual = 35% do alvo salarial; acumula até 1,5×; vendedor recebe 90%
  F_PODER: 0.15, F_RES: 0.20,                                 // +15% por ponto de poder acima de 5; ±20% pelo resultado da última temporada
  CONVERGE: 0.6,                                              // o orçamento salarial anda 60% do caminho até o alvo a cada ano
  REP_INERCIA: 0.7, REP_PESO: 0.5, REP_MAX: 2, REP_FORCA: 0.30, // reputação: 70% da anterior + 50% do resultado; na largada, +0,3 por ponto de nível acima da média da divisão
  FOLGA_INICIAL: 1.04,                                        // ninguém começa estourado: orçamento inicial ≥ folha × 1,04
  SAL_MAX_BOT: 0.30, TOLERANCIA_FOLHA: 1.08,                  // bot não paga a 1 jogador mais de 30% do orçamento; só enxuga a folha se passar de 108%
  PREMIO_TRANSF: 0.8, PREMIO_SAL: 0.1,                        // prêmio: 80% vai ao orçamento de transferência; 10% sobe o salarial do ano seguinte
  RESCISAO: 0.5,                                              // dispensa custa 50% de um ano de salário
  // regras de realismo
  PREST_DIV: { A: 4, B: 2, C: 0 },                            // bônus de prestígio por divisão (D e demais = 0)
  ASK_TITULAR: 1.35, ASK_CONTRATO_FIM: 0.6,                   // titular custa 35% mais; contrato no fim custa 40% menos
  TOL_TIT: 1.5, TOL_VET: 4, TOL_SAL: 10, TOL_SAL_MAX: 4,      // tolerância de prestígio do titular (base, veterano, por salário extra)
  TOL_RES: 12, VET_IDADE: 32, SAL_EXTRA_MAX: 0.4,             // reserva tolera 12 pontos; veterano (32+) aceita descer; salário extra até +40%
  LIVRE_ACIMA: 7,                                             // livre só aceita clube com nível ≥ (overall − 7) (veterano: −12)
  // mercado dos bots
  MAX_COMPRAS: 3, MAX_JOIAS: 1, MAX_VENDAS_TIT: 2, RODADAS: 3, // limites por clube e janela
  GANHO_MIN: 2, GANHO_MIN_LIVRE: 1,                           // quanto o reforço precisa superar o pior titular da posição
  LIVRES_MAX: 250,
  // empréstimo e ofertas ao usuário
  TAXA_EMP: 0.06,                                             // taxa de empréstimo = 6% do valor do jogador por temporada (paga na hora ao dono)
  EMP_TOL_PREST: 12,                                          // reserva não vai emprestado para clube com prestígio 12+ pontos abaixo do dono
  MAX_EMP_ENTRADA: 1,                                         // empréstimos que um bot pega por janela
  DESCONTO_VENDA: 0.8,                                        // jogador À VENDA (do usuário) custa 20% menos: sai mais fácil e para mais clubes
  P_EMP_BOT: 0.5,                                             // chance de um bot procurar empréstimo numa janela
  GANHO_ORGANICO: 4, OFERTAS_ORGANICAS: 3, OFERTAS_LISTADO: 6, // sem estar à venda só chega oferta por quem melhoraria MUITO o time (ganho ≥ 4), no máx. 3 por janela
  HISTORICO_MAX: 600,
};

/** Prêmios (R$ mi) por colocação (índice 0 = campeão) em cada divisão. */
export const PREMIO_LIGA = {
  A: [25, 18, 15, 12, 9, 9, 5, 5, 5, 5, 3, 3, 3, 3, 3, 3, 1.5, 1.5, 1.5, 1.5],
  B: [6, 5, 4.2, 3.6, 2, 2, 2, 2, 1.2, 1.2, 1.2, 1.2, 1.2, 1.2, 1.2, 1.2, .7, .7, .7, .7],
  C: [2.4, 2, 1.7, 1.5, .8, .8, .8, .8, .45, .45, .45, .45, .45, .45, .45, .45, .25, .25, .25, .25],
};
/** Prêmios (R$ mi) por fase alcançada nas copas. */
export const PREMIO_COPA = {
  copaDoBrasil: { campeao: 12, vice: 8, semi: 5, quartas: 3, oitavas: 1.8, '16avos': 1, fase3: .6, fase1: .3 },
  libertadores: { campeao: 30, vice: 20, semi: 12, quartas: 8, oitavas: 5, grupos: 3, preliminar: 1 },
  sulamericana: { campeao: 12, vice: 8, semi: 5, quartas: 3, oitavas: 2, grupos: 1.2, preliminar: .5 },
};

/** Porte (1..10) dos clubes conhecidos: torcida, tradição, patrocínio. Quem não está na lista usa o padrão da divisão. */
export const PORTE = {
  'Flamengo': 10, 'Palmeiras': 9.5, 'Corinthians': 8.5, 'São Paulo': 8.5, 'Atlético Mineiro': 8, 'Grêmio': 7.5, 'Internacional': 7.5, 'Cruzeiro': 7.5,
  'Botafogo': 7.5, 'Fluminense': 7, 'Vasco': 7, 'Santos': 7, 'Bahia': 6.5, 'Athletico Paranaense': 6.5, 'Red Bull Bragantino': 6, 'Fortaleza': 6,
  'Vitória': 5.5, 'Sport Recife': 5.5, 'Coritiba': 5, 'Ceará': 5, 'Goiás': 4.5, 'Remo': 4.5, 'Cuiabá': 4, 'Mirassol': 4, 'América Mineiro': 4,
  'Chapecoense': 3.5, 'Atlético GO': 3.5, 'Juventude': 3.5, 'CRB': 3.5, 'Criciúma': 3.5, 'Avaí': 3.5, 'Náutico': 3.5, 'Ponte Preta': 3.5,
  'Paysandu': 3.5, 'Santa Cruz': 3.5, 'Vila Nova': 3, 'Operário PR': 3, 'Botafogo SP': 3, 'Novorizontino': 3, 'Figueirense': 3, 'Guarani': 3,
  'Londrina': 2.5, 'Athletic Club': 2.5, 'São Bernardo': 2.5, 'Ferroviária': 2.5, 'Botafogo PB': 2.5,
  'Ituano': 2, 'Brusque': 2, 'Volta Redonda': 2, 'Caxias': 2, 'Confiança': 2, 'Amazonas': 2,
};
const PORTE_PADRAO = { A: 4, B: 3, C: 2 };

const GRUPO = { GOL: 'GOL', ZAG: 'DEF', LD: 'DEF', LE: 'DEF', MEI: 'MEI', ATA: 'ATA' };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const r2 = x => Math.round(x * 100) / 100;
const media = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0;

/* ----------------------------- Valor e salário ----------------------------- */
const F_IDADE_V = { 28: .92, 29: .82, 30: .68, 31: .52, 32: .38, 33: .27, 34: .18, 35: .12 };
const F_POS_V = { GOL: .75, ZAG: .95, LD: .85, LE: .85, MEI: 1, ATA: 1.15 };
const F_POS_S = { GOL: .85, ZAG: .95, LD: .9, LE: .9, MEI: 1, ATA: 1.1 };

/** Overall "de negociação": o jovem vale pelo que PODE ser (metade da folga para o potencial, mais forte quanto mais novo). */
export function ovrEfetivo(p, ano) {
  const idade = idadeDe(p, ano), w = idade <= 19 ? 0.6 : idade <= 21 ? 0.5 : idade <= 23 ? 0.3 : idade <= 25 ? 0.12 : 0;
  return p.ovr + Math.max(0, potencialDe(p, ano) - p.ovr) * w;
}
/** Valor de mercado (R$ mi): exponencial no overall efetivo, cai com a idade, goleiro/lateral valem menos e atacante mais. */
export function valorMercado(p, ano) {
  const idade = idadeDe(p, ano), fi = idade <= 17 ? .9 : idade >= 36 ? .06 : (F_IDADE_V[idade] || 1);
  return r2(Math.max(M.V_MIN, M.V_BASE * Math.exp(M.V_K * (ovrEfetivo(p, ano) - M.V_REF)) * fi * (F_POS_V[p.posicaoDetalhada] || 1)));
}
/** Salário de mercado (R$ mi por ano): depende do overall ATUAL (não do potencial); jovem e veterano ganham um pouco menos. */
export function salarioMercado(p, ano) {
  const idade = idadeDe(p, ano), fi = idade <= 19 ? .75 : idade <= 21 ? .9 : idade >= 34 ? .8 : idade >= 31 ? .9 : 1;
  return r2(Math.max(M.W_MIN, M.W_BASE * Math.exp(M.W_K * (p.ovr - M.V_REF)) * fi * (F_POS_S[p.posicaoDetalhada] || 1)));
}

/* ----------------------------- Informações do clube (com cache) ----------------------------- */
const CACHE = new WeakMap();
const sujo = c => { if (c) CACHE.delete(c); };
const folhaDe = c => c.elenco.reduce((s, p) => s + (p.sal || 0), 0);
/** Poder do clube (1..10,5): tradição fixa + reputação dinâmica. */
export const poder = c => clamp((c.porte || 5) + (c.rep || 0), 1, 10.5);
/** Resumo calculado (e guardado) do clube: nível, prestígio, folha, contagem por posição e pior titular de cada posição. */
export function info(mundo, c) {
  const k = CACHE.get(c); if (k && k.ano === mundo.ano) return k;
  const piorDet = {}, cont = {};
  for (const p of c.elenco) { cont[p.posicaoDetalhada] = (cont[p.posicaoDetalhada] || 0) + 1; if (p.titular) piorDet[p.posicaoDetalhada] = Math.min(piorDet[p.posicaoDetalhada] ?? 99, p.ovr); }
  const niv = nivel(c), folha = folhaDe(c), teto = c.orcSal;
  const v = { ano: mundo.ano, niv, prest: niv + (M.PREST_DIV[c.divisao] || 0) + (poder(c) - 5) * 0.5, folha, teto, tetoInd: c.bot ? teto * M.SAL_MAX_BOT : Infinity, folga: teto - folha, n: c.elenco.length, cont, piorDet };
  CACHE.set(c, v); return v;
}
/** Resumo financeiro para a tela do manager: só os dois orçamentos (e a folha atual). */
export function resumoFinanceiro(mundo, c) {
  const i = info(mundo, c);
  return { orcSalario: r2(i.teto), folha: r2(i.folha), folgaSalarial: r2(i.folga), orcTransferencia: r2(c.caixa), poder: r2(poder(c)), porte: c.porte, reputacao: r2(c.rep || 0) };
}

/* ----------------------------- Início e virada financeira ----------------------------- */
/** Dá salário/contrato a quem ainda não tem (idempotente: pode ser chamada de novo depois da virada de temporada). */
export function completarContratos(mundo) {
  const ano = mundo.ano, todos = [...mundo.livres];
  for (const c of mundo.clubes) todos.push(...c.elenco);
  for (const p of todos) {
    if (p.sal == null) { const h = rng(semente('sal|' + p.nome + '|' + p.ovr))(); p.sal = r2(salarioMercado(p, ano) * (0.9 + 0.2 * h)); }
    if (p.ctr == null) { const idade = idadeDe(p, ano), h = rng(semente('ctr|' + p.nome))(); p.ctr = idade >= 33 ? 1 : 1 + Math.floor(h * (idade <= 24 ? 4 : 3)); }
  }
  for (const c of mundo.clubes) sujo(c);
}
/** Alvo do orçamento salarial do ano para o clube (divisão + poder + resultado da última temporada + extra de prêmio). */
export function alvoSalarial(c, desemp = c.desemp || 0) {
  return (M.BASE_SAL[c.divisao] ?? M.BASE_SAL.C) * (1 + M.F_PODER * (poder(c) - 5)) * (1 + M.F_RES * desemp) + (c.extraSal || 0);
}
/** Cria as finanças de cada clube: tradição (tabela), reputação inicial (força do elenco na divisão) e os dois orçamentos do 1º ano. */
export function iniciarFinancas(mundo) {
  mundo.mercado = mundo.mercado || { contador: 0, historico: [] };
  completarContratos(mundo);
  const nd = {}; for (const d of new Set(mundo.clubes.map(c => c.divisao))) nd[d] = media(mundo.clubes.filter(c => c.divisao === d).map(nivel));
  for (const c of mundo.clubes) {
    if (c.orcSal != null) continue;
    c.porte = PORTE[c.nome] ?? PORTE_PADRAO[c.divisao] ?? 2;
    c.rep = r2(clamp((nivel(c) - nd[c.divisao]) * M.REP_FORCA, -1.5, 1.5)); c.desemp = 0; c.extraSal = 0;
    const alvo = alvoSalarial(c);
    c.orcSal = r2(Math.max(alvo, folhaDe(c) * M.FOLGA_INICIAL)); c.caixa = r2(alvo * M.TRANSF_RAZAO);
  }
  return mundo;
}
/**
 * Início de uma nova temporada: atualiza a reputação com o resultado do ano que passou, calcula o novo orçamento salarial (anda 60% até o
 * alvo) e soma a verba de transferência do ano à sobra (até 1,5× a verba do ano). Chamar depois de premiarTemporada e mudarDivisao.
 */
export function novoOrcamento(mundo) {
  for (const c of mundo.clubes) {
    c.rep = r2(clamp(M.REP_INERCIA * (c.rep || 0) + M.REP_PESO * (c.desemp || 0), -M.REP_MAX, M.REP_MAX));
    const alvo = alvoSalarial(c);
    c.orcSal = r2(c.orcSal + M.CONVERGE * (alvo - c.orcSal));
    const cota = alvo * M.TRANSF_RAZAO; c.caixa = r2(Math.min(c.caixa + cota, cota * M.CAIXA_MAX));
    c.desemp = 0; c.extraSal = 0; sujo(c);
  }
}
export const novaTemporadaFinanceira = novoOrcamento;
/** Promoção/rebaixamento: o orçamento passa a seguir a base da nova divisão e o resultado ganha ±0,3. */
export function mudarDivisao(mundo, c, nova) {
  if (c.divisao === nova) return;
  c.desemp = clamp((c.desemp || 0) + (nova < c.divisao ? 0.3 : -0.3), -1, 1); c.divisao = nova; sujo(c);
}
/**
 * Paga a premiação da temporada. `res` = {
 *   classificacao: { A: [nomes em ordem de colocação], B: [...], C: [...] },
 *   copas: { copaDoBrasil: { 'Clube': 'campeao'|'vice'|'semi'|'quartas'|'oitavas'|... }, libertadores: {...}, sulamericana: {...} } }
 * Devolve { pagos: { clube: { liga, copas, total } }, total }. Chamar ANTES de mudarDivisao (o prêmio é da divisão em que o clube jogou).
 */
export function premiarTemporada(mundo, res = {}) {
  const por = {}, soma = (nome, chave, v) => { const o = por[nome] || (por[nome] = { liga: 0, copas: 0, total: 0 }); o[chave] += v; o.total += v; };
  const resultado = {};                                                               // índice de desempenho (-1..1) para a reputação e o orçamento
  const FASE_DES = { campeao: .5, vice: .3, semi: .2, quartas: .1, oitavas: .05 };
  for (const [div, lista] of Object.entries(res.classificacao || {})) lista.forEach((nome, i) => {
    const t = PREMIO_LIGA[div]; if (t) soma(nome, 'liga', t[Math.min(i, t.length - 1)]);
    resultado[nome] = lista.length > 1 ? 0.8 * (lista.length - 1 - 2 * i) / (lista.length - 1) : 0;   // campeão +0,8 ... lanterna -0,8
  });
  for (const [copa, fases] of Object.entries(res.copas || {})) for (const [nome, fase] of Object.entries(fases)) {
    const v = (PREMIO_COPA[copa] || {})[fase]; if (v) soma(nome, 'copas', v);
    resultado[nome] = (resultado[nome] || 0) + (FASE_DES[fase] || 0);
  }
  for (const c of mundo.clubes) if (resultado[c.nome] != null) c.desemp = r2(clamp(resultado[c.nome], -1, 1));
  let total = 0;
  for (const [nome, o] of Object.entries(por)) {
    const c = mundo.clubes.find(x => x.nome === nome); if (!c) continue;
    c.caixa = r2(c.caixa + o.total * M.PREMIO_TRANSF); c.extraSal = r2((c.extraSal || 0) + o.total * M.PREMIO_SAL); total += o.total; sujo(c);
  }
  return { pagos: por, total: r2(total) };
}

/* ----------------------------- Contratos ----------------------------- */
/**
 * Fim de temporada nos contratos: todo mundo perde 1 ano. Quem zera: o bot renova (titular 80%, reserva 50%, 34+ anos 20%) com o salário
 * de mercado se couber na folha; senão vai para o mercado de livres. No clube do usuário só renova quem estiver em `renovar` (Set de nomes);
 * o resto vai para os livres. Devolve { renovados, liberados: [{clube, nome}] }.
 */
export function virarContratos(mundo, renovar = new Set()) {
  const ano = mundo.ano, rel = { renovados: 0, liberados: [] }, r = rng(semente('ctr|' + ano));
  for (const c of mundo.clubes) {
    for (const p of [...c.elenco]) {
      p.ctr = (p.ctr ?? 1) - 1; if (p.ctr > 0) continue;
      const idade = idadeDe(p, ano), sal = salarioMercado(p, ano);
      let fica;
      if (!c.bot) fica = renovar.has(p.nome);
      else { const pr = idade >= 34 ? .2 : p.titular ? .8 : .5; fica = r() < pr && folhaDe(c) - p.sal + sal <= c.orcSal; }
      if (fica) { p.sal = sal; p.ctr = idade <= 24 ? 4 : idade <= 29 ? 3 : 2; rel.renovados++; }
      else { c.elenco.splice(c.elenco.indexOf(p), 1); p.titular = false; p.intransferivel = false; p.sal = null; p.ctr = null; mundo.livres.push(p); rel.liberados.push({ clube: c.nome, nome: p.nome }); }
    }
    sujo(c);
  }
  return rel;
}

/* ----------------------------- Regras de uma transferência ----------------------------- */
/** Salário extra (fração) que o titular exige para aceitar um clube de prestígio menor; Infinity = impossível só com dinheiro. */
function exigenciaSalarial(p, vend, comp, mundo) {
  if (!vend || !p.titular) return 0;
  const d = info(mundo, comp).prest - info(mundo, vend).prest, falta = -d - (M.TOL_TIT + (idadeDe(p, mundo.ano) >= 31 ? M.TOL_VET : 0));
  if (falta <= 0) return 0;
  const f = falta / M.TOL_SAL; return f * M.TOL_SAL > M.TOL_SAL_MAX ? Infinity : f;     // cada ponto de prestígio a menos custa 10% de salário
}
/** O jogador aceita ir? Devolve null (aceita) ou o motivo da recusa. NÃO depende de dinheiro (só do salário extra dentro do limite). */
function recusaDoJogador(mundo, p, vend, comp, sal, salM) {
  const idade = idadeDe(p, mundo.ano), ic = info(mundo, comp);
  if (!vend) return p.ovr <= ic.niv + M.LIVRE_ACIMA + (idade >= 32 ? 5 : 0) ? null : `${p.nome} quer um clube mais forte que o ${comp.nome}`;
  const iv = info(mundo, vend), d = ic.prest - iv.prest, desce = comp.divisao > vend.divisao;     // 'B' > 'A': divisão inferior
  if (p.titular) {
    if (desce && idade < M.VET_IDADE) return `${p.nome} é titular na Série ${vend.divisao} e não aceita descer para a Série ${comp.divisao}`;
    const tol = M.TOL_TIT + (idade >= 31 ? M.TOL_VET : 0) + Math.min(M.TOL_SAL_MAX, Math.max(0, sal / salM - 1) * M.TOL_SAL);
    if (d < -tol) return `${p.nome} é titular no ${vend.nome} e o ${comp.nome} é um projeto menos atraente`;
    if (p.ovr < (ic.piorDet[p.posicaoDetalhada] ?? ic.niv - 8) - 2) return `${p.nome} não teria espaço no time titular do ${comp.nome}`;
  } else if (d < -M.TOL_RES) return `${p.nome} não aceita um clube tão inferior ao ${vend.nome}`;
  return null;
}
/**
 * Avalia a compra de `p` (do clube `vend`, ou null se for jogador livre) pelo clube `comp`.
 * `oferta`/`salOfer` null = aceitar o pedido. Devolve { ok, motivo, pedido, salPedido, valor, contra? }.
 * `contra` aparece quando a única barreira é preço/salário: é a contraproposta (preço e salário pedidos).
 */
/** Quanto o clube `vend` pede pelo jogador (livre = 0): titular custa mais; contrato no fim e "à venda" dão desconto. */
export function pedidoDe(p, vend, ano, valor = valorMercado(p, ano)) {
  return !vend ? 0 : r2(valor * (p.titular ? M.ASK_TITULAR : 1) * (p.ctr != null && p.ctr <= 1 ? M.ASK_CONTRATO_FIM : 1) * (p.aVenda ? M.DESCONTO_VENDA : 1));
}
export function avaliarCompra(mundo, comp, p, vend, oferta = null, salOfer = null) {
  const ano = mundo.ano, valor = valorMercado(p, ano), salM = salarioMercado(p, ano), ic = info(mundo, comp);
  const extra = exigenciaSalarial(p, vend, comp, mundo), salPedido = r2(salM * (1 + (Number.isFinite(extra) ? extra : 0)));
  const pedido = pedidoDe(p, vend, ano, valor);
  const preco = oferta ?? pedido, sal = salOfer ?? salPedido, base = { pedido, salPedido, valor };
  const no = motivo => ({ ok: false, motivo, ...base });
  if (vend === comp) return no('o jogador já é do clube');
  if (p.emp) return no(`${p.nome} está emprestado (o dono é ${p.emp.dono}): só o dono pode vendê-lo`);
  if (comp.elenco.some(q => q.nome === p.nome)) return no('o clube já tem um jogador com esse nome');
  if (p.janelaTroca != null && p.janelaTroca === mundo.mercado.contador) return no('jogador acabou de ser transferido nesta janela');
  if (vend && vend.bot && p.anoTroca === ano) return no('jogador já mudou de clube nesta temporada: o clube não o negocia de novo');
  if (vend) {                                                       // clube de bot repõe o elenco sozinho depois da venda; o do usuário precisa continuar válido
    const iv = info(mundo, vend);
    if (!vend.bot && iv.n - 1 < V.TAM_MIN) return no(`${vend.nome} ficaria com elenco abaixo de ${V.TAM_MIN} jogadores`);
    if (!vend.bot && (iv.cont[p.posicaoDetalhada] || 0) - 1 < V.ELENCO_MINIMO[p.posicaoDetalhada]) return no(`${vend.nome} ficaria sem jogadores de ${p.posicaoDetalhada} suficientes`);
    if (vend.bot && p.titular && !vend.elenco.some(q => q !== p && !q.titular && GRUPO[q.posicaoDetalhada] === GRUPO[p.posicaoDetalhada] && q.ovr >= p.ovr - 8)) return no(`${vend.nome} não tem substituto à altura para ${p.nome}`);
  }
  const rec = recusaDoJogador(mundo, p, vend, comp, sal, salM); if (rec) return no(rec);
  if (extra === Infinity) return no(`${p.nome} não troca o ${vend.nome} pelo ${comp.nome} nem com salário maior`);
  if (salPedido > ic.tetoInd) return no(`o salário que ${p.nome} pede (R$ ${salPedido} mi/ano) é alto demais para o ${comp.nome} (limite de ${Math.round(M.SAL_MAX_BOT * 100)}% do orçamento salarial)`);
  if (ic.folha + salPedido > ic.teto) return no(`sem orçamento salarial no ${comp.nome} (sobram R$ ${r2(Math.max(0, ic.folga))} mi/ano, ele pede R$ ${salPedido} mi)`);
  if (ic.n >= V.TAM_MAX) return no(`elenco cheio (${V.TAM_MAX}): dispense alguém antes`);
  if (pedido > comp.caixa + 1e-9) return no(`caixa insuficiente: R$ ${r2(comp.caixa)} mi para um pedido de R$ ${pedido} mi`);
  if (preco < pedido - 1e-9 || sal < salPedido - 1e-9) return { ok: false, motivo: preco < pedido - 1e-9 ? `${vend.nome} pede R$ ${pedido} mi` : `${p.nome} pede salário de R$ ${salPedido} mi/ano`, contra: { preco: pedido, sal: salPedido }, ...base };
  if (preco > comp.caixa + 1e-9) return no('caixa insuficiente para essa oferta');
  if (ic.folha + sal > ic.teto || sal > ic.tetoInd) return no('salário acima do orçamento salarial do clube');
  return { ok: true, motivo: '', preco: r2(preco), sal: r2(sal), ...base };
}
const contratoPara = (p, ano) => { const i = idadeDe(p, ano); return i <= 24 ? 4 : i <= 29 ? 3 : 2; };
/** Número sequencial das movimentações (ordena o extrato da tela de Finanças). */
const proxSeq = mundo => (mundo.mercado.seq = (mundo.mercado.seq || 0) + 1);
/** Registra uma transferência já aprovada (dinheiro, elenco, contrato e histórico). Não revalida: use avaliarCompra antes. */
export function executarTransferencia(mundo, comp, p, vend, preco, sal, janela = '') {
  const eraTit = !!p.titular;
  if (vend) vend.elenco.splice(vend.elenco.indexOf(p), 1); else mundo.livres.splice(mundo.livres.indexOf(p), 1);
  p.titular = false; p.aVenda = false; p.aEmprestimo = false; p.intransferivel = false; p.sal = r2(sal); p.ctr = contratoPara(p, mundo.ano); p.janelaTroca = mundo.mercado.contador; p.anoTroca = mundo.ano;
  comp.elenco.push(p); comp.caixa = r2(comp.caixa - preco); if (vend) vend.caixa = r2(vend.caixa + preco * M.REPASSE_VENDA);
  if (vend && vend.bot) reporClube(mundo, vend);                      // o bot que vendeu contrata livre/jovem para manter o elenco válido
  if (vend && !vend.bot && eraTit) trocarTitularUsuario(vend, p);     // clube do usuário: só cobre o buraco, sem mexer na escalação dele
  for (const c of [comp, vend]) if (c) { sujo(c); if (c.bot) definirTitulares(c); sujo(c); }
  const h = mundo.mercado.historico; h.push({ seq: proxSeq(mundo), ano: mundo.ano, janela, jogador: p.nome, ovr: p.ovr, idade: idadeDe(p, mundo.ano), tit: eraTit, divDe: vend ? vend.divisao : null, divPara: comp.divisao, de: vend ? vend.nome : 'livre', para: comp.nome, preco: r2(preco), sal: r2(sal) });
  if (h.length > M.HISTORICO_MAX) h.splice(0, h.length - M.HISTORICO_MAX);
}
/** Dispensa (rescisão): custa 50% de um ano de salário, sai do caixa (no máximo o que tem) e o jogador vai para os livres. */
export function dispensar(mundo, c, p) {
  if (p.emp) return { ok: false, motivo: 'jogador emprestado não pode ser dispensado' };
  const det = p.posicaoDetalhada;
  if (!c.bot) {                                                      // o usuário não pode deixar o elenco inválido; bot repõe sozinho
    if (c.elenco.length <= V.TAM_MIN) return { ok: false, motivo: `elenco mínimo de ${V.TAM_MIN} jogadores` };
    const n = c.elenco.filter(q => q.posicaoDetalhada === det).length;
    if (n - 1 < V.ELENCO_MINIMO[det]) return { ok: false, motivo: `o clube precisa de ${V.ELENCO_MINIMO[det]} jogadores de ${det}` };
  }
  const custo = r2((p.sal || 0) * M.RESCISAO); c.caixa = r2(Math.max(0, c.caixa - custo));
  c.elenco.splice(c.elenco.indexOf(p), 1); p.titular = false; p.intransferivel = false; p.sal = null; p.ctr = null; mundo.livres.push(p);
  if (!c.bot) { const r = mundo.mercado.rescisoes || (mundo.mercado.rescisoes = []); r.push({ seq: proxSeq(mundo), ano: mundo.ano, jogador: p.nome, custo }); if (r.length > 60) r.shift(); }
  if (c.bot) reporClube(mundo, c);
  sujo(c); if (c.bot) definirTitulares(c);
  return { ok: true, custo };
}

/** Se o titular vendido era da escolha do usuário, o melhor reserva da mesma posição assume a vaga (o resto da escalação fica como está). */
function trocarTitularUsuario(c, saiu) {
  const q = c.elenco.filter(x => !x.titular && x.posicaoDetalhada === saiu.posicaoDetalhada).sort((a, b) => b.ovr - a.ovr)[0]
    || c.elenco.filter(x => !x.titular && x.posicao === saiu.posicao).sort((a, b) => b.ovr - a.ovr)[0] || c.elenco.filter(x => !x.titular).sort((a, b) => b.ovr - a.ovr)[0];
  if (q) q.titular = true;
}
/**
 * Reposição do clube de bot depois de uma venda/dispensa: completa o mínimo por posição e o tamanho do elenco com o melhor livre que
 * caiba (overall ≤ alvo + 4, como na virada) ou, se não houver, com um jogador fictício de 19 a 26 anos perto do nível do clube.
 */
function reporClube(mundo, c) {
  const ano = mundo.ano, r = rng(semente(`repm|${ano}|${c.nome}|${mundo.mercado.contador}|${c.elenco.length}|${mundo.seqId || 0}`));   // seqId no sorteio: dois fictícios do mesmo clube nunca saem idênticos
  const cont = det => c.elenco.filter(p => p.posicaoDetalhada === det).length;
  const preencher = det => {
    const g = GRUPO[det], top = c.elenco.filter(p => p.posicao === g).map(p => p.ovr).sort((a, b) => b - a).slice(0, 3);
    const i = info(mundo, c), aperto = i.folha > i.teto * 0.92;                                   // folha apertada: reposição mais barata (8 pontos abaixo)
    const alvo = clamp(Math.round((top.length ? media(top) : nivel(c)) - V.FOLGA_NIVEL - (aperto ? 8 : 0)), 35, 90);
    let livre = null; for (const p of mundo.livres) if (p.posicaoDetalhada === det && p.ovr <= alvo + 4 && (!livre || p.ovr > livre.ovr) && !c.elenco.some(q => q.nome === p.nome)) livre = p;
    let novo = livre;
    if (livre) mundo.livres.splice(mundo.livres.indexOf(livre), 1);
    else {
      const idade = 19 + Math.floor(r() * 8), ovr = clamp(Math.round(alvo + normal(r) * 3), 30, 92);
      novo = montarJogador(r, new Set(c.elenco.map(p => p.nome)), det, idade, ovr, sortearPotencial(ovr, idade, r), `m${ano}-${c.nome}-${det}-${Math.floor(r() * 1e6)}`);
      novo.nascimento = `${ano - idade}-01-01`; novo.ficticio = true; delete novo.idade; delete novo.anos; delete novo.uid;
      novo.id = `m${ano}-${mundo.seqId = (mundo.seqId || 0) + 1}`;                  // id único do jogo inteiro (contador do mundo, nunca reutilizado)
    }
    novo.titular = false; novo.sal = r2(salarioMercado(novo, ano) * 0.95); novo.ctr = contratoPara(novo, ano); c.elenco.push(novo); sujo(c);   // (sujo: a próxima reposição enxerga a folha nova)
  };
  for (const det of Object.keys(V.ELENCO_MINIMO)) while (cont(det) < V.ELENCO_MINIMO[det]) preencher(det);
  for (let k = 0; c.elenco.length < V.TAM_MIN; k++) preencher(V.CICLO_EXTRA[k % V.CICLO_EXTRA.length]);
  sujo(c);
}

/* ----------------------------- Mercado dos bots ----------------------------- */
/** Dispensável mais barato do clube (não titular, sem quebrar o mínimo por posição). */
function dispensavel(mundo, c) {
  const cont = info(mundo, c).cont;
  return c.elenco.filter(p => !p.emp && !p.titular && cont[p.posicaoDetalhada] > V.ELENCO_MINIMO[p.posicaoDetalhada] && p.janelaTroca !== mundo.mercado.contador)
    .sort((a, b) => valorMercado(a, mundo.ano) - valorMercado(b, mundo.ano))[0];
}
/** Tenta vender `p` (por força, preço pedido) ao bot que pagar mais. Devolve true se vendeu. */
function venderForcado(mundo, c, p, rel) {
  let melhor = null;
  for (const b of mundo.clubes) {
    if (b === c || !b.bot || rel.porClube[b.nome].compras >= M.MAX_COMPRAS) continue;
    const ib = info(mundo, b); if (p.ovr < (ib.piorDet[p.posicaoDetalhada] ?? ib.niv - 8)) continue;       // o comprador precisa ter utilidade para ele
    const av = avaliarCompra(mundo, b, p, c); if (av.ok && (!melhor || av.preco > melhor.av.preco)) melhor = { b, av };
  }
  if (!melhor) return false;
  executarTransferencia(mundo, melhor.b, p, c, melhor.av.preco, melhor.av.sal, 'ajuste de folha'); rel.vendasForcadas++;
  const pc = rel.porClube[melhor.b.nome]; pc.compras++; pc.gasto = r2(pc.gasto + melhor.av.preco); rel.compras++; rel.gasto = r2(rel.gasto + melhor.av.preco);
  return true;
}
/**
 * Enxuga a folha dos bots que passaram de 108% do orçamento salarial (clube rebaixado, salários que subiram): vende ou dispensa os mais caros,
 * reservas primeiro, até voltar ao orçamento. Titular só sai se a folha estiver mais de 20% acima (clube em crise). A reposição vem de livres/jovens baratos.
 */
function ajustarFolha(mundo, c, rel) {
  const i0 = info(mundo, c); if (i0.folha <= i0.teto * M.TOLERANCIA_FOLHA) return;       // folha até 8% acima do orçamento não força venda (só impede novas contratações)
  for (let k = 0; k < 10; k++) {
    const i = info(mundo, c); if (i.folha <= i.teto) break;
    const cand = c.elenco.filter(q => !q.emp && (!q.titular || i.folha > i.teto * 1.2) && q.janelaTroca !== mundo.mercado.contador).sort((a, b) => (i.folha > i.teto * 1.2 ? 0 : a.titular - b.titular) || b.sal - a.sal);   // clube em crise: o mais caro primeiro, mesmo titular
    if (!cand.length) break;
    if (cand.slice(0, 3).some(p => venderForcado(mundo, c, p, rel))) continue;
    const r = dispensar(mundo, c, cand[0]); if (!r.ok) break; rel.dispensados++;
  }
}
/** Melhor alvo de compra do clube bot: reforço que melhora o time (ou joia barata), que passe em TODAS as regras. */
function melhorAlvo(mundo, c, rel) {
  const ano = mundo.ano, ic = info(mundo, c), cheio = ic.n >= V.TAM_MAX;
  if (cheio && !dispensavel(mundo, c)) return null;
  let melhor = null;
  const considerar = (p, vend) => {
    if (p.emp) return;
    const ganho = p.ovr - (ic.piorDet[p.posicaoDetalhada] ?? ic.niv - 8);
    const idade = idadeDe(p, ano), joia = idade <= 21 && potencialDe(p, ano) >= ic.niv + 8 && p.ovr >= ic.niv - 14 && rel.joias[c.nome] < M.MAX_JOIAS;
    if (ganho < (vend ? M.GANHO_MIN : M.GANHO_MIN_LIVRE) && !joia) return;
    // 1) compra (ou contratação de livre)
    const longe = !joia && vend && valorMercado(p, ano) > c.caixa * 1.5, tetoTit = vend && p.titular && (rel.vendasTit[vend.nome] || 0) >= M.MAX_VENDAS_TIT;
    if (!(longe || tetoTit || (joia && ganho < M.GANHO_MIN && valorMercado(p, ano) > c.caixa * 0.08))) {
      const av = avaliarCompra(mundo, c, p, vend);
      if (av.ok) {
        const nota = Math.max(ganho, 0) + (joia ? 3 : 0) + (vend ? 0 : 2) - 8 * av.preco / (c.caixa + 1) - 3 * av.sal / (ic.teto + 1);
        if (!melhor || nota > melhor.nota) melhor = { tipo: 'compra', p, vend, av, nota, joia: joia && ganho < M.GANHO_MIN };
      }
    }
    // 2) empréstimo: só reserva de outro bot, no máx. 1 por janela; jovem (≤ 23) tenta 2 temporadas e cai para 1
    if (vend && vend.bot && !p.titular && ganho >= M.GANHO_MIN && rel.emprestimos[c.nome] < M.MAX_EMP_ENTRADA && rel.querEmp[c.nome]) {
      let ae = avaliarEmprestimo(mundo, c, p, vend, idade <= 23 ? 2 : 1); if (!ae.ok && idade <= 23) ae = avaliarEmprestimo(mundo, c, p, vend, 1);
      if (ae.ok) { const nota = ganho - 1 - 8 * ae.taxa / (c.caixa + 1) - 3 * ae.sal / (ic.teto + 1); if (!melhor || nota > melhor.nota) melhor = { tipo: 'emp', p, vend, ae, nota }; }
    }
  };
  for (const p of mundo.livres) considerar(p, null);
  for (const v of mundo.clubes) if (v !== c && v.bot) for (const p of v.elenco) considerar(p, v);          // jogador do usuário só sai por oferta que ELE aceita (caixa de entrada)
  return melhor;
}
/**
 * Roda uma janela de transferências para TODOS os clubes bot: enxuga folhas acima do teto, depois RODADAS rodadas em que cada
 * clube (em ordem embaralhada por janela) tenta fechar a melhor compra ou empréstimo permitido. Se há clube do usuário
 * (mundo.usuario), no fim chegam as ofertas dos bots por jogadores dele (caixa de entrada, ver gerarOfertasUsuario). Devolve o relatório.
 * `opts.nome` = rótulo da janela; `opts.maxCompras` = limite por clube (padrão M.MAX_COMPRAS; use 2 na janela do meio do ano).
 */
export function janelaBots(mundo, opts = {}) {
  const mer = mundo.mercado; mer.contador++;
  const nome = opts.nome || 'principal', maxC = opts.maxCompras ?? M.MAX_COMPRAS;
  const rel = { janela: nome, compras: 0, livres: 0, emprestimos: {}, nEmprestimos: 0, dispensados: 0, vendasForcadas: 0, gasto: 0, porClube: {}, vendasTit: {}, joias: {} };
  for (const c of mundo.clubes) { rel.porClube[c.nome] = { compras: 0, gasto: 0 }; rel.joias[c.nome] = 0; rel.emprestimos[c.nome] = 0; }
  rel.querEmp = {}; for (const c of mundo.clubes) rel.querEmp[c.nome] = rng(semente(`bemp|${mundo.ano}|${mer.contador}|${c.nome}`))() < M.P_EMP_BOT;
  for (const c of mundo.clubes) if (c.bot) ajustarFolha(mundo, c, rel);
  const ordem = mundo.clubes.filter(c => c.bot).sort((a, b) => semente(`jn|${mundo.ano}|${nome}|${a.nome}`) - semente(`jn|${mundo.ano}|${nome}|${b.nome}`));
  for (let rod = 0; rod < M.RODADAS; rod++) {
    for (const c of ordem) {
      if (rel.porClube[c.nome].compras >= maxC) continue;
      const alvo = melhorAlvo(mundo, c, rel); if (!alvo) continue;
      if (info(mundo, c).n >= V.TAM_MAX) { const d = dispensavel(mundo, c); if (!d || !dispensar(mundo, c, d).ok) continue; rel.dispensados++; }
      const { p, vend, av } = alvo;
      if (alvo.tipo === 'emp') {
        executarEmprestimo(mundo, c, p, vend, alvo.ae.anos, alvo.ae.taxa); rel.emprestimos[c.nome]++; rel.nEmprestimos++;
        const pc = rel.porClube[c.nome]; pc.compras++; pc.gasto = r2(pc.gasto + alvo.ae.taxa); continue;
      }
      if (vend && p.titular) rel.vendasTit[vend.nome] = (rel.vendasTit[vend.nome] || 0) + 1;
      executarTransferencia(mundo, c, p, vend, av.preco, av.sal, nome);
      const pc = rel.porClube[c.nome]; pc.compras++; pc.gasto = r2(pc.gasto + av.preco); rel.compras++; rel.gasto = r2(rel.gasto + av.preco);
      if (!vend) rel.livres++;
      if (alvo.joia) rel.joias[c.nome]++;
    }
  }
  if (mundo.livres.length > M.LIVRES_MAX) mundo.livres = mundo.livres.sort((a, b) => valorMercado(b, mundo.ano) - valorMercado(a, mundo.ano)).slice(0, M.LIVRES_MAX);
  rel.ofertasUsuario = mundo.usuario ? gerarOfertasUsuario(mundo).length : 0;
  return rel;
}

/* ----------------------------- Empréstimos ----------------------------- */
/**
 * Empréstimo = o jogador joga 1 ou 2 temporadas em outro clube e depois volta ao dono. O tomador paga o salário inteiro e uma taxa
 * (TAXA_EMP × valor × temporadas) ao dono. Quem decide é o dono e o próprio jogador:
 *   DONO (bot): nunca empresta titular. Reserva sim — mais fácil se for jovem sem espaço, mais difícil se for o 1º reserva
 *     (quase titular) ou se o clube que pede tem prestígio MUITO menor.  JOGADOR: precisa ter chance de jogar; com 2 temporadas
 *     só aceita jovem (≤ 27, e quanto mais velho, menos provável); com 1 temporada aceita até 33; 34+ não sai emprestado.
 * A resposta tem um "sorteio" fixo por janela de transferências (sem refazer a pergunta até dar certo); pagar uma taxa maior sobe a chance.
 */
const fatorIdadeEmp = (idade, anos) => anos === 2 ? (idade <= 21 ? 1 : idade <= 23 ? .85 : idade <= 25 ? .55 : .3) : (idade <= 27 ? 1 : idade <= 30 ? .85 : .55);
/** Chance (0..1) de o empréstimo ser aceito, ou { chance: 0, motivo } se há uma regra que proíbe. `extra` = fração a mais na taxa (ex.: .25 = +25%). */
export function chanceEmprestimo(mundo, comp, p, dono, anos, extra = 0) {
  const ano = mundo.ano, idade = idadeDe(p, ano), ic = info(mundo, comp), id = info(mundo, dono), no = motivo => ({ chance: 0, motivo });
  if (p.emp) return no(`${p.nome} já está emprestado`);
  if (comp === dono) return no('o jogador já é do clube');
  if (dono.bot && p.titular) return no(`${dono.nome} não empresta titular`);
  if (idade >= 34) return no(`${p.nome} (${idade} anos) não aceita ser emprestado`);
  if (anos === 2 && idade >= 28) return no(`${p.nome} (${idade} anos) não aceita um empréstimo de duas temporadas`);
  if (p.ovr < (ic.piorDet[p.posicaoDetalhada] ?? ic.niv - 8) - (idade <= 21 ? 8 : 3)) return no(`${p.nome} não teria chance de jogar no ${comp.nome}`);
  const dP = ic.prest - id.prest;
  if (dono.bot && dP < -M.EMP_TOL_PREST) return no(`${dono.nome} não empresta para um clube tão inferior`);
  let c = 0.55;
  if (dono.bot) {
    const pior = id.piorDet[p.posicaoDetalhada] ?? id.niv - 8;
    if (idade <= 22 && p.ovr < pior) c += 0.2;               // garoto sem espaço: o clube gosta que ele jogue
    if (p.ovr >= pior - 2) c -= 0.25;                         // reserva importante (quase titular): o clube prefere manter
    if (dP < 0) c += 0.1;                                     // vai para um clube de menor prestígio: sobra mais fácil o reserva
  } else c = 1;                                               // o usuário decide por conta própria quando empresta
  return { chance: clamp(c * fatorIdadeEmp(idade, anos) + Math.min(0.25, extra * 0.4), 0.02, 0.92) };
}
/** Avalia o empréstimo de `p` (do clube `dono`) para `comp` por `anos` (1 ou 2). Devolve { ok, motivo, chance, taxa, sal, anos }. */
export function avaliarEmprestimo(mundo, comp, p, dono, anos = 1, extra = 0) {
  const ano = mundo.ano, ic = info(mundo, comp), valor = valorMercado(p, ano), taxa = r2(valor * M.TAXA_EMP * anos * (1 + extra)), sal = p.sal ?? salarioMercado(p, ano);
  const ch = chanceEmprestimo(mundo, comp, p, dono, anos, extra), base = { chance: ch.chance, taxa, sal, anos };
  const no = motivo => ({ ok: false, motivo, ...base });
  if (anos !== 1 && anos !== 2) return no('o empréstimo é de 1 ou 2 temporadas');
  if (ch.chance === 0) return no(ch.motivo);
  if (comp.elenco.some(q => q.nome === p.nome)) return no('o clube já tem um jogador com esse nome');
  if (p.janelaTroca != null && p.janelaTroca === mundo.mercado.contador) return no('jogador acabou de ser transferido nesta janela');
  if (!dono.bot) { const iv = info(mundo, dono); if (iv.n - 1 < V.TAM_MIN || (iv.cont[p.posicaoDetalhada] || 0) - 1 < V.ELENCO_MINIMO[p.posicaoDetalhada]) return no('emprestar deixaria o elenco abaixo do mínimo'); }
  if (sal > ic.tetoInd) return no(`o salário (R$ ${r2(sal)} mi/ano) é alto demais para o ${comp.nome}`);
  if (ic.folha + sal > ic.teto) return no(`sem orçamento salarial no ${comp.nome} (sobram R$ ${r2(Math.max(0, ic.folga))} mi/ano, salário R$ ${r2(sal)} mi)`);
  if (ic.n >= V.TAM_MAX) return no(`elenco cheio (${V.TAM_MAX})`);
  if (taxa > comp.caixa + 1e-9) return no(`caixa insuficiente para a taxa de R$ ${taxa} mi`);
  const sorteio = rng(semente(`emp|${ano}|${mundo.mercado.contador}|${p.nome}|${comp.nome}|${anos}`))();     // fixo dentro da janela
  if (sorteio >= ch.chance) return no(`${dono.nome} recusou o empréstimo (chance era ${Math.round(ch.chance * 100)}%)`);
  return { ok: true, motivo: '', ...base };
}
/** Registra o empréstimo já aprovado: o jogador vai para o tomador (que paga salário e taxa) e volta ao dono no fim do prazo. */
export function executarEmprestimo(mundo, comp, p, dono, anos, taxa) {
  const eraTit = !!p.titular;
  dono.elenco.splice(dono.elenco.indexOf(p), 1); comp.elenco.push(p);
  p.titular = false; p.aVenda = false; p.aEmprestimo = false; p.intransferivel = false; p.emp = { dono: dono.nome, anos }; p.ctr = Math.max(p.ctr || 1, anos + 1); p.janelaTroca = mundo.mercado.contador; p.anoTroca = mundo.ano;
  comp.caixa = r2(comp.caixa - taxa); dono.caixa = r2(dono.caixa + taxa * M.REPASSE_VENDA);
  if (dono.bot) reporClube(mundo, dono); else if (eraTit) trocarTitularUsuario(dono, p);
  for (const c of [comp, dono]) { sujo(c); if (c.bot) definirTitulares(c); sujo(c); }
  mundo.mercado.historico.push({ seq: proxSeq(mundo), ano: mundo.ano, janela: 'emprestimo', tipo: 'emprestimo', jogador: p.nome, ovr: p.ovr, idade: idadeDe(p, mundo.ano), tit: eraTit, divDe: dono.divisao, divPara: comp.divisao, de: dono.nome, para: comp.nome, preco: r2(taxa), sal: r2(p.sal || 0), anos });
}
/**
 * Fim da temporada (chamar ANTES de virarContratos e virarTemporada): cada empréstimo perde 1 ano; os que acabam voltam ao dono.
 * Devolve [{jogador, de (tomador), para (dono)}]. O dono bot que ficar sem espaço é tratado pela virada normal (libera o excesso).
 */
export function encerrarEmprestimos(mundo) {
  const voltas = [];
  for (const c of mundo.clubes) for (const p of [...c.elenco]) {
    if (!p.emp) continue;
    if (--p.emp.anos > 0) continue;
    const dono = clubePorNome(mundo, p.emp.dono); delete p.emp;
    c.elenco.splice(c.elenco.indexOf(p), 1); p.titular = false; sujo(c);
    if (dono) { dono.elenco.push(p); sujo(dono); voltas.push({ jogador: p.nome, de: c.nome, para: dono.nome }); } else mundo.livres.push(p);
  }
  for (const c of mundo.clubes) if (c.bot) { reporClube(mundo, c); definirTitulares(c); sujo(c); }
  return voltas;
}
/** Depois de virarTemporada: empréstimo cujo jogador foi liberado para os livres volta ao dono (se o dono ainda existe). */
export function sanearEmprestimos(mundo) {
  for (const p of [...mundo.livres]) if (p.emp) {
    const dono = clubePorNome(mundo, p.emp.dono); delete p.emp;
    if (dono) { mundo.livres.splice(mundo.livres.indexOf(p), 1); dono.elenco.push(p); p.titular = false; sujo(dono); }
  }
}
/** Jogadores do clube que estão emprestados para outros (para a tela do manager). */
export function cedidosPor(mundo, nome) {
  const out = []; for (const c of mundo.clubes) for (const p of c.elenco) if (p.emp && p.emp.dono === nome) out.push({ jogador: p, para: c.nome, anos: p.emp.anos });
  return out;
}
/**
 * Pedido de empréstimo do usuário. `extra` = fração a mais na taxa para aumentar a chance (.25 = +25%).
 * Devolve { aceito, motivo, chance, taxa, sal, anos }. Se aceito, o jogador já está no seu elenco.
 */
export function proporEmprestimo(mundo, tomadorNome, donoNome, nomeJogador, anos = 1, extra = 0) {
  const comp = clubePorNome(mundo, tomadorNome), dono = clubePorNome(mundo, donoNome), p = acharJogador(mundo, donoNome, nomeJogador);
  if (!comp || !dono || !p) return { aceito: false, motivo: 'jogador ou clube não encontrado' };
  const av = avaliarEmprestimo(mundo, comp, p, dono, anos, extra);
  if (!av.ok) return { aceito: false, motivo: av.motivo, chance: av.chance, taxa: av.taxa, sal: av.sal, anos };
  executarEmprestimo(mundo, comp, p, dono, anos, av.taxa);
  return { aceito: true, motivo: '', chance: av.chance, taxa: av.taxa, sal: av.sal, anos };
}

/* ----------------------------- Caixa de entrada do usuário ----------------------------- */
/**
 * Põe (ou tira) um jogador do clube do usuário na lista de venda e/ou de empréstimo. À venda custa 20% menos e atrai mais clubes.
 * `intransferivel`: ninguém faz proposta por ele; sai das listas e as propostas pendentes são descartadas. Listar de novo desfaz.
 */
export function colocarNoMercado(mundo, clubeNome, nomeJogador, { venda, emprestimo, intransferivel } = {}) {
  const p = acharJogador(mundo, clubeNome, nomeJogador); if (!p || p.emp) return false;
  if (venda != null) p.aVenda = !!venda; if (emprestimo != null) p.aEmprestimo = !!emprestimo;
  if (venda || emprestimo) p.intransferivel = false;
  if (intransferivel != null) {
    p.intransferivel = !!intransferivel;
    if (intransferivel) { p.aVenda = false; p.aEmprestimo = false; if (clubeNome === mundo.usuario && mundo.caixaEntrada) mundo.caixaEntrada = mundo.caixaEntrada.filter(o => o.jogador !== nomeJogador); }
  }
  return true;
}
/**
 * Gera a caixa de entrada do usuário (substitui a anterior): ofertas dos bots por jogadores dele, já validadas pelas regras.
 *   - jogador À VENDA / À DISPOSIÇÃO para empréstimo: qualquer bot que melhore com ele (ganho ≥ 2) e passe nas regras; até 6 ofertas por jogador,
 *     com preço 20% menor (a venda sai mais barata);
 *   - jogador fora do mercado: só chega oferta por quem melhoraria MUITO (ganho ≥ 4), com 50% de chance cada, no máximo 3 por janela (preço cheio),
 *     e propostas de empréstimo por jovens reservas (até 24 anos), no máximo 2.
 * Cada oferta: { id, tipo: 'compra'|'emprestimo', clube, jogador, preco/taxa, sal, anos? }. Responder com responderOferta(id, aceitar).
 */
export function gerarOfertasUsuario(mundo) {
  const u = clubePorNome(mundo, mundo.usuario), cx = mundo.caixaEntrada = []; if (!u) return cx;
  let id = 0; const ano = mundo.ano, cont = mundo.mercado.contador, org = [], orgEmp = [], bots = mundo.clubes.filter(c => c.bot);
  const sorte = (p, c, t) => rng(semente(`ofe|${ano}|${cont}|${t}|${p.nome}|${c.nome}`))();
  for (const p of u.elenco) {
    if (p.emp || p.intransferivel) continue;
    const idade = idadeDe(p, ano), compras = [], emps = [];
    for (const c of bots) {
      const ic = info(mundo, c), ganho = p.ovr - (ic.piorDet[p.posicaoDetalhada] ?? ic.niv - 8);
      if (ganho >= (p.aVenda ? M.GANHO_MIN : M.GANHO_ORGANICO) && (p.aVenda || sorte(p, c, 'c') < 0.5)) {
        const av = avaliarCompra(mundo, c, p, u); if (av.ok) compras.push({ tipo: 'compra', clube: c.nome, jogador: p.nome, preco: av.preco, sal: av.sal, ganho });
      }
      if (ganho >= M.GANHO_MIN && (p.aEmprestimo || (!p.titular && idade <= 24 && sorte(p, c, 'e') < 0.5))) {
        const anos = idade <= 23 ? 2 : 1; let ae = avaliarEmprestimo(mundo, c, p, u, anos); if (!ae.ok && anos === 2) ae = avaliarEmprestimo(mundo, c, p, u, 1);
        if (ae.ok) emps.push({ tipo: 'emprestimo', clube: c.nome, jogador: p.nome, taxa: ae.taxa, sal: ae.sal, anos: ae.anos, ganho });
      }
    }
    compras.sort((a, b) => b.preco - a.preco); emps.sort((a, b) => b.ganho - a.ganho);
    if (p.aVenda) cx.push(...compras.slice(0, M.OFERTAS_LISTADO)); else org.push(...compras.slice(0, 1));
    if (p.aEmprestimo) cx.push(...emps.slice(0, M.OFERTAS_LISTADO)); else orgEmp.push(...emps.slice(0, 1));
  }
  cx.push(...org.sort((a, b) => b.ganho - a.ganho).slice(0, M.OFERTAS_ORGANICAS), ...orgEmp.sort((a, b) => b.ganho - a.ganho).slice(0, 2));
  for (const o of cx) o.id = ++id;
  return cx;
}
/** O usuário responde uma oferta da caixa de entrada. Aceitar revalida (o clube pode ter gastado o dinheiro) e executa. */
export function responderOferta(mundo, idOferta, aceitar) {
  const cx = mundo.caixaEntrada || [], o = cx.find(x => x.id === idOferta); if (!o) return { ok: false, motivo: 'oferta não existe mais' };
  const tira = () => { for (const x of cx.filter(y => y.jogador === o.jogador)) cx.splice(cx.indexOf(x), 1); };
  if (!aceitar) { cx.splice(cx.indexOf(o), 1); return { ok: true, recusada: true }; }
  const u = clubePorNome(mundo, mundo.usuario), c = clubePorNome(mundo, o.clube), p = acharJogador(mundo, mundo.usuario, o.jogador);
  if (!u || !c || !p) return { ok: false, motivo: 'negócio inválido' };
  if (o.tipo === 'compra') {
    const av = avaliarCompra(mundo, c, p, u, o.preco, o.sal); if (!av.ok) return { ok: false, motivo: av.motivo };
    executarTransferencia(mundo, c, p, u, av.preco, av.sal, 'usuario'); tira(); return { ok: true, preco: av.preco };
  }
  const ae = avaliarEmprestimo(mundo, c, p, u, o.anos); if (!ae.ok) return { ok: false, motivo: ae.motivo };
  const taxa = Math.max(o.taxa, ae.taxa); if (taxa > c.caixa + 1e-9) return { ok: false, motivo: `caixa insuficiente no ${c.nome} para a taxa de R$ ${taxa} mi` };
  executarEmprestimo(mundo, c, p, u, o.anos, taxa); tira(); return { ok: true, taxa, anos: o.anos };       // a taxa pode ser a da contraproposta
}
/**
 * Contraproposta do usuário a uma oferta da caixa de entrada (compra: preço; empréstimo: taxa). O valor TEM de ser maior que o da oferta atual.
 * O clube analisa se cabe no caixa e se faz sentido pelo valor do jogador e pela necessidade dele (ganho de overall):
 *   - até 92% do que ele toparia pagar: aceita (e o negócio é fechado por responderOferta);
 *   - entre 92% e 100%: aceita em metade das vezes (sorteio fixo);
 *   - acima do limite (ou acima do caixa): recusa, e se ainda sobra margem sobe a oferta para um meio-termo;
 *   - absurdo (mais de 35% acima do limite) ou terceira insistência: o clube retira a proposta.
 * Devolve { ok, resultado: 'aceita'|'recontra'|'recusada'|'retirada', motivo, valor? } ou { ok:false, motivo } para entrada inválida.
 */
export function contraproposta(mundo, idOferta, valor) {
  const cx = mundo.caixaEntrada || [], o = cx.find(x => x.id === idOferta); if (!o) return { ok: false, motivo: 'a proposta não existe mais' };
  const u = clubePorNome(mundo, mundo.usuario), c = clubePorNome(mundo, o.clube), p = acharJogador(mundo, mundo.usuario, o.jogador);
  if (!u || !c || !p) return { ok: false, motivo: 'negócio inválido' };
  const emp = o.tipo === 'emprestimo', campo = emp ? 'taxa' : 'preco', atual = o[campo], v = r2(Number(valor)), mi = x => `R$ ${r2(x).toFixed(2).replace('.', ',')} mi`;
  if (!Number.isFinite(v) || v <= 0) return { ok: false, motivo: 'Informe um valor.' };
  const minimo = r2(atual + 0.1);                                                      // a contraproposta é sempre um pedido maior de verdade (pelo menos R$ 0,1 mi acima)
  if (v < minimo - 1e-9) return { ok: false, motivo: `A contraproposta precisa ser de pelo menos ${mi(minimo)} (a oferta atual é ${mi(atual)}).` };
  o.rodadas = (o.rodadas || 0) + 1;
  const ref = emp ? valorMercado(p, mundo.ano) * M.TAXA_EMP * (o.anos || 1) : valorMercado(p, mundo.ano), caixa = r2(c.caixa);
  const teto = r2(Math.min(caixa, Math.max(atual, ref * (emp ? 1.3 : 1.12) * (1 + Math.min(0.4, (o.ganho || 0) * 0.03)))));      // o máximo que topa pagar
  const sorte = rng(semente(`ctr|${mundo.ano}|${mundo.mercado.contador}|${o.id}|${o.rodadas}|${o.jogador}|${o.clube}`))();
  const retirar = motivo => { cx.splice(cx.indexOf(o), 1); return { ok: true, resultado: 'retirada', motivo }; };
  if (v <= caixa + 1e-9 && (v <= teto * 0.92 + 1e-9 || (v <= teto + 1e-9 && sorte < 0.5))) {
    o[campo] = v; return { ok: true, resultado: 'aceita', motivo: `O ${c.nome} aceitou pagar ${mi(v)}.`, valor: v };
  }
  const limite = Math.min(teto, caixa);
  if (v > limite * 1.35 + 1e-9 || o.rodadas >= 3) return retirar(v > caixa * 1.35 && caixa < teto ? `O ${c.nome} não tem esse dinheiro em caixa (${mi(caixa)}) e retirou a proposta.` : `O ${c.nome} achou o valor exagerado e retirou a proposta.`);
  const motivo = v > caixa + 1e-9 ? `não cabe no orçamento do ${c.nome} (caixa de ${mi(caixa)})` : `o ${c.nome} acha caro para ${p.nome}`;
  if (limite > atual + 0.05) {
    const novo = r2(atual + (limite - atual) * 0.7);
    if (novo > atual + 0.04) { o[campo] = novo; return { ok: true, resultado: 'recontra', motivo: `Recusaram ${mi(v)}: ${motivo}. Subiram a oferta para ${mi(novo)}.`, valor: novo }; }
  }
  return { ok: true, resultado: 'recusada', motivo: `Recusaram ${mi(v)}: ${motivo}. A oferta continua em ${mi(atual)}.` };
}

/* ----------------------------- API para o clube do usuário ----------------------------- */
export const clubePorNome = (mundo, nome) => mundo.clubes.find(c => c.nome === nome) || null;
/** Procura o jogador no clube (ou nos livres, com clubeNome = null). */
export const acharJogador = (mundo, clubeNome, nome) => (clubeNome ? (clubePorNome(mundo, clubeNome) || { elenco: [] }).elenco : mundo.livres).find(p => p.nome === nome) || null;
/**
 * Proposta do usuário por um jogador. `oferta`/`sal` em R$ mi (oferta ignorada para livre). Fecha o negócio se aceitar.
 * Devolve { aceito, motivo, contra?:{preco,sal}, valor, pedido, salPedido }.
 */
export function proporCompra(mundo, compradorNome, vendedorNome, nomeJogador, oferta, sal) {
  const comp = clubePorNome(mundo, compradorNome), vend = vendedorNome ? clubePorNome(mundo, vendedorNome) : null, p = acharJogador(mundo, vendedorNome, nomeJogador);
  if (!comp || !p || (vendedorNome && !vend)) return { aceito: false, motivo: 'jogador ou clube não encontrado' };
  const av = avaliarCompra(mundo, comp, p, vend, vend ? oferta : 0, sal);
  if (!av.ok) return { aceito: false, motivo: av.motivo, contra: av.contra, valor: av.valor, pedido: av.pedido, salPedido: av.salPedido };
  executarTransferencia(mundo, comp, p, vend, av.preco, av.sal, 'usuario');
  return { aceito: true, motivo: '', preco: av.preco, sal: av.sal, valor: av.valor };
}
/** Propostas possíveis hoje por um jogador do usuário (melhores primeiro). À venda: mais clubes e 20% mais barato. Para vender: executarOferta. */
export function ofertasPor(mundo, vendedorNome, nomeJogador) {
  const vend = clubePorNome(mundo, vendedorNome), p = acharJogador(mundo, vendedorNome, nomeJogador), out = [];
  if (!vend || !p || p.intransferivel) return out;
  for (const c of mundo.clubes) {
    if (c === vend || !c.bot) continue;
    const ic = info(mundo, c), ganho = p.ovr - (ic.piorDet[p.posicaoDetalhada] ?? ic.niv - 8);
    if (ganho < (p.aVenda ? M.GANHO_MIN : M.GANHO_ORGANICO)) continue;                // fora do mercado só interessa a quem melhoraria muito
    const av = avaliarCompra(mundo, c, p, vend); if (av.ok) out.push({ clube: c.nome, preco: av.preco, sal: av.sal, ganho });
  }
  return out.sort((a, b) => b.preco - a.preco);
}
/** Aceita uma oferta de ofertasPor (o clube do usuário vende). */
export function executarOferta(mundo, vendedorNome, nomeJogador, oferta) {
  const vend = clubePorNome(mundo, vendedorNome), p = acharJogador(mundo, vendedorNome, nomeJogador), comp = clubePorNome(mundo, oferta.clube);
  if (!vend || !p || !comp) return { ok: false, motivo: 'negócio inválido' };
  const av = avaliarCompra(mundo, comp, p, vend, oferta.preco, oferta.sal); if (!av.ok) return { ok: false, motivo: av.motivo };
  executarTransferencia(mundo, comp, p, vend, av.preco, av.sal, 'usuario'); return { ok: true, preco: av.preco };
}
