/**
 * sim-temporadas.mjs — simula N temporadas completas (ligas A/B/C, Copa do Brasil, Libertadores, Sul-Americana, acesso/descenso, premiação,
 * virada e mercado) e confere formato, calendário e equilíbrio. Uso: node ferramentas/sim-temporadas.mjs [N=10]
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { criarMundoJogo, validar, serializar } from '../js/mundo.js';
import { virarTemporada, nivelDivisao } from '../js/virada.js';
import * as MK from '../js/mercado.js';
import { novaTemporada, resultadoDaTemporada, acessoEDescenso, qualificacao, jogosDoEvento, executarEvento, concluirEvento } from '../js/calendario.js';
import { tabelaLiga } from '../js/competicoes.js';
const raiz = join(dirname(fileURLToPath(import.meta.url)), '..'), N = +process.argv[2] || 10;
const ler = f => JSON.parse(readFileSync(join(raiz, f), 'utf8'));
const falhas = []; const ok = (c, m) => { if (!c) { falhas.push(m); console.log('  FALHA:', m); } };
const mundo = criarMundoJogo([{ divisao: 'A', json: ler('brasileirao2026.json') }, { divisao: 'B', json: ler('brasileirao2026-serie-b.json') }, { divisao: 'C', json: ler('brasileirao2026-serie-c.json') }], 2026, 'Flamengo', [ler('libertadores2026.json'), ler('sulamericana2026.json')]);
console.log('Estrangeiros no mundo:', mundo.estrangeiros.length, '| países:', [...new Set(mundo.estrangeiros.map(e => e.pais))].length);
let quali = null; const camp = { A: {}, B: {}, C: {}, copa: {}, lib: {}, sul: {} }, libBR = [], sulBR = [];
const f1 = x => (Math.round(x * 10) / 10).toFixed(1);
for (let t = 0; t < N; t++) {
  const temp = novaTemporada(mundo, quali), ano = mundo.ano;
  // ---- estrutura inicial ----
  ok(temp.lib.etapas[0].ties.length === 3, `${ano}: Lib Fase 1 com 3 confrontos (${temp.lib.etapas[0].ties.length})`);
  ok(temp.sul.etapas[0].ties.length === 16, `${ano}: Sul Fase 1 com 16 confrontos (${temp.sul.etapas[0].ties.length})`);
  ok(temp.copa.etapas[0].ties.length === 28, `${ano}: Copa Fase 1 com 28 confrontos (${temp.copa.etapas[0].ties.length})`);
  // ---- conflito de datas: nenhum clube em dois jogos no mesmo (semana, período) ----
  const agenda = new Map();
  while (temp.eventos[temp.idx]) {
    const ev = temp.eventos[temp.idx], key = `${ev.sem}${ev.per}`, jogos = [...jogosDoEvento(temp, ev)];
    executarEvento(temp, ev); concluirEvento(temp, ev);
    const usados = agenda.get(key) || new Set();
    for (const j of jogos) for (const c of [j.h, j.a]) { if (usados.has(c)) ok(false, `${ano}: ${c} joga duas vezes em ${key}`); usados.add(c); }
    agenda.set(key, usados); temp.idx++;
  }
  const res = resultadoDaTemporada(temp);
  // ---- estrutura final ----
  for (const k of ['copa', 'lib', 'sul']) { ok(!!temp[k].campeao, `${ano}: ${k} tem campeão`); ok(!temp[k].aguardando, `${ano}: ${k} não ficou esperando`); }
  const gl = temp.lib.etapas.find(e => e.id === 'grupos'), gs = temp.sul.etapas.find(e => e.id === 'grupos');
  ok(gl && gl.grupos.length === 8 && gl.grupos.every(g => g.nomes.length === 4), `${ano}: Lib 8 grupos de 4`);
  ok(gs && gs.grupos.length === 8 && gs.grupos.every(g => g.nomes.length === 4), `${ano}: Sul 8 grupos de 4`);
  const nomesLib = new Set(gl.grupos.flatMap(g => g.nomes)); ok(nomesLib.size === 32, `${ano}: Lib 32 clubes distintos nos grupos`);
  const nomesSul = new Set(gs.grupos.flatMap(g => g.nomes)); ok(nomesSul.size === 32, `${ano}: Sul 32 clubes distintos nos grupos`);
  ok([...nomesSul].every(n => !nomesLib.has(n)), `${ano}: nenhum clube em grupos da Lib e da Sul ao mesmo tempo`);
  const conf = g => { const c = {}; for (const n of g.nomes) c[temp.paises[n]] = (c[temp.paises[n]] || 0) + 1; return Object.values(c).some(v => v > 1); };
  ok(gl.grupos.filter(conf).length === 0, `${ano}: Lib sem clubes do mesmo país no grupo (${gl.grupos.filter(conf).length} grupos)`);
  ok(gs.grupos.filter(conf).length <= 1, `${ano}: Sul quase sem mesmo país no grupo (${gs.grupos.filter(conf).length})`);
  for (const d of ['A', 'B', 'C']) { const tb = tabelaLiga(temp.ligas[d].nomes, temp.ligas[d].fx.flat()); ok(tb.every(l => l.J === 38), `${ano}: Série ${d} todos com 38 jogos`); }
  const pl = temp.lib.etapas.map(e => `${e.id}:${e.tipo === 'grupos' ? 32 : e.ties.length}`).join(' '), ps = temp.sul.etapas.map(e => `${e.id}:${e.tipo === 'grupos' ? 32 : e.ties.length}`).join(' ');
  if (t === 0) { console.log('Etapas Lib :', pl); console.log('Etapas Sul :', ps); console.log('Etapas Copa:', temp.copa.etapas.map(e => `${e.id}:${e.ties.length}`).join(' ')); }
  // ---- estatísticas ----
  for (const [k, v] of [['A', res.campeoes.A], ['B', res.campeoes.B], ['C', res.campeoes.C], ['copa', res.campeoes.copa], ['lib', res.campeoes.lib], ['sul', res.campeoes.sul]]) camp[k][v] = (camp[k][v] || 0) + 1;
  libBR.push(temp.paises[res.campeoes.lib] === 'brazil'); sulBR.push(temp.paises[res.campeoes.sul] === 'brazil');
  const forcaA = Object.fromEntries(mundo.clubes.filter(c => c.divisao === 'A').map(c => [c.nome, temp.forcas[c.nome].ovr])), rankA = Object.keys(forcaA).sort((a, b) => forcaA[b] - forcaA[a]);
  const posChamp = rankA.indexOf(res.campeoes.A) + 1;
  console.log(`${ano}: A ${res.campeoes.A} (força #${posChamp}) | B ${res.campeoes.B} | C ${res.campeoes.C} | Copa ${res.campeoes.copa} | Lib ${res.campeoes.lib} | Sul ${res.campeoes.sul}`);
  // ---- premiação, acesso/descenso, virada e mercado ----
  const prem = MK.premiarTemporada(mundo, res);
  quali = qualificacao(res.classificacao.A, res.campeoes.copa);
  const ac = acessoEDescenso(mundo, res.classificacao);
  for (const d of ['A', 'B', 'C']) ok(mundo.clubes.filter(c => c.divisao === d).length === 20, `${ano}: Série ${d} com 20 clubes após acessos`);
  ok(ac.sobemParaA.every(n => mundo.clubes.find(c => c.nome === n).divisao === 'A'), `${ano}: promovidos estão na A`);
  MK.encerrarEmprestimos(mundo); MK.virarContratos(mundo, new Set(mundo.clubes.find(c => !c.bot).elenco.map(p => p.nome)));
  virarTemporada(mundo); MK.sanearEmprestimos(mundo); MK.completarContratos(mundo); MK.novaTemporadaFinanceira(mundo);
  MK.janelaBots(mundo, { nome: 'principal' }); MK.janelaBots(mundo, { nome: 'meio', maxCompras: 2 });
}
console.log('\n=== Campeões em', N, 'temporadas ===');
for (const [k, v] of Object.entries(camp)) console.log(k.padEnd(5), Object.entries(v).sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n} ${c}`).join(', '));
console.log(`Libertadores: ${libBR.filter(Boolean).length}/${N} títulos de brasileiros | Sul-Americana: ${sulBR.filter(Boolean).length}/${N}`);
const niv = ['A', 'B', 'C'].map(d => f1(nivelDivisao(mundo, d))).join(' / '); console.log('Nível das divisões no fim:', niv);
const kb = JSON.stringify(serializar(mundo)).length / 1e6; console.log(`Mundo serializado: ${f1(kb)} MB`);
console.log(falhas.length ? '\nFALHAS: ' + falhas.length : '\nTUDO OK'); process.exit(falhas.length ? 1 : 0);
