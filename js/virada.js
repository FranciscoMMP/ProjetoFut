/**
 * virada.js — VIRADA DE TEMPORADA GERAL (lógica pura, sem DOM): vale para TODOS os clubes, bots e usuário.
 *
 * Ordem fixa, igual para todos, a cada fim de temporada:
 *   1. EVOLUÇÃO     — todo mundo (elencos, base dos bots, mercado de livres) evolui pela curva de potencial.js.
 *   2. APOSENTADORIA — probabilidade por idade (goleiro mais tarde), reduzida para titulares e aumentada para quem está fraco;
 *                      no máximo MAX_APOSENT_CLUBE por clube por ano (trava de segurança contra elenco esvaziado).
 *   3. BASE DOS BOTS — a base abstrata de cada bot recebe a safra anual e promove jovens por uma regra simples
 *                      (a base do usuário NÃO é mexida aqui: ela tem tela e decisão própria, ver base.js).
 *   4. REPOSIÇÃO    — por clube: elenco mínimo por posição e tamanho mínimo, nesta ordem: mercado de livres → jogador sintético.
 *                      Elenco acima do máximo libera os de menor valor para o mercado.
 *   5. TITULARES    — remonta os 11 titulares (1 GOL, 2 ZAG, LD, LE, 3 MEI, 3 ATA) para o JSON seguir válido.
 *
 * O "mundo" é um objeto simples e serializável:
 *   { ano, clubes: [{ nome, divisao, bot, elenco: [jogador...], base: [jovem...] }], livres: [jogador...] }
 * Os jogadores têm o formato do JSON do jogo (+ pot). Toda aleatoriedade vem de sementes (ano + clube): mesmo mundo, mesmo resultado.
 */
import { POT, rng, semente, normal, idadeDe, potencialDe, sortearPotencial, evoluir, ajustarAtributos } from './potencial.js';
import { gerarJovem, montarJogador, CFG as CFG_BASE } from './base.js';

