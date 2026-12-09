/**
 * potencial.js — Sistema de POTENCIAL e EVOLUÇÃO dos jogadores (lógica pura, sem DOM).
 *
 * Ideia central: o potencial NÃO é uma função fixa de (posição, overall, idade, clube). Cada jogador tem um "talento"
 * oculto (sorteado de forma determinística a partir da identidade dele), então dois atacantes de 19 anos, overall 62,
 * no mesmo clube, podem ter potenciais bem diferentes (ex.: 68 e 84). Como o sorteio é determinístico, o potencial
 * não muda se você recarregar a página; ele só muda por evolução (ver `evoluir`).
 *
 *   potencial = overall + folga
 *   folga     = max(0, folga_base(idade) + dispersão(idade) × talento) + bônus de "joia rara"
 *
 * - folga_base cai com a idade: aos 30+ não há mais espaço para crescer (potencial = overall).
 * - talento ~ Normal(0,1); a dispersão é maior nos jovens, onde a incerteza é maior.
 * - "joia rara": ~5% dos jovens (≤ 23 anos) ganham um bônus grande, em QUALQUER divisão: é o que permite
 *   um garoto de Série C com potencial 85. A chance NÃO depende do clube/divisão; o que muda é o overall atual.
 * - Nunca passa de 99 e nunca fica abaixo do overall.
 *
 * Para o jogador comum (que já está no elenco) o potencial é calculado sob demanda e guardado em `p.pot`.
 */

/* ----------------------------- Constantes ajustáveis ----------------------------- */
export const POT = {
  ANO_PADRAO: 2026,          // ano de referência quando o JSON não diz a temporada
  IDADE_PADRAO: 26,          // quando o jogador não tem data de nascimento
  PROB_JOIA: 0.05,           // chance de "joia rara" entre os jovens
  IDADE_MAX_JOIA: 23,
  JOIA_BONUS: [6, 13],       // faixa do bônus extra de uma joia rara
  IDADE_PICO: 29,            // a partir daqui não há mais crescimento
  IDADE_DECLINIO: 30,        // a partir daqui o overall começa a cair (aos 29 fica estável)
};

/** Folga média (pot − ovr) por idade para um jogador "de talento mediano". Índice = idade; fora da tabela: 0. */
const FOLGA_BASE = { 15: 17, 16: 15, 17: 13, 18: 11, 19: 9, 20: 7.5, 21: 6, 22: 4.8, 23: 3.8, 24: 2.8, 25: 2, 26: 1.3, 27: 0.8, 28: 0.4 };
/** Fração da folga (pot − ovr) que o jogador cresce em uma temporada, por idade. */
const CRESCE = { 15: .30, 16: .30, 17: .28, 18: .26, 19: .24, 20: .22, 21: .20, 22: .18, 23: .16, 24: .14, 25: .12, 26: .10, 27: .08, 28: .06 };

