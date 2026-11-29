# Modo Online — infraestrutura (Supabase Realtime)

O lobby e o snake draft usam **apenas Supabase Realtime** (Broadcast + Presence). Não há tabela, função nem backend próprio: o navegador do Líder da sala é a "autoridade" e publica o estado da sala para os outros.

## 1. Criar o projeto

1. Crie uma conta em supabase.com e um projeto novo (o plano Free basta). Região sugerida: **South America (São Paulo)**, para menor latência.
2. Em **Project Settings → API Keys**, copie:
   - **Project URL** (ex.: `https://abcdefgh.supabase.co`)
   - **publishable key** (ou a **anon key** legada)
3. Cole os dois em `js/online-config.js`:

```js
SUPABASE_URL: 'https://abcdefgh.supabase.co',
SUPABASE_ANON_KEY: 'sb_publishable_...',   // ou a anon key (eyJ...)
```

A chave publishable/anon foi feita para ficar no navegador. **Nunca** use a `service_role`/secret key no jogo.

## 2. Conferir o Realtime

- Em **Realtime → Settings**, deixe **"Allow public access to channels"** ligado (é o padrão). O jogo usa canais públicos `nst-sala-<CÓDIGO>`.
- Não é preciso criar tabelas nem ligar replicação: Broadcast e Presence não usam o banco.

## 3. Publicar o jogo

Os módulos ES (`<script type="module">`) não rodam abrindo o `index.html` direto do disco. Sirva a pasta por HTTP(S):

- **GitHub Pages / Netlify / Vercel / Cloudflare Pages** (estático, sem build), ou
- localmente: `npx serve .` ou `python -m http.server` na pasta do jogo.

O cliente `supabase-js` v2 é baixado sob demanda do jsDelivr (`SUPABASE_JS` em `online-config.js`) só quando o modo Supabase está em uso.

## 4. Testar sem servidor (simulação local)

- Sem URL/chave preenchidas, o modo online cai sozinho na **SIMULAÇÃO LOCAL** (selo amarelo no lobby).
- Com o Supabase configurado, use `?local=1` na URL para forçar a simulação.
- Abra o jogo em duas ou mais abas do mesmo navegador: cada aba é um técnico diferente (BroadcastChannel). Dá para testar lobby, bots, timer, migração de Líder e preparação tática sem internet.

## 5. Limites do plano Free (Realtime)

| Limite | Free | Uso do jogo |
|---|---|---|
| Conexões simultâneas | 200 | 1 por técnico conectado |
| Mensagens por segundo (projeto) | 100 | ~2 estados/s por sala durante o draft (bot a cada 0,6 s), multiplicado pelos técnicos da sala |
| Tamanho do Broadcast | 256 KB | estado da sala ≤ ~30 KB (20 times × 20 jogadores, por chave) |
| Presence por cliente | 5 atualizações / 30 s | 1 `track()` por conexão |

Se o projeto passar de 100 mensagens/s (muitas salas grandes ao mesmo tempo), o Supabase derruba conexões temporariamente e o `supabase-js` reconecta sozinho.

## 6. Como a sala funciona

- **Líder autoritativo:** quem cria a sala guarda o estado oficial, roda os bots e os cronômetros. Os outros mandam só intenções (clube, PRONTO, escolha, tática).
- **Migração de Líder:** se o Líder ficar 8 s fora, o humano conectado mais antigo assume e continua do ponto onde parou. Se o Líder sair pelo botão, ele passa a liderança na hora.
- **Recarregar a página:** a aba guarda o id do técnico (`sessionStorage`) e o último estado (`localStorage`). "Voltar à sala" reconecta; se ninguém responder e esta aba era o Líder, a sala é reaberta a partir do estado salvo.
- **Aba do Líder em segundo plano:** navegadores reduzem a frequência de timers em abas escondidas. Peça ao Líder para manter a aba do jogo visível durante o draft.

## 7. Segurança (o que este modo NÃO faz)

- Canais públicos: qualquer pessoa com o código pode entrar no lobby enquanto houver vaga.
- Não há login: o id do técnico é gerado no navegador e não é verificado pelo servidor.
- Para campeonato "sério", o caminho é: **Anonymous Sign-In** do Supabase Auth, canais **privados** (`config: { private: true }`), políticas RLS em `realtime.messages` e desligar "Allow public access". Isso não muda a lógica do jogo, só a conexão em `js/online-rede.js`.

## 8. Central do Torneio e ponte para a próxima etapa

Quando o draft termina, o Líder gera o torneio e todos caem na **Central do Torneio**:

- tabela (Pontos Corridos), grupos + chave (Fase de Grupos) ou chave (Mata-Mata), já com a 1ª rodada;
- o time titular automático de cada um (melhor 4-3-3 do elenco), com acesso à Tática & Elenco;
- cronômetro de **2 minutos** (`PREP_TORNEIO_S` em `js/online-config.js`) para ajustar o time inicial. Quando todos marcam PRONTO a etapa fecha na hora; no fim do tempo, quem não marcou fica pronto automaticamente com o time como está.

Regras do sorteio: Mata-Mata com chave sorteada em jogo único; Fase de Grupos com potes por OVR do time titular (cada grupo recebe um time de cada pote) e mata-mata cruzado (1º de um grupo x 2º do vizinho); Pontos Corridos com o calendário do Campeonato offline.

