/** teste-mundo.mjs — ids estáveis/únicos, serialização, migração e tamanho do save. Uso: node ferramentas/teste-mundo.mjs [temporadas=10] */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { criarMundoJogo, garantirIds, indexar, achar, serializar, desserializar, validar, ligaJSON } from '../js/mundo.js';
import { virarTemporada } from '../js/virada.js';
import * as MK from '../js/mercado.js';
const raiz = join(dirname(fileURLToPath(import.meta.url)), '..'), N = +process.argv[2] || 10;
const ler = f => JSON.parse(readFileSync(join(raiz, f), 'utf8'));
const falhas = []; const ok = (c, m) => { if (!c) { falhas.push(m); console.log('  FALHA:', m); } };
const ligas = () => [{ divisao: 'A', json: ler('brasileirao2026.json') }, { divisao: 'B', json: ler('brasileirao2026-serie-b.json') }, { divisao: 'C', json: ler('brasileirao2026-serie-c.json') }];
const usuario = 'Flamengo';

const m1 = criarMundoJogo(ligas(), 2026, usuario), m2 = criarMundoJogo(ligas(), 2026, usuario);
console.log('Mundo criado:', m1.clubes.length, 'clubes,', m1.clubes.reduce((s, c) => s + c.elenco.length, 0), 'jogadores no elenco,', m1.clubes.reduce((s, c) => s + c.base.length, 0), 'na base');
ok(validar(m1, 18).length === 0, 'validar: ' + validar(m1).slice(0, 3));
const ids1 = [...indexar(m1).keys()].sort(), ids2 = [...indexar(m2).keys()].sort();
ok(ids1.join() === ids2.join(), 'ids determinísticos entre duas criações');
console.log('ids de exemplo:', ids1.slice(0, 2).join(', '), '|', ids1.filter(i => i.includes(':')).slice(0, 2).join(', '));

// Estabilidade: um jogador mantém o id ao mudar de clube
const idx = indexar(m1), alvo = m1.clubes[3].elenco[5], antes = alvo.id;
const dest = m1.clubes[10]; MK.executarTransferencia(m1, dest, alvo, m1.clubes[3], 1, 1, 'teste');
ok(achar(m1, antes) && achar(m1, antes).clube === dest, 'jogador mantém id após transferência');

// Roundtrip
const o = serializar(m1), json = JSON.stringify(o), gz = gzipSync(json);
console.log(`Save inicial: ${(json.length / 1e6).toFixed(2)} MB JSON, ${(gz.length / 1e6).toFixed(2)} MB gzip`);
const m3 = desserializar(JSON.parse(json)); ok(m3 && validar(m3, 18).length === 0, 'roundtrip válido');
ok(desserializar({ v: 99, clubes: [], livres: [] }) === null, 'versão futura rejeitada');
ok(desserializar({}) === null, 'lixo rejeitado');
// save sem ids (formato antigo) recebe ids
const velho = JSON.parse(json); for (const c of velho.clubes) for (const p of c.elenco) delete p.id; const m4 = desserializar(velho); ok(m4 && validar(m4, 18).length === 0, 'save sem ids é consertado');
// visão por divisão
const jA = ligaJSON(m1, 'A'); ok(jA.clubes.length === 20 && jA.clubes[0].jogadores === m1.clubes.filter(c => c.divisao === 'A')[0].elenco, 'ligaJSON A compartilha os objetos');

// Temporadas: ids continuam únicos, jogadores existentes não mudam de id
const pegar = () => new Map([...indexar(m1)].map(([id, v]) => [id, v.p.nome]));
const ini = pegar();
for (let t = 0; t < N; t++) {
  MK.encerrarEmprestimos(m1); MK.virarContratos(m1, new Set(m1.clubes.find(c => !c.bot).elenco.map(p => p.nome)));
  virarTemporada(m1); MK.sanearEmprestimos(m1); MK.completarContratos(m1); MK.novaTemporadaFinanceira(m1);
  MK.janelaBots(m1, { nome: 'principal' }); const n = garantirIds(m1);
  const e = validar(m1).filter(x => !x.startsWith('Série') || true);
  ok(e.length === 0 || e.every(x => x.includes('jogadores')), `temporada ${t + 1}: ${e.slice(0, 2)}`);
  if (n) console.log(`  temporada ${t + 1}: garantirIds consertou ${n}`);
}
const fim = pegar(); let mudou = 0; for (const [id, nome] of ini) if (fim.has(id) && fim.get(id) !== nome) mudou++;
ok(mudou === 0, 'mesmo id sempre aponta o mesmo jogador (' + mudou + ' divergências)');
const sobreviventes = [...ini.keys()].filter(i => fim.has(i)).length;
console.log(`Após ${N} temporadas: ${fim.size} jogadores no mundo, ${sobreviventes} dos ${ini.size} iniciais ainda existem (mesmo id)`);
const j2 = JSON.stringify(serializar(m1)); console.log(`Save após ${N} temporadas: ${(j2.length / 1e6).toFixed(2)} MB JSON, ${(gzipSync(j2).length / 1e6).toFixed(2)} MB gzip`);
console.log(falhas.length ? '\nFALHAS: ' + falhas.length : '\nTUDO OK'); process.exit(falhas.length ? 1 : 0);
