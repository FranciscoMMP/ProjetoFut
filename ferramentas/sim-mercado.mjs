/**
 * sim-mercado.mjs — simula N temporadas com mercado, premiação, promoção/rebaixamento e confere o realismo e o equilíbrio.
 * Uso:  node ferramentas/sim-mercado.mjs [temporadas=30]
 * Lê brasileirao2026.json (A), -serie-b.json e -serie-c.json na pasta do jogo.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { criarMundo, virarTemporada, validarMundo, nivelDivisao, nivel } from '../js/virada.js';
import { rng, normal, semente, idadeDe } from '../js/potencial.js';
import * as MK from '../js/mercado.js';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..'), N = +process.argv[2] || 30;
const ler = f => JSON.parse(readFileSync(join(raiz, f), 'utf8'));
const mundo = criarMundo([{ divisao: 'A', json: ler('brasileirao2026.json') }, { divisao: 'B', json: ler('brasileirao2026-serie-b.json') }, { divisao: 'C', json: ler('brasileirao2026-serie-c.json') }], 2026, 'Vitória');
MK.iniciarFinancas(mundo);
const f1 = x => (Math.round(x * 10) / 10).toFixed(1), falhas = [];
const confere = (c, msg) => { if (!c) { falhas.push(msg); console.log('  FALHA:', msg); } };
const clube = n => MK.clubePorNome(mundo, n);

/* ---------- Estado inicial ---------- */
console.log('=== FINANÇAS INICIAIS (R$ mi) ===');
for (const d of ['A', 'B', 'C']) {
  const cs = mundo.clubes.filter(c => c.divisao === d), fo = cs.map(c => MK.info(mundo, c).folha), re = cs.map(c => c.orcSal);
  console.log(`Série ${d}: orçamento salarial médio ${f1(re.reduce((a, b) => a + b) / cs.length)} (min ${f1(Math.min(...re))}, máx ${f1(Math.max(...re))}) | folha média ${f1(fo.reduce((a, b) => a + b) / cs.length)} | orçamento de transferência médio ${f1(cs.reduce((s, c) => s + c.caixa, 0) / cs.length)}`);
}
for (const n of ['Flamengo', 'Palmeiras', 'Vitória', 'CRB', 'Guarani']) { const r = MK.resumoFinanceiro(mundo, clube(n)); console.log(`  ${n}: poder ${r.poder} | orçamento salarial ${f1(r.orcSalario)} | folha ${f1(r.folha)} | sobra ${f1(r.folgaSalarial)} | orçamento de transferência ${f1(r.orcTransferencia)}`); }
const todos = mundo.clubes.flatMap(c => c.elenco).sort((a, b) => b.ovr - a.ovr);
console.log('  Exemplos de valor/salário:', [todos[0], todos[40], todos[200], todos[600], todos[1100]].map(p => `${p.nome} ${p.ovr}/${idadeDe(p, mundo.ano)}a: valor ${MK.valorMercado(p, mundo.ano)} sal ${MK.salarioMercado(p, mundo.ano)}`).join(' | '));

/* ---------- Teste de realismo com dinheiro infinito ---------- */
console.log('\n=== REALISMO: clube rico demais tenta comprar TODO titular de outras divisões ===');
function testeRealismo() {
  const res = { 'C<-B': { tent: 0, ok: 0, okIdade: [] }, 'B<-A': { tent: 0, ok: 0, okIdade: [] }, 'C<-A': { tent: 0, ok: 0, okIdade: [] }, 'A<-B': { tent: 0, ok: 0 }, 'A<-C': { tent: 0, ok: 0 }, 'B<-C': { tent: 0, ok: 0 } };
  for (const comp of mundo.clubes) {
    const salvo = { r: comp.orcSal, c: comp.caixa, n: comp.elenco.length }; comp.orcSal *= 100; comp.caixa = 1e6;      // simula "mesmo se tiver dinheiro"
    for (const v of mundo.clubes) {
      if (v.divisao === comp.divisao) continue;
      const k = `${comp.divisao}<-${v.divisao}`; if (!res[k]) continue;
      for (const p of v.elenco.filter(x => x.titular)) {
        res[k].tent++; const av = MK.avaliarCompra(mundo, comp, p, v);
        if (av.ok || (av.contra && !/não aceita|menos atraente|não teria espaço|nem com salário/.test(av.motivo))) { res[k].ok++; if (res[k].okIdade) res[k].okIdade.push(idadeDe(p, mundo.ano)); }
      }
    }
    comp.orcSal = salvo.r; comp.caixa = salvo.c; MK.info(mundo, comp);
  }
  return res;
}
const rr = testeRealismo();
for (const [k, o] of Object.entries(rr)) console.log(`  ${k}: ${o.ok}/${o.tent} titulares "compráveis" (${f1(100 * o.ok / o.tent)}%)${o.okIdade && o.okIdade.length ? ' idades: ' + [...new Set(o.okIdade)].sort().join(',') : ''}`);
confere(rr['C<-B'].okIdade.every(i => i >= 32), 'série C só leva titular da B se for veterano (32+)');
confere(rr['B<-A'].okIdade.every(i => i >= 32) && rr['C<-A'].okIdade.every(i => i >= 32), 'divisão inferior só leva titular da superior se for veterano');

