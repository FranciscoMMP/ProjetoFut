/**
 * base.js — Categorias de BASE (juniores) do clube do usuário: geração anual de jovens, decisão de subir / segurar / dispensar,
 * passagem de temporada e a tela "Base".
 *
 * Regras:
 *  - A cada temporada chegam de INGRESSO_MIN a INGRESSO_MAX garotos (15-18 anos) com overall baixo e potencial sorteado
 *    (potencial.js). A qualidade média sobe um pouco com a força do elenco principal, mas há joias raras em qualquer clube.
 *  - O usuário NÃO vê o potencial real: vê a estimativa do olheiro, que fica mais precisa a cada ano que o jovem passa na base.
 *  - Cada jovem pode: SUBIR (entra no elenco principal agora, com o overall atual), SEGURAR (continua na base: é o padrão;
 *    envelhece e evolui na virada de temporada) ou ser DISPENSADO.
 *  - Limite de idade: quem faz LIMITE_IDADE anos não pode atravessar a virada de temporada na base; é preciso subir ou dispensar.
 *  - A base tem CAPACIDADE vagas; se estiver cheia, chegam menos garotos (os que não couberem são "perdidos" para outros clubes).
 *
 * Estado salvo junto do campeonato em Liga.S.base:
 *   { temporada, ano, jog: [jovem...], promovidos: [jogador completo...], relato: [texto...] }
 * Os promovidos ficam salvos aqui porque o elenco é remontado do JSON a cada carregamento: aoCarregar() os devolve ao elenco.
 *
 * As dependências do jogo (Liga, Elenco, Tatica) entram por Base.ligar(), evitando importação circular com campeonato.js.
 */
import { AJUSTE_FOLEGO } from './fisico.js';
import { rng, normal, sortearPotencial, estimativa, evoluir, ajustarAtributos, potencialDe } from './potencial.js';

/* ----------------------------- Constantes ajustáveis ----------------------------- */
export const CFG = {
  CAPACIDADE: 12,        // máximo de jovens na base
  INGRESSO_MIN: 5,       // chegadas por temporada (sorteio inteiro entre MIN e MAX)
  INGRESSO_MAX: 8,
  LIMITE_IDADE: 20,      // quem tem esta idade precisa ser promovido ou dispensado antes da virada
  ESCALA_FOLGA: 1.8,     // garotos da base partem de overall baixo: a folga até o potencial é maior (ver sortearPotencial)
  ANO_INICIAL: 2026,
};

/* ----------------------------- Dados de geração ----------------------------- */
// Distribuição de posições de uma safra (peso). Detalhada -> grupo.
const POSICOES = [['GOL', 1], ['ZAG', 2], ['LD', 1], ['LE', 1], ['MEI', 3], ['ATA', 3]];
const GRUPO = { GOL: 'GOL', ZAG: 'DEF', LD: 'DEF', LE: 'DEF', MEI: 'MEI', ATA: 'ATA' };
// Perfil de atributos por posição: deslocamento médio em relação ao overall (medido nos elencos reais do JSON) e desvio.
const PERFIL = {
  GOL: { forca: [-10.1, 1.8], curva: [-25.1, 2], velocidade: [-21.9, 1.9], drible: [-29.9, 1.7], posicionamento: [2, 1.9], marcacao: [-25, 1.8], reflexo: [8.2, 1.7], folego: [0, 4.4] },
  ZAG: { forca: [-0.2, 1.8], curva: [-17.9, 2.6], velocidade: [-5.8, 1.8], drible: [-15.7, 2.2], posicionamento: [0, 1.5], marcacao: [8.1, 1.7], reflexo: [-38.1, 1.8], folego: [-6.5, 4.7] },
  LD:  { forca: [-4, 1.7], curva: [-3.8, 1.5], velocidade: [3.8, 1.7], drible: [-2.2, 1.6], posicionamento: [-2.2, 1.5], marcacao: [-0.1, 1.7], reflexo: [-40, 1.7], folego: [-3.2, 3.8] },
  LE:  { forca: [-4.1, 2.1], curva: [-4.8, 4.9], velocidade: [2.3, 3.9], drible: [-3.2, 5], posicionamento: [-1.8, 1.9], marcacao: [-0.2, 4.3], reflexo: [-39.7, 1.7], folego: [-5.8, 5] },
  MEI: { forca: [1, 2], curva: [0, 5.8], velocidade: [-4.1, 2.6], drible: [-1, 5.2], posicionamento: [2.9, 1.9], marcacao: [-0.9, 8.1], reflexo: [-40.9, 2], folego: [-1.2, 4.9] },
  ATA: { forca: [0.9, 4.1], curva: [0.8, 2.8], velocidade: [5.7, 3.3], drible: [5, 3.7], posicionamento: [4.3, 2.9], marcacao: [-21.3, 4.1], reflexo: [-44, 1.8], folego: [-7.8, 5.5] },
};
const NOMES = ['Gabriel', 'Lucas', 'Mateus', 'Pedro', 'João', 'Guilherme', 'Rafael', 'Davi', 'Enzo', 'Gustavo', 'Henrique', 'Vinícius', 'Matheus', 'Arthur', 'Bruno', 'Caio',
  'Felipe', 'Diego', 'Thiago', 'Leonardo', 'Rodrigo', 'Samuel', 'Kauã', 'Yuri', 'Murilo', 'Igor', 'Breno', 'Nicolas', 'Ryan', 'Otávio', 'Wesley', 'Erick', 'Kaique', 'Luan', 'Joaquim', 'Renan', 'Ítalo', 'Cauã', 'Emerson', 'Alan'];
