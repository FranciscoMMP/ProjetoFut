/** teste-descanso.mjs — dias de descanso e cansaço acumulado (descanso.js). Uso: node ferramentas/teste-descanso.mjs */
import { DESC, diaDoEvento, fatorDias, novoCansaco, entrarEmCampo, comPenalidade } from '../js/descanso.js';
const falhas = []; const ok = (c, m) => { console.log((c ? '  ok    ' : '  FALHA ') + m); if (!c) falhas.push(m); };
ok(diaDoEvento({ sem: 1, per: 'M' }) === 3 && diaDoEvento({ sem: 1, per: 'W' }) === 6 && diaDoEvento({ sem: 2, per: 'M' }) === 10, 'dias: quarta = 3, sábado = 6, próxima quarta = 10');
ok(fatorDias(7) === 1 && fatorDias(3) < 0.5 && fatorDias(14) === DESC.FATOR_MAX && fatorDias(0) === DESC.FATOR_MIN, 'fator: 7 dias = 1, 3 dias < 0,5, teto 1,5, piso 0,15');
// Um jogo por semana: nunca cansa
let e = novoCansaco(), pen = 0; for (let i = 0; i < 20; i++) pen += entrarEmCampo(e, 6 + 7 * i).penal; ok(pen === 0, `jogo por semana: perda de força zero (${pen})`);
// Dois jogos por semana (quarta e sábado, como em semanas de copa): cansa, mas o rodízio limita a perda
e = novoCansaco(); const seq = []; for (let w = 0; w < 10; w++) { seq.push(entrarEmCampo(e, w * 7 + 3).penal); seq.push(entrarEmCampo(e, w * 7 + 6).penal); }
ok(Math.max(...seq) > 1 && Math.max(...seq) <= 5, `dois jogos por semana: perda máxima ${Math.max(...seq).toFixed(2)} pontos (entre 1 e 5)`);
// Descanso longo recupera
const a = novoCansaco(); entrarEmCampo(a, 3); entrarEmCampo(a, 6); entrarEmCampo(a, 10); const antes = a.e; const r = entrarEmCampo(a, 10 + 14);
ok(r.entrada > antes && r.entrada >= 80, `14 dias de folga: energia de entrada ${r.entrada.toFixed(0)} (antes ${antes.toFixed(0)})`);
// Quanto mais dias, mais descanso (monotônico)
const ent = d => { const s = novoCansaco(); entrarEmCampo(s, 0); entrarEmCampo(s, 3); return entrarEmCampo(s, 3 + d).entrada; };
ok(ent(2) <= ent(3) && ent(3) <= ent(5) && ent(5) <= ent(7) && ent(7) <= ent(10), `energia de entrada cresce com os dias: ${[2, 3, 5, 7, 10].map(d => ent(d).toFixed(0)).join(' < ')}`);
ok(comPenalidade({ atk: 70, def: 70, ovr: 70 }, 2).atk === 68 && comPenalidade({ atk: 70, def: 70, ovr: 70 }, 0).atk === 70, 'penalidade reduz atk, def e ovr');
console.log(falhas.length ? '\nFALHAS: ' + falhas.length : '\nTUDO OK'); process.exit(falhas.length ? 1 : 0);
