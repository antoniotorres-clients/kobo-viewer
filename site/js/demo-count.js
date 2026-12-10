// The invented count study of the demo: one Field Counter survey as the Kobo API would return it, and its visit.
// The form has the field names of the app, so the page itself classifies it as a count (kind.js) and opens the count
// screen; this file only supplies data and words. Places, teams, notes and figures are made up, and the seed is fixed,
// so only the dates change: the counting always ended yesterday. Loaded only by demo.js. Pure: no DOM, no network.
import { dice } from './demo-data.js';
import { tx } from './i18n.js';

const DAY = 86400000;
const UID = 'aDemoCount';
const PROJECT = 'DEMO - T002 Rua Direita';
const iso = (ms) => new Date(ms).toISOString();
const phone = (ms) => iso(ms).replace('Z', '+00:00'); // the phone's own clock, as the app sends it
const midnight = (now) => Math.floor(now / DAY) * DAY;

/* ---------- form, with the app's field names and labels ---------- */
const field = (type, name, label, more = {}) => ({ type, name, ...(label && { label: [label] }), ...more });
const SURVEY = [
  { type: 'start', name: 'start' }, { type: 'end', name: 'end' },
  field('calculate', 'session_id', null, { calculation: '0' }), field('calculate', 'app_version', null, { calculation: "''" }),
  field('text', 'location', 'Location'), field('text', 'enumerator', 'Enumerator name'),
  field('select_one', 'weather', 'Weather', { select_from_list_name: 'weather' }), field('text', 'notes', 'Notes'),
  field('integer', 'total', 'Pedestrians counted in the session'), field('integer', 'total_inside', 'Pedestrians counted inside'),
  field('integer', 'total_outside', 'Pedestrians counted outside'), field('geopoint', 'gps', 'Location of the count'),
  field('begin_repeat', 'events', 'Pedestrians counted'),
  field('dateTime', 'time', 'Time'), field('select_one', 'zone', 'Zone', { select_from_list_name: 'zones' }),
  field('select_one', 'gender', 'Gender', { select_from_list_name: 'genders' }), field('select_one', 'age', 'Age group', { select_from_list_name: 'ages' }),
  { type: 'end_repeat' },
];
const LISTS = {
  weather: { sunny: 'Sunny', cloudy: 'Cloudy', rain: 'Rain', wind: 'Wind' },
  zones: { inside: 'Inside', outside: 'Outside' },
  genders: { female: 'Female', male: 'Male', na: 'Not applicable (delivery)' },
  ages: { child: 'Child', teen: 'Teen', adult: 'Adult', senior: 'Senior', wheelchair: 'Wheelchair', delivery: 'Delivery' },
};

/* ---------- sessions ---------- */
// Four points in the centre of a town, each with its own rhythm: pedestrians per hour at 08:00, 12:30 and 17:30.
// inside: the share counted inside the area to be pedestrianised.
const POINTS = [
  { name: 'Escola do Castelo', at: [37.7536, -7.6612], rates: [260, 80, 150], inside: 0.55, women: 0.56, ages: { child: 44, teen: 22, adult: 30, senior: 4 } },
  { name: 'Mercado Municipal', at: [37.7521, -7.6585], rates: [170, 150, 70], inside: 0.7, women: 0.62, ages: { adult: 52, senior: 34, teen: 3, child: 3, delivery: 7, wheelchair: 1 } },
  { name: 'Rua Direita', at: [37.7509, -7.6603], rates: [110, 140, 170], inside: 0.8, women: 0.53, ages: { adult: 58, senior: 22, teen: 9, child: 6, wheelchair: 2, delivery: 3 } },
  { name: 'Largo da Feira', at: [37.7498, -7.6627], rates: [50, 100, 190], inside: 0.65, women: 0.5, ages: { adult: 50, teen: 18, child: 16, senior: 14, wheelchair: 2 } },
];
const SLOTS = [8 * 60, 12 * 60 + 30, 17 * 60 + 30]; // minutes after midnight, on the phone's clock
const MINUTES = 30;
const DAYS = [1, 1.1, 0.85]; // how busy each day was
const WEATHER = [['sunny', 'sunny', 'wind'], ['sunny', 'cloudy', 'sunny'], ['cloudy', 'sunny', 'rain']]; // [day][slot]
// One case of each thing the count screen asks to look at, and a few notes from the teams.
const SHORT = { point: 3, day: 0, slot: 1, minutes: 15 };
const RESUMED = { point: 2, day: 1, slot: 0, pause: [13, 15] }; // stopped at minute 13, continued at 15
const LOST = { point: 1, day: 2, slot: 0, taps: 4 }; // taps that the app counted and Kobo did not receive
const NOTES = {
  '0|0|2': tx`Saída da escola com muitos pais a pé.`,
  '3|0|1': tx`Contagem interrompida: feira semanal a montar no largo.`,
  '1|2|0': tx`Obras na passadeira junto ao mercado.`,
};

function taps(d, point, from, to, rate) {
  const n = Math.round((rate * (to - from)) / 3600000 * (0.9 + 0.2 * d.next()));
  return Array.from({ length: n }, () => from + d.next() * (to - from)).sort((a, b) => a - b).map((t) => {
    const age = d.pick(point.ages);
    return { 'events/time': phone(t), 'events/zone': d.next() < point.inside ? 'inside' : 'outside',
      'events/gender': age === 'delivery' ? 'na' : d.next() < point.women ? 'female' : 'male', 'events/age': age };
  });
}