Para a próxima etapa (partidas e resultados):

- `estado.torneio` → `{ formato, turnos, rodada, rodadas? | grupos?: [{ nome, ids, rodadas }], chave?: { fases: [{ nome, jogos }] }, forca, prep: { prazo, duracao, fim } }`. Jogo da liga/grupo: `{ h, a, hg, ag, g }`; jogo da chave: `{ casa, fora, hg, ag, venc }`, com vaga `{ id } | { venc: [fase, jogo] } | { grupo, pos }`.
- `OnlineTorneio.jogosDaRodada(torneio, r)`, `nomeRodada`, `totalRodadas`, `classificacao(ids, rodadas)` e `rotuloVaga` servem qualquer formato.
- `OnlineTorneio.registrarProximaEtapa(fn)` → `fn({ estado, times, json, souLider })` roda em cada navegador quando a preparação termina.
- `OnlineTorneio.times(estado, json, catalogo)` → os times da sala no mesmo formato do Campeonato offline, com a tática salva de cada um.
- `estado.cfg` → `{ vagas, formato, reservas, turnos }`; `estado.elencos[id]` → chaves `"clube.indice"` do JSON; `estado.taticas[id]` → `{ form, postura, tit: { vaga: chave } }`.
- O último estado também fica em `localStorage['nst_online_estado_v1']`.


## Energia e suspensões entre rodadas

- **Config do líder (lobby, só em Pontos Corridos e Fase de Grupos):** `cfg.energia` = `off` | `normal` | `pesado` (fator de recuperação entre rodadas 0 / 1 / 0,6 da recuperação do Campeonato offline) e `cfg.suspensoes` = `on` | `off`. Bots nunca se desgastam nem são suspensos.
- **Estado:** `estado.torneio.jog[idHumano][chaveJogador] = [energia, amarelos, jogosDeSuspensao]` (só o que foge de 100/0/0). `OnlineTorneio.aplicarDesgaste` aplica isso ao montar o time: energia, pendurados, e o suspenso sai da escalação (entra o melhor reserva da posição).
- **Fluxo:** ao fim do jogo cada técnico manda o relatório do próprio time (energia já com a recuperação + cartões): junto do `resultado` (bot e árbitro) ou em `estadoJogo` (visitante). O Líder (`aplicarRelatorio`) cumpre suspensões, soma amarelos (3º = suspensão) e vermelho suspende a rodada seguinte. Quem não mandar em 5 s só cumpre suspensão.
- **Virada de fase:** ao fim da fase de grupos os amarelos zeram (`zerarAmarelos`); suspensões pendentes continuam.

## Tráfego das partidas (menos mensagens por segundo)

No plano Free o projeto inteiro divide 100 mensagens por segundo. Numa partida entre dois técnicos, quem joga o lance manda fotos do campo e quem assiste interpola. Para caber com folga em salas de 4 a 8 técnicos:

- `SNAP_HZ: 8` (era 12): fotos por segundo de quem joga. Com a interpolação, 6 a 10 fica bom.
- A foto só sai se algo se moveu (`SNAP_EPS`); parado, sai uma foto de vida a cada `SNAP_PARADO_MS`. Chute, mensagem na tela, gol e foto final saem sempre.
- `ORCAMENTO_MSG_S: 18`: teto de fotos por segundo por navegador. Passou do teto, a foto é descartada (eventos, estado da sala e ações nunca são). Também descarta fotos se a fila do WebSocket estiver represada.
- Quem assiste usa um buffer adaptativo (`ATRASO_MIN_MS` a `ATRASO_MAX_MS`) que cresce quando a internet oscila, e projeta o movimento pela velocidade por até `EXTRAPOLA_MAX_MS` se uma foto atrasar. O relógio de quem assiste acompanha as fotos mais rápidas, então um atraso pontual da rede não faz a imagem voltar no tempo.
- Se ainda travar numa sala grande, baixe `SNAP_HZ` para 6 e suba `ATRASO_MIN_MS` para 260.

## Reconexão no meio da partida (recarregar a página, queda de internet)

Entre dois técnicos, o relógio da partida fica no navegador do "árbitro" (começa sendo o mandante). Quando alguém volta:

- Ao entrar no canal da partida, o navegador manda `ola`. Quem está com a partida andando responde com `sync` (minuto, placar, pausas restantes e fase); o que voltou só acompanha.
- Se quem voltou era o árbitro e perdeu o relógio, o outro técnico assume na hora (sobe a "época" do árbitro) e continua a numeração dos eventos; por isso a narração não some mais.
- Se o lance que um técnico jogava foi interrompido, o árbitro refaz o aviso para ele jogar de novo; quem assistia volta para a narração (também após 3 s sem o outro online).
- Se ninguém tem a partida (os dois recarregaram), o mandante retoma do último minuto e placar registrados na sala (gravados a cada gol e a cada 10 minutos de jogo).
- Limites conhecidos: a escalação de quem recarregou volta à da sala (substituições e cartões feitos nessa partida se perdem), e uma queda durante a disputa de pênaltis não reconstrói a cobrança em andamento.