const SOBRENOMES = ['Silva', 'Souza', 'Oliveira', 'Santos', 'Pereira', 'Costa', 'Rodrigues', 'Almeida', 'Nascimento', 'Lima', 'Araújo', 'Fernandes', 'Carvalho', 'Gomes', 'Martins',
  'Rocha', 'Ribeiro', 'Alves', 'Monteiro', 'Mendes', 'Barros', 'Freitas', 'Barbosa', 'Pinto', 'Moreira', 'Cavalcante', 'Dias', 'Castro', 'Campos', 'Cardoso', 'Teixeira', 'Correia',
  'Batista', 'Ramos', 'Moura', 'Nunes', 'Vieira', 'Lopes', 'Machado', 'Duarte', 'Pacheco', 'Siqueira', 'Brito', 'Farias'];
const COR_CABELO = [['#1a1a1a', 0.62], ['#4a2c18', 0.38]];

/* ----------------------------- Utilidades ----------------------------- */
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** Sorteio ponderado: itens = [[valor, peso]...]. */
function pesado(r, itens) { let t = itens.reduce((s, i) => s + i[1], 0) * r(); for (const [v, w] of itens) { if ((t -= w) < 0) return v; } return itens[itens.length - 1][0]; }
const inteiro = (r, a, b) => a + Math.floor(r() * (b - a + 1));
const SELO = { GOL: 'gol', ZAG: 'def', LD: 'lat', LE: 'lat', MEI: 'mei', ATA: 'ata' };

/**
 * Monta um jogador completo (formato do JSON do jogo + campos de potencial) para a posição `det`, com overall/potencial/idade dados.
 * Atributos seguem o perfil da posição; aparência e nome são sorteados com `r`; `usados` evita nomes repetidos no clube.
 */
export function montarJogador(r, usados, det, idade, ovr, pot, uid) {
  let nome; do { nome = NOMES[inteiro(r, 0, NOMES.length - 1)] + ' ' + SOBRENOMES[inteiro(r, 0, SOBRENOMES.length - 1)]; } while (usados.has(nome));
  usados.add(nome);
  const p = { uid, id: uid, nome, posicao: GRUPO[det], posicaoDetalhada: det, ovr, pot, idade, anos: 0,
              aparencia: { pele: pesado(r, [['pardo', .5], ['claro', .27], ['negro', .23]]), cabeloEstilo: r() < .93 ? 'curto' : pesado(r, [['careca', 1], ['longo', 1], ['moicano', 1]]),
                           cabeloCor: pesado(r, COR_CABELO), barba: idade >= 22 && r() < .2 } };
  for (const [a, [m, sd]] of Object.entries(PERFIL[det])) p[a] = clamp(Math.round(ovr + m + normal(r) * sd), 1, 99);
  return p;
}

/**
 * Gera UM garoto da base. A idade pesa no overall inicial; o potencial vem de sortearPotencial com a escala da base,
 * então dois garotos de mesma idade/posição/overall saem com potenciais bem diferentes. `bias` = ajuste pela força do clube.
 */
