/**
 * mundo.js — ESTADO ÚNICO DO MODO CARREIRA (lógica pura, sem DOM).
 *
 * O "mundo" é a fonte da verdade de tudo que persiste entre temporadas: clubes das Séries A/B/C com elenco, base, finanças,
 * jogadores livres, ano e clube do usuário. O campeonato em andamento (Liga.S) e as copas são camadas por cima dele.
 *   - criarMundoJogo(): monta o mundo a partir dos JSONs (ids estáveis, finanças iniciais).
 *   - garantirIds(): varre o mundo e dá id a todo jogador criado pelo jogo (base, fictícios) e conserta repetições.
 *   - indexar()/achar(): localiza qualquer jogador por id em O(1).
 *   - serializar()/desserializar(): formato de save versionado, com cadeia de migrações (v1 -> v2 -> ...).
 *   - ligaJSON(): visão { clubes:[{nome,jogadores}] } de uma divisão, no formato que o campeonato (Elenco.montar) já entende.
 */
import { criarMundo } from './virada.js';
import { iniciarFinancas } from './mercado.js';
import { atribuirIds } from './identidade.js';
import { forcaDeElenco } from './competicoes.js';
import { novaSaude } from './saude.js';

/** Versão do formato do mundo salvo. Ao mudar a estrutura: some 1 aqui e acrescente a migração em MIGRACOES. */
export const VERSAO_MUNDO = 1;

/** Migrações: MIGRACOES[n] converte o formato n no formato n+1 (altera o objeto no lugar). */
export const MIGRACOES = {
  // 1: o => { ...  }   (exemplo: quando existir a versão 2)
};

/** Todos os jogadores do mundo, com o clube e o "balde" onde estão ('elenco' | 'base' | 'livres'). */
function* todos(mundo) {
  for (const c of mundo.clubes) { for (const p of c.elenco) yield [p, c, 'elenco']; for (const p of c.base || []) yield [p, c, 'base']; }
  for (const p of mundo.livres || []) yield [p, null, 'livres'];
}

/**
 * Clubes sul-americanos de fora do Brasil (Libertadores/Sul-Americana) em forma enxuta: { nome, pais, atk, def, ovr } (a força vem do elenco real
 * do JSON; o elenco completo é lido do JSON quando uma partida do usuário contra eles for jogada em campo). Dedupe por nome.
 */
/**
 * Os overalls dos JSONs são medidos dentro de cada liga (a coleta não os põe na mesma régua): os elencos sul-americanos saem ~5 a 10 pontos
 * abaixo dos brasileiros. Este bônus (em pontos de overall) recoloca cada país na régua do Brasileirão para as copas, de modo que clubes
 * argentinos e uruguaios sejam candidatos reais ao título e os bolivianos/venezuelanos continuem azarões. Ajuste aqui para mudar o equilíbrio.
 */
export const AJUSTE_FORCA_PAIS = { argentina: 6, uruguay: 5, colombia: 5, ecuador: 5, chile: 4, paraguay: 4, peru: 4, bolivia: 3, venezuela: 3 };

export function resumirEstrangeiros(jsons) {
  const vistos = new Map();
  for (const j of jsons) for (const c of j.clubes || []) {
    if (c.pais === 'brazil' || vistos.has(c.nome)) continue;
    const f = forcaDeElenco(c.jogadores), b = AJUSTE_FORCA_PAIS[c.pais] || 0, r1 = x => Math.round((x + b) * 10) / 10;
    vistos.set(c.nome, { nome: c.nome, pais: c.pais, atk: r1(f.atk), def: r1(f.def), ovr: r1(f.ovr) });
  }
  return [...vistos.values()];
}

/** Cria o mundo da carreira. `ligas` = [{ divisao, json }]; os JSONs recebem ids estáveis. `conmebol` = JSONs da Libertadores/Sul-Americana (opcional). */
export function criarMundoJogo(ligas, ano = 2026, usuario = null, conmebol = []) {
  const usados = new Set();
  for (const l of ligas) atribuirIds(l.json, usados);
  const mundo = criarMundo(ligas, ano, usuario);
  iniciarFinancas(mundo);
  mundo.estrangeiros = resumirEstrangeiros(conmebol);
  mundo.saude = novaSaude();                                                // energia, lesões e cartões dos 60 clubes (por id de jogador)
  mundo.v = VERSAO_MUNDO; mundo.seqId = 0;
  garantirIds(mundo);
  return mundo;
}

