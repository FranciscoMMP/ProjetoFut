/**
 * teste-carreira.mjs — o orquestrador da carreira (carreira.js): jogos do usuário, ida/volta, pênaltis em campo, ano completo, virada,
 * várias temporadas, salvar/carregar no meio do ano. Uso: node ferramentas/teste-carreira.mjs
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as C from '../js/carreira.js';
import { validar } from '../js/mundo.js';
import { validarMundo } from '../js/virada.js';
import { tabelaDaLiga } from '../js/competicoes.js';
const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const ler = f => JSON.parse(readFileSync(join(raiz, f), 'utf8'));
const falhas = []; const ok = (c, m) => { console.log((c ? '  ok    ' : '  FALHA ') + m); if (!c) falhas.push(m); };
const semNomes = l => l.filter(e => !e.includes('nomes repetidos'));   // homônimos reais (ids diferentes) são aceitos
const ligas = () => [{ divisao: 'A', json: ler('brasileirao2026.json') }, { divisao: 'B', json: ler('brasileirao2026-serie-b.json') }, { divisao: 'C', json: ler('brasileirao2026-serie-c.json') }];
const conmebol = () => [ler('libertadores2026.json'), ler('sulamericana2026.json')];
const nomeC = ler('brasileirao2026-serie-c.json').clubes[3].nome, nomeA = ler('brasileirao2026.json').clubes[0].nome;

/* ---------- 1) Primeiro jogo, idempotência e descrição ---------- */
let c = C.nova({ ligas: ligas(), conmebol: conmebol(), usuario: nomeC });
ok(c.mundo.usuario === nomeC && !C.clubeUsuario(c).bot && C.divisaoUsuario(c) === 'C', `${nomeC} (Série C) é o clube do usuário e não é bot`);
const d1 = C.proximoJogo(c), d1b = C.proximoJogo(c);
ok(d1 && d1b && d1.jogo === d1b.jogo && d1.idx === d1b.idx, 'proximoJogo é idempotente');
ok(d1.comp === 'copa' && d1.etapa === 'fase1' && !d1.dois && d1.decisivo && d1.agregado && d1.rotulo.includes('Primeira fase'), `1º jogo: ${d1.rotulo} contra ${d1.adversario} (${d1.casa ? 'em casa' : 'fora'})`);
ok(d1.jogo.hg === null && c.temp.copa.etapas[0].ties.filter(t => t.jogos[0].hg !== null).length === 27, 'os outros 27 jogos da data já foram simulados e o do usuário ficou reservado');

/* ---------- 2) Pênaltis decididos em campo valem no confronto ---------- */
const tie = c.temp.copa.etapas[0].ties.find(t => t.jogos[0] === d1.jogo);
const eu = c.usuario, ele = d1.adversario;
C.prepararUsuario(c); const e0 = JSON.stringify(c.mundo.saude.energia);
C.prepararUsuario(c); ok(JSON.stringify(c.mundo.saude.energia) === e0, 'prepararUsuario é idempotente (não recupera duas vezes)');
const idsEu = C.clubeUsuario(c).elenco.slice(0, 11).map(p => p.id), energia = Object.fromEntries(idsEu.map(id => [id, 55]));
C.resolverJogoUsuario(c, { hg: 1, ag: 1, g: [[30, 'h', 'A'], [70, 'a', 'B']], pen: { eu: 3, ele: 5 }, energia, cartoes: [{ id: idsEu[0], nome: 'x', am: 1, verm: false }] });
ok(c.temp.idx === 1 && c.pend === null, 'depois do resultado o calendário avança');
ok(tie.vencedor === ele && tie.perdedor === eu && JSON.stringify(tie.pen).length > 0 && c.temp.copa.res[eu] === 'fase1', `empate 1x1 e pênaltis 3x5 em campo: ${ele} passa, ${eu} cai na ${c.temp.copa.res[eu]}`);
ok(c.mundo.saude.energia[idsEu[0]] === 55 && c.mundo.saude.ultimo[eu] !== undefined && c.mundo.saude.disc[idsEu[0]].am === 1, 'energia final, dia do jogo e cartão do usuário ficaram no mundo');

/* ---------- 3) Ano inteiro, com mistura de simulação e resultados "de campo" ---------- */
let n = 1, nCampo = 0, partidas = [];
for (let d; (d = C.proximoJogo(c)); n++) {
  partidas.push(d.rotulo);
  if (d.liga && n % 5 === 0) { const gH = d.casa ? 2 : 1, gA = d.casa ? 1 : 1; C.resolverJogoUsuario(c, { hg: gH, ag: gA, g: [], externo: true }); nCampo++; }
  else C.simularJogoUsuario(c);
}
ok(C.emFimDeAno(c) && !c.pend, 'o ano acabou e nada ficou pendente');
const ligaJ = partidas.filter(r => r.includes('Série C · Rodada')).length;
ok(ligaJ === 38, `o usuário jogou as 38 rodadas da Série C (jogos de campo: ${nCampo}); partidas no ano: ${partidas.length}`);
ok(partidas.length === 38 + partidas.filter(r => !r.includes('Série C') && !r.includes('Primeira fase')).length, 'cada confronto de copa entrou na lista uma vez');
const tb = tabelaDaLiga(c.temp.ligas.C); ok(tb.every(l => l.J === 38), 'Série C: todos com 38 jogos');
const meus = c.temp.ligas.C.fx.flat().filter(j => j.h === eu || j.a === eu); ok(meus.length === 38 && meus.every(j => j.hg !== null), 'todos os jogos do usuário na liga têm placar');

