#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
coletar_elencos.py  -  Decisivo
================================
Baixa elencos da Sportmonks e gera os JSONs de elenco no MESMO formato do brasileirao2026.json:

    brasileirao2026-serie-b.json     Série B
    brasileirao2026-serie-c.json     Série C
    libertadores2026.json            Copa Libertadores (clubes brasileiros e da Conmebol)
    sulamericana2026.json            Copa Sul-Americana

A Série A serve de RÉGUA: os overalls que você já revisou à mão (brasileirao2026.json) calibram a fórmula que
transforma estatísticas (nota média, minutos, desarmes, passes-chave...) em overall para as outras divisões.
Jogadores que já estão no brasileirao2026.json (casados por idSportmonks) são COPIADOS sem alteração:
overall, atributos e aparência revisados por você nunca são sobrescritos.

Só usa a biblioteca padrão do Python 3.8+ (nada de pip install). A chave fica em .env (SPORTMONKS_TOKEN).

Uso:
    python coletar_elencos.py --diagnostico   confere token, ligas do plano, tipos de estatística e um elenco de teste
    python coletar_elencos.py                 roda tudo (usa cache em ferramentas/cache; pode ser interrompido e retomado)
    python coletar_elencos.py --refazer       ignora o cache e baixa tudo de novo
    python coletar_elencos.py --ano 2026      força a temporada (padrão: a temporada atual de cada liga)