function testeApi() {
console.log('   --- EMPRÉSTIMO: clube da B pedindo jogadores da A (com dinheiro de sobra) ---');
{ const B = mundo.clubes.filter(c => c.divisao === 'B'), r = { tit: { n: 0, ch: 0 }, res: { n: 0, ch: 0, ok: 0 }, vel1: 0, vel2: 0, jov2: 0, jov2n: 0 };
  for (const comp of B) { const sv = { r: comp.orcSal, c: comp.caixa }; comp.orcSal *= 50; comp.caixa = 1e6; MK.info(mundo, comp);
    for (const v of mundo.clubes.filter(c => c.divisao === 'A' && c.bot)) for (const p of v.elenco) {
      const ch1 = MK.chanceEmprestimo(mundo, comp, p, v, 1), ch2 = MK.chanceEmprestimo(mundo, comp, p, v, 2), idade = idadeDe(p, mundo.ano);
      if (p.titular) { r.tit.n++; if (ch1.chance > 0 || ch2.chance > 0) r.tit.ch++; } else { r.res.n++; if (ch1.chance > 0) r.res.ch++; if (MK.avaliarEmprestimo(mundo, comp, p, v, 1).ok) r.res.ok++; }
      if (idade >= 28 && ch2.chance > 0) r.vel2++; if (idade >= 34 && ch1.chance > 0) r.vel1++; if (idade <= 21 && !p.titular && ch2.chance > 0) { r.jov2++; } if (idade <= 21 && !p.titular) r.jov2n++;
    } comp.orcSal = sv.r; comp.caixa = sv.c; MK.info(mundo, comp); }
  console.log(`   titulares da A: ${r.tit.ch}/${r.tit.n} liberáveis | reservas da A: ${r.res.ch}/${r.res.n} com chance > 0 e ${r.res.ok} aceitos no sorteio da janela (${f1(100 * r.res.ok / r.res.n)}%)`);
  console.log(`   2 temporadas p/ 28+ anos liberadas: ${r.vel2} | 34+ anos liberados: ${r.vel1} | reservas ≤21 anos com 2 temporadas possível: ${r.jov2}/${r.jov2n}`);
  confere(r.tit.ch === 0, 'titular da A emprestado para a B'); confere(r.vel2 === 0 && r.vel1 === 0, 'regras de idade do empréstimo violadas'); }
console.log('   --- CAIXA DE ENTRADA do usuário ---');
{ const u = clube('Vitória'), semM = MK.gerarOfertasUsuario(mundo).slice(), alvo = u.elenco.filter(p => !p.emp).sort((a, b) => b.ovr - a.ovr)[7];
  const antes = MK.ofertasPor(mundo, 'Vitória', alvo.nome); MK.colocarNoMercado(mundo, 'Vitória', alvo.nome, { venda: true, emprestimo: true });
  const depois = MK.ofertasPor(mundo, 'Vitória', alvo.nome), inbox = MK.gerarOfertasUsuario(mundo);
  console.log(`   sem nada à venda: ${semM.length} ofertas espontâneas (${semM.filter(o => o.tipo === 'compra').length} compras, ${semM.filter(o => o.tipo === 'emprestimo').length} empréstimos); máx. 3 compras: ${semM.filter(o => o.tipo === 'compra').length <= 3 ? 'ok' : 'FALHA'}`);
  console.log(`   ${alvo.nome} (${alvo.ovr}, ${idadeDe(alvo, mundo.ano)}a, valor ${MK.valorMercado(alvo, mundo.ano)}): fora do mercado ${antes.length} propostas (melhor R$ ${antes[0] ? antes[0].preco : '-'}) → à venda ${depois.length} propostas (melhor R$ ${depois[0] ? depois[0].preco : '-'}); caixa de entrada com tudo listado: ${inbox.length} ofertas`);
  confere(depois.length >= antes.length, 'colocar à venda deveria atrair pelo menos as mesmas propostas');
  if (depois.length) { const vf = MK.avaliarCompra(mundo, clube(depois[0].clube), alvo, u); alvo.aVenda = false; const cheio = MK.avaliarCompra(mundo, clube(depois[0].clube), alvo, u); alvo.aVenda = true; console.log(`   preço à venda R$ ${vf.pedido} vs fora do mercado R$ ${cheio.pedido} (${f1(100 * vf.pedido / cheio.pedido)}%)`); confere(Math.abs(vf.pedido / cheio.pedido - 0.8) < 0.02, 'desconto de 20% para jogador à venda'); }
  const of = inbox.find(o => o.tipo === 'compra'); if (of) { const rr = MK.responderOferta(mundo, of.id, true); console.log(`   aceitei a oferta de ${of.clube} por ${of.jogador}: ${rr.ok ? 'vendido por R$ ' + rr.preco : rr.motivo}`); confere(rr.ok && !u.elenco.some(p => p.nome === of.jogador), 'venda pela caixa de entrada'); }
  const eo = (mundo.caixaEntrada || []).find(o => o.tipo === 'emprestimo'); if (eo) { const rr = MK.responderOferta(mundo, eo.id, true); const p2 = clube(eo.clube).elenco.find(p => p.nome === eo.jogador); console.log(`   aceitei o empréstimo de ${eo.jogador} para ${eo.clube} por ${eo.anos} temporada(s), taxa R$ ${eo.taxa}: ${rr.ok ? 'fechado' : rr.motivo}`); confere(rr.ok && p2 && p2.emp && p2.emp.dono === 'Vitória', 'empréstimo pela caixa de entrada'); }
}
console.log('   --- API DO USUÁRIO (Vitória) ---');
const vit = clube('Vitória'), alvoB = clube('CRB') || mundo.clubes.find(c => c.divisao === 'B');
console.log('  finanças:', JSON.stringify(MK.resumoFinanceiro(mundo, vit)));
const tentativas = [];
for (const v of mundo.clubes.filter(c => c !== vit)) for (const p of v.elenco) { const av = MK.avaliarCompra(mundo, vit, p, v); tentativas.push({ p, v, av }); }
const motivos = {}; for (const t of tentativas) { const m = t.av.ok ? 'OK' : (t.av.contra ? 'contraproposta' : t.av.motivo.replace(/[A-ZÁÉÍÓÚ][^ ]*( [A-ZÁÉÍÓÚ][^ ]*)*/g, 'X').slice(0, 55)); motivos[m] = (motivos[m] || 0) + 1; }
console.log('  jogadores do mundo que o Vitória pode comprar agora:', tentativas.filter(t => t.av.ok).length, '| com contraproposta:', tentativas.filter(t => t.av.contra && !t.av.ok).length, '| total', tentativas.length);
console.log('  motivos de recusa mais comuns:', Object.entries(motivos).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([m, n]) => `${n}× ${m}`).join(' | '));
const alvoOk = tentativas.filter(t => t.av.ok).sort((a, b) => b.p.ovr - a.p.ovr)[0];
if (alvoOk) {
  const { p, v, av } = alvoOk, antes = vit.caixa;
  const baixa = MK.proporCompra(mundo, 'Vitória', v.nome, p.nome, av.pedido * 0.5, av.salPedido);
  console.log(`  oferta de 50% por ${p.nome}: ${baixa.aceito ? 'ACEITA?!' : 'recusada — ' + baixa.motivo}`); confere(!baixa.aceito, 'oferta de 50% do pedido não pode ser aceita');
  const ok = MK.proporCompra(mundo, 'Vitória', v.nome, p.nome, av.pedido, av.salPedido);
  console.log(`  oferta do pedido (R$ ${av.pedido} mi, salário ${av.salPedido}): ${ok.aceito ? 'fechado' : 'recusada — ' + ok.motivo} | caixa ${f1(antes)} → ${f1(vit.caixa)}`);
  confere(ok.aceito && vit.elenco.includes(p), 'compra pelo pedido deve fechar');
  const of = MK.ofertasPor(mundo, 'Vitória', vit.elenco.sort((a, b) => b.ovr - a.ovr)[0].nome);
  console.log(`  ofertas por ${vit.elenco[0].nome} (${vit.elenco[0].ovr}): ${of.slice(0, 3).map(o => `${o.clube} R$ ${o.preco} mi`).join(', ') || 'nenhuma'}`);
}
}

