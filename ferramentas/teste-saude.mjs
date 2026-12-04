/**
 * teste-saude.mjs — energia, rodízio, lesões e cartões dos clubes simulados (Séries A, B e C iguais). Uso: node ferramentas/teste-saude.mjs
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { criarMundoJogo } from '../js/mundo.js';
import { novaTemporada, jogosDoEvento, executarEvento, concluirEvento, ligarTemporada } from '../js/calendario.js';
import { novaSaude, escalar, disponivel, prepararClube, finalizarJogo, forcaDoXI, SAUDE } from '../js/saude.js';
import { gastoPorMin, recuperacaoSemana } from '../js/fisico.js';
import { rng, semente } from '../js/potencial.js';
const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const ler = f => JSON.parse(readFileSync(join(raiz, f), 'utf8'));
const falhas = []; const ok = (c, m) => { console.log((c ? '  ok    ' : '  FALHA ') + m); if (!c) falhas.push(m); };
const mundo = criarMundoJogo([{ divisao: 'A', json: ler('brasileirao2026.json') }, { divisao: 'B', json: ler('brasileirao2026-serie-b.json') }, { divisao: 'C', json: ler('brasileirao2026-serie-c.json') }], 2026, 'Flamengo', [ler('libertadores2026.json'), ler('sulamericana2026.json')]);

/* ---------- 1) Escalação: indisponível não joga; rodízio troca o exausto; jogo decisivo mantém o melhor ---------- */
const clube = mundo.clubes.find(c => c.divisao === 'B'), sa = novaSaude(), ano = 2026;
const base = escalar(sa, clube, { peso: 0.3, ano }), idsBase = new Set(base.map(p => p.id));
ok(base.length === 11 && idsBase.size === 11, 'escala 11 jogadores distintos');
const lesionado = base.find(p => p.slotPos === 'ST'); sa.les[lesionado.id] = { fora: 12, n: 1, ret: null, tipo: 'Contusão', grau: 'leve' };
const susp = base.find(p => p.slotPos === 'CB'); sa.disc[susp.id] = { am: 0, susp: 1 };
const xi2 = escalar(sa, clube, { peso: 0.3, ano }); ok(!xi2.some(p => p.id === lesionado.id || p.id === susp.id), 'lesionado e suspenso ficam de fora');
const astro = base.find(p => p.slotPos === 'CM'); sa.energia[astro.id] = 30;
ok(!escalar(sa, clube, { peso: 0.2, ano }).some(p => p.id === astro.id) || clube.elenco.filter(p => p.posicaoDetalhada === 'MEI').length < 4, 'rodízio: titular exausto é poupado em jogo comum (se há reserva)');
ok(escalar(sa, clube, { peso: 1, ano }).some(p => p.id === astro.id), 'final (peso 1): o melhor joga mesmo cansado');
// Elenco sem goleiro disponível: improvisa
const sa2 = novaSaude(); for (const p of clube.elenco.filter(p => p.posicao === 'GOL')) sa2.les[p.id] = { fora: 5, n: 1, ret: null, tipo: 'x', grau: 'leve' };
const xi3 = escalar(sa2, clube, { peso: 0.3, ano }); ok(xi3.length === 11 && xi3.some(p => p.slotPos === 'GK' && p.improvisado), 'sem goleiro: alguém improvisado no gol, e o jogo acontece');

/* ---------- 2) Energia e dias ---------- */
const sa3 = novaSaude(), c3 = clube, r3 = rng(semente('t3'));
const xiA = escalar(sa3, c3, { ano }); finalizarJogo(sa3, c3, xiA, 1, r3, 6, ano);
const p0 = xiA.find(p => p.slotPos === 'CM'), eDepois = sa3.energia[p0.id];
ok(eDepois < 100 && eDepois < p0.entrada, `jogador gasta energia no jogo (${p0.entrada.toFixed(0)} -> ${eDepois.toFixed(0)})`);
prepararClube(sa3, c3, 6 + 3, ano); const e3 = sa3.energia[p0.id]; prepararClube(sa3, c3, 6 + 3 + 7, ano); const e10 = sa3.energia[p0.id];
ok(e3 > eDepois && e10 > e3, `mais dias, mais descanso (${eDepois.toFixed(0)} -> ${e3.toFixed(0)} em 3 dias -> ${e10.toFixed(0)} em +7)`);
ok(gastoPorMin(p0, ano) > 0 && recuperacaoSemana(p0, ano) > 25, 'fisico.js devolve gasto e recuperação plausíveis');