/* ----------------------------- Constantes ajustáveis ----------------------------- */
export const V = {
  ELENCO_MINIMO: { GOL: 2, ZAG: 4, LD: 2, LE: 2, MEI: 5, ATA: 4 },   // por posição detalhada (mesmo critério da coleta)
  TAM_MIN: 22, TAM_MAX: 33,                                          // tamanho do elenco principal
  MAX_APOSENT_CLUBE: 4,                                              // trava: aposentadorias por clube por ano
  // Probabilidade de aposentar por idade ao fim da temporada (jogador de linha). Goleiro usa a idade − DESLOC_GOLEIRO.
  P_APOSENT: { 33: .05, 34: .14, 35: .30, 36: .50, 37: .70, 38: .88, 39: 1 },
  DESLOC_GOLEIRO: 3,
  F_TITULAR: 0.55, F_FRACO: 1.6, FRACO_ABAIXO: 8,                    // multiplicadores: titular aposenta menos; fraco (mediana − 8) aposenta mais
  BASE_SOBE_MAX: 2,                                                  // promoções automáticas por bot por ano
  BASE_SOBE_OVR: -16, BASE_SOBE_POT: -10,                              // regra do bot (idade ≥ 18), RELATIVA ao nível do clube (assim cada divisão mantém o seu patamar): sobe quem tem ovr ≥ nível − 16 ou pot ≥ nível + 2
  BASE_FORCA_OVR: -24,                                                // aos 20 anos: sobe se ovr ≥ 48; senão vai para o mercado
  LIVRES_MAX: 250, LIVRES_IDADE_MAX: 35,                             // mercado: tamanho máximo e idade em que o livre se aposenta
  CONTROLE_NIVEL: 0.8, CONTROLE_MAX: 2,                             // regulador anti-inflação/deflação: todo ano os jogadores da divisão ganham/perdem ~0,8 × (desvio do nível) pontos, no máx. ±2
  GANHO_NIVEL: 0.5,                                                  // controle do nível da divisão: a safra da base dos bots compensa (alvo − nível atual) × ganho
  FOLGA_NIVEL: 6,                                                    // reposição busca jogador ~6 pontos abaixo do nível do clube na posição
  TITULARES: ['GOL', 'ZAG', 'ZAG', 'LD', 'LE', 'MEI', 'MEI', 'MEI', 'ATA', 'ATA', 'ATA'],
  CICLO_EXTRA: ['ZAG', 'MEI', 'ATA', 'MEI', 'LD', 'LE', 'ZAG', 'ATA', 'GOL'],   // posições que completam o tamanho mínimo
};
const GRUPO = { GOL: 'GOL', ZAG: 'DEF', LD: 'DEF', LE: 'DEF', MEI: 'MEI', ATA: 'ATA' };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const media = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0;
const mediana = a => { if (!a.length) return 0; const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
/** Valor de manutenção no elenco: overall + metade da folga (jovens promissores valem mais). */
const valor = (p, ano) => p.ovr + Math.max(0, potencialDe(p, ano) - p.ovr) * 0.5;

/* ----------------------------- Mundo ----------------------------- */
/**
 * Cria o mundo a partir de arquivos do jogo. `ligas` = [{ divisao: 'A', json: {clubes:[{nome, jogadores}]} }...].
 * Copia os jogadores (o JSON original não é alterado), garante nascimento e potencial e cria uma base inicial para cada clube.
 * `usuario` = nome do clube controlado pelo usuário (sua base não é gerada nem mexida aqui). Opcional.
 */
export function criarMundo(ligas, ano = 2026, usuario = null) {
  const mundo = { ano, clubes: [], livres: [], usuario, alvo: {} };
  for (const liga of ligas) for (const c of liga.json.clubes) {
    const elenco = c.jogadores.map(p => {
      const q = JSON.parse(JSON.stringify(p));
      if (!q.nascimento) q.nascimento = `${ano - 26}-01-01`;                // sem data: 26 anos, e passa a envelhecer
      potencialDe(q, ano); return q;
    });
    const clube = { nome: c.nome, divisao: liga.divisao, bot: c.nome !== usuario, elenco, base: [] };
    if (clube.bot) {                                                         // base inicial dos bots: ~9 garotos de 15 a 19 anos
      const r = rng(semente('base0|' + c.nome)), usados = new Set(elenco.map(p => p.nome));
      for (let i = 0; i < 9; i++) { const j = gerarJovem(r, usados, (nivel(clube) - 65) * 0.2, `i${c.nome}-${i}`); j.idade += Math.floor(r() * 2); j.anos = j.idade - 15; clube.base.push(j); }
    }
    mundo.clubes.push(clube);
  }
  for (const d of new Set(mundo.clubes.map(c => c.divisao))) mundo.alvo[d] = nivelDivisao(mundo, d);   // nível de cada divisão na largada = alvo de longo prazo
  return mundo;
}
/** Nível médio de uma divisão (média do nível dos clubes). */
export function nivelDivisao(mundo, divisao) { return media(mundo.clubes.filter(c => c.divisao === divisao).map(nivel)); }
/** Nível do clube: média dos 11 melhores overalls. */
export function nivel(clube) { return media(clube.elenco.map(p => p.ovr).sort((a, b) => b - a).slice(0, 11)); }

/* ----------------------------- Etapas ----------------------------- */
/** Probabilidade de aposentar (já com os multiplicadores). `med` = mediana de overall do clube. */
export function probAposentar(p, idade, med) {
  const x = p.posicaoDetalhada === 'GOL' ? idade - V.DESLOC_GOLEIRO : idade;
  let pr = x >= 39 ? 1 : (V.P_APOSENT[x] || 0);
  if (pr <= 0 || pr >= 1) return pr;
  if (p.titular) pr *= V.F_TITULAR;
  else if (p.ovr < med - V.FRACO_ABAIXO) pr *= V.F_FRACO;
  return clamp(pr, 0, 1);
}

/** 1) Evolução de uma lista de jogadores (elenco, base ou livres): altera ovr/pot/atributos. */
function evoluirLista(lista, ano, chave) {
  for (const p of lista) {
    const r = rng(semente(`evo|${ano}|${chave}|${p.uid || p.idSportmonks || p.nome}`));
    ajustarAtributos(p, evoluir(p, idadeDe(p, ano), r, ano));
  }
}

/**
 * Regulador de nível: sem ele o overall médio de cada divisão deriva ao longo das décadas (a base entrega mais talento que os
 * aposentados levam, ou o contrário). Mede o desvio da divisão em relação ao nível da largada e empurra TODOS os elencos dela
 * de volta, em pontos de overall por ano (a parte fracionária vira sorteio). Em regime estável o desvio é pequeno e o efeito some.
 */
function regularNivel(mundo, ano) {
  for (const d of Object.keys(mundo.alvo)) {
    const desvio = nivelDivisao(mundo, d) - mundo.alvo[d], passo = clamp(-V.CONTROLE_NIVEL * desvio, -V.CONTROLE_MAX, V.CONTROLE_MAX);
    if (Math.abs(passo) < 0.05) continue;
    for (const c of mundo.clubes) if (c.divisao === d) {
      const r = rng(semente(`reg|${ano}|${c.nome}`));
      for (const p of c.elenco) {
        const base = Math.trunc(passo), frac = Math.abs(passo - base), d1 = base + (r() < frac ? Math.sign(passo) : 0);
        if (!d1 || (d1 > 0 && idadeDe(p, ano) >= POT.IDADE_PICO)) continue;   // o empurrão para CIMA não vale para veteranos (29+): eles só caem
        const antes = p.ovr; p.ovr = clamp(p.ovr + d1, 1, 99); ajustarAtributos(p, p.ovr - antes); if (typeof p.pot === 'number') p.pot = Math.max(p.pot, p.ovr);
      }
    }
  }
}

/** Distribuição de posições detalhadas. */
const contar = elenco => { const c = { GOL: 0, ZAG: 0, LD: 0, LE: 0, MEI: 0, ATA: 0 }; for (const p of elenco) c[p.posicaoDetalhada]++; return c; };

/** Remove de `lista` o jogador `p`. */
const tirar = (lista, p) => { const i = lista.indexOf(p); if (i >= 0) lista.splice(i, 1); };

/** Overall alvo para repor uma posição: nível do clube na posição (média dos 3 melhores do grupo) menos FOLGA_NIVEL. */
function alvoDe(clube, det) {
  const g = GRUPO[det], top = clube.elenco.filter(p => p.posicao === g).map(p => p.ovr).sort((a, b) => b - a).slice(0, 3);
  return clamp(Math.round((top.length ? media(top) : nivel(clube)) - V.FOLGA_NIVEL), 35, 90);
}

/** Pega do mercado o melhor livre da posição com overall ≤ alvo + 4; devolve null se não houver. */
function pegarLivre(mundo, det, alvo) {
  let melhor = null;
  for (const p of mundo.livres) if (p.posicaoDetalhada === det && p.ovr <= alvo + 4 && (!melhor || p.ovr > melhor.ovr)) melhor = p;
  if (melhor) tirar(mundo.livres, melhor);
  return melhor;
}

/** Jogador sintético: 19 a 26 anos, overall perto do alvo, potencial sorteado. Marca `ficticio: true`. */
function sintetico(clube, det, alvo, r, ano) {
  const usados = new Set(clube.elenco.map(p => p.nome)), idade = 19 + Math.floor(r() * 8), ovr = clamp(Math.round(alvo + normal(r) * 3), 30, 92);
  const p = montarJogador(r, usados, det, idade, ovr, sortearPotencial(ovr, idade, r), `s${ano}-${clube.nome}-${det}-${Math.floor(r() * 1e6)}`);
  p.nascimento = `${ano - idade}-01-01`; p.ficticio = true; delete p.idade; delete p.anos; delete p.uid;
  return p;
}

/** Garante que o jogador tenha nascimento/ano coerente quando vem da base (a base guarda `idade`; o elenco usa `nascimento`). */
export function paraElenco(j, ano) {
  const p = { ...j }; p.nascimento = `${ano - j.idade}-01-01`; p.titular = false; p.daBase = true;
  delete p.idade; delete p.anos; delete p.uid; return p;
}

/** 5) Monta os 11 titulares: melhor overall disponível por posição detalhada; se faltar, completa com o resto do mesmo grupo e depois qualquer um. */
export function definirTitulares(clube) {
  for (const p of clube.elenco) p.titular = false;
  const usados = new Set();
  const melhorDe = f => clube.elenco.filter(p => !usados.has(p) && f(p)).sort((a, b) => b.ovr - a.ovr)[0];
  for (const det of V.TITULARES) {
    const p = melhorDe(x => x.posicaoDetalhada === det) || melhorDe(x => x.posicao === GRUPO[det]) || melhorDe(() => true);
    if (p) { p.titular = true; usados.add(p); }
  }
}

/* ----------------------------- A virada ----------------------------- */
/**
 * Executa a virada de temporada. Muda o mundo no lugar e devolve o relatório:
 *   { ano (novo), aposentados: [{clube, nome, idade, ovr}], promovidosBots, sinteticos, deMercado, liberados, porClube: {nome: {...}} }
 * `opts.renovar` = Set de nomes (só do clube do usuário) que adiam a aposentadoria por mais um ano.
 */
export function virarTemporada(mundo, opts = {}) {
  const ano = mundo.ano, renovar = opts.renovar || new Set();
  const rel = { ano: ano + 1, aposentados: [], promovidosBots: 0, sinteticos: 0, deMercado: 0, liberados: 0, perdidosBase: 0, porClube: {} };

  // 1) EVOLUÇÃO (elencos, bases dos bots e mercado)
  for (const c of mundo.clubes) { evoluirLista(c.elenco, ano, c.nome); evoluirLista(c.base, ano, c.nome + '|b'); }
  evoluirLista(mundo.livres, ano, 'livres');
  regularNivel(mundo, ano);

  // 2) APOSENTADORIA
  for (const c of mundo.clubes) {
    const med = mediana(c.elenco.map(p => p.ovr)), r = rng(semente(`apo|${ano}|${c.nome}`)), cand = [];
    for (const p of c.elenco) {
      const idade = idadeDe(p, ano), pr = probAposentar(p, idade, med);
      if (renovar.has(p.nome) && c.nome === mundo.usuario && !p.renovado) { p.renovado = ano; continue; }   // renovou: adia 1 ano (só uma vez)
      if (pr > 0 && r() < pr) cand.push({ p, idade, pr });
    }
    cand.sort((a, b) => b.pr - a.pr || b.idade - a.idade);
    for (const { p, idade } of cand.slice(0, V.MAX_APOSENT_CLUBE)) { tirar(c.elenco, p); rel.aposentados.push({ clube: c.nome, nome: p.nome, idade, ovr: p.ovr, pos: p.posicaoDetalhada }); }
  }
  // Mercado: livres velhos se aposentam; teto de tamanho (fica quem tem mais valor)
  mundo.livres = mundo.livres.filter(p => idadeDe(p, ano) < V.LIVRES_IDADE_MAX);

  // Entra o ano novo: a base envelhece junto
  mundo.ano = ano + 1;
  for (const c of mundo.clubes) for (const j of c.base) { j.idade++; j.anos++; }

  // 3) BASE DOS BOTS: promoção por regra simples + safra anual. (O usuário não tem base automática aqui.)
  const nDiv = {}; for (const d of Object.keys(mundo.alvo)) nDiv[d] = nivelDivisao(mundo, d);
  for (const c of mundo.clubes) {
    if (!c.bot) continue;
    const r = rng(semente(`base|${ano}|${c.nome}`)), usados = new Set([...c.elenco, ...c.base].map(p => p.nome));
    let subiu = 0;
    const ordem = [...c.base].sort((a, b) => (b.pot + b.ovr) - (a.pot + a.ovr));
    for (const j of ordem) {
      const forcado = j.idade >= CFG_BASE.LIMITE_IDADE, nv = nivel(c);                    // 20 anos: decide agora
      const quer = forcado ? j.ovr >= nv + V.BASE_FORCA_OVR : (j.idade >= 18 && (j.ovr >= nv + V.BASE_SOBE_OVR || j.pot >= nv + V.BASE_SOBE_POT));
      if (quer && subiu < V.BASE_SOBE_MAX) { tirar(c.base, j); c.elenco.push(paraElenco(j, mundo.ano)); subiu++; rel.promovidosBots++; }
      else if (forcado) { tirar(c.base, j); const p = paraElenco(j, mundo.ano); p.daBase = false; mundo.livres.push(p); }   // sem espaço: vai ao mercado
    }
    const vagas = Math.max(0, CFG_BASE.CAPACIDADE - c.base.length), quer = CFG_BASE.INGRESSO_MIN + Math.floor(r() * (CFG_BASE.INGRESSO_MAX - CFG_BASE.INGRESSO_MIN + 1)), n = Math.min(quer, vagas);
    rel.perdidosBase += quer - n;
    const bias = (nivel(c) - 65) * 0.1 + (mundo.alvo[c.divisao] - nDiv[c.divisao]) * V.GANHO_NIVEL;   // clube forte tem base melhor; a divisão se mantém no nível-alvo
    for (let i = 0; i < n; i++) c.base.push(gerarJovem(r, usados, bias, `b${mundo.ano}-${c.nome}-${i}`));
  }

  // 4) REPOSIÇÃO e TAMANHO — a ordem dos clubes é embaralhada por ano, para o mercado não favorecer sempre os mesmos
  const ordem = [...mundo.clubes].sort((a, b) => semente(`ord|${ano}|${a.nome}`) - semente(`ord|${ano}|${b.nome}`));
  for (const c of ordem) {
    const r = rng(semente(`rep|${ano}|${c.nome}`)), info = rel.porClube[c.nome] = { mercado: 0, sinteticos: 0, liberados: 0 };
    const preencher = det => {
      const alvo = alvoDe(c, det), livre = pegarLivre(mundo, det, alvo);
      if (livre) { c.elenco.push(livre); info.mercado++; rel.deMercado++; }
      else { c.elenco.push(sintetico(c, det, alvo, r, mundo.ano)); info.sinteticos++; rel.sinteticos++; }
    };
    for (const det of Object.keys(V.ELENCO_MINIMO)) while (contar(c.elenco)[det] < V.ELENCO_MINIMO[det]) preencher(det);
    for (let k = 0; c.elenco.length < V.TAM_MIN; k++) preencher(V.CICLO_EXTRA[k % V.CICLO_EXTRA.length]);
    while (c.elenco.length > V.TAM_MAX) {                                                  // excesso: libera o de menor valor que não quebre o mínimo
      const cont = contar(c.elenco);
      const p = [...c.elenco].filter(x => cont[x.posicaoDetalhada] > V.ELENCO_MINIMO[x.posicaoDetalhada]).sort((a, b) => valor(a, mundo.ano) - valor(b, mundo.ano))[0];
      if (!p) break;
      tirar(c.elenco, p); p.titular = false; mundo.livres.push(p); info.liberados++; rel.liberados++;
    }
  }
  // Mercado: corta o excesso (ficam os de maior valor)
  if (mundo.livres.length > V.LIVRES_MAX) mundo.livres = mundo.livres.sort((a, b) => valor(b, mundo.ano) - valor(a, mundo.ano)).slice(0, V.LIVRES_MAX);

  // 5) TITULARES
  for (const c of mundo.clubes) definirTitulares(c);
  return rel;
}

/* ----------------------------- Validação e métricas ----------------------------- */
/** Confere as regras que o jogo exige de cada clube. Devolve a lista de problemas (vazia = tudo certo). */
export function validarMundo(mundo) {
  const erros = [];
  for (const c of mundo.clubes) {
    const cont = contar(c.elenco), tit = c.elenco.filter(p => p.titular);
    for (const [det, n] of Object.entries(V.ELENCO_MINIMO)) if (cont[det] < n) erros.push(`${c.nome}: faltam ${det} (${cont[det]}/${n})`);
    if (c.elenco.length < V.TAM_MIN || c.elenco.length > V.TAM_MAX) erros.push(`${c.nome}: elenco com ${c.elenco.length} jogadores`);
    if (tit.length !== 11) erros.push(`${c.nome}: ${tit.length} titulares`);
    if (new Set(c.elenco.map(p => p.nome)).size !== c.elenco.length) erros.push(`${c.nome}: nomes repetidos`);
    for (const p of c.elenco) if (!(p.ovr >= 1 && p.ovr <= 99) || p.ovr > 99) erros.push(`${c.nome}: ${p.nome} com overall ${p.ovr}`);
  }
  return erros;
}

/** Métricas por divisão para acompanhar a estabilidade ao longo das temporadas. */
export function metricas(mundo) {
  const out = {};
  for (const c of mundo.clubes) {
    const m = out[c.divisao] || (out[c.divisao] = { clubes: 0, nivel: 0, idade: 0, tam: 0, jovens: 0, ficticios: 0, n: 0 });
    m.clubes++; m.nivel += nivel(c); m.tam += c.elenco.length;
    for (const p of c.elenco) { m.idade += idadeDe(p, mundo.ano); m.n++; if (p.ficticio) m.ficticios++; if (idadeDe(p, mundo.ano) <= 21) m.jovens++; }
  }
  for (const m of Object.values(out)) { m.nivel = +(m.nivel / m.clubes).toFixed(1); m.idade = +(m.idade / m.n).toFixed(1); m.tam = +(m.tam / m.clubes).toFixed(1); m.pctJovens = +(100 * m.jovens / m.n).toFixed(1); m.pctFicticios = +(100 * m.ficticios / m.n).toFixed(1); delete m.n; delete m.jovens; delete m.ficticios; }
  return out;
}
