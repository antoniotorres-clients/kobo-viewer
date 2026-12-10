// The invented survey study of the demo: three surveys as the Kobo API would return them, and the replies that stand in
// for the AI (demo-replies.js). Places, people, answers and figures are made up. The seed is fixed, so only the
// dates change: the fieldwork always ended yesterday. Loaded only by demo.js, which reads SCENARIO at the end.
// Pure: no DOM, no network.
import './demo-en.js';
import { asData, tx } from './i18n.js';

const DAY = 86400000;
export const PROJECT = tx`DEMO - T001 Vale da Lontra`;
export const HOUSEHOLDS = 'aDemoHouseholds';
export const SHORTAGE = 'agua/falta';
export const VILLAGE = 'local/aldeia';
export const OPEN = { households: tx`O que mudaria no projeto, e porquê?`, groups: tx`O que disse o grupo sobre a água da aldeia?`, nature: tx`Que ameaças há para a natureza neste ponto?` };

/* ---------- chance, always the same (mulberry32), also for demo-count.js ---------- */
export function dice(seed) {
  let a = seed;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min, max) => min + Math.floor(next() * (max - min + 1));
  // pick({ a: 3, b: 1 }) gives "a" three times out of four.
  const pick = (weights) => {
    let left = next() * Object.values(weights).reduce((x, y) => x + y, 0);
    return Object.keys(weights).find((k) => (left -= weights[k]) < 0) ?? Object.keys(weights)[0];
  };
  return { next, int, pick, from: (list) => list[int(0, list.length - 1)], near: (x, by) => x + (next() + next() - 1) * by };
}

/* ---------- forms ---------- */
const LISTS = {
  sn: { sim: tx`Sim`, nao: tx`Não` },
  sexo: { f: tx`Feminino`, m: tx`Masculino` },
  equipa: { e1: tx`Equipa 1`, e2: tx`Equipa 2`, e3: tx`Equipa 3` },
  aldeia: { ribeira: 'Ribeira Velha', moinho: 'Moinho Novo', foz: 'Foz da Lontra', penedo: 'Penedo Alto', cabeco: 'Cabeço da Moura', fonte: 'Fonte Seca' },
  origem: { rede: tx`Rede pública`, furo: tx`Furo ou poço próprio`, fontanario: tx`Fontanário`, nascente: tx`Nascente`, cisterna: tx`Camião-cisterna` },
  falta: { nunca: tx`Nunca`, dias: tx`Alguns dias`, semanas: tx`Várias semanas`, verao: tx`O verão inteiro` },
  sustento: { agricultura: tx`Agricultura`, gado: tx`Gado`, emprego: tx`Emprego por conta de outrem`, pensao: tx`Pensão`, turismo: tx`Turismo` },
  culturas: { olival: tx`Olival`, horta: tx`Horta`, cereal: tx`Cereal`, vinha: tx`Vinha`, pomar: tx`Pomar` },
  beneficio: { rega: tx`Água para rega`, casa: tx`Água em casa todo o ano`, emprego: tx`Emprego na obra`, turismo: tx`Mais turismo`, outro: tx`Outro` },
  receio: { terras: tx`Perder terras`, chegar: tx`A água não chegar à aldeia`, preco: tx`O preço da água subir`, rio: tx`Estragar o rio e os animais`, nenhum: tx`Nenhuma preocupação` },
  especie: { lontra: tx`Lontra`, cagado: tx`Cágado`, garca: tx`Garça-real`, guardarios: tx`Guarda-rios`, raposa: tx`Raposa`, freixo: tx`Freixo`, loendro: tx`Loendro` },
  registo: { visto: tx`Observação direta`, pegadas: tx`Pegadas`, dejetos: tx`Dejetos`, canto: tx`Canto` },
  habitat: { rio: tx`Leito do rio`, galeria: tx`Margem com árvores`, charco: tx`Charco`, montado: tx`Montado` },
  estado: { bom: tx`Bom`, razoavel: tx`Razoável`, mau: tx`Degradado` },
};

const field = (type, name, label, more = {}) => ({ type, name, label: [label], ...more });
const choose = (name, list, label, more) => field('select_one', name, label, { select_from_list_name: list, ...more });
const group = (name, label, rows, more) => [field('begin_group', name, label, more), ...rows, { type: 'end_group' }];
const must = { required: true };
const agreed = { relevant: "${consentimento} = 'sim'" };
const TIMES = [{ type: 'start', name: 'start' }, { type: 'end', name: 'end' }];
const INTRO = field('note', 'intro', tx`Bom dia. Estamos a fazer o estudo de impacte social e ambiental da pequena barragem do Vale da Lontra. A participação é voluntária.`);
const ABOUT_PROJECT = [
  choose('beneficio', 'beneficio', tx`Qual é o principal benefício que espera do projeto?`, must),
  field('text', 'beneficio_outro', tx`Especifique o benefício`, { relevant: "${beneficio} = 'outro'" }),
  choose('receio', 'receio', tx`Qual é a principal preocupação com o projeto?`, must),
];