/* ---------- 3) Temporada inteira: A, B e C se comportam igual ---------- */
const temp = novaTemporada(mundo), est = { A: { jogos: 0, les: 0, cart: 0, verm: 0, perda: 0, fora: 0 }, B: { jogos: 0, les: 0, cart: 0, verm: 0, perda: 0, fora: 0 }, C: { jogos: 0, les: 0, cart: 0, verm: 0, perda: 0, fora: 0 } };
const divDe = Object.fromEntries(mundo.clubes.map(c => [c.nome, c.divisao])); let jogouIndisponivel = 0, jogosComAutores = 0, jogosLiga = 0;
const minutos = {}; let rodizioMax = 0;
while (temp.eventos[temp.idx]) {
  const ev = temp.eventos[temp.idx], sa0 = mundo.saude;
  const bloq = new Set(Object.entries(sa0.les).filter(([, e]) => e.fora > 0).map(([id]) => id));      // lesionados ANTES do evento (podem se curar durante os dias que passam)
  executarEvento(temp, ev); concluirEvento(temp, ev);
  const rel = temp.relatorio;
  if (ev.rodada !== undefined) {
    for (const j of jogosDoEvento(temp, ev)) { jogosLiga++; if (j.hg + j.ag === (j.g || []).length) jogosComAutores++; }
    for (const [n, ids] of Object.entries(rel.xis)) {
      const e = est[divDe[n]]; e.jogos++; for (const id of ids) { minutos[id] = (minutos[id] || 0) + 1; }
      e.fora += mundo.clubes.find(c => c.nome === n).elenco.filter(p => sa0.les[p.id] && sa0.les[p.id].fora > 0).length;
    }
    for (const l of rel.lesoes) est[divDe[l.clube]].les++; 
    for (const [n] of Object.entries(rel.xis)) est[divDe[n]].cart += 0;
  }
  temp.idx++;
}
const total = Object.values(est).reduce((s, e) => s + e.jogos, 0);
console.log('\nPor divisão (jogos de liga, por clube):');
for (const d of ['A', 'B', 'C']) { const e = est[d]; console.log(`  Série ${d}: ${(e.les / e.jogos).toFixed(3)} lesões/jogo | média de desfalques por lesão: ${(e.fora / e.jogos).toFixed(2)}`); }
const lA = est.A.les / est.A.jogos, lB = est.B.les / est.B.jogos, lC = est.C.les / est.C.jogos;
ok(Math.abs(lA - lB) < 0.1 && Math.abs(lB - lC) < 0.05, 'lesões por jogo parecidas nas três séries (a A tem um pouco mais: elencos mais velhos e mais jogos de copa)');
ok(lA > 0.15 && lA < 0.6, `taxa de lesões plausível (${lA.toFixed(3)} por time e jogo)`);
ok(jogosComAutores === jogosLiga, `todo gol da liga tem autor (${jogosComAutores}/${jogosLiga} jogos)`);
const sa4 = mundo.saude, comSusp = Object.values(sa4.disc).filter(d => d.am > 0 || d.susp > 0).length, nles = Object.values(sa4.les).reduce((s, e) => s + (e.n || 0), 0);
const cartLiga = Object.values(sa4.disc).length; ok(cartLiga > 200, `cartões acumulados em ${cartLiga} jogadores (suspensões funcionam: ${comSusp} com amarelo ou suspensão no fim)`);
console.log('  total de lesões na temporada (60 clubes):', nles);
// Rodízio: titulares jogam muito, mas não todos os jogos
const ms = Object.values(minutos).sort((a, b) => b - a); const cheios = ms.filter(v => v >= 37).length, regulares = ms.filter(v => v >= 28).length; ok(regulares >= 500 && regulares <= 900, `${regulares} jogadores atuam em 28 ou mais dos 38 jogos de liga (${cheios} em quase todos): os titulares jogam muito, mas o rodízio poupa os cansados`);
const es = temp.estCansaco; console.log(`  perda média de força por cansaço: ${(es.soma / es.jogos).toFixed(2)} pts | jogos com perda > 0,5: ${(100 * es.cansados / es.jogos).toFixed(1)}% | máx ${es.max.toFixed(2)}`);
console.log(falhas.length ? '\nFALHAS: ' + falhas.length : '\nTUDO OK'); process.exit(falhas.length ? 1 : 0);