/* ----------------------------- Aleatoriedade determinística ----------------------------- */
/** Hash de string (xmur3) -> semente de 32 bits. */
export function semente(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}
/** PRNG mulberry32: devolve uma função () => [0,1). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** Normal(0,1) por Box-Muller a partir de um gerador uniforme. */
export function normal(r) { let u = 0, v = 0; while (u === 0) u = r(); v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const entre = (r, a, b) => a + (b - a) * r();

/* ----------------------------- Idade e identidade ----------------------------- */
/** Idade em anos na temporada `ano` (usa só o ano de nascimento; sem nascimento, IDADE_PADRAO). */
export function idadeDe(p, ano = POT.ANO_PADRAO) {
  if (typeof p.idade === 'number') return p.idade;
  const y = p.nascimento ? parseInt(String(p.nascimento).slice(0, 4), 10) : NaN;
  return Number.isFinite(y) ? ano - y : POT.IDADE_PADRAO;
}
/** Identidade estável do jogador para o sorteio (id Sportmonks, ou nome + nascimento). */
const chaveDe = p => String(p.idSportmonks || p.uid || (p.nome + '|' + (p.nascimento || '')));

/* ----------------------------- Potencial ----------------------------- */
/**
 * Sorteia o potencial de um jogador. `r` = gerador uniforme; `escala` multiplica a folga (1 = jogador profissional, ~1,8 = garoto da base). Devolve inteiro entre ovr e 99.
 * Usado tanto para o elenco existente (r determinístico pela identidade) quanto para a base (r aleatório da temporada).
 */
export function sortearPotencial(ovr, idade, r, escala = 1) {
  if (idade > 28) return ovr;                                         // sem espaço para crescer
  const b0 = FOLGA_BASE[clamp(idade, 15, 28)] ?? 0, base = b0 * escala;   // escala > 1: garotos da base, que partem de overall bem baixo
  const sigma = 1.2 + b0 * 0.55;                // jovem: dispersão grande (não escala com a base: senão o topo explodiria)
  let folga = base + sigma * normal(r);
  if (idade <= POT.IDADE_MAX_JOIA && r() < POT.PROB_JOIA) folga += entre(r, ...POT.JOIA_BONUS) * Math.min(escala, 1.5);   // joia rara, em qualquer divisão
  folga = Math.max(0, folga);
  return clamp(Math.round(ovr + folga), ovr, 99);
}

/** Potencial do jogador do elenco: usa `p.pot` se já existir; senão sorteia de forma determinística e guarda em `p.pot`. */
export function potencialDe(p, ano = POT.ANO_PADRAO) {
  if (typeof p.pot === 'number') return Math.max(p.pot, p.ovr);
  p.pot = sortearPotencial(p.ovr, idadeDe(p, ano), rng(semente('pot|' + chaveDe(p))));
  return p.pot;
}

/** Rótulo de qualidade do potencial (para a interface). */
export function classePotencial(pot) {
  return pot >= 85 ? 'Craque' : pot >= 78 ? 'Muito alto' : pot >= 70 ? 'Alto' : pot >= 62 ? 'Médio' : 'Baixo';
}

/**
 * Estimativa do olheiro: o usuário NÃO vê o potencial real. A faixa é centrada no potencial verdadeiro mais um erro fixo
 * (determinístico por jogador) e fica mais estreita a cada temporada que o jovem passa na base (conhecê-lo melhora a leitura).
 * `anosNaBase` = 0 na chegada. A incerteza também depende da IDADE: quem já passou do pico não tem mais o que "descobrir"
 * (a partir dos 29 anos a estimativa é exata e igual ao overall) e entre 22 e 28 a faixa é bem mais estreita que nos jovens.
 * `ano` = temporada atual (para calcular a idade pela data de nascimento). Devolve { min, max }.
 */
export function estimativa(p, anosNaBase = 0, ano = POT.ANO_PADRAO) {
  const pot = potencialDe(p, ano), idade = idadeDe(p, ano);
  if (idade >= POT.IDADE_PICO) return { min: pot, max: pot };      // 29+: sem espaço para crescer, o potencial é o próprio overall
  const fatorIdade = idade <= 21 ? 1 : idade <= 24 ? 0.5 : 0.2;       // quanto mais velho, menos incerteza
  const largura = Math.max(2, 10 - 3 * anosNaBase) * fatorIdade;      // 10, 7, 4, 2... (× idade)
  const erro = clamp(normal(rng(semente('est|' + chaveDe(p)))) * largura * 0.35, -largura * 0.6, largura * 0.6);
  const centro = pot + erro;
  return { min: clamp(Math.round(centro - largura / 2), p.ovr, 99), max: clamp(Math.round(centro + largura / 2), p.ovr, 99) };
}

/* ----------------------------- Evolução (uma temporada) ----------------------------- */
/**
 * Evolui o jogador UMA temporada (a idade informada é a idade ANTES do aniversário). Altera `p.ovr` e `p.pot`.
 * - Até o pico: cresce uma fração da folga + ruído (a temporada pode ser ruim: ruído negativo, mas nunca perde overall antes dos 30).
 * - A partir de IDADE_DECLINIO (30): declínio de ~0,4 a 1 ponto por ano, crescente com a idade.
 * - O potencial também oscila um pouco nos jovens (lesão, "explosão"), mas sempre fica ≥ overall.
 * `r` = gerador uniforme. Devolve a variação de overall (inteiro).
 */
export function evoluir(p, idade, r, ano = POT.ANO_PADRAO) {
  const pot = potencialDe(p, ano), antes = p.ovr;
  if (idade >= POT.IDADE_DECLINIO) {
    p.ovr = clamp(p.ovr - Math.round(entre(r, 0.4, 1.0) + (idade - POT.IDADE_DECLINIO) * 0.35), 1, 99);
    p.pot = p.ovr;
  } else if (idade < POT.IDADE_PICO) {
    const f = CRESCE[clamp(idade, 15, 28)] ?? 0, folga = pot - p.ovr;
    const ganho = folga * f + normal(r) * 1.2 * (folga > 0 ? 1 : 0.3);
    p.ovr = clamp(Math.min(pot, p.ovr + Math.max(0, Math.round(ganho))), 1, 99);
    if (idade <= 22) p.pot = clamp(Math.round(pot + normal(r) * 1.2), p.ovr, 99);       // o teto também mexe um pouco nos mais novos
    else p.pot = Math.max(p.ovr, pot);
  } else { p.pot = p.ovr; }                                                             // 29: estável
  return p.ovr - antes;
}

/** Atributos de jogo (os 8 usados pelo motor) acompanham o overall: soma a variação a todos, respeitando 1..99. */
export const ATRIBUTOS = ['forca', 'curva', 'velocidade', 'drible', 'posicionamento', 'marcacao', 'reflexo', 'folego'];
export function ajustarAtributos(p, delta) {
  if (!delta) return;
  for (const a of ATRIBUTOS) if (typeof p[a] === 'number') p[a] = clamp(p[a] + delta, 1, 99);
}