const FORMS = {
  [HOUSEHOLDS]: { title: tx`Agregados familiares`, survey: [...TIMES, INTRO, choose('consentimento', 'sn', tx`Aceita participar?`, must),
    ...group('local', tx`A. Identificação`, [choose('equipa', 'equipa', tx`Código do inquiridor`, must), choose('aldeia', 'aldeia', tx`Aldeia`, must), choose('sexo', 'sexo', tx`Sexo do inquirido`, must)], agreed),
    ...group('casa', tx`B. Pessoas do agregado`, [field('begin_repeat', 'm', tx`Membros do agregado`), choose('m_sexo', 'sexo', tx`Sexo`), field('integer', 'm_idade', tx`Idade (anos completos)`), { type: 'end_repeat' }], agreed),
    ...group('agua', tx`C. Água`, [choose('origem', 'origem', tx`Qual é a principal origem da água da casa?`), choose('falta', 'falta', tx`Quanto tempo falta a água no verão?`), field('integer', 'despesa', tx`Despesa mensal com água (euros)`)], agreed),
    ...group('terra', tx`D. Terra e rendimento`, [choose('sustento', 'sustento', tx`Qual é a principal fonte de rendimento?`), field('select_multiple', 'culturas', tx`Que culturas tem na terra?`, { select_from_list_name: 'culturas' })], agreed),
    ...group('projeto', tx`E. O projeto`, [...ABOUT_PROJECT, field('text', 'mudar', OPEN.households)], agreed),
    field('integer', 'visitas', tx`Número de visitas até encontrar alguém`, must), field('geopoint', 'gps', tx`Localização da casa`)] },
  aDemoGroups: { title: tx`Sessões de grupo`, survey: [...TIMES, INTRO,
    ...group('local', tx`A. Sessão`, [choose('equipa', 'equipa', tx`Código do facilitador`, must), choose('aldeia', 'aldeia', tx`Aldeia`, must), field('integer', 'mulheres', tx`Número de mulheres`), field('integer', 'homens', tx`Número de homens`)]),
    ...group('agua', tx`B. Água`, [choose('falta', 'falta', tx`Quanto tempo falta a água no verão?`), field('text', 'conversa', OPEN.groups)]),
    ...group('projeto', tx`C. O projeto`, ABOUT_PROJECT)] },
  aDemoNature: { title: tx`Fauna e flora`, survey: [...TIMES,
    ...group('local', tx`A. Ponto de amostragem`, [choose('equipa', 'equipa', tx`Código da equipa`, must), choose('aldeia', 'aldeia', tx`Aldeia mais próxima`, must), field('geopoint', 'gps', tx`Localização do ponto`, must)]),
    ...group('natureza', tx`B. Espécies e habitats`, [choose('especie', 'especie', tx`Que espécie foi registada?`, must), choose('registo', 'registo', tx`Como foi registada?`), field('integer', 'numero', tx`Quantos indivíduos?`),
      choose('habitat', 'habitat', tx`Em que habitat?`), choose('estado', 'estado', tx`Qual é o estado do habitat?`), field('text', 'ameacas', OPEN.nature)])] },
};

/* ---------- answers ---------- */
// Three villages by the river and three up in the hills, where the water runs out.
const VILLAGES = { ribeira: [37.772, -7.617], moinho: [37.741, -7.668], foz: [37.69, -7.625], penedo: [37.768, -7.715], cabeco: [37.735, -7.735], fonte: [37.694, -7.716] };
const HILLS = ['penedo', 'cabeco', 'fonte'];
const RIVER = [[37.8035, -7.6335], [37.782, -7.6415], [37.757, -7.6485], [37.741, -7.636], [37.729, -7.633], [37.706, -7.643], [37.695, -7.653]];

