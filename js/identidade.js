/**
 * identidade.js — ID ÚNICO E ESTÁVEL DE JOGADOR (lógica pura, sem DOM, sem imports).
 *
 * Por que existe: até aqui disciplina, lesões, energia e escalação eram guardadas pelo NOME do jogador dentro do clube. Com
 * transferências o jogador troca de clube e o nome deixa de ser chave (dois "Marcos Paulo" podem se encontrar). O `id` acompanha
 * o jogador a vida toda: clube, empréstimo, aposentadoria, histórico de gols.
 *
 * Formato do id:
 *   - jogador do JSON com idSportmonks  -> "s<idSportmonks>"        (estável entre coletas)
 *   - jogador do JSON sem idSportmonks  -> "<clube>:<nome>" em minúsculas e sem acento (estável enquanto o JSON não mudar)
 *   - jogador criado no jogo (base, fictício da virada) -> já nasce com id próprio (uid da base / "m2027-Clube-ZAG-123")
 *   - repetido dentro do mesmo conjunto -> ganha sufixo "~2", "~3"...
 * `chaveJ(p)` é o que todo o jogo usa como chave de estado: o id, ou o nome para jogadores muito antigos que ainda não têm id.
 */

/** Minúsculas, sem acento e sem espaços repetidos (parte legível do id). */
export function slug(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
/** Chave de estado do jogador (disciplina, lesão, energia, escalação): id quando há, nome como último recurso. */
export const chaveJ = p => (p && (p.id || p.nome));

/** Id determinístico de um jogador do JSON (sem tratar repetição; ver atribuirIds). */
export function idBase(clubeNome, p) {
  return p.idSportmonks ? 's' + p.idSportmonks : slug(clubeNome) + ':' + slug(p.nome);
}
/**
 * Dá `id` a todo jogador de um JSON { clubes: [{ nome, jogadores }] } que ainda não tem (idempotente: quem já tem id mantém).
 * `usados` (Set) permite garantir unicidade entre VÁRIOS JSONs (Séries A, B e C ao mesmo tempo). Devolve a quantidade de ids novos.
 * O JSON é alterado no lugar; a ordem dos clubes e jogadores define quem leva o sufixo "~2" numa repetição.
 */
export function atribuirIds(json, usados = new Set()) {
  let novos = 0;
  for (const c of json.clubes || []) for (const p of c.jogadores || []) if (p.id) usados.add(p.id);
  for (const c of json.clubes || []) for (const p of c.jogadores || []) {
    if (p.id) continue;
    let id = idBase(c.nome, p);
    if (usados.has(id)) { const b = p.idSportmonks ? slug(c.nome) + ':' + slug(p.nome) : id; id = b; for (let n = 2; usados.has(id); n++) id = b + '~' + n; }
    p.id = id; usados.add(id); novos++;
  }
  return novos;
}
/** Verifica unicidade de ids em listas de clubes ({ elenco | jogadores }). Devolve a lista de ids repetidos (vazia = tudo certo). */
export function idsRepetidos(clubes) {
  const vistos = new Set(), rep = [];
  for (const c of clubes) for (const p of c.elenco || c.jogadores || []) { if (!p.id) { rep.push('sem id: ' + c.nome + '/' + p.nome); continue; } if (vistos.has(p.id)) rep.push(p.id); else vistos.add(p.id); }
  return rep;
}
