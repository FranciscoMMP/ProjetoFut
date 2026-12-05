/**
 * taticas-salvas.js — TÁTICAS SALVAS DO TÉCNICO (lógica pura + localStorage, sem DOM).
 *
 * Uma tática salva guarda o ESQUEMA: formação, postura e quem é titular em cada posição do campo (chave do jogador, ver identidade.js).
 * As táticas ficam por clube (cada clube tem as suas, até MAX) e valem em qualquer modo (Brasileirão simples, carreira, online).
 * Aplicar uma tática respeita a realidade do elenco: quem foi vendido, está lesionado ou suspenso é substituído, naquela vaga, pelo melhor
 * reserva disponível (o relatório diz quem entrou), e o resto do esquema fica exatamente como foi salvo.
 * Editar = aplicar a tática, mexer no time (formação, postura, titulares) e usar "Atualizar" para gravar por cima; também dá para renomear e excluir.
 *
 * Formato salvo (nst_taticas_v1): { [nome do clube]: [ { id, nome, form, postura, tit: { [vaga do campo]: chave do jogador }, criada, editada } ] }
 */
import { chaveJ } from './identidade.js';

export const TS = { CHAVE: 'nst_taticas_v1', MAX: 12, NOME_MAX: 24 };

const ler = () => { try { const o = JSON.parse(localStorage.getItem(TS.CHAVE) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (_) { return {}; } };
const gravar = o => { try { localStorage.setItem(TS.CHAVE, JSON.stringify(o)); return true; } catch (_) { return false; } };
const limpar = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, TS.NOME_MAX);

export const Taticas = {
  /** Táticas do clube (mais antigas primeiro). */
  listar(clube) { const l = ler()[clube]; return Array.isArray(l) ? l : []; },
  /** O esquema atual de um elenco `L` (formação, postura e titulares por vaga). */
  capturar(L) { return { form: L.form, postura: L.postura || 'equilibrada', tit: Object.fromEntries([...L.slots].map(([k, p]) => [k, chaveJ(p)])) }; },
  /** O esquema atual é exatamente o da tática salva `t`? */
  igual(t, L) {
    if (!t || t.form !== L.form || t.postura !== (L.postura || 'equilibrada')) return false;
    for (const [k, p] of L.slots) if (t.tit[k] !== chaveJ(p)) return false;
    return true;
  },
  /** Valida o nome (1 a NOME_MAX caracteres, sem repetir outro do clube). Devolve { ok, nome } ou { ok:false, motivo }. */
  validarNome(clube, nome, ignorarId = null) {
    const n = limpar(nome); if (!n) return { ok: false, motivo: 'Dê um nome à tática.' };
    if (this.listar(clube).some(t => t.id !== ignorarId && t.nome.toLowerCase() === n.toLowerCase())) return { ok: false, motivo: `Já existe uma tática chamada "${n}".` };
    return { ok: true, nome: n };
  },
  /** Outra tática do clube com exatamente o mesmo esquema do elenco `L` (formação, postura e titulares), ou null. */
  duplicada(clube, L, ignorarId = null) { return this.listar(clube).find(t => t.id !== ignorarId && this.igual(t, L)) || null; },
  /** Salva o esquema atual com um nome novo. */
  salvar(clube, nome, L) {
    const v = this.validarNome(clube, nome); if (!v.ok) return v;
    const dup = this.duplicada(clube, L); if (dup) return { ok: false, motivo: `Este esquema já está salvo como "${dup.nome}". Mude a formação, a postura ou algum titular para criar outra tática.` };
    const todas = ler(), lista = todas[clube] || (todas[clube] = []);
    if (lista.length >= TS.MAX) return { ok: false, motivo: `Limite de ${TS.MAX} táticas por clube: exclua uma para salvar outra.` };
    const t = { id: 't' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36), nome: v.nome, ...this.capturar(L), criada: Date.now(), editada: Date.now() };
    lista.push(t);
    return gravar(todas) ? { ok: true, t } : { ok: false, motivo: 'Não foi possível gravar (armazenamento do navegador cheio ou bloqueado).' };
  },
  /** Grava o esquema atual por cima de uma tática salva (mantém nome e id). */
  atualizar(clube, id, L) {
    const todas = ler(), t = (todas[clube] || []).find(x => x.id === id); if (!t) return { ok: false, motivo: 'Tática não encontrada.' };
    const dup = this.duplicada(clube, L, id); if (dup) return { ok: false, motivo: `Este esquema já está salvo como "${dup.nome}": atualizar criaria duas táticas iguais.` };
    Object.assign(t, this.capturar(L), { editada: Date.now() });
    return gravar(todas) ? { ok: true, t } : { ok: false, motivo: 'Não foi possível gravar.' };
  },
  renomear(clube, id, nome) {
    const v = this.validarNome(clube, nome, id); if (!v.ok) return v;
    const todas = ler(), t = (todas[clube] || []).find(x => x.id === id); if (!t) return { ok: false, motivo: 'Tática não encontrada.' };
    t.nome = v.nome; t.editada = Date.now();
    return gravar(todas) ? { ok: true, t } : { ok: false, motivo: 'Não foi possível gravar.' };
  },
  excluir(clube, id) {
    const todas = ler(); todas[clube] = (todas[clube] || []).filter(x => x.id !== id);
    if (!todas[clube].length) delete todas[clube];
    return gravar(todas) ? { ok: true } : { ok: false, motivo: 'Não foi possível gravar.' };
  },
  /**
   * Monta a escalação da tática `t` para o elenco `L` usando as regras do jogo (`Tatica` = objeto de tatica.js, passado para não criar import circular).
   * Quem não pode jogar (sumiu do elenco, lesionado, suspenso, expulso, repetido) cede a vaga ao melhor reserva livre para ela.
   * Devolve { mapa: Map(vaga -> jogador), trocas: [{ sai: nome salvo | null, entra: jogador, vaga }], faltam: n } ou null se a formação não existe.
   */
  resolver(Tatica, L, t) {
    if (!t || !Tatica.FORMACOES.includes(t.form)) return null;
    const porChave = new Map(L.elenco.map(p => [chaveJ(p), p])), slots = Tatica.slots(t.form), mapa = new Map(), usados = new Set(), vazias = [];
    for (const s of slots) {
      const p = porChave.get(t.tit[s.key]);
      if (p && !usados.has(p) && !Tatica.indisp(p) && !p.expulso) { mapa.set(s.key, p); usados.add(p); } else vazias.push(s);
    }
    const livres = L.elenco.filter(p => !usados.has(p) && !Tatica.indisp(p) && !p.expulso), trocas = [];
    for (const s of vazias) {
      if (!livres.length) break;
      const melhor = Math.max(...livres.map(p => Tatica.fator(p, s.vaga, s.pos, s.ala3)));
      const entra = livres.filter(p => Tatica.fator(p, s.vaga, s.pos, s.ala3) === melhor).sort((a, b) => Tatica.valorVaga(s, b) - Tatica.valorVaga(s, a))[0];
      livres.splice(livres.indexOf(entra), 1); mapa.set(s.key, entra); trocas.push({ vaga: s.key, entra });
    }
    return { mapa, trocas, faltam: slots.length - mapa.size };
  },
};