const SAID = {
  valley: [asData`Desviava a barragem para cima, para não tapar as hortas do vale.`, asData`Pagar as terras antes da obra, porque depois ninguém paga.`, asData`Baixava a altura da água: a minha horta fica debaixo dela.`,
    asData`Trocar terra por terra, porque o dinheiro gasta-se depressa.`, asData`Deixar correr água no rio todo o ano, por causa dos peixes.`, asData`Nada, a rega faz muita falta.`, asData`Contratar gente daqui para a obra.`],
  hills: [asData`Levar a conduta até à serra, porque é cá que a água falta.`, asData`Pôr um depósito na aldeia, para não depender da cisterna.`, asData`Começar a obra pelas aldeias de cima, que são as que têm sede.`,
    asData`Garantir por escrito que a água também vem para nós.`, asData`Um preço que os reformados possam pagar.`, asData`Não mudava nada, desde que a água cá chegue.`, asData`Contratar gente daqui para a obra.`],
};
const TALKED = {
  valley: [asData`A água chega todo o ano, mas a rega gasta o rio em agosto.`, asData`As mulheres pedem contadores justos e os homens falam mais da rega.`, asData`Há água em casa, o receio é perder as hortas junto ao rio.`],
  hills: [asData`No verão a cisterna vem uma vez por semana e os mais velhos ficam sem ajuda para carregar.`, asData`O fontanário seca em julho e há discussões na fila.`, asData`Os jovens dizem que sem água ninguém volta para a aldeia.`],
};
const THREATS = [asData`Gado a beber e a pisar a margem.`, asData`Lixo e plásticos trazidos pela cheia.`, asData`Margem cortada para abrir caminho.`, asData`Canas a tapar a vegetação natural.`, asData`Pouca água e muito quente no verão.`, asData`Cães soltos perto da toca.`];

const iso = (ms) => new Date(ms).toISOString();
const midnight = (now) => Math.floor(now / DAY) * DAY;
const place = (d, [lat, lon], by) => `${d.near(lat, by).toFixed(5)} ${d.near(lon, by).toFixed(5)} 120 5`;

// Submission i of count, over so many days of fieldwork. Each day's answers reach Kobo in the evening.
function sent(d, { now, i, count, days, first, minutes }) {
  const day = midnight(now) - (days - Math.floor((i * days) / count)) * DAY;
  const start = day + d.int(9 * 60, 16 * 60) * 60000;
  return { _id: first + i, _uuid: `demo-${first + i}`, _submission_time: iso(day + 19.5 * 3600000).slice(0, 19), _submitted_by: tx`equipa_${(i % 3) + 1}`, start: iso(start), end: iso(start + minutes * 60000) };
}

function household(d, now, i, count) {
  const village = d.from(Object.keys(VILLAGES));
  const refused = i % 31 === 17;
  const s = { ...sent(d, { now, i, count, days: 18, first: 1001, minutes: refused ? 2 : d.int(24, 46) }), consentimento: refused ? 'nao' : 'sim', visitas: d.pick({ 1: 6, 2: 3, 3: 1 }), gps: place(d, VILLAGES[village], 0.011) };
  if (refused) return s;
  const hills = HILLS.includes(village);
  const old = d.next() < 0.35;
  const age = (k) => (k > 1 ? d.int(1, 22) : old ? d.int(64, 88) : d.int(29, 60));
  return { ...s, 'local/equipa': `e${(i % 3) + 1}`, [VILLAGE]: village, 'local/sexo': d.pick({ f: 57, m: 43 }),
    'casa/m': Array.from({ length: old ? d.int(1, 2) : d.int(2, 5) }, (_, k) => ({ 'casa/m/m_sexo': d.pick({ f: 52, m: 48 }), 'casa/m/m_idade': String(age(k)) })),
    'agua/origem': d.pick(hills ? { fontanario: 9, cisterna: 5, furo: 4, nascente: 3 } : { rede: 15, furo: 5, nascente: 1 }),
    [SHORTAGE]: d.pick(hills ? { semanas: 14, verao: 5, dias: 3, nunca: 1 } : { nunca: 12, dias: 7, semanas: 2 }),
    'agua/despesa': String(hills ? d.int(16, 34) : d.int(9, 24)),
    'terra/sustento': d.pick(old ? { pensao: 8, agricultura: 2 } : { agricultura: 7, gado: 4, emprego: 6, turismo: 2 }),
    'terra/culturas': Object.keys(LISTS.culturas).filter((_, k) => d.next() < [0.7, 0.6, 0.25, 0.2, 0.15][k]).join(' ') || 'horta',
    'projeto/beneficio': d.pick(hills ? { casa: 14, rega: 2, emprego: 3, turismo: 1 } : { rega: 12, casa: 3, emprego: 4, turismo: 3 }),
    'projeto/receio': d.pick(hills ? { chegar: 15, preco: 4, rio: 1, nenhum: 2 } : { terras: 11, rio: 5, preco: 3, nenhum: 3 }),
    ...(d.next() < 0.6 && { 'projeto/mudar': d.from(SAID[hills ? 'hills' : 'valley']) }) };
}