/* ---------- 4) Virada de ano ---------- */
const anoAntes = c.mundo.ano, posicao = C.posicaoUsuario(c);
let falhouAntes = false; try { C.iniciarTemporada(c); } catch { falhouAntes = true; } ok(falhouAntes, 'iniciarTemporada sem encerrar antes é recusado');
const rel = C.encerrarTemporada(c);
ok(c.fase === 'entretempo' && c.mundo.ano === anoAntes + 1 && c.historico.length === 1, 'fase entre temporadas e ano avançado');
ok(c.historico[0].divisao === 'C' && c.historico[0].posicao === posicao && c.historico[0].premio >= 0, `histórico: ${c.historico[0].ano}, Série C, ${posicao}º, movimento ${c.historico[0].movimento}`);
ok(['A', 'B', 'C'].every(d => c.mundo.clubes.filter(x => x.divisao === d).length === 20), 'três divisões com 20 clubes');
ok(semNomes(validarMundo(c.mundo)).length === 0 && validar(c.mundo, 22).length === 0, 'mundo válido depois da virada');
ok(C.proximoJogo(c) === null, 'sem jogos enquanto está entre temporadas');
C.iniciarTemporada(c); ok(c.fase === 'jogando' && c.temp.ano === anoAntes + 1 && c.temp.idx === 0 && Object.keys(c.mundo.saude.les).length === 0, 'nova temporada começa com todos curados');

/* ---------- 5) Salvar e carregar no meio do ano: o futuro é idêntico ---------- */
const meio = c; while (meio.temp.eventos[meio.temp.idx].sem < 20) { if (!C.proximoJogo(meio)) break; C.simularJogoUsuario(meio); }
const d5 = C.proximoJogo(meio), txt = JSON.stringify(C.exportar(meio)), c2 = C.importar(JSON.parse(txt));
ok(txt.length < 12e6, `save da carreira: ${(txt.length / 1e6).toFixed(1)} MB (antes de comprimir)`);
const d5b = C.proximoJogo(c2); ok(d5b && d5b.rotulo === d5.rotulo && d5b.adversario === d5.adversario && d5b.dia === d5.dia, 'a carreira carregada continua na MESMA partida pendente');
C.simularAno(meio); C.simularAno(c2);
const fim = x => JSON.stringify(['A', 'B', 'C'].map(d => tabelaDaLiga(x.temp.ligas[d]).map(l => l.nome + l.P)));
ok(fim(meio) === fim(c2), 'o resto do ano dá exatamente o mesmo resultado na carreira original e na carregada');
ok(c2.temp.copa.campeao === meio.temp.copa.campeao && c2.temp.lib.campeao === meio.temp.lib.campeao && c2.temp.sul.campeao === meio.temp.sul.campeao, 'campeões das copas iguais');

/* ---------- 6) Várias temporadas com um clube da Série A ---------- */
c = C.nova({ ligas: ligas(), conmebol: conmebol(), usuario: nomeA });
const divs = [], moves = new Set(); let jogos = 0;
for (let t = 0; t < 8; t++) {
  const antes = C.divisaoUsuario(c); jogos += C.simularAno(c); C.encerrarTemporada(c); divs.push(antes + '→' + C.divisaoUsuario(c)); moves.add(c.historico.at(-1).movimento); C.iniciarTemporada(c);
  ok(['A', 'B', 'C'].every(d => c.mundo.clubes.filter(x => x.divisao === d).length === 20) && semNomes(validarMundo(c.mundo)).length === 0, `temporada ${c.historico[t].ano}: ${c.historico[t].posicao}º na Série ${antes}, movimento ${c.historico[t].movimento || 'nenhum'}; mundo válido`);
}
const ids = c.mundo.clubes.flatMap(x => x.elenco.map(p => p.id)); ok(new Set(ids).size === ids.length, 'ids de jogador continuam únicos depois de 8 anos');
console.log('  trajetória:', divs.join(' | '), '| jogos do usuário:', jogos);
ok(jogos > 8 * 40, 'o usuário jogou liga e copas todos os anos');
console.log(falhas.length ? `\nFALHAS: ${falhas.length}` : '\nTUDO OK'); process.exit(falhas.length ? 1 : 0);