/* ---------- Simulação de temporadas ---------- */
const hist = [], porAno = [];
function fimDeTemporada(ano) {
  const r = rng(semente('sim|' + ano)), class_ = {};
  for (const d of ['A', 'B', 'C']) class_[d] = mundo.clubes.filter(c => c.divisao === d).map(c => ({ c, s: nivel(c) + normal(r) * 3.2 })).sort((a, b) => b.s - a.s).map(x => x.c.nome);
  const copa = {}, fases = ['campeao', 'vice', 'semi', 'semi', 'quartas', 'quartas', 'quartas', 'quartas'];
  [...class_.A, ...class_.B].map(n => ({ n, s: nivel(clube(n)) + normal(r) * 5 })).sort((a, b) => b.s - a.s).slice(0, 8).forEach((x, i) => { copa[x.n] = fases[i]; });
  const prem = MK.premiarTemporada(mundo, { classificacao: class_, copas: { copaDoBrasil: copa } });
  const sobe = (de, para, n) => { for (const nome of class_[de].slice(0, n)) MK.mudarDivisao(mundo, clube(nome), para); };
  const desce = (de, para, n) => { for (const nome of class_[de].slice(-n)) MK.mudarDivisao(mundo, clube(nome), para); };
  desce('A', 'B', 4); sobe('B', 'A', 4); desce('B', 'C', 4); sobe('C', 'B', 4);
  return { class_, prem };
}
function estatJanela(rel, ano) {
  const h = mundo.mercado.historico.filter(x => x.ano === ano);
  const d = { subiu: 0, desceu: 0, mesma: 0, titDesceu: 0, titDesceuNovos: 0 };
  for (const x of h) {
    if (!x.divDe) continue;
    if (x.divPara < x.divDe) d.subiu++; else if (x.divPara > x.divDe) { d.desceu++; if (x.tit) { d.titDesceu++; if (x.idade < 32) d.titDesceuNovos++; } } else d.mesma++;
  }
  return d;
}
console.log(`\n=== ${N} TEMPORADAS ===`);
console.log('ano | nív A/B/C | compras (livres) | gasto | máx compras/clube | clubes folha>teto | caixa méd A/B/C | subiu/desceu/mesma | tit desceu(<32) | erros');
const cb = { n: 0, tit: 0 };
let empVoltas = 0, empTotal = 0, emp2 = 0;
for (let t = 0; t < N; t++) {
  const ano = mundo.ano, { class_, prem } = fimDeTemporada(ano);
  const voltas = MK.encerrarEmprestimos(mundo); empVoltas += voltas.length;
  MK.virarContratos(mundo, new Set(mundo.clubes.find(c => !c.bot).elenco.map(p => p.nome)));
  virarTemporada(mundo); MK.sanearEmprestimos(mundo); MK.completarContratos(mundo); MK.novaTemporadaFinanceira(mundo);
  const a = MK.janelaBots(mundo, { nome: 'principal' }), b = MK.janelaBots(mundo, { nome: 'meio', maxCompras: 2 });
  const maxC = Math.max(...Object.values(a.porClube).map((x, i) => x.compras + Object.values(b.porClube)[i].compras));
  const acima = mundo.clubes.filter(c => MK.info(mundo, c).folha > MK.info(mundo, c).teto * 1.001).length;
  const cx = d => f1(mundo.clubes.filter(c => c.divisao === d).reduce((s, c) => s + c.caixa, 0) / 20);
  { const L = mundo.mercado.historico.filter(x => x.ano === mundo.ano && x.tipo === 'emprestimo'); empTotal += L.length; emp2 += L.filter(x => x.anos === 2).length;
    confere(L.every(x => !x.tit), `ano ${mundo.ano}: titular foi emprestado`); confere(L.every(x => x.anos === 1 || x.idade <= 27), `ano ${mundo.ano}: empréstimo de 2 temporadas para jogador com mais de 27 anos`); confere(L.every(x => x.idade <= 33), `ano ${mundo.ano}: veterano 34+ emprestado`); }
  const e = estatJanela(null, mundo.ano); cb.n += mundo.mercado.historico.filter(x => x.ano === mundo.ano && x.divPara === 'C' && x.divDe === 'B').length; cb.tit += mundo.mercado.historico.filter(x => x.ano === mundo.ano && x.divPara === 'C' && x.divDe === 'B' && x.tit).length; const erros = validarMundo(mundo).filter(x => !/nomes repetidos/.test(x));
  porAno.push({ ano: mundo.ano, nA: nivelDivisao(mundo, 'A'), nB: nivelDivisao(mundo, 'B'), nC: nivelDivisao(mundo, 'C') });
  console.log(`${mundo.ano} | ${f1(nivelDivisao(mundo, 'A'))}/${f1(nivelDivisao(mundo, 'B'))}/${f1(nivelDivisao(mundo, 'C'))} | ${a.compras + b.compras} (${a.livres + b.livres}) | ${f1(a.gasto + b.gasto)} | ${maxC} | ${acima} | ${cx('A')}/${cx('B')}/${cx('C')} | ${e.subiu}/${e.desceu}/${e.mesma} | ${e.titDesceu}(${e.titDesceuNovos}) | ${erros.length}`);
  confere(erros.length === 0, `ano ${mundo.ano}: mundo inválido: ${erros.slice(0, 3).join('; ')}`);
  confere(e.titDesceuNovos === 0, `ano ${mundo.ano}: titular com menos de 32 anos desceu de divisão`);
  confere(maxC <= 3 + 2 + 2, `ano ${mundo.ano}: clube fechou ${maxC} contratações no ano (limite 3 + 2 por janela, +joias)`);
  if (t === 2) testeApi();
  if (t === 0) { const ch = class_.A[0], pr = prem.pagos[ch], rb = MK.resumoFinanceiro(mundo, clube(ch)); console.log(`   premiação: campeão da A (${ch}) recebeu R$ ${f1(pr.total)} mi (liga ${f1(pr.liga)} + copas ${f1(pr.copas)}); promovidos da B: ${class_.B.slice(0, 4).map(n => n + ' R$ ' + f1(prem.pagos[n].total)).join(', ')}; total pago R$ ${f1(prem.total)} mi`); }
  if (t === 0 || t === N - 1) { // quem comprou mais e gastou mais no ano
    const tot = {}; for (const x of mundo.mercado.historico.filter(h => h.ano === mundo.ano)) { const o = tot[x.para] || (tot[x.para] = { n: 0, g: 0 }); o.n++; o.g += x.preco; }
    console.log('   maiores gastadores:', Object.entries(tot).sort((x, y) => y[1].g - x[1].g).slice(0, 4).map(([n, o]) => `${n} ${o.n} contr. R$ ${f1(o.g)} mi`).join(' | '));
  }
}
/* ---------- Conferências finais ---------- */
console.log(`Empréstimos fechados pelos bots: ${empTotal} em ${N} temporadas (${emp2} de 2 temporadas); voltas ao dono: ${empVoltas}.`);
confere(empTotal > 0, 'os bots nunca fecharam um empréstimo');
console.log(`\nSérie C contratou ${cb.n} jogadores da Série B em ${N} temporadas; ${cb.tit} eram titulares (todos veteranos 32+).`);
const n0 = porAno[0], nF = porAno[porAno.length - 1];
for (const d of ['A', 'B', 'C']) confere(Math.abs(nF['n' + d] - n0['n' + d]) < 5, `nível da Série ${d} deriva demais (${f1(n0['n' + d])} → ${f1(nF['n' + d])})`);
const cl = mundo.clubes.map(c => ({ n: c.nome, d: c.divisao, ...MK.resumoFinanceiro(mundo, c) })).sort((a, b) => b.orcSalario - a.orcSalario);
console.log('\n=== FINANÇAS NO FIM (maiores/menores orçamentos) ===');
for (const x of [...cl.slice(0, 5), ...cl.slice(-3)]) console.log(`  ${x.n} (${x.d}): poder ${x.poder} | folha ${f1(x.folha)} / orçamento salarial ${f1(x.orcSalario)} | transferência ${f1(x.orcTransferencia)}`);
confere(cl.every(x => x.orcTransferencia >= 0), 'orçamento de transferência negativo');
const hist2 = mundo.mercado.historico;
const gr = hist2.filter(x => x.preco > 0).sort((a, b) => b.preco - a.preco).slice(0, 5);
console.log('  maiores negócios recentes:', gr.map(x => `${x.jogador} (${x.ovr}) ${x.de}→${x.para} R$ ${x.preco} mi`).join(' | '));

console.log(falhas.length ? `\n${falhas.length} FALHA(S)` : '\nTUDO OK');
process.exit(falhas.length ? 1 : 0);