// One case for each quality check, so that the visitor sees them at work.
function withMistakes(subs) {
  const done = subs.filter((s) => s.consentimento === 'sim');
  const [first, twin, short, dear, lost, blank, other] = [40, 41, 55, 63, 72, 81, 90].map((i) => done[i]);
  Object.assign(twin, { start: iso(Date.parse(first.start) + 4 * 60000), end: iso(Date.parse(first.end) + 4 * 60000), gps: first.gps, _submission_time: first._submission_time });
  short.end = iso(Date.parse(short.start) + 5 * 60000);
  dear['agua/despesa'] = '1800';
  delete lost.gps;
  delete blank.visitas;
  other['projeto/beneficio'] = 'outro';
  return subs;
}

function session(d, now, i, count) {
  const village = Object.keys(VILLAGES)[i % 6];
  const hills = HILLS.includes(village);
  return { ...sent(d, { now, i, count, days: 14, first: 2001, minutes: d.int(70, 105) }), 'local/equipa': `e${(i % 3) + 1}`, [VILLAGE]: village, 'local/mulheres': String(d.int(4, 9)), 'local/homens': String(d.int(3, 8)),
    [SHORTAGE]: d.pick(hills ? { semanas: 3, verao: 1 } : { nunca: 3, dias: 1 }), 'agua/conversa': TALKED[hills ? 'hills' : 'valley'][(i + Math.floor(i / 6)) % 3],
    'projeto/beneficio': hills ? 'casa' : 'rega', 'projeto/receio': hills ? 'chegar' : d.pick({ terras: 3, rio: 1 }) };
}

function sighting(d, now, i, count) {
  const k = d.int(0, RIVER.length - 2);
  const along = d.next();
  const point = RIVER[k].map((x, j) => x + (RIVER[k + 1][j] - x) * along);
  const away = (v) => Math.abs(VILLAGES[v][0] - point[0]);
  const species = d.pick({ lontra: 9, cagado: 4, garca: 4, guardarios: 4, raposa: 2, freixo: 3, loendro: 3 });
  const plant = ['freixo', 'loendro'].includes(species);
  const bird = ['garca', 'guardarios'].includes(species);
  return { ...sent(d, { now, i, count, days: 12, first: 3001, minutes: d.int(6, 14) }), 'local/equipa': `e${(i % 3) + 1}`, [VILLAGE]: ['ribeira', 'moinho', 'foz'].sort((a, b) => away(a) - away(b))[0], 'local/gps': place(d, point, 0.002),
    'natureza/especie': species, 'natureza/registo': d.pick(plant ? { visto: 1 } : bird ? { visto: 3, canto: 2 } : { pegadas: 5, dejetos: 4, visto: 2 }), 'natureza/numero': String(plant ? d.int(2, 9) : d.int(1, 3)),
    'natureza/habitat': d.pick(species === 'raposa' ? { montado: 1 } : { galeria: 6, rio: 3, charco: 1 }), 'natureza/estado': d.pick({ bom: 5, razoavel: 4, mau: 2 }),
    ...(d.next() < 0.5 && { 'natureza/ameacas': d.from(THREATS) }) };
}

function make(seed, count, build, now) {
  const d = dice(seed);
  return Array.from({ length: count }, (_, i) => build(d, now, i, count));
}

/* ---------- what Kobo would return ---------- */
// [{ asset, subs }], one for each survey.
export function demoSurveys(now = Date.now()) {
  const answers = { [HOUSEHOLDS]: withMistakes(make(7, 132, household, now)), aDemoGroups: make(11, 12, session, now), aDemoNature: make(23, 64, sighting, now) };
  return Object.entries(FORMS).map(([uid, { title, survey }]) => {
    const subs = answers[uid];
    const lists = [...new Set(survey.map((row) => row.select_from_list_name).filter(Boolean))];
    const choices = lists.flatMap((list) => Object.entries(LISTS[list]).map(([name, label]) => ({ list_name: list, name, label: [label] })));
    return { subs, asset: { uid, name: `${PROJECT} - ${title}`, asset_type: 'survey', deployment_status: 'deployed', has_deployment: true, version_id: 'v1',
      deployment__submission_count: subs.length, deployment__last_submission_time: `${subs.at(-1)._submission_time}Z`, content: { survey, choices } } };
  });
}