export function gerarJovem(r, usados, bias, uid) {
  const det = pesado(r, POSICOES), idade = pesado(r, [[15, .15], [16, .30], [17, .30], [18, .25]]);
  const ovr = clamp(Math.round(33 + (idade - 15) * 4.5 + bias + normal(r) * 4), 15, 62);
  return montarJogador(r, usados, det, idade, ovr, sortearPotencial(ovr, idade, r, CFG.ESCALA_FOLGA), uid);
}

/* ----------------------------- Núcleo ----------------------------- */
export const Base = {
  dep: null,            // { Liga, Elenco, Tatica, aoFechar }

  /** Liga as dependências do jogo (chamado uma vez por campeonato.js). */
  ligar(dep) { this.dep = dep; },
  /** Estado da base no save atual (null se ainda não existe). */
  get E() { const S = this.dep && this.dep.Liga.S; return S ? S.base || null : null; },

  /** Cria a base do save (primeira safra). Chamado ao iniciar um campeonato novo e, por segurança, ao abrir a tela de um save antigo. */
  iniciar() {
    const S = this.dep.Liga.S; if (!S) return;
    if (S.base && Array.isArray(S.base.jog)) return;
    S.base = { temporada: 1, ano: CFG.ANO_INICIAL, jog: [], promovidos: [], relato: [], seq: 0 };
    this.novaSafra(Math.random());
    this.dep.Liga.salvar();
  },

  /** Devolve ao elenco os jogadores promovidos em sessões anteriores (o elenco é remontado do JSON a cada carregamento). */
  aoCarregar() {
    const E = this.E, L = this.clube(); if (!E || !L) return;
    for (const p of E.promovidos) if (!L.elenco.some(x => x.nome === p.nome)) this.entrarNoElenco(L, p);
  },
  clube() { const { Liga } = this.dep; return Liga.S ? Liga.L[Liga.S.user] : null; },

  /** Força média dos 11 melhores do elenco principal: dá um empurrão (pequeno) na qualidade dos garotos que chegam. */
  forcaClube() {
    const L = this.clube(); if (!L) return 65;
    const top = L.elenco.map(p => p.ovr).sort((a, b) => b - a).slice(0, 11);
    return top.length ? top.reduce((s, v) => s + v, 0) / top.length : 65;
  },

  /** Gera UM garoto da base (ver gerarJovem). */
  gerar(r, usados, bias) {
    const E = this.E;
    return gerarJovem(r, usados, bias, 'b' + E.ano + '-' + (++E.seq));
  },

  /** Safra anual: INGRESSO_MIN..MAX garotos, limitada pela capacidade. Devolve { chegaram, perdidos }. */
  novaSafra(semente) {
    const E = this.E, L = this.clube(), r = rng(Math.floor(semente * 4294967296) >>> 0);
    const usados = new Set([...(L ? L.elenco.map(p => p.nome) : []), ...E.jog.map(p => p.nome)]);
    const quer = inteiro(r, CFG.INGRESSO_MIN, CFG.INGRESSO_MAX), vagas = Math.max(0, CFG.CAPACIDADE - E.jog.length), n = Math.min(quer, vagas);
    const bias = (this.forcaClube() - 65) * 0.2;
    for (let i = 0; i < n; i++) E.jog.push(this.gerar(r, usados, bias));
    return { chegaram: n, perdidos: quer - n };
  },

  /** Quem precisa de decisão agora (chegou ao limite de idade): não pode atravessar a virada na base. */
  pendentes() { const E = this.E; return E ? E.jog.filter(p => p.idade >= CFG.LIMITE_IDADE) : []; },

  /** Monta o objeto de jogador do elenco principal (mesmo formato de Elenco.montar) e o coloca no banco de reservas. */
  entrarNoElenco(L, p) {
    const { Elenco, Tatica } = this.dep;
    const j = { ...p, id: p.id || p.uid, titular: false, folego: Math.min(99, Tatica.folego(p) + (AJUSTE_FOLEGO[this.dep.Liga.divisao] || 0)), nomeFalado: Elenco.falado(p.nome), rot: Elenco.curto(p.nome), clube: L.idx,
                energia: 100, num: null, slotKey: null, slotPos: null, vaga: null, daBase: true };
    delete j.anos; delete j.uid;
    L.elenco.push(j); Tatica.numerar(L);
    return j;
  },

  /** SUBIR: o garoto vai para o elenco principal agora, com o overall atual (e o potencial real, que passa a evoluir lá). */
  promover(uid) {
    const E = this.E, L = this.clube(), i = E.jog.findIndex(p => p.uid === uid); if (i < 0) return false;
    const p = E.jog.splice(i, 1)[0];
    const salvo = { ...p }; delete salvo.anos; delete salvo.uid; salvo.titular = false;     // guarda só o que o JSON teria
    E.promovidos.push(salvo);
    this.entrarNoElenco(L, salvo);
    this.dep.Liga.salvarTatica();                                                           // grava também o estado tático (salva o campeonato)
    return true;
  },
  /** DISPENSAR: o garoto sai do clube. */
  dispensar(uid) {
    const E = this.E, i = E.jog.findIndex(p => p.uid === uid); if (i < 0) return false;
    E.jog.splice(i, 1); this.dep.Liga.salvar(); return true;
  },

  /**
   * Virada de temporada da base. Só roda se ninguém estiver no limite de idade (devolve { ok:false, pendentes }).
   * Cada jovem evolui (potencial.js), faz aniversário, soma um ano na base; depois chega a nova safra.
   * Devolve { ok:true, relato:[texto...], chegaram, perdidos }.
   */
  virarTemporada() {
    const E = this.E; if (!E) return { ok: false, pendentes: [] };
    const pend = this.pendentes(); if (pend.length) return { ok: false, pendentes: pend };
    const relato = [];
    for (const p of E.jog) {
      const antes = p.ovr, r = rng((p.uid + '|' + E.ano).split('').reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261));
      const d = evoluir(p, p.idade, r, E.ano); ajustarAtributos(p, d);
      p.idade++; p.anos++;
      relato.push(`${p.nome}: ${antes} → ${p.ovr}${d >= 5 ? ' (explodiu!)' : d === 0 ? ' (estagnou)' : ''}`);
    }
    E.temporada++; E.ano++;
    const s = this.novaSafra(Math.random());
    E.relato = relato;
    this.dep.Liga.salvar();
    return { ok: true, relato, chegaram: s.chegaram, perdidos: s.perdidos };
  },

  /** Estimativa do olheiro para a tela. */
  estimar(p) { return estimativa(p, p.anos); },

  /* ----------------------------- Tela ----------------------------- */
  el: null, msg: '', confirmaDispensa: null,

  /** Abre a tela da Base (cria o contêiner na primeira vez). */
  abrir() {
    if (!this.dep || !this.dep.Liga.S) return;
    this.iniciar();
    if (!this.el) {
      this.el = document.createElement('div'); this.el.id = 'base'; this.el.setAttribute('aria-live', 'polite'); document.body.appendChild(this.el);
      this.el.addEventListener('click', e => this.clique(e));
    }
    this.msg = ''; this.confirmaDispensa = null;
    this.el.classList.add('show'); this.render(); this.el.scrollTop = 0;
  },
  fechar() { this.el.classList.remove('show'); if (this.dep.aoFechar) this.dep.aoFechar(); },

  clique(e) {
    const b = e.target.closest('[data-a]'); if (!b || b.disabled) return;
    const a = b.dataset.a, uid = b.dataset.u;
    if (a === 'fechar') return this.fechar();
    if (a === 'subir') { const p = this.E.jog.find(x => x.uid === uid); if (p && this.promover(uid)) this.msg = `${p.nome} subiu para o elenco principal (OVR ${p.ovr}).`; }
    else if (a === 'dispensar') {
      if (this.confirmaDispensa !== uid) { this.confirmaDispensa = uid; this.msg = 'Toque de novo em "Confirmar" para dispensar. Não dá para desfazer.'; }
      else { const p = this.E.jog.find(x => x.uid === uid); this.dispensar(uid); this.confirmaDispensa = null; this.msg = p ? `${p.nome} foi dispensado.` : ''; }
    } else if (a === 'virar') {
      if (!this.dep.Liga.acabou) { this.msg = 'A base só vira de temporada quando o campeonato terminar.'; }
      else {
        const r = this.virarTemporada();
        this.msg = r.ok ? `Nova temporada: ${r.chegaram} garoto${r.chegaram === 1 ? '' : 's'} chegaram${r.perdidos ? ` (${r.perdidos} não couberam: base cheia)` : ''}.`
                        : `Decida antes: ${r.pendentes.map(p => p.nome).join(', ')} chegou${r.pendentes.length > 1 ? 'ram' : ''} ao limite de ${CFG.LIMITE_IDADE} anos (suba ou dispense).`;
      }
    }
    if (a !== 'dispensar') this.confirmaDispensa = null;
    this.render();
  },

  render() {
    const E = this.E, L = this.clube(), acabou = this.dep.Liga.acabou, pend = this.pendentes();
    const lista = [...E.jog].sort((a, b) => b.idade - a.idade || this.estimar(b).max - this.estimar(a).max);
    const linha = p => {
      const est = this.estimar(p), ult = p.idade >= CFG.LIMITE_IDADE, conf = this.confirmaDispensa === p.uid;
      const larg = v => (clamp(v, 0, 99)).toFixed(1) + '%';
      return `<li class="bs-card${ult ? ' is-ult' : ''}">
        <div class="bs-card__id"><em class="pf-pb pf-pb--${SELO[p.posicaoDetalhada]}">${p.posicaoDetalhada}</em>
          <div><b class="bs-nome">${esc(p.nome)}</b>
            <small>${p.idade} anos · ${p.anos === 0 ? 'chegou agora' : p.anos + (p.anos === 1 ? ' ano' : ' anos') + ' na base'}${ult ? ' · <span class="bs-ult">última chance: suba ou dispense</span>' : ''}</small></div></div>
        <div class="bs-card__num"><span>OVR</span><b>${p.ovr}</b></div>
        <div class="bs-card__pot" title="Estimativa do olheiro; o potencial real é secreto">
          <span>POTENCIAL <i>(estimado)</i></span><b>${est.min}${est.max > est.min ? '–' + est.max : ''}</b>
          <div class="bs-bar" role="img" aria-label="Overall ${p.ovr}, potencial estimado de ${est.min} a ${est.max}"><i class="bs-bar__ovr" style="width:${larg(p.ovr)}"></i><i class="bs-bar__est" style="left:${larg(est.min)};width:${(Math.max(est.max - est.min, 1)).toFixed(1)}%"></i></div></div>
        <div class="bs-card__acts">
          <button type="button" class="pf-btn-alt pf-btn-alt--ice" data-a="subir" data-u="${p.uid}">Subir</button>
          <button type="button" class="pf-btn-alt${conf ? ' bs-conf' : ''}" data-a="dispensar" data-u="${p.uid}">${conf ? 'Confirmar' : 'Dispensar'}</button></div></li>`;
    };
    const relato = E.relato && E.relato.length ? `<details class="bs-rel"><summary>Evolução da última temporada</summary><ul>${E.relato.map(t => `<li>${esc(t)}</li>`).join('')}</ul></details>` : '';
    this.el.innerHTML = `<main class="bs-wrap">
      <div class="pf-hubtop"><button class="pf-foot__btn pf-back" type="button" data-a="fechar">‹ Voltar</button><span class="pf-hubtop__t">Base · temporada ${E.temporada}</span></div>
      <section class="pf-panel bs-panel"><header class="pf-panel__head pf-panel__head--gold"><h2>Categorias de base</h2><span class="pf-panel__tag">${E.jog.length}/${CFG.CAPACIDADE} vagas</span></header>
        <div class="bs-body">
          <p class="bs-dica">Os garotos chegam todo ano com overall baixo; o <b>potencial</b> é uma estimativa do olheiro e fica mais precisa a cada ano que o jovem passa na base. <b>Subir</b> leva o jogador ao elenco principal agora; quem você não mexer <b>continua na base</b> e evolui na virada de temporada. Aos ${CFG.LIMITE_IDADE} anos é preciso decidir.</p>
          ${this.msg ? `<p class="bs-msg" role="status">${esc(this.msg)}</p>` : ''}
          ${pend.length ? `<p class="bs-alerta">${pend.length} jogador${pend.length > 1 ? 'es' : ''} no limite de idade.</p>` : ''}
          ${lista.length ? `<ul class="bs-lista">${lista.map(linha).join('')}</ul>` : '<p class="bs-vazio">A base está vazia. Novos garotos chegam na próxima temporada.</p>'}
          <div class="bs-rodape">
            <button type="button" class="pf-btn pf-btn--green" data-a="virar"${acabou && !pend.length ? '' : ' disabled'}>Encerrar temporada da base</button>
            <small>${acabou ? (pend.length ? 'Resolva os jogadores no limite de idade.' : 'Evolui os jovens e traz a nova safra.') : 'Disponível quando o campeonato terminar.'}</small></div>
          ${relato}
        </div></section></main>`;
  },
};

export { potencialDe, POSICOES };