/**
 * Garante que todo jogador tenha id ÚNICO. Quem não tem recebe "g<ano>-<n>" (n cresce em mundo.seqId, nunca reutilizado);
 * repetido (cópia acidental) é renumerado, exceto a primeira ocorrência. Devolve quantos ids foram dados/consertados.
 */
export function garantirIds(mundo) {
  const vistos = new Set(); let n = 0;
  mundo.seqId = mundo.seqId || 0;
  for (const [p] of todos(mundo)) {
    if (!p.id && p.uid) p.id = p.uid;                                        // jogador da base: o uid já é um id estável
    if (!p.id || vistos.has(p.id)) { do { p.id = `g${mundo.ano}-${++mundo.seqId}`; } while (vistos.has(p.id)); n++; }
    vistos.add(p.id);
  }
  return n;
}

/** Índice id -> { p, clube (objeto ou null), balde }. Reconstruir depois de transferências em massa (virada, janela). */
export function indexar(mundo) {
  const m = new Map();
  for (const [p, c, balde] of todos(mundo)) m.set(p.id, { p, clube: c, balde });
  return m;
}
/** Busca um jogador por id (varredura; use indexar() para muitas buscas). */
export function achar(mundo, id) {
  for (const [p, c, balde] of todos(mundo)) if (p.id === id) return { p, clube: c, balde };
  return null;
}

/** Visão de uma divisão no formato do campeonato: { campeonato, clubes: [{ nome, jogadores }] }. Os jogadores são os MESMOS objetos do mundo. */
export function ligaJSON(mundo, divisao, titulo = '') {
  return { campeonato: titulo || `Série ${divisao} ${mundo.ano}`, clubes: mundo.clubes.filter(c => c.divisao === divisao).map(c => ({ nome: c.nome, jogadores: c.elenco })) };
}

/** Objeto simples e seguro para JSON (cópia profunda); remove campos de exibição que não devem ir para o disco. (`folego` é um atributo REAL do jogador: fica.) */
export function serializar(mundo) {
  const o = JSON.parse(JSON.stringify(mundo, (k, v) => (k === 'nomeFalado' || k === 'rot' || k === 'slotKey' || k === 'slotPos' || k === 'vaga' || k === 'num' ? undefined : v)));
  o.v = VERSAO_MUNDO; o.salvoEm = Date.now();
  return o;
}

/** Lê um mundo salvo, aplicando as migrações necessárias. Devolve null se for inválido ou de uma versão FUTURA. */
export function desserializar(o) {
  if (!o || typeof o !== 'object' || !Array.isArray(o.clubes) || !Array.isArray(o.livres)) return null;
  let v = o.v || 1;
  if (v > VERSAO_MUNDO) return null;
  while (v < VERSAO_MUNDO) { const f = MIGRACOES[v]; if (!f) return null; f(o); v++; o.v = v; }
  garantirIds(o);
  if (!o.saude) o.saude = novaSaude();
  return o;
}

/** Confere a integridade: ids únicos, clubes com `minElenco`+ jogadores, divisões com 20 clubes. Lista vazia = ok. */
export function validar(mundo, minElenco = 22) {
  const erros = [], vistos = new Set();
  for (const [p, c, b] of todos(mundo)) { if (!p.id) erros.push(`sem id: ${p.nome}`); else if (vistos.has(p.id)) erros.push(`id repetido: ${p.id}`); vistos.add(p.id); }
  for (const d of new Set(mundo.clubes.map(c => c.divisao))) { const n = mundo.clubes.filter(c => c.divisao === d).length; if (n !== 20) erros.push(`Série ${d} com ${n} clubes`); }
  for (const c of mundo.clubes) if (c.elenco.length < minElenco) erros.push(`${c.nome} com ${c.elenco.length} jogadores`);
  return erros;
}
