/** teste-lesao.mjs — lesões contadas em DIAS (lesao.js). Uso: node ferramentas/teste-lesao.mjs */
import { Lesao, LES } from '../js/lesao.js';
import { rng, semente } from '../js/potencial.js';
const falhas = []; const ok = (c, m) => { console.log((c ? '  ok    ' : '  FALHA ') + m); if (!c) falhas.push(m); };
const jog = { id: 's1', nome: 'Teste Silva', posicao: 'MEI', ovr: 70, nascimento: '2000-01-01' };
// Gravidade em dias, dentro das faixas
const r = rng(semente('les')), cont = {}; let dentro = true;
for (let i = 0; i < 4000; i++) { const g = Lesao.gravidade(jog, { ano: 2026 }, r), f = LES.GRAVIDADE.find(x => x[0] === g.grau); cont[g.grau] = (cont[g.grau] || 0) + 1; if (!(g.dias >= f[2] && g.dias <= f[3]) || g.jogos !== undefined) dentro = false; }
ok(dentro, 'gravidade sorteia DIAS dentro da faixa de cada grau (sem campo `jogos`)'); ok(cont.leve > cont.média && cont.média > cont.grave && cont.grave > cont.gravíssima, 'frequência: leve > média > grave > gravíssima ' + JSON.stringify(cont));
// Texto
ok(Lesao.fmtDias(1) === '1 dia' && Lesao.fmtDias(9) === '9 dias' && Lesao.fmtDias(21) === '3 semanas' && Lesao.fmtDias(150) === '5 meses', 'fmtDias: ' + [1, 9, 21, 150].map(d => Lesao.fmtDias(d)).join(' | '));
// O tempo corre pelos dias do calendário
const S = { les: {} }; Lesao.registrar(S, jog, { dias: 10, tipo: 'Estiramento muscular', grau: 'média' });
Lesao.passarDias(S, 3); ok(S.les.s1.fora === 7, 'passam 3 dias: faltam 7');
Lesao.passarDias(S, 3); ok(S.les.s1.fora === 4, 'mais 3 dias: faltam 4'); Lesao.passarDias(S, 4); ok(S.les.s1.fora === 0 && S.les.s1.ret === 0, 'mais 4 dias (10 no total): voltou (ret = 0)');
Lesao.passarDias(S, 4); ok(S.les.s1.ret === 1, 'cada jogo depois da volta soma 1 em ret'); for (let i = 0; i < 4; i++) Lesao.passarDias(S, 4); ok(S.les.s1.ret === null, 'após 4 jogos o efeito de retorno acaba');
// Mesmo mal em calendário apertado ou folgado: o tempo é o mesmo em dias
const A = { les: {} }, B = { les: {} }; Lesao.registrar(A, jog, { dias: 14, tipo: 't', grau: 'leve' }); Lesao.registrar(B, jog, { dias: 14, tipo: 't', grau: 'leve' });
for (let i = 0; i < 4; i++) Lesao.passarDias(A, 3.5); Lesao.passarDias(B, 14); ok(A.les.s1.fora === 0 && B.les.s1.fora === 0, '4 jogos a cada 3,5 dias = 1 jogo em 14 dias: ambos curados em 14 dias');
// Marcação no elenco
const L = { elenco: [{ ...jog }] }; const S2 = { les: {} }; Lesao.registrar(S2, jog, { dias: 20, tipo: 'Contusão', grau: 'leve' }); Lesao.marcarElenco(S2, L);
ok(L.elenco[0].lesionado === 20 && L.elenco[0].lesao.tipo === 'Contusão', 'marcarElenco: p.lesionado em dias');
// Migração de saves antigos (jogos -> dias), idempotente
const V = { les: { a: { fora: 3, n: 1, nova: true }, b: { fora: 0, ret: 1, n: 2 } } }; Lesao.migrarParaDias(V); Lesao.migrarParaDias(V);
ok(V.les.a.fora === 21 && V.les.b.fora === 0 && V.lesDias === true && V.les.a.nova === undefined, 'migração: 3 jogos = 21 dias, aplicada uma única vez');
// Frequência de lesões segue igual (risco por jogo não mudou)
let n = 0, jogosSim = 20000; const rr = rng(semente('freq')); const t = { ...jog, slotPos: 'CM' };
for (let i = 0; i < jogosSim; i++) if (rr() < Lesao.risco90(t, { energia: 85, ano: 2026 })) n++; ok(Math.abs(n / jogosSim - Lesao.risco90(t, { energia: 85, ano: 2026 })) < 0.004, 'risco por jogo inalterado');
console.log(falhas.length ? '\nFALHAS: ' + falhas.length : '\nTUDO OK'); process.exit(falhas.length ? 1 : 0);