// What Kobo would hold: one submission per session, sent in the evening of its day.
function sessions(now) {
  const d = dice(31);
  const subs = [];
  DAYS.forEach((busy, day) => {
    const date = midnight(now) - (DAYS.length - day) * DAY;
    SLOTS.forEach((slot, s) => POINTS.forEach((point, p) => {
      const is = (c) => c.point === p && c.day === day && c.slot === s;
      const start = date + slot * 60000;
      const end = start + (is(SHORT) ? SHORT.minutes : MINUTES) * 60000;
      const parts = is(RESUMED) ? [[start, start + RESUMED.pause[0] * 60000], [start + RESUMED.pause[1] * 60000, end]] : [[start, end]];
      const rate = point.rates[s] * busy * (WEATHER[day][s] === 'rain' ? 0.6 : 1);
      for (const [from, to] of parts) {
        const events = taps(d, point, from, to, rate);
        const inside = events.filter((e) => e['events/zone'] === 'inside').length;
        const lost = is(LOST) ? LOST.taps : 0;
        const id = 4001 + subs.length;
        const note = NOTES[`${p}|${day}|${s}`];
        subs.push({ _id: id, _uuid: `demo-${id}`, _submission_time: iso(date + 19.5 * 3600000).slice(0, 19), _submitted_by: tx`equipa_${p + 1}`,
          start: phone(from), end: phone(to), session_id: String(subs.length + 1), app_version: '1.0', location: point.name, enumerator: tx`Equipa ${p + 1}`,
          weather: WEATHER[day][s], ...(note && { notes: note }), total: String(events.length + lost), total_inside: String(inside), total_outside: String(events.length - inside + lost),
          gps: `${(point.at[0] + (d.next() - 0.5) * 0.0001).toFixed(6)} ${(point.at[1] + (d.next() - 0.5) * 0.0001).toFixed(6)} 180 4`, events });
      }
    }));
  });
  return subs;
}

/* ---------- what Kobo would return ---------- */
export function demoSurveys(now = Date.now()) {
  const subs = sessions(now);
  const choices = Object.entries(LISTS).flatMap(([list, names]) => Object.entries(names).map(([name, label]) => ({ list_name: list, name, label: [label] })));
  return [{ subs, asset: { uid: UID, name: `${PROJECT} - ${tx`Contagem de peões`}`, asset_type: 'survey', deployment_status: 'deployed', has_deployment: true, version_id: 'v1',
    deployment__submission_count: subs.length, deployment__last_submission_time: `${subs.at(-1)._submission_time}Z`, content: { survey: SURVEY, choices } } }];
}

// Earlier syncs, one on each evening of the counting but the last: the newest sessions arrive when the demo opens.
export function demoHistory(surveys, now = Date.now()) {
  return [3, 2].flatMap((days) => {
    const syncedAt = iso(midnight(now) - days * DAY + 20 * 3600000);
    return surveys.map(({ asset, subs }) => ({ asset, syncedAt, pulled: subs.filter((s) => `${s._submission_time}Z` < syncedAt) }));
  });
}

/* ---------- the visit (demo.js, see SCENARIO in demo-data.js) ---------- */
export const SCENARIO = {
  surveys: demoSurveys,
  history: demoHistory,
  open: UID,
  ready: '#countOverviewBody > *',
  stations: POINTS.map((p) => p.name),
  stops: [
    { view: 'count', title: tx`O contexto: uma rua devolvida aos peões`,
      text: tx`A câmara municipal estuda tornar pedonais a Rua Direita e o Largo da Feira, no centro da vila. O estudo de mobilidade tem de caracterizar a situação de referência, ou seja, quem anda hoje a pé no centro, por onde e a que horas. Durante três dias, quatro equipas contaram os peões em quatro pontos, com uma app de contagem que envia cada sessão para o KoboToolbox. A recolha terminou. Segue-se a análise.` },
    { view: 'count', at: '#countOverviewBody', title: tx`Cada toque, um peão`,
      text: tx`A página soma todas as sessões e converte-as em peões por hora, para que contagens de durações diferentes se possam comparar. Os principais resultados escrevem-se sozinhos, por regras fixas e sem IA.` },
    { view: 'count', at: '#countPointsBody', title: tx`Ponto a ponto, horário a horário`,
      text: tx`Cada ponto tem o seu ritmo. Junto à escola, o movimento concentra-se à entrada das aulas; no largo, cresce ao fim da tarde. É aqui que se vê onde a intervenção toca mais gente.` },
    { view: 'count', at: '#countMapCanvas', title: tx`Os pontos no mapa`,
      text: tx`Cada ponto de contagem no seu lugar, maior onde passam mais peões por hora. As coordenadas nunca saem do navegador.` },
    { view: 'count', at: '#countDayBody', title: tx`As horas de ponta`,
      text: tx`O movimento hora a hora, em cada dia e no conjunto. A hora de cada peão vem do relógio do telemóvel, no momento do toque.` },
    { view: 'count', at: '#countWhoBody', title: tx`Quem passa`,
      text: tx`Crianças, idosos, pessoas em cadeira de rodas, entregas: a composição de quem passa diz que rua é preciso desenhar. Os quadros descrevem o que foi contado, sem testes estatísticos que estes dados não permitem.` },
    { view: 'count', at: '#countSessionsBody', title: tx`Cada sessão, verificada`,
      text: tx`Sessões curtas, contagens retomadas a meio, totais da app que não batem certo com os toques recebidos: a página assinala tudo, mas nunca altera nem apaga uma contagem.` },
    { view: 'count', at: '#export .exp', title: tx`Leva tudo contigo`, last: true,
      text: tx`Relatório em PDF, dados em Excel e cópia de segurança, com um clique. Agora é contigo: mexe em tudo, aqui não estragas nada.` },
  ],
};
