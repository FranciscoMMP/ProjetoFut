/* =============================================================================
   UNIFORMES DOS CLUBES DAS DIVISÕES INFERIORES E DA CONMEBOL
   Complementa a tabela Clubes.VIS de campeonato.js (os 20 clubes da Série A de 2026 continuam lá, intocados).
   Cada clube tem: sigla de 3 letras, camisa 1 (titular) e camisa 2 (reserva). O formato é o mesmo de Clubes.VIS:
     a/b/c = cores da camisa (principal / detalhe / terceira, só no padrão 'tricolor'); pad = padrão
     (lisa | vertical | horizontal | faixa | peito | peito2 | tricolor); cal = calção; mei = meião.
   AS CORES SÃO AS TRADICIONAIS DE CADA CLUBE, não as camisas exatas de 2026. O nível de confiança de cada uma está na 3ª
   posição: 'alta' = clube conhecido, cores consagradas; 'média' = cores certas, padrão/calção podem variar;
   'baixa' = não tenho certeza nem das cores: confira (a lista sai em UNIFORMES_A_REVISAR).
   A camisa 2 é gerada sozinha (clara se a principal é escura e vice-versa) quando não for informada como 4º item.
   ============================================================================= */

/* Paleta (as mesmas cores da tabela principal, para os clubes novos combinarem com os da Série A). */
const W = '#f8fafc', K = '#111827', R = '#dc2626', G = '#15803d', B = '#1d4ed8', S = '#0ea5e9', Y = '#facc15',
      N = '#1e3a8a', M = '#7f1d1d', O = '#f97316', P = '#7e22ce', CR = '#f1ede2', BR = '#78350f';