"""
import argparse
import hashlib
import json
import math
import random
import re
import statistics as st
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path

AQUI = Path(__file__).resolve().parent
RAIZ = AQUI.parent                      # pasta do jogo (onde ficam index.html e os JSONs)
PASTA_CACHE = AQUI / 'cache'
BASE_PADRAO = 'https://api.sportmonks.com/v3'

# ======================================================================================================================
#  CONFIGURAÇÃO  (tudo que você pode querer ajustar fica aqui)
# ======================================================================================================================
LIGAS = {
    # grupo 'dom' = divisão nacional; 'cont' = copa continental. 'delta' = diferença de overall médio em relação à Série A.
    # 'saida' = arquivo gerado ({ano} vira o ano da temporada); None = só serve de régua, não gera arquivo.
    'serie_a':       dict(rotulo='Brasileirão Série A', pais='brazil', padroes=['serie a'], grupo='dom', delta=0,
                          piso=55, teto=90, saida=None),
    'serie_b':       dict(rotulo='Brasileirão Série B', pais='brazil', padroes=['serie b'], grupo='dom', delta=-5,
                          piso=48, teto=80, saida='brasileirao{ano}-serie-b.json'),
    'serie_c':       dict(rotulo='Brasileirão Série C', pais='brazil', padroes=['serie c'], grupo='dom', delta=-10,
                          piso=42, teto=74, saida='brasileirao{ano}-serie-c.json'),
    'libertadores':  dict(rotulo='Copa Libertadores', pais=None, padroes=['libertadores'], grupo='cont', delta=None,
                          piso=40, teto=90, saida='libertadores{ano}.json'),
    'sul_americana': dict(rotulo='Copa Sul-Americana', pais=None, padroes=['sudamericana', 'sul americana'], grupo='cont',
                          delta=None, piso=40, teto=90, saida='sulamericana{ano}.json'),
}
EXCLUIR_NOMES = ['women', 'feminin', 'femenin', 'u20', 'u 20', 'u19', 'u 19', 'u17', 'u 17', 'sub 20', 'youth', 'reserve']

# Diferença de overall médio por país do clube (relativa à Série A) para quem só tem estatística de copa. São palpites
# razoáveis, não verdades: ajuste ao seu gosto.
DELTA_PAIS = {'brazil': -2, 'argentina': -1.5, 'uruguay': -4, 'colombia': -4, 'chile': -5, 'ecuador': -5.5,
              'paraguay': -6, 'peru': -8, 'venezuela': -9, 'bolivia': -10}
DELTA_PAIS_PADRAO = -7

K_MINUTOS = 500          # "peso" da média da liga: quem jogou pouco é puxado para o overall médio (900 min ≈ 10 jogos)
MIN_POOL = 450           # minutos mínimos para entrar nas médias/desvios de comparação
PESO_COPA = 0.6          # minutos de copa valem 60% de minutos de liga (a amostra é menor e mais irregular)
MAX_ELENCO = 33          # tamanho máximo do elenco de cada clube
MIN_REAIS = 8            # clube com menos jogadores reais que isso na API é ignorado (dado muito incompleto)
# Composição mínima de um elenco. Clube com menos gente na API recebe jogadores FICTÍCIOS (campo "ficticio": true) até completar.
ELENCO_MINIMO = {'GOL': 2, 'ZAG': 4, 'LD': 2, 'LE': 2, 'MEI': 5, 'ATA': 4}
SIGLA_PAIS = {'brazil': 'BRA', 'argentina': 'ARG', 'uruguay': 'URU', 'colombia': 'COL', 'chile': 'CHI', 'ecuador': 'EQU',
              'paraguay': 'PAR', 'peru': 'PER', 'venezuela': 'VEN', 'bolivia': 'BOL'}
NOMES_PT = ['Lucas', 'Gabriel', 'Matheus', 'João', 'Pedro', 'Guilherme', 'Rafael', 'Felipe', 'Gustavo', 'Bruno', 'Thiago', 'Vinícius',
            'Leonardo', 'Rodrigo', 'Diego', 'Caio', 'Henrique', 'Eduardo', 'Murilo', 'Davi', 'Kauã', 'Enzo', 'Samuel', 'Igor', 'Yago',
            'Erick', 'Wesley', 'Wellington', 'Alisson', 'Jhonata', 'Renan', 'Fábio', 'Marcos', 'Nathan', 'Otávio', 'Ryan']
SOBRENOMES_PT = ['Silva', 'Santos', 'Oliveira', 'Souza', 'Lima', 'Pereira', 'Ferreira', 'Costa', 'Rodrigues', 'Almeida', 'Nascimento',
                 'Carvalho', 'Araújo', 'Ribeiro', 'Barbosa', 'Moreira', 'Cardoso', 'Teixeira', 'Rocha', 'Dias', 'Mendes', 'Freitas',
                 'Nunes', 'Correia', 'Monteiro', 'Campos', 'Batista', 'Marques', 'Pinto', 'Duarte']
NOMES_ES = ['Santiago', 'Mateo', 'Matías', 'Nicolás', 'Facundo', 'Lucas', 'Joaquín', 'Franco', 'Tomás', 'Agustín', 'Diego', 'Sebastián',
            'Bruno', 'Maximiliano', 'Emiliano', 'Gonzalo', 'Ignacio', 'Cristian', 'Brayan', 'Kevin', 'Jhon', 'Edwin', 'Darwin', 'Luis']
SOBRENOMES_ES = ['González', 'Rodríguez', 'Fernández', 'López', 'Martínez', 'Sánchez', 'Pérez', 'Gómez', 'Díaz', 'Torres', 'Vargas',
                 'Rojas', 'Castro', 'Romero', 'Silva', 'Herrera', 'Medina', 'Aguirre', 'Cabrera', 'Ríos', 'Benítez', 'Acosta', 'Mamani', 'Quispe']
TAMANHO_TITULARES = 11
PRIOR_SEM_STATS = -4     # jogador sem estatística = média dos colegas do clube + isso

# Tipos de estatística da Sportmonks, procurados pelo "developer_name" em /core/types (os IDs são descobertos sozinhos).
TIPOS = {
    'rating': ['RATING'], 'minutos': ['MINUTES_PLAYED'], 'jogos': ['APPEARANCES'],
    'goals': ['GOALS'], 'assists': ['ASSISTS'], 'saves': ['SAVES'], 'tackles': ['TACKLES'],
    'interceptions': ['INTERCEPTIONS'], 'key_passes': ['KEY_PASSES'], 'dribbles': ['SUCCESSFUL_DRIBBLES'],
    'aerials': ['AERIALS_WON'], 'shots_on_target': ['SHOTS_ON_TARGET'],
}
CONTAGENS = ['goals', 'assists', 'saves', 'tackles', 'interceptions', 'key_passes', 'dribbles', 'aerials', 'shots_on_target']

# Quanto cada estatística (em desvios-padrão por 90 min, dentro da posição) mexe em cada atributo do jogo.
AJUSTES_ATRIBUTO = {
    'drible': [('dribbles', 3.0)],
    'curva': [('key_passes', 2.0), ('assists', 1.5)],
    'posicionamento': [('goals', 2.5), ('shots_on_target', 1.0)],
    'forca': [('aerials', 2.0)],
    'marcacao': [('tackles', 2.0), ('interceptions', 2.0)],
    'reflexo': [('saves', 3.5)],
}
ATRIBUTOS = ['forca', 'curva', 'velocidade', 'drible', 'posicionamento', 'marcacao', 'reflexo', 'folego']

# Perfil padrão (média, desvio) de cada atributo em relação ao overall, por posição detalhada. É o que o brasileirao2026.json
# mostrou; se o arquivo existir, o script reaprende esses números dele na hora.
PERFIL_PADRAO = {
    'GOL': dict(forca=(-10.1, 1.8), curva=(-25.1, 2.0), velocidade=(-21.9, 1.9), drible=(-29.9, 1.7), posicionamento=(2.0, 1.9),
                marcacao=(-25.0, 1.8), reflexo=(8.2, 1.7), folego=(0.1, 4.4)),
    'ZAG': dict(forca=(-0.2, 1.8), curva=(-17.9, 2.6), velocidade=(-5.8, 1.8), drible=(-15.7, 2.2), posicionamento=(0.0, 1.5),
                marcacao=(8.1, 1.7), reflexo=(-38.1, 1.8), folego=(-6.5, 4.7)),
    'LD': dict(forca=(-4.0, 1.7), curva=(-3.8, 1.5), velocidade=(3.8, 1.7), drible=(-2.2, 1.6), posicionamento=(-2.2, 1.5),
               marcacao=(-0.1, 1.7), reflexo=(-40.0, 1.7), folego=(-3.2, 3.8)),
    'LE': dict(forca=(-4.1, 2.1), curva=(-4.8, 4.9), velocidade=(2.3, 3.9), drible=(-3.2, 5.0), posicionamento=(-1.8, 1.9),
               marcacao=(-0.2, 4.3), reflexo=(-39.7, 1.7), folego=(-5.8, 5.0)),
    'MEI': dict(forca=(1.0, 2.0), curva=(0.0, 5.8), velocidade=(-4.1, 2.6), drible=(-1.0, 5.2), posicionamento=(2.9, 1.9),
                marcacao=(-0.9, 8.1), reflexo=(-40.9, 2.0), folego=(-1.2, 4.9)),
    'ATA': dict(forca=(0.9, 4.1), curva=(0.8, 2.8), velocidade=(5.7, 3.3), drible=(5.0, 3.7), posicionamento=(4.3, 2.9),
                marcacao=(-21.3, 4.1), reflexo=(-44.0, 1.8), folego=(-7.8, 5.5)),
}
# Aparência (a API não fornece): sorteio determinístico por jogador, com as proporções do seu JSON atual.
APARENCIA_PADRAO = dict(pele={'pardo': 313, 'claro': 169, 'negro': 140}, estilo={'curto': 618, 'careca': 2, 'longo': 1, 'moicano': 1},
                        cor={'#1a1a1a': 432, '#4a2c18': 178, '#d4a338': 10, '#8c8c8c': 2}, barba=0.26)
# Nomes que a Sportmonks usa para vagas ainda indefinidas em fases classificatórias (não são clubes).
FANTASMA = re.compile(r'\b(ranked|winner|loser|tbd|tba|to be determined|qualifier|\d+(st|nd|rd|th) (place|group|ranked))\b')
ID_POSICAO = {24: 'GOL', 25: 'DEF', 26: 'MEI', 27: 'ATA'}      # usado só se a API não trouxer o nome da posição


# ======================================================================================================================
#  UTILITÁRIOS
# ======================================================================================================================
def norm(s):
    """Minúsculas, sem acento, hífen vira espaço: 'Sul-Americana' -> 'sul americana'."""
    s = unicodedata.normalize('NFKD', str(s or '')).encode('ascii', 'ignore').decode()
    return re.sub(r'\s+', ' ', s.lower().replace('-', ' ').replace('_', ' ')).strip()


def numero(v, chaves=('total', 'average', 'count', 'all')):
    """Extrai um número do 'value' de uma estatística (a Sportmonks devolve ora um número, ora um objeto)."""
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, dict):
        for k in chaves:
            if isinstance(v.get(k), (int, float)) and not isinstance(v.get(k), bool):
                return float(v[k])
        for x in v.values():
            if isinstance(x, (int, float)) and not isinstance(x, bool):
                return float(x)
    return None


def limitar(v, lo, hi):
    return max(lo, min(hi, v))


def media(l, padrao=0.0):
    return sum(l) / len(l) if l else padrao


def dp(l, padrao=1.0):
    return st.pstdev(l) if len(l) > 1 else padrao


def carregar_env(raiz):
    """Lê o .env simples (CHAVE=valor). Nunca imprime valores."""
    env, arq = {}, raiz / '.env'
    if arq.exists():
        for linha in arq.read_text(encoding='utf-8-sig').splitlines():
            linha = linha.strip()
            if linha and not linha.startswith('#') and '=' in linha:
                k, v = linha.split('=', 1)
                env[k.strip()] = v.strip().strip('"\'')
    return env


def posicao_do_nome(nome):
    """Nome da posição da API (em inglês) -> (posicao do jogo, posicaoDetalhada). None se não reconhece."""
    n = norm(nome)
    if not n:
        return None
    if 'goalkeeper' in n or n in ('gk', 'goleiro'):
        return 'GOL', 'GOL'
    if 'left back' in n or 'left wing back' in n or 'left wingback' in n:
        return 'DEF', 'LE'
    if 'right back' in n or 'right wing back' in n or 'right wingback' in n:
        return 'DEF', 'LD'
    if 'centre back' in n or 'center back' in n or 'central defender' in n:
        return 'DEF', 'ZAG'
    if 'midfield' in n:                      # antes de 'defen': "Defensive Midfield" (volante) é meio-campo, não defesa
        return 'MEI', 'MEI'
    if 'defen' in n:
        return 'DEF', None
    if any(x in n for x in ('wing', 'forward', 'striker', 'attack')):
        return 'ATA', 'ATA'
    return None


def nome_exibicao(p):
    """'A. Rossi' + firstname 'Agustin' -> 'Agustin Rossi'; apelido de uma palavra fica como está."""
    nome = (p.get('display_name') or p.get('common_name') or p.get('name') or '').strip()
    primeiro = (p.get('firstname') or '').strip().split(' ')[0] if p.get('firstname') else ''
    m = re.match(r'^([A-ZÀ-Ý])\.\s+(.+)$', nome)
    if m and primeiro and primeiro[0].upper() == m.group(1):
        return f'{primeiro} {m.group(2)}'
    return nome or (p.get('name') or 'Jogador')


# ======================================================================================================================
#  CLIENTE DA API  (cache em disco, paginação, limite de requisições)
# ======================================================================================================================
class ApiErro(Exception):
    def __init__(self, status, msg):
        super().__init__(f'HTTP {status}: {msg}')
        self.status, self.msg = status, msg


class Api:
    def __init__(self, token, base=BASE_PADRAO, pasta_cache=PASTA_CACHE, refazer=False, cache_horas=72, quieto=False):
        self.token, self.base = token, base.rstrip('/')
        self.pasta, self.refazer, self.ttl = pasta_cache, refazer, cache_horas * 3600
        self.pasta.mkdir(parents=True, exist_ok=True)
        self.chamadas = self.acertos_cache = 0
        self.quieto = quieto

    def _arquivo(self, caminho, params):
        h = hashlib.sha1((caminho + json.dumps(params, sort_keys=True)).encode()).hexdigest()[:14]
        return self.pasta / (re.sub(r'[^A-Za-z0-9]+', '_', caminho).strip('_')[:60] + '__' + h + '.json')

    def get(self, caminho, params=None):
        """GET com cache. Devolve o JSON completo da resposta."""
        params = dict(params or {})
        arq = self._arquivo(caminho, params)
        if not self.refazer and arq.exists() and time.time() - arq.stat().st_mtime < self.ttl:
            self.acertos_cache += 1
            return json.loads(arq.read_text(encoding='utf-8'))
        corpo = self._requisitar(caminho, params)
        arq.write_text(json.dumps(corpo, ensure_ascii=False), encoding='utf-8')
        return corpo

    def _requisitar(self, caminho, params):
        qs = urllib.parse.urlencode(params, safe=';:,.', quote_via=urllib.parse.quote)
        url = f'{self.base}{caminho}' + (f'?{qs}' if qs else '')
        req = urllib.request.Request(url, headers={'Authorization': self.token, 'Accept': 'application/json',
                                                   'User-Agent': 'decisivo-coletor/1.0'})
        for tentativa in range(5):
            try:
                with urllib.request.urlopen(req, timeout=60) as r:
                    corpo = json.loads(r.read().decode('utf-8'))
                self.chamadas += 1
                rl = corpo.get('rate_limit') or {}
                if isinstance(rl.get('remaining'), int) and rl['remaining'] < 3:     # perto do limite por hora: espera zerar
                    espera = int(rl.get('resets_in_seconds') or 60) + 1
                    print(f'  (limite de requisições quase no fim; aguardando {espera}s)')
                    time.sleep(espera)
                return corpo
            except urllib.error.HTTPError as e:
                texto = e.read().decode('utf-8', 'ignore')[:300]
                if e.code == 429:
                    espera = 65
                    try:
                        espera = int((json.loads(texto).get('data') or {}).get('resets_in_seconds', 60)) + 2
                    except Exception:
                        pass
                    print(f'  (HTTP 429: limite por hora atingido; aguardando {espera}s e continuando)')
                    time.sleep(espera)
                    continue
                if e.code >= 500 and tentativa < 4:
                    time.sleep(3 * (tentativa + 1))
                    continue
                raise ApiErro(e.code, texto)
            except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
                if tentativa == 4:
                    raise ApiErro(0, f'sem conexão com {self.base}: {e}')
                time.sleep(3 * (tentativa + 1))
        raise ApiErro(0, 'falhou após 5 tentativas')

    def paginar(self, caminho, params=None):
        """Percorre todas as páginas (has_more) e devolve a lista 'data' inteira."""
        params, pagina, saida = dict(params or {}), 1, []
        while True:
            corpo = self.get(caminho, {**params, 'page': pagina, 'per_page': 50})
            dados = corpo.get('data')
            if isinstance(dados, list):
                saida += dados
            elif isinstance(dados, dict):
                saida.append(dados)
            if not (corpo.get('pagination') or {}).get('has_more'):
                return saida
            pagina += 1


# ======================================================================================================================
#  DESCOBERTA: tipos de estatística, ligas do plano, temporadas e clubes
# ======================================================================================================================
def descobrir_tipos(api):
    """Devolve (ids das estatísticas que usamos, nome de cada type_id para as posições)."""
    todos = api.paginar('/core/types')
    por_nome, nomes = {}, {}
    for t in todos:
        nomes[t.get('id')] = t.get('name') or t.get('developer_name') or ''
        for chave in (t.get('developer_name'), t.get('code')):
            if chave:
                por_nome.setdefault(str(chave).upper().replace('-', '_').replace(' ', '_'), t.get('id'))
    ids = {k: next((por_nome[a] for a in alias if a in por_nome), None) for k, alias in TIPOS.items()}
    return ids, nomes


def classificar_liga(liga):
    """Descobre a qual das nossas competições uma liga da API corresponde (ou None)."""
    nome = norm(liga.get('name'))
    if any(x in nome for x in EXCLUIR_NOMES):
        return None
    pais = norm((liga.get('country') or {}).get('name'))
    for chave, cfg in LIGAS.items():
        if any(p in nome for p in cfg['padroes']) and (cfg['pais'] is None or pais == cfg['pais']):
            return chave
    return None


def descobrir_ligas(api, ano):
    """Entre as ligas liberadas pelo seu plano, acha as nossas e escolhe a temporada do ANO pedido (não a 'atual' da API)."""
    achadas = {}
    for liga in api.paginar('/football/leagues', {'include': 'country;currentSeason'}):
        chave = classificar_liga(liga)
        if not chave or chave in achadas:
            continue
        det = api.get(f"/football/leagues/{liga['id']}", {'include': 'seasons'}).get('data') or {}
        temporadas = det.get('seasons') or []
        escolhida = next((s for s in temporadas if re.fullmatch(rf'(\d{{4}}/)?{ano}', str(s.get('name')).strip())), None)
        if not escolhida:
            atual = liga.get('currentSeason') or liga.get('currentseason')
            if atual and str(ano) in str(atual.get('name')):
                escolhida = atual
        if not escolhida:
            print(f"     (aviso) {liga.get('name')}: sem temporada {ano} na API; ignorada")
            continue
        achadas[chave] = dict(liga_id=liga['id'], liga_nome=liga.get('name'), season_id=escolhida['id'], ano=ano)
    return achadas


# ======================================================================================================================
#  COLETA DE ELENCOS E ESTATÍSTICAS
# ======================================================================================================================
class Coletor:
    def __init__(self, api, ids_tipos, nomes_tipos, ligas):
        self.api, self.T, self.nomes_tipos, self.ligas = api, ids_tipos, nomes_tipos, ligas
        self.temporada_liga = {v['season_id']: k for k, v in ligas.items()}
        self.modo = None            # 'aninhado' (estatísticas vêm junto com o elenco) ou 'por_jogador'

    def clubes_da_liga(self, chave):
        """Clubes da temporada, SEM os marcadores de posição da Sportmonks ('6th ranked', 'Winner of...', etc.)."""
        itens = self.api.paginar(f"/football/teams/seasons/{self.ligas[chave]['season_id']}", {'include': 'country'})
        bons, self.ignorados = {}, []
        for t in itens:
            if t.get('placeholder') or FANTASMA.search(norm(t.get('name'))):
                self.ignorados.append(t.get('name'))
                continue
            bons[t['id']] = dict(id=t['id'], nome=t.get('name'), pais=norm((t.get('country') or {}).get('name')))
        return bons

    def _elenco_bruto(self, tid, com_stats):
        inc = 'player.statistics.details;position;detailedPosition' if com_stats else 'player;position;detailedPosition'
        return self.api.paginar(f'/football/squads/teams/{tid}', {'include': inc})

    def detectar_modo(self, tids):
        """Testa se o elenco já traz as estatísticas dentro (1 chamada por clube) ou se é preciso ir jogador a jogador.
        Só conclui depois de ver clubes com elenco de verdade (clube vazio não prova nada)."""
        vistos = 0
        for tid in list(tids)[:8]:
            try:
                linhas = self._elenco_bruto(tid, True)
            except ApiErro as e:
                print(f'  (include aninhado recusado: {e.msg[:120]}; usando o modo jogador a jogador)')
                self.modo = 'por_jogador'
                return
            if len(linhas) < 5:
                continue
            vistos += 1
            if any((l.get('player') or {}).get('statistics') for l in linhas):
                self.modo = 'aninhado'
                return
            if vistos >= 3:
                break
        self.modo = 'por_jogador'
        if not vistos:
            print('  (aviso) nenhum dos primeiros clubes tinha elenco; modo de coleta assumido: jogador a jogador')

    def elenco(self, tid):
        """Lista de dicts: id, nome, nascimento, pos, det, linhas_stat (estatísticas brutas por temporada)."""
        linhas = self._elenco_bruto(tid, self.modo == 'aninhado')
        saida = []
        for l in linhas:
            p = l.get('player') or {}
            pid = l.get('player_id') or p.get('id')
            if not pid:
                continue
            pos = self._posicao(l, p)
            stats = p.get('statistics')
            if self.modo == 'por_jogador':
                det = self.api.get(f'/football/players/{pid}', {'include': 'statistics.details'}).get('data') or {}
                stats = det.get('statistics')
            saida.append(dict(id=pid, nome=nome_exibicao(p), nascimento=p.get('date_of_birth'), pos=pos[0], det=pos[1],
                              camisa=l.get('jersey_number'), linhas_stat=stats or []))
        return saida

    def _posicao(self, linha, p):
        """Descobre posição/posicaoDetalhada olhando nomes incluídos, depois os IDs, e por fim o padrão."""
        nomes = [(linha.get('detailedPosition') or linha.get('detailedposition') or {}).get('name'),
                 self.nomes_tipos.get(linha.get('detailed_position_id') or p.get('detailed_position_id')),
                 (linha.get('position') or {}).get('name'),
                 self.nomes_tipos.get(linha.get('position_id') or p.get('position_id'))]
        geral = ID_POSICAO.get(linha.get('position_id') or p.get('position_id'))
        achado = None
        for n in nomes:
            r = posicao_do_nome(n)
            if r and (achado is None or (achado[1] is None and r[1])):
                achado = r
        pos = achado[0] if achado else (geral or 'MEI')
        det = achado[1] if achado else None
        if pos == 'DEF' and det is None:
            det = 'ZAG'
        return pos, det or pos

    def extrair_stats(self, linhas_stat):
        """Soma as linhas de estatística das temporadas que nos interessam: {liga: {minutos, rating, contagens}}."""
        T, saida = self.T, {}
        for s in linhas_stat or []:
            liga = self.temporada_liga.get(s.get('season_id'))
            if not liga:
                continue
            det = {d.get('type_id'): d.get('value') for d in (s.get('details') or [])}
            minutos = numero(det.get(T['minutos']), ('total',)) if T['minutos'] else None
            jogos = numero(det.get(T['jogos']), ('total', 'all')) if T['jogos'] else None
            if not minutos:
                minutos = (jogos or 0) * 70
            if minutos <= 0:
                continue
            acc = saida.setdefault(liga, dict(minutos=0.0, soma_rating=0.0, min_rating=0.0, times={}, **{c: 0.0 for c in CONTAGENS}))
            acc['minutos'] += minutos
            if s.get('team_id'):
                acc['times'][s['team_id']] = acc['times'].get(s['team_id'], 0.0) + minutos
            r = numero(det.get(T['rating']), ('average', 'total')) if T['rating'] else None
            if r and 3 < r < 10:
                acc['soma_rating'] += r * minutos
                acc['min_rating'] += minutos
            for c in CONTAGENS:
                if T[c]:
                    acc[c] += numero(det.get(T[c]), ('total', 'count', 'all')) or 0
        for acc in saida.values():
            acc['rating'] = acc['soma_rating'] / acc['min_rating'] if acc['min_rating'] > 0 else None
        return saida


# ======================================================================================================================
#  CALIBRAÇÃO E OVERALL
# ======================================================================================================================
def _resolver(A, b):
    """Resolve A·x = b por eliminação de Gauss com pivô (sem numpy: o script só usa a biblioteca padrão)."""
    n = len(b)
    M = [row[:] + [b[i]] for i, row in enumerate(A)]
    for c in range(n):
        piv = max(range(c, n), key=lambda r: abs(M[r][c]))
        M[c], M[piv] = M[piv], M[c]
        if abs(M[c][c]) < 1e-12:
            continue
        for r in range(c + 1, n):
            f = M[r][c] / M[c][c]
            for k in range(c, n + 1):
                M[r][k] -= f * M[c][k]
    x = [0.0] * n
    for r in range(n - 1, -1, -1):
        x[r] = (M[r][n] - sum(M[r][k] * x[k] for k in range(r + 1, n))) / M[r][r] if abs(M[r][r]) > 1e-12 else 0.0
    return x


def regressao(X, y, lam=1.0):
    """Mínimos quadrados com regularização (ridge; o intercepto não é penalizado) + correlação por validação cruzada leave-one-out.
    Devolve (coeficientes, r_loo, rmse_loo)."""
    k = len(X[0])
    XtX = [[sum(r[i] * r[j] for r in X) for j in range(k)] for i in range(k)]
    Xty = [sum(r[i] * yy for r, yy in zip(X, y)) for i in range(k)]

    def ajustar(A, b):
        A = [[A[i][j] + (lam if (i == j and i > 0) else 0.0) for j in range(k)] for i in range(k)]
        return _resolver(A, b)
    coef = ajustar(XtX, Xty)
    prev = []
    for r, yy in zip(X, y):                         # leave-one-out: retira a linha i das somas e reajusta
        A = [[XtX[i][j] - r[i] * r[j] for j in range(k)] for i in range(k)]
        b = [Xty[i] - r[i] * yy for i in range(k)]
        c = ajustar(A, b)
        prev.append(sum(ci * ri for ci, ri in zip(c, r)))
    mp, my = media(prev), media(y)
    cov = media([(a - mp) * (b - my) for a, b in zip(prev, y)])
    r_loo = cov / (max(dp(prev), 1e-9) * max(dp(y), 1e-9))
    rmse = math.sqrt(media([(a - b) ** 2 for a, b in zip(prev, y)]))
    return coef, r_loo, rmse


class Modelo:
    """Transforma estatísticas em overall. Calibrado com os overalls que você já revisou na Série A.

        overall = a + delta_da_divisão + b1·nota + b2·presença + b3·força_do_clube + b4·(idade − 27)

    nota           nota média da API, padronizada dentro da liga e da posição, encolhida para a média quando há poucos minutos
    presença       fração dos jogos do clube que o jogador disputou (0 a 1): é o que separa titular de reserva
    força do clube média da nota padronizada dos jogadores de linha do clube (sem contar o próprio jogador)
    idade          jogador mais velho tende a ter overall maior (experiência/reputação nos seus overalls revisados)
    Os coeficientes (a, b1..b4) são aprendidos POR POSIÇÃO com os seus overalls; a validação cruzada diz o quanto o modelo acerta.
    """
    LAMBDA = 1.0

    def __init__(self, jogadores, existentes_por_id, avisos, elenco_de, ano):
        self.jog, self.exist, self.avisos, self.ano = jogadores, existentes_por_id, avisos, ano
        self.pool, self.p90, self.coef, self.r, self.rmse, self.n = {}, {}, {}, {}, {}, {}
        self.clube_de = {}
        for t, ids in elenco_de.items():
            for i in ids:
                self.clube_de.setdefault(i, t)
        self._pools()
        self._presenca()
        self._forca_clube()
        self._calibrar()

    # ---- nota padronizada
    def _pools(self):
        notas, cont = defaultdict(list), defaultdict(list)
        for j in self.jog.values():
            for liga, s in j['stats'].items():
                if s['minutos'] >= MIN_POOL:
                    if s['rating']:
                        notas[(liga, j['pos'])].append(s['rating'])
                        notas[(liga, '*')].append(s['rating'])
                    for c in CONTAGENS:
                        cont[(liga, j['pos'], c)].append(s[c] / s['minutos'] * 90)
        for k, v in notas.items():
            self.pool[k] = (media(v), max(dp(v), 0.15))
        for k, v in cont.items():
            if len(v) >= 15:
                self.p90[k] = (media(v), max(dp(v), 0.01))

    def z(self, j):
        """Nota padronizada e encolhida (shrinkage) de um jogador; None se não há nota nenhuma."""
        num = den = 0.0
        for liga, s in j['stats'].items():
            if not s['rating']:
                continue
            mu, sd = self.pool.get((liga, j['pos'])) or self.pool.get((liga, '*')) or (6.6, 0.35)
            peso = s['minutos'] * (PESO_COPA if LIGAS[liga]['grupo'] == 'cont' else 1.0)
            num += peso * (s['rating'] - mu) / sd
            den += peso
        return None if den == 0 else num / (den + K_MINUTOS)

    # ---- presença em campo: minutos / minutos do clube naquela competição (cada clube joga um número diferente de jogos)
    def _presenca(self):
        mx, mx_liga = {}, defaultdict(float)
        for j in self.jog.values():
            for liga, s in j['stats'].items():
                mx_liga[liga] = max(mx_liga[liga], s['minutos'])
                for t, mins in (s.get('times') or {}).items():
                    mx[(liga, t)] = max(mx.get((liga, t), 0.0), mins)
        self.cap = {k: max(0.85 * v, 270.0) for k, v in mx.items()}
        self.cap_liga = {k: max(0.85 * v, 270.0) for k, v in mx_liga.items()}

    def m(self, j):
        dom = cup = 0.0
        for liga, s in j['stats'].items():
            times = s.get('times') or {}
            f = sum(mins / self.cap.get((liga, t), self.cap_liga[liga]) for t, mins in times.items())
            resto = s['minutos'] - sum(times.values())
            if resto > 0:
                f += resto / self.cap_liga[liga]
            if LIGAS[liga]['grupo'] == 'dom':
                dom += f
            else:
                cup += f
        return min(1.0, dom + cup * (0.8 if dom > 0 else 1.0))

    # ---- força do clube
    def _forca_clube(self):
        self.cz = defaultdict(lambda: [0.0, 0])      # tid -> [soma de z, quantidade]
        self.cz_membro = {}
        for pid, t in self.clube_de.items():
            j = self.jog[pid]
            if j['pos'] == 'GOL' or self.m(j) < 0.25:
                continue
            z = self.z(j)
            if z is not None:
                self.cz[t][0] += z
                self.cz[t][1] += 1
                self.cz_membro[pid] = z

    def clubez(self, pid, t):
        soma, n = self.cz[t] if t in self.cz else (0.0, 0)
        if pid in self.cz_membro and self.clube_de.get(pid) == t:
            soma, n = soma - self.cz_membro[pid], n - 1
        return soma / n if n >= 5 else 0.0

    def idade_c(self, j):
        return limitar(self.ano - int(j['nascimento'][:4]), 17, 38) - 27 if j.get('nascimento') else 0

    def _x(self, j, t):
        z = self.z(j)
        return [1.0, 0.0 if z is None else z, self.m(j), self.clubez(j['id'], t), float(self.idade_c(j))]

    # ---- calibração com os seus overalls
    def _calibrar(self):
        dados = defaultdict(list)
        for pid, ex in self.exist.items():
            j = self.jog.get(pid)
            if j and pid in self.clube_de:
                dados[ex['posicao']].append((self._x(j, self.clube_de[pid]), float(ex['ovr'])))
        todos = [d for v in dados.values() for d in v]
        if len(todos) < 60:
            self.avisos.append(f'Calibração com poucos jogadores da Série A casados ({len(todos)}). Usei coeficientes padrão; '
                               'confira se o brasileirao2026.json tem idSportmonks.')
        padrao = [69.0, 3.0, 8.0, 3.5, 0.25]
        for pos in ('GOL', 'DEF', 'MEI', 'ATA'):
            v = dados.get(pos, [])
            if len(v) < 30:
                v = todos
            if len(v) < 30:
                self.coef[pos], self.r[pos], self.rmse[pos], self.n[pos] = padrao, 0.0, 0.0, len(v)
                continue
            self.coef[pos], self.r[pos], self.rmse[pos] = regressao([x for x, _ in v], [y for _, y in v], self.LAMBDA)
            self.n[pos] = len(v)
        fracos = [p for p, r in self.r.items() if r < 0.5]
        if fracos:
            self.avisos.append('Correlação fraca (<0,50, validação cruzada) entre o modelo e seus overalls revisados em: ' + ', '.join(fracos) +
                               '. Vale revisar à mão os craques dessas posições nas divisões de baixo.')

    def ovr(self, j, delta, t):
        c = self.coef[j['pos']]
        x = self._x(j, t)
        return c[0] + delta + sum(ci * xi for ci, xi in zip(c[1:], x[1:]))

    def z_p90(self, j, liga, metrica):
        s = j['stats'].get(liga)
        ref = self.p90.get((liga, j['pos'], metrica))
        if not s or not ref or s['minutos'] < 90:
            return 0.0
        z = limitar((s[metrica] / s['minutos'] * 90 - ref[0]) / ref[1], -2.5, 2.5)
        return z * s['minutos'] / (s['minutos'] + K_MINUTOS)


# ======================================================================================================================
#  GERAÇÃO DE ATRIBUTOS, APARÊNCIA E ESCALAÇÃO
# ======================================================================================================================
def aprender_perfil(clubes_existentes):
    """Reaprende (média, desvio) de cada atributo - overall por posição detalhada a partir do JSON revisado."""
    perfil = {k: dict(v) for k, v in PERFIL_PADRAO.items()}
    amostra = defaultdict(lambda: defaultdict(list))
    pele, estilo, cor, barba = defaultdict(int), defaultdict(int), defaultdict(int), []
    for c in clubes_existentes:
        for p in c['jogadores']:
            det = p.get('posicaoDetalhada') or p['posicao']
            for a in ATRIBUTOS:
                amostra[det][a].append(p[a] - p['ovr'])
            ap = p.get('aparencia') or {}
            if ap:
                pele[ap['pele']] += 1; estilo[ap['cabeloEstilo']] += 1; cor[ap['cabeloCor']] += 1; barba.append(1 if ap['barba'] else 0)
    for det, attrs in amostra.items():
        if det in perfil and len(attrs['forca']) >= 20:
            perfil[det] = {a: (media(v), max(dp(v), 0.8)) for a, v in attrs.items()}
    ap = dict(APARENCIA_PADRAO)
    if sum(pele.values()) >= 100:
        ap = dict(pele=dict(pele), estilo=dict(estilo), cor=dict(cor), barba=media(barba))
    return perfil, ap


def sorteio(chave, pesos):
    r = random.Random(chave)
    return r.choices(list(pesos), weights=list(pesos.values()))[0]


def gerar_aparencia(pid, ap):
    r = random.Random(f'barba:{pid}')
    return dict(pele=sorteio(f'pele:{pid}', ap['pele']), cabeloEstilo=sorteio(f'estilo:{pid}', ap['estilo']),
                cabeloCor=sorteio(f'cor:{pid}', ap['cor']), barba=r.random() < ap['barba'])


def gerar_atributos(j, ovr, modelo, perfil, liga_principal, ano):
    """Atributos = overall + perfil da posição + ajuste pelas estatísticas + ruído determinístico por jogador."""
    det = j['det'] if j['det'] in perfil else j['pos']
    rng = random.Random(f"attr:{j['id']}")
    idade = (ano - int(j['nascimento'][:4])) if j.get('nascimento') else 27
    saida = {}
    for a in ATRIBUTOS:
        mu, sd = perfil[det][a]
        v = ovr + mu + rng.gauss(0, sd * 0.7)
        if liga_principal:
            for metrica, peso in AJUSTES_ATRIBUTO.get(a, []):
                if (a == 'reflexo') == (j['pos'] == 'GOL'):          # reflexo só do goleiro; os outros ajustes só de quem joga na linha
                    v += peso * modelo.z_p90(j, liga_principal, metrica)
        if a == 'velocidade' and idade > 28:
            v -= 0.3 * (idade - 28)
        if a == 'folego' and liga_principal:
            s = j['stats'][liga_principal]
            v += 4 * (limitar(s['minutos'] / 2500, 0, 1) - 0.5)
        saida[a] = int(round(limitar(v, 15, 99)))
    return saida


def escolher_titulares(jogadores):
    """4-3-3 como o jogo espera: 1 GOL, 2 ZAG + LD + LE, 3 MEI, 3 ATA. Critério: overall + presença em campo."""
    def nota(p):
        return p['ovr'] + 6 * limitar(p['_minutos'] / 2500, 0, 1)
    ordem = sorted(jogadores, key=nota, reverse=True)
    escolhidos = []

    def pegar(filtro, n):
        for p in ordem:
            if n == 0:
                break
            if p not in escolhidos and filtro(p):
                escolhidos.append(p)
                n -= 1
    pegar(lambda p: p['posicao'] == 'GOL', 1)
    pegar(lambda p: p['posicaoDetalhada'] == 'LD', 1)
    pegar(lambda p: p['posicaoDetalhada'] == 'LE', 1)
    pegar(lambda p: p['posicaoDetalhada'] == 'ZAG', 2)
    pegar(lambda p: p['posicao'] == 'DEF', 4 - sum(1 for p in escolhidos if p['posicao'] == 'DEF'))
    pegar(lambda p: p['posicao'] == 'MEI', 3)
    pegar(lambda p: p['posicao'] == 'ATA', 3)
    pegar(lambda p: p['posicao'] != 'GOL', TAMANHO_TITULARES - len(escolhidos))        # elenco desfalcado: completa com quem tiver
    for p in jogadores:
        p['titular'] = p in escolhidos


def chave_div_clube(info):
    """Divisão do clube (para piso/teto): a mais alta entre A/B/C; copa se for só de copa."""
    for k in ('serie_a', 'serie_b', 'serie_c'):
        if k in info['ligas']:
            return k
    return 'libertadores'


def validar(j, exigir_par=True):
    """Mesma regra do Dados.validar do jogo: clubes em número par (>= 4) e 11 titulares em cada um."""
    erros = []
    n = len(j['clubes'])
    if n < 4 or (exigir_par and n % 2):
        erros.append(f'{n} clubes (o modo campeonato do jogo exige número par >= 4)')
    for c in j['clubes']:
        t = sum(1 for p in c['jogadores'] if p['titular'])
        if t != TAMANHO_TITULARES:
            erros.append(f"{c['nome']}: {t} titulares")
    return erros


# ======================================================================================================================
#  PIPELINE
# ======================================================================================================================
def pipeline(api, args):
    avisos = []
    print('1/6  Descobrindo tipos de estatística e ligas do seu plano...')
    ids_tipos, nomes_tipos = descobrir_tipos(api)
    faltam = [k for k, v in ids_tipos.items() if v is None]
    if ids_tipos['rating'] is None or ids_tipos['minutos'] is None:
        sys.exit('ERRO: a API não expõe RATING/MINUTES_PLAYED para este token. Rode --diagnostico para detalhes.')
    if faltam:
        avisos.append('Estatísticas não encontradas (ajustes de atributo ligados a elas ficam desligados): ' + ', '.join(faltam))
    ligas = descobrir_ligas(api, args.ano)
    for k in LIGAS:
        print(f"     {LIGAS[k]['rotulo']:<22} " + (f"{ligas[k]['liga_nome']}  (liga {ligas[k]['liga_id']}, temporada {ligas[k]['season_id']}, {ligas[k]['ano']})" if k in ligas else 'NÃO ENCONTRADA no seu plano'))
    if 'serie_a' not in ligas:
        sys.exit('ERRO: a Série A precisa estar no plano: ela é a régua de calibração.')
    ausentes = [LIGAS[k]['rotulo'] for k in LIGAS if k not in ligas]
    if ausentes:
        avisos.append('Ligas fora do plano (nada será gerado para elas): ' + ', '.join(ausentes))
    ano = ligas['serie_a']['ano']

    print('2/6  Lendo seu brasileirao%s.json (régua de calibração)...' % ano)
    arq_a = RAIZ / f'brasileirao{ano}.json'
    existentes, clubes_existentes = {}, []
    if arq_a.exists():
        clubes_existentes = json.loads(arq_a.read_text(encoding='utf-8'))['clubes']
        for c in clubes_existentes:
            for p in c['jogadores']:
                if p.get('idSportmonks'):
                    existentes[p['idSportmonks']] = dict(p, _clube=c['nome'])
        print(f'     {len(existentes)} jogadores com idSportmonks em {len(clubes_existentes)} clubes')
    else:
        avisos.append(f'{arq_a.name} não encontrado: sem calibração (valores padrão) e sem preservar jogadores revisados.')
    perfil, apar = aprender_perfil(clubes_existentes)

    print('3/6  Listando clubes de cada liga e baixando elencos com estatísticas...')
    col = Coletor(api, ids_tipos, nomes_tipos, ligas)
    clubes = {}                                # team_id -> info (+ ligas em que joga)
    for chave in ligas:
        for tid, info in col.clubes_da_liga(chave).items():
            clubes.setdefault(tid, dict(info, ligas=set()))['ligas'].add(chave)
    print(f'     {len(clubes)} clubes distintos' + (f" (ignorados como marcadores de posição: {', '.join(sorted(set(getattr(col, 'ignorados', []) or [])))})" if getattr(col, 'ignorados', None) else ''))
    if not clubes:
        sys.exit('ERRO: nenhum clube retornado. Rode --diagnostico.')
    col.detectar_modo(clubes)
    if col.modo == 'por_jogador':
        print('     modo jogador a jogador: serão MUITAS chamadas (~30 por clube). O cache guarda o progresso; se o limite por hora '
              'for atingido o script espera e continua sozinho.')
    jogadores, elenco_de = {}, {}
    for i, (tid, info) in enumerate(clubes.items(), 1):
        try:
            lista = col.elenco(tid)
        except ApiErro as e:
            avisos.append(f"Elenco de {info['nome']} (time {tid}) falhou: {e.msg[:100]}")
            continue
        if len(lista) < MIN_REAIS:
            avisos.append(f"{info['nome']} (time {tid}) ignorado: só {len(lista)} jogadores no elenco da API")
            continue
        elenco_de[tid] = []
        for e in lista:
            j = jogadores.setdefault(e['id'], dict(id=e['id'], nome=e['nome'], nascimento=e['nascimento'], pos=e['pos'], det=e['det'],
                                                   stats={}, time=tid))
            for liga, s in col.extrair_stats(e['linhas_stat']).items():
                j['stats'].setdefault(liga, s)              # as estatísticas são do jogador (não do clube): se ele aparece em dois elencos, não soma de novo
            elenco_de[tid].append(e['id'])
        print(f"\r     [{i}/{len(clubes)}] {info['nome'][:30]:<30}", end='', flush=True)
    print()

    # Jogador listado em dois elencos (empréstimo: a API lista no clube dono E no que recebeu): fica só em um.
    dono = defaultdict(list)
    for t, ids in elenco_de.items():
        for pid in ids:
            dono[pid].append(t)
    removidos = 0
    for pid, ts in dono.items():
        if len(ts) < 2:
            continue
        j = jogadores[pid]
        doms = [(sum(s['minutos'] for s in [j['stats'][k]]), k) for k in j['stats'] if LIGAS[k]['grupo'] == 'dom']
        liga_ref = max(doms)[1] if doms else None

        def pontos(t, j=j, liga_ref=liga_ref):
            p = 0.0
            if liga_ref and j['stats'][liga_ref].get('times'):                    # 1) clube em que mais jogou (se a API informa)
                p += j['stats'][liga_ref]['times'].get(t, 0) / 100.0
            if liga_ref and liga_ref in clubes[t]['ligas']:                       # 2) clube da divisão em que ele mais jogou
                p += 1000
            if pid in existentes and any(existentes[pid]['_clube'] == nome_antigo for nome_antigo in [clubes[t]['nome']]):
                p += 5000                                                         # 3) clube que já é dele no seu JSON da Série A
            return p
        ficar = max(ts, key=pontos)
        for t in ts:
            if t != ficar:
                elenco_de[t].remove(pid)
                removidos += 1
    if removidos:
        print(f'     {removidos} jogadores estavam em dois elencos (empréstimos); mantido só um clube para cada')
    for chave in ('serie_a', 'serie_b', 'serie_c'):
        n = sum(1 for t, i in clubes.items() if chave in i['ligas'] and t in elenco_de)
        if chave in ligas and n != 20:
            avisos.append(f"{LIGAS[chave]['rotulo']}: {n} clubes com elenco (esperado 20). Veja os nomes no diagnóstico; se sobrar/faltar clube, me avise.")
    print('4/6  Calibrando a fórmula com a Série A...')
    modelo = Modelo(jogadores, existentes, avisos, elenco_de, ano)
    for pos, c in modelo.coef.items():
        print(f'     {pos}: {modelo.n[pos]:>3} jogadores | acerto (validação cruzada) r = {modelo.r[pos]:.2f}, erro típico {modelo.rmse[pos]:.1f} pontos | '
              f'nota {c[1]:+.1f}  presença {c[2]:+.1f}  força do clube {c[3]:+.1f}  idade {c[4]:+.2f}/ano')

    print('5/6  Gerando overall, atributos, aparência e titulares...')
    # nomes dos clubes: o mesmo nome do seu JSON quando o elenco coincide (>= 5 jogadores em comum)
    nome_clube = {}
    for tid, info in clubes.items():
        melhor = None
        for c in clubes_existentes:
            comum = len({p.get('idSportmonks') for p in c['jogadores']} & set(elenco_de.get(tid, [])))
            if comum >= 5 and (melhor is None or comum > melhor[0]):
                melhor = (comum, c['nome'])
        nome_clube[tid] = melhor[1] if melhor else info['nome']
    por_nome = defaultdict(list)
    for tid in elenco_de:
        por_nome[nome_clube[tid]].append(tid)
    nomes_serie_a = {c['nome'] for c in clubes_existentes}
    for nome, tids in por_nome.items():
        # repete o nome em países/clubes diferentes, ou pega o nome de um clube da Série A que NÃO é este
        if len(tids) > 1 or (nome in nomes_serie_a and not any(nome == c['nome'] and len({p.get('idSportmonks') for p in c['jogadores']} & set(elenco_de[tids[0]])) >= 5 for c in clubes_existentes)):
            for tid in tids:
                suf = SIGLA_PAIS.get(clubes[tid]['pais'], (clubes[tid]['pais'] or '?')[:3].upper())
                nome_clube[tid] = f'{nome} ({suf})'
                avisos.append(f'Nome repetido: "{nome}" virou "{nome_clube[tid]}" (time {tid}).')

    def delta_clube(tid, info):
        for k in ('serie_a', 'serie_b', 'serie_c'):
            if k in info['ligas']:
                return LIGAS[k]['delta']
        return DELTA_PAIS.get(info['pais'], DELTA_PAIS_PADRAO)

    saida_clube = {}
    sem_stats = total = fict_total = 0
    for tid, info in clubes.items():
        if tid not in elenco_de:
            continue
        base_delta = delta_clube(tid, info)
        registros, ovrs_com_stats = [], []
        for pid in elenco_de[tid]:
            j = jogadores[pid]
            if pid in existentes:                                            # já revisado por você: copia sem mexer
                ex = {k: v for k, v in existentes[pid].items() if not k.startswith('_')}
                ex['_minutos'] = sum(s['minutos'] for s in j['stats'].values())
                registros.append(ex)
                ovrs_com_stats.append(ex['ovr'])
                continue
            dom = [(s['minutos'], k) for k, s in j['stats'].items() if LIGAS[k]['grupo'] == 'dom']
            delta = LIGAS[max(dom)[1]]['delta'] if dom else base_delta
            o = modelo.ovr(j, delta, tid)
            principal = max(((s['minutos'], k) for k, s in j['stats'].items()), default=(0, None))[1]
            # piso/teto: o da divisão em que ele mais jogou; sem isso, o da divisão do clube; sem isso, o das copas
            nacionais_do_clube = [k for k in ('serie_a', 'serie_b', 'serie_c') if k in info['ligas']]
            chave_lim = max(dom)[1] if dom else (nacionais_do_clube[0] if nacionais_do_clube else 'libertadores')
            registros.append(dict(_j=j, _o=o, _sem=not j['stats'], _principal=principal, _lim=LIGAS[chave_lim]))
            ovrs_com_stats.append(o)
        ref = media(ovrs_com_stats, 69 + base_delta) + PRIOR_SEM_STATS
        finais = []
        for r in registros:
            if '_j' not in r:
                finais.append(r)
                continue
            j, o, lim = r['_j'], r['_o'], r['_lim']
            total += 1
            sem_stats += 1 if r['_sem'] else 0
            ov = int(round(limitar(o, lim['piso'], lim['teto'])))
            reg = dict(nome=j['nome'], posicao=j['pos'], posicaoDetalhada=j['det'], ovr=ov, titular=False)
            reg.update(gerar_atributos(j, ov, modelo, perfil, r['_principal'], ano))
            reg['aparencia'] = gerar_aparencia(j['id'], apar)
            reg['idSportmonks'] = j['id']
            if j['nascimento']:
                reg['nascimento'] = j['nascimento']
            reg['_minutos'] = sum(s['minutos'] for s in j['stats'].values())
            finais.append(reg)
        # elenco curto (ou sem 2 goleiros): completa com jogadores fictícios, marcados com "ficticio": true
        precisa = 'serie_a' not in info['ligas'] and (len(finais) < 20 or sum(1 for p in finais if p['posicao'] == 'GOL') < 2)
        faltam = {d: n - sum(1 for p in finais if p['posicaoDetalhada'] == d) for d, n in ELENCO_MINIMO.items()} if precisa else {}
        rng_f = random.Random(f'ficticios:{tid}')
        usados = {p['nome'] for p in finais}
        for det, qtd in faltam.items():
            for _ in range(max(0, qtd)):
                pos = {'ZAG': 'DEF', 'LD': 'DEF', 'LE': 'DEF'}.get(det, det)
                lim = LIGAS[chave_div_clube(info)]
                pt = info['pais'] in ('brazil', '')
                while True:
                    nome_f = f"{rng_f.choice(NOMES_PT if pt else NOMES_ES)} {rng_f.choice(SOBRENOMES_PT if pt else SOBRENOMES_ES)}"
                    if nome_f not in usados:
                        usados.add(nome_f)
                        break
                ov = int(round(limitar(ref - 1 + rng_f.gauss(0, 2.5), lim['piso'], lim['teto'])))
                fid = -(tid * 100 + len(usados))
                fake = dict(id=fid, det=det, pos=pos, nascimento=f'{rng_f.randint(2003, 2007)}-0{rng_f.randint(1, 9)}-1{rng_f.randint(0, 9)}', stats={})
                reg = dict(nome=nome_f, posicao=pos, posicaoDetalhada=det, ovr=ov, titular=False)
                reg.update(gerar_atributos(fake, ov, modelo, perfil, None, ano))
                reg['aparencia'] = gerar_aparencia(fid, apar)
                reg['nascimento'] = fake['nascimento']
                reg['ficticio'] = True
                reg['_minutos'] = 0
                finais.append(reg)
                fict_total += 1
        if any(p.get('ficticio') for p in finais):
            avisos.append(f"{nome_clube[tid]}: elenco da API incompleto ({len(finais) - sum(1 for p in finais if p.get('ficticio'))} jogadores); completei com "
                          f"{sum(1 for p in finais if p.get('ficticio'))} fictícios (campo ficticio=true).")
        # corta o elenco no tamanho máximo preservando 2 goleiros e quem joga mais
        finais.sort(key=lambda p: (p['ovr'] + 6 * limitar(p['_minutos'] / 2500, 0, 1)), reverse=True)
        goleiros = [p for p in finais if p['posicao'] == 'GOL']
        mantidos = finais[:MAX_ELENCO]
        for g in goleiros[:2]:
            if g not in mantidos:
                mantidos[-1:] = [g]
        escolher_titulares(mantidos)
        # clube da Série A já revisado: se os 11 titulares do seu JSON continuam no elenco, mantém a SUA escalação
        orig = {p['idSportmonks'] for p in finais if p.get('idSportmonks') in existentes and existentes[p['idSportmonks']].get('titular')}
        ids_mantidos = {p.get('idSportmonks') for p in mantidos}
        if len(orig) == TAMANHO_TITULARES and orig <= ids_mantidos:
            for p in mantidos:
                p['titular'] = p.get('idSportmonks') in orig
        saida_clube[tid] = dict(nome=nome_clube[tid], pais=info['pais'], jogadores=mantidos)
    if fict_total:
        print(f'     {fict_total} jogadores fictícios criados para completar elencos curtos')
    if total:
        print(f'     {total} jogadores novos gerados; {sem_stats} ({100 * sem_stats / total:.0f}%) sem estatística (overall estimado por idade e força do clube)')
    if total and sem_stats / total > 0.4:
        avisos.append(f'{100 * sem_stats / total:.0f}% dos jogadores novos não têm estatística (overall estimado pelo clube). '
                      'Normal para clubes de copa estrangeiros; para Série B/C indica que o plano não traz estatísticas dessas ligas.')

    print('6/6  Gravando arquivos...')
    relatorio = dict(ano=ano, arquivos={}, avisos=avisos)
    for chave, cfg in LIGAS.items():
        if not cfg['saida'] or chave not in ligas:
            continue
        ids = [t for t, info in clubes.items() if chave in info['ligas'] and t in saida_clube]
        arq = RAIZ / cfg['saida'].format(ano=ano)
        doc = dict(campeonato=f"{cfg['rotulo']} {ano}", clubes=[])
        for t in sorted(ids, key=lambda t: nome_clube[t]):
            c = saida_clube[t]
            doc['clubes'].append(dict(nome=c['nome'], pais=c['pais'], jogadores=[{k: v for k, v in p.items() if not k.startswith('_')} for p in c['jogadores']]))
        erros = validar(doc, exigir_par=cfg['grupo'] == 'dom')    # copas não precisam de número par: são competições dentro do modo manager
        arq.write_text(json.dumps(doc, ensure_ascii=False, indent=2), encoding='utf-8')
        ovrs = [p['ovr'] for c in doc['clubes'] for p in c['jogadores']]
        print(f"     {arq.name}: {len(doc['clubes'])} clubes, {len(ovrs)} jogadores, ovr médio {media(ovrs):.1f} (min {min(ovrs, default=0)}, max {max(ovrs, default=0)})")
        for e in erros:
            print('       ! ' + e)
        relatorio['arquivos'][arq.name] = dict(clubes=len(doc['clubes']), jogadores=len(ovrs), ovr_medio=round(media(ovrs), 1), problemas=erros)
        if erros:
            avisos.append(f'{arq.name}: ' + '; '.join(erros[:3]))
    (AQUI / 'relatorio_coleta.json').write_text(json.dumps(relatorio, ensure_ascii=False, indent=2), encoding='utf-8')
    print(f'\nChamadas à API nesta execução: {api.chamadas} (resultados vindos do cache: {api.acertos_cache}).')
    if avisos:
        print('\nAVISOS:')
        for a in avisos:
            print(' - ' + a)
    print('\nPronto. Detalhes em ferramentas/relatorio_coleta.json')


# ======================================================================================================================
#  DIAGNÓSTICO
# ======================================================================================================================
def diagnostico(api, args):
    print('=== DIAGNÓSTICO ===')
    try:
        ids, nomes = descobrir_tipos(api)
    except ApiErro as e:
        sys.exit(f'Falhou ao falar com a API: {e}\n -> HTTP 401/403 = token inválido/expirado; 0 = sem internet ou bloqueio de rede.')
    print('Token e conexão: OK')
    print('Tipos de estatística encontrados:')
    for k, v in ids.items():
        print(f'   {k:<16} {"id " + str(v) if v else "NÃO ENCONTRADO"}')
    ligas = descobrir_ligas(api, args.ano)
    print('Ligas do seu plano que o script reconheceu:')
    for k, cfg in LIGAS.items():
        v = ligas.get(k)
        print(f"   {cfg['rotulo']:<22} " + (f"{v['liga_nome']} (liga {v['liga_id']}, temporada {v['season_id']}, ano {v['ano']})" if v else 'NÃO encontrada'))
    if not ligas:
        sys.exit('Nenhuma liga reconhecida. Veja se as 5 ligas estão ativas no painel da Sportmonks.')
    col = Coletor(api, ids, nomes, ligas)
    chave = 'serie_b' if 'serie_b' in ligas else next(iter(ligas))
    clubes = col.clubes_da_liga(chave)
    print(f"Clubes em {LIGAS[chave]['rotulo']}: {len(clubes)}")
    if not clubes:
        sys.exit(f"A temporada {ligas[chave]['ano']} de {LIGAS[chave]['rotulo']} não tem clubes na API. Tente --ano {ligas[chave]['ano'] - 1}.")
    if getattr(col, 'ignorados', None):
        print(f"Marcadores de posição ignorados (não são clubes): {', '.join(col.ignorados)}")
    col.detectar_modo(clubes)
    print(f'Modo de coleta: {col.modo}')
    tid, lista = next(((t, l) for t, l in ((t, col.elenco(t)) for t in clubes) if len(l) >= 5), (next(iter(clubes)), []))
    print(f"Clubes: {', '.join(c['nome'] for c in clubes.values())}")
    print(f"Elenco de teste ({clubes[tid]['nome']}): {len(lista)} jogadores")
    for e in lista[:5]:
        s = col.extrair_stats(e['linhas_stat'])
        resumo = {k: dict(minutos=int(v['minutos']), nota=round(v['rating'], 2) if v['rating'] else None) for k, v in s.items()}
        print(f"   {e['nome']:<28} {e['pos']}/{e['det']:<4} nasc {e['nascimento']}  stats: {resumo}")
    print(f'Chamadas feitas: {api.chamadas}')


def main():
    ap = argparse.ArgumentParser(description='Coleta elencos da Sportmonks e gera os JSONs do jogo.')
    ap.add_argument('--diagnostico', action='store_true', help='só confere token, ligas e um elenco de teste')
    ap.add_argument('--refazer', action='store_true', help='ignora o cache e baixa tudo de novo')
    ap.add_argument('--ano', type=int, help='temporada (padrão: o ano do calendário do computador)')
    ap.add_argument('--cache-horas', type=int, default=72, help='validade do cache (padrão 72h)')
    ap.add_argument('--base-url', default=BASE_PADRAO, help=argparse.SUPPRESS)   # usado nos testes com API simulada
    args = ap.parse_args()
    args.ano = args.ano or time.localtime().tm_year      # a API já abre a temporada do ano seguinte (vazia): usa a do ano corrente
    import os
    token = os.environ.get('SPORTMONKS_TOKEN') or carregar_env(RAIZ).get('SPORTMONKS_TOKEN')
    if not token:
        sys.exit('Não achei SPORTMONKS_TOKEN no .env da pasta do jogo.')
    api = Api(token, args.base_url, refazer=args.refazer, cache_horas=args.cache_horas)
    try:
        (diagnostico if args.diagnostico else pipeline)(api, args)
    except ApiErro as e:
        sys.exit(f'\nErro da API: {e}\n -> 401/403: token inválido ou liga fora do plano; 0: sem conexão. Rode de novo: o cache guarda o que já foi baixado.')


if __name__ == '__main__':
    main()