// Earlier syncs, oldest first, as if this browser had been used during the fieldwork. Since then one answer was
// corrected in Kobo and a test was deleted there, so the local copy has both to show.
export function demoHistory(surveys, now = Date.now()) {
  return [9, 4].flatMap((days) => {
    const syncedAt = iso(midnight(now) - days * DAY + 20 * 3600000);
    return surveys.map(({ asset, subs }) => {
      const pulled = subs.filter((s) => `${s._submission_time}Z` < syncedAt);
      if (asset.uid === HOUSEHOLDS) {
        pulled[3] = { ...pulled[3], 'agua/despesa': '2' };
        pulled.push({ ...pulled[0], _id: 1000, _uuid: 'demo-1000', 'projeto/mudar': asData`Teste da equipa.` });
      }
      return { asset, syncedAt, pulled };
    });
  });
}

/* ---------- the visit ---------- */
// What demo.js needs to open this study and guide a visitor through it. Plain data, so a new study is one more file.
// open: the survey that the visit shows. ready: what exists once its project is drawn. stations: the names along the
// transect of the splash, in order.
// A stop: view, the tab it is in; at, what is lit (none on the first stop, which tells the story over the whole page
// dimmed); set, answers chosen on the page before it shows; act, something to try before going on.
export const SCENARIO = {
  surveys: demoSurveys,
  history: demoHistory,
  open: HOUSEHOLDS,
  ready: '#projectView > :nth-child(2)',
  stations: [tx`Agregados`, tx`Grupos`, tx`Flora`, tx`Fauna`],
  stops: [
    { view: 'project', title: tx`O contexto: uma barragem e o seu estudo de impacte`,
      text: tx`Está prevista uma pequena barragem no Vale da Lontra, com seis aldeias na sua área de influência. O Estudo de Impacte Ambiental e Social tem de caracterizar a situação de referência, ou seja, o vale antes da obra: população, usos da água e do solo, fauna e flora. Parte desses dados vem de inquéritos de campo, recolhidos com o KoboToolbox. A recolha terminou. Segue-se a análise.` },
    { view: 'project', at: '#projectView', title: tx`Um estudo inteiro, numa página`,
      text: tx`Três instrumentos de recolha: inquérito aos agregados familiares, sessões de grupo e registos de fauna e flora. As equipas preencheram-nos no telemóvel, mesmo sem rede. Aqui, os resultados juntam-se numa só página.` },
    { view: 'survey', at: '#surveyView .findings', title: tx`As conclusões aparecem sozinhas`,
      text: tx`Sem fórmulas nem configuração. A página lê o formulário, faz as contas e destaca o que sobressai. Cada resultado mostra quantas respostas tem por trás.` },
    { view: 'survey', at: '#crosstabs .card', title: tx`Diferença real ou acaso?`, set: [['#crossAnswer', SHORTAGE], ['#crossGroup', VILLAGE]],
      text: tx`Onde falta a água no verão? Cruzas duas perguntas e o teste estatístico vem feito e explicado. Aqui, a resposta muda de aldeia para aldeia.` },
    { view: 'survey', at: '#mapCanvas', title: tx`E no mapa, salta à vista`, set: [['#mapColour', SHORTAGE]],
      text: tx`A mesma pergunta, casa a casa. A azul, a água nunca falta: é junto ao rio. A laranja, falta várias semanas: é na serra. Os pontos podem seguir para o ArcGIS.` },
    { view: 'survey', at: '#ai .card', title: tx`Pede uma leitura à IA`, act: { label: tx`Analisar inquérito`, press: '#aiRun', shows: '#aiReport.report' },
      text: tx`A IA interpreta, mas os números são sempre os da página. Só trabalha quando pedes, e podes ver tudo o que lhe é enviado. Nesta demonstração a resposta já está escrita e nada sai daqui.`,
      after: tx`Conclusões, citações e o que fazer a seguir. Cada número vem dos dados, e podes ver de onde. Percorre a página para leres o resto.` },
    { view: 'survey', at: '#quality .g', title: tx`Os erros veem-se a tempo`,
      text: tx`Entrevistas repetidas ou demasiado curtas, valores estranhos, casas sem GPS: a página avisa enquanto a equipa ainda está no terreno. Nunca altera nem apaga uma resposta.` },
    { view: 'survey', at: '#export .exp', title: tx`Leva tudo contigo`, last: true,
      text: tx`Relatório em PDF, Excel com gráficos editáveis, mapa e cópia de segurança, com um clique. Agora é contigo: mexe em tudo, aqui não estragas nada.` },
  ],
};