/** Luminância relativa (0 = preto, 1 = branco): decide se a camisa 2 deve ser escura ou clara. */
const lum = h => {
  const n = parseInt(h.slice(1), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const kit = ([a, b, pad, cal, mei, c]) => ({ a, b, ...(c ? { c } : {}), pad, cal, mei });
/** Camisa 2 padrão: se a principal é clara, a reserva é preta; se é escura/colorida, é branca com a cor do clube no detalhe. */
const reserva = ([a]) => lum(a) > 0.5 ? kit([K, a, 'lisa', K, K]) : kit([W, a, 'lisa', W, W]);

/* nome do clube (igual ao do JSON) : [sigla, camisa 1 [a, b, pad, cal, mei, c?], confiança, camisa 2 opcional] */
const DADOS = {
  /* ------------------------------ Brasil: Séries B e C ------------------------------ */
  'Amazonas':                   ['AMA', [Y, K, 'lisa', K, Y], 'baixa'],
  'América Mineiro':            ['AME', [G, W, 'lisa', W, G], 'alta'],
  'Anápolis':                   ['ANA', [B, W, 'lisa', W, B], 'baixa'],
  'Athletic Club':              ['ATH', [W, K, 'vertical', K, W], 'média'],
  'Atlético GO':                ['ACG', [R, K, 'lisa', K, R], 'alta'],
  'Avaí':                       ['AVA', [B, W, 'vertical', W, B], 'média'],
  'Barra FC':                   ['BAR', [G, W, 'lisa', W, G], 'baixa'],
  'Botafogo PB':                ['BPB', [K, W, 'vertical', K, W], 'alta'],
  'Botafogo SP':                ['BSP', [R, W, 'lisa', W, R], 'média'],
  'Brusque':                    ['BRU', [Y, N, 'lisa', N, Y], 'baixa'],
  'CRB':                        ['CRB', [R, W, 'vertical', W, R], 'alta'],
  'Caxias':                     ['CAX', [M, W, 'lisa', W, M], 'alta'],
  'Ceará':                      ['CEA', [K, W, 'vertical', K, W], 'alta'],
  'Confiança':                  ['CON', [B, W, 'lisa', W, B], 'média'],
  'Criciúma':                   ['CRI', [Y, K, 'vertical', K, Y], 'média'],
  'Cuiabá':                     ['CUI', [G, Y, 'lisa', G, G], 'média'],
  'Ferroviária':                ['FER', [M, W, 'lisa', W, M], 'média'],
  'Figueirense':                ['FIG', [K, W, 'vertical', K, K], 'alta'],
  'Floresta':                   ['FLO', [G, W, 'lisa', W, G], 'baixa'],
  'Fortaleza':                  ['FOR', [B, R, 'tricolor', W, B, W], 'média'],
  'Goiás':                      ['GOI', [G, W, 'lisa', W, G], 'alta'],
  'Guarani':                    ['GUA', [G, W, 'lisa', W, G], 'alta'],
  'Inter de Limeira':           ['ITL', [K, W, 'vertical', K, K], 'média'],
  'Itabaiana':                  ['ITA', [R, W, 'lisa', W, R], 'baixa'],
  'Ituano':                     ['ITU', [R, K, 'vertical', K, R], 'média'],
  'Juventude':                  ['JUV', [G, W, 'lisa', W, G], 'média'],
  'Londrina':                   ['LON', [S, W, 'lisa', W, S], 'média'],
  'Maranhão':                   ['MAR', [B, W, 'lisa', W, B], 'baixa'],
  'Maringá':                    ['MGA', [Y, K, 'lisa', K, Y], 'baixa'],
  'Novorizontino':              ['NOV', [Y, K, 'lisa', K, Y], 'alta'],
  'Náutico':                    ['NAU', [R, W, 'vertical', W, R], 'alta'],
  'Operário PR':                ['OPE', [K, W, 'vertical', K, K], 'alta'],
  'Paysandu':                   ['PAY', [S, W, 'vertical', W, S], 'média'],
  'Ponte Preta':                ['PON', [K, W, 'vertical', K, K], 'alta'],
  'Santa Cruz':                 ['STC', [R, K, 'tricolor', W, R, W], 'alta'],
  'Sport Recife':               ['SPO', [R, K, 'horizontal', K, R], 'alta'],
  'São Bernardo':               ['SBE', [Y, K, 'lisa', K, Y], 'média'],
  'Vila Nova':                  ['VIL', [R, W, 'vertical', W, R], 'alta'],
  'Volta Redonda':              ['VOL', [Y, K, 'lisa', K, Y], 'baixa'],
  'Ypiranga Erechim':           ['YPI', [Y, N, 'lisa', N, Y], 'baixa'],

  /* ------------------------------ Argentina ------------------------------ */
  'Argentinos Juniors':         ['ARG', [R, W, 'lisa', W, R], 'média'],
  'Barracas Central':           ['BCE', [R, W, 'vertical', W, R], 'média'],
  'Boca Juniors':               ['BOC', [N, Y, 'peito', N, N], 'alta'],
  'Deportivo Riestra':          ['RIE', [K, W, 'vertical', K, K], 'alta'],
  'Estudiantes':                ['EST', [R, W, 'vertical', K, R], 'alta'],
  'Independiente Rivadavia':    ['IRI', [B, W, 'vertical', W, B], 'média'],
  'Lanús':                      ['LAN', [M, W, 'lisa', W, M], 'alta'],
  'Platense':                   ['PLA', [BR, W, 'vertical', W, BR], 'baixa'],
  'Racing Club':                ['RAC', [S, W, 'vertical', W, S], 'alta'],
  'River Plate':                ['RIV', [W, R, 'faixa', K, W], 'alta'],
  'Rosario Central':            ['ROS', [Y, B, 'vertical', B, Y], 'média'],
  'San Lorenzo':                ['SLO', [N, R, 'vertical', N, N], 'alta'],
  'Tigre':                      ['TIG', [N, R, 'lisa', N, N], 'média'],

  /* ------------------------------ Uruguai ------------------------------ */
  'Boston River':               ['BOS', [G, W, 'lisa', W, G], 'baixa'],
  'Defensor Sporting':          ['DEF', [P, W, 'lisa', W, P], 'alta'],
  'Juventud':                   ['JUT', [R, W, 'lisa', W, R], 'baixa'],
  'Liverpool':                  ['LIV', [N, K, 'vertical', K, N], 'alta'],
  'Montevideo City Torque':     ['MCT', [S, W, 'lisa', W, S], 'alta'],
  'Nacional':                   ['NAC', [W, N, 'lisa', N, W], 'alta'],
  'Peñarol':                    ['PEN', [Y, K, 'vertical', K, Y], 'alta'],
  'Racing':                     ['RMV', [K, W, 'vertical', K, K], 'baixa'],

  /* ------------------------------ Chile ------------------------------ */
  'Audax Italiano':             ['AUD', [G, W, 'lisa', W, G], 'média'],
  'Cobresal':                   ['COB', [O, W, 'lisa', W, O], 'média'],
  'Coquimbo Unido':             ['COQ', [Y, K, 'vertical', K, Y], 'alta'],
  'Huachipato':                 ['HUA', [B, K, 'vertical', K, K], 'média'],
  "O'Higgins":                  ['OHI', [S, W, 'lisa', W, S], 'média'],
  'Palestino':                  ['PLT', [G, R, 'tricolor', W, G, W], 'média'],
  'Universidad Católica (CHI)': ['UCC', [W, N, 'peito', W, W], 'alta'],
  'Universidad Chile':          ['UCH', [N, R, 'lisa', N, N], 'alta'],

  /* ------------------------------ Colômbia ------------------------------ */
  'América de Cali':            ['AMC', [R, W, 'lisa', W, R], 'alta'],
  'Atlético Bucaramanga':       ['BUC', [Y, G, 'lisa', G, Y], 'média'],
  'Atlético Nacional':          ['ANC', [G, W, 'vertical', W, G], 'alta'],
  'Deportes Tolima':            ['TOL', [M, Y, 'lisa', M, M], 'alta'],
  'Independiente Medellín':     ['DIM', [R, N, 'lisa', N, R], 'alta'],
  'Junior FC':                  ['JUN', [R, W, 'vertical', N, R], 'alta'],
  'Millonarios':                ['MIL', [N, W, 'lisa', W, N], 'alta'],
  'Santa Fe':                   ['SFE', [R, W, 'lisa', W, R], 'alta'],

  /* ------------------------------ Paraguai ------------------------------ */
  '2 de Mayo':                  ['DMA', [R, W, 'lisa', W, R], 'baixa'],
  'Cerro Porteño':              ['CER', [B, R, 'vertical', N, B], 'alta'],
  'Deportivo Recoleta':         ['REC', [N, W, 'lisa', W, N], 'baixa'],
  'Guaraní':                    ['GRN', [Y, K, 'vertical', K, Y], 'alta'],
  'Libertad (PAR)':             ['LIB', [K, W, 'vertical', K, K], 'média'],
  'Nacional Asunción':          ['NAS', [W, N, 'tricolor', N, W, R], 'média'],
  'Olimpia':                    ['OLI', [W, K, 'peito', K, W], 'alta'],
  'Sportivo Trinidense':        ['TRI', [W, G, 'lisa', W, G], 'baixa'],

  /* ------------------------------ Peru ------------------------------ */
  'Alianza Atlético':           ['AAT', [B, W, 'lisa', W, B], 'baixa'],
  'Alianza Lima':               ['ALI', [N, W, 'vertical', N, N], 'alta'],
  'Cienciano':                  ['CIE', [R, W, 'lisa', W, R], 'média'],
  'Cusco FC':                   ['CUS', [Y, K, 'lisa', K, Y], 'baixa'],
  'Deportivo Garcilaso':        ['GAR', [R, K, 'lisa', K, R], 'baixa'],
  'Melgar':                     ['MEL', [R, K, 'vertical', K, R], 'alta'],
  'Sporting Cristal':           ['SCR', [S, W, 'lisa', W, S], 'alta'],
  'Universitario':              ['UNI', [CR, R, 'lisa', CR, CR], 'alta'],

  /* ------------------------------ Bolívia ------------------------------ */
  'Always Ready':               ['ALW', [R, W, 'vertical', W, R], 'média'],
  'Blooming':                   ['BLO', [S, W, 'lisa', W, S], 'média'],
  'Club Bolívar':               ['BOL', [S, W, 'lisa', W, S], 'alta'],
  'Guabirá':                    ['GBR', [G, W, 'lisa', W, G], 'baixa'],
  'Independiente Petrolero':    ['IPE', [B, W, 'lisa', W, B], 'baixa'],
  'Nacional Potosí':            ['NPO', [R, W, 'lisa', W, R], 'baixa'],
  'San Antonio Bulo Bulo':      ['SAB', [Y, K, 'lisa', K, Y], 'baixa'],
  'The Strongest':              ['STR', [Y, K, 'vertical', K, Y], 'alta'],

  /* ------------------------------ Equador ------------------------------ */
  'Barcelona Guayaquil':        ['BSC', [Y, K, 'lisa', K, Y], 'alta'],
  'Deportivo Cuenca':           ['CUE', [R, K, 'lisa', K, R], 'baixa'],
  'Independiente del Valle':    ['IDV', [K, B, 'vertical', K, K], 'média'],
  'LDU Quito':                  ['LDU', [W, N, 'lisa', W, W], 'média'],
  'Libertad (EQU)':             ['LBE', [R, W, 'lisa', W, R], 'baixa'],
  'Macará':                     ['MAC', [B, W, 'lisa', W, B], 'baixa'],
  'Orense':                     ['ORE', [Y, N, 'lisa', N, Y], 'baixa'],
  'Universidad Católica (EQU)': ['UCE', [W, N, 'peito', W, W], 'baixa'],

  /* ------------------------------ Venezuela ------------------------------ */
  'Academia Puerto Cabello':    ['APC', [Y, B, 'lisa', B, Y], 'baixa'],
  'Carabobo':                   ['CAR', [M, W, 'lisa', W, M], 'baixa'],
  'Caracas':                    ['CCS', [R, W, 'lisa', W, R], 'média'],
  'Deportivo La Guaira':        ['DLG', [N, R, 'lisa', N, N], 'baixa'],
  'Deportivo Táchira':          ['TAC', [Y, K, 'vertical', K, Y], 'média'],
  'Metropolitanos':             ['MET', [M, W, 'lisa', W, M], 'baixa'],
  'Monagas':                    ['MON', [Y, K, 'lisa', K, Y], 'baixa'],
  'UCV':                        ['UCV', [R, W, 'lisa', W, R], 'baixa'],
};

/** Tabela pronta no formato de Clubes.VIS: { 'Clube': { sg, t, r } }. */
export const VIS_EXTRA = Object.fromEntries(Object.entries(DADOS).map(([nome, [sg, t, , r]]) =>
  [nome, { sg, t: kit(t), r: r ? kit(r) : reserva(t) }]));

/** Clubes cujas cores eu não tenho certeza: vale conferir esses primeiro. */
export const UNIFORMES_A_REVISAR = Object.entries(DADOS).filter(([, d]) => d[2] === 'baixa').map(([nome]) => nome);

/** Soma os uniformes novos à tabela do jogo SEM sobrescrever clubes já cadastrados (a Série A fica como está). */
export function registrarUniformes(vis) {
  for (const [nome, v] of Object.entries(VIS_EXTRA)) if (!vis[nome]) vis[nome] = v;
  return vis;
}
