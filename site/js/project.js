// The overview of a project: what it studies, who was heard, where, the effort and what its surveys say about
// the same subjects. Everything is read from the forms and the answers, by fixed rules and without AI.
// Pure functions: no DOM, no network.
import { dayOf, hasOddDate, isRefusal, mentions, peopleQuestions, repeatRows, sexCodes, summary, words } from './analysis.js';
import { groupLabels } from './crosstab.js';
import { standaloneResults } from './findings.js';

export const PROJECT = {
  sentences: 4,      // comparisons between surveys
  minOptions: 4,     // a yes or no is not compared between surveys
  sameOptions: 0.5,  // share of the options that two surveys must have in common to be comparable
  topics: 6,         // when few topics are in several surveys, others complete the list up to here
  minTopicQuestions: 3,
};

const has = (list, text) => words(text).some((w) => list.includes(w));
const wordCount = (text) => text.trim().split(/\s+/).length;
const keyOf = (text) => words(text).filter(Boolean).join(' ');
const sum = (list) => list.reduce((a, b) => a + b, 0);
const isChoice = (q) => q.type === 'select_one' || q.type === 'select_multiple';
const outside = (form) => form.questions.filter((q) => !q.inRepeat);
const answered = (subs, q) => subs.filter((s) => s[q.path] !== undefined && s[q.path] !== null && String(s[q.path]).trim() !== '');
const codesOf = (s, q) => (q.type === 'select_multiple' ? String(s[q.path]).split(/\s+/).filter(Boolean) : [String(s[q.path])]);
const tally = (values) => values.reduce((m, v) => m.set(v, (m.get(v) ?? 0) + 1), new Map());
const mostCommon = (values) => [...tally(values)].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
const distinct = (labels) => [...new Map(labels.filter(Boolean).map((l) => [keyOf(l), l])).values()];

/* ---------- what it studies ---------- */
// "... e estamos a fazer o estudo de impacte ambiental do projecto X, promovido por Y. Queremos ..."
const STUDY = new RegExp('(?:fazer|realizar|conduzir|preparar|elaborar|desenvolver|fazendo|realizando|para|[âa]mbito d[eo]|doing|conducting|carrying out|preparing)'
  + '\\s+(?:(?:o|a|um|uma|the|an?)\\s+)?((?:estudo|avalia[çc][ãa]o|investiga[çc][ãa]o|pesquisa|diagn[óo]stico|levantamento|study|assessment|research)'
  + '\\s(?:\\p{L}+\\s)?(?:de|do|da|dos|das|sobre|of|on|about)\\s[^!?;"»]*?)(?=[.!?;"»](?:\\s|["»]|$)|$)', 'iu');
const STUDY_WORDS = 45;

export function studyOf(form) {
  for (const note of form.notes) {
    const found = STUDY.exec(note.replace(/[*_]{2,}/g, '…').replace(/\s+/g, ' '))?.[1].trim();
    if (!found || /\$\{|…/.test(found) || wordCount(found) > STUDY_WORDS) continue;
    return found[0].toUpperCase() + found.slice(1) + (/(\bS\.A|\bLda|\bLtd|\bInc)$/.test(found) ? '.' : '');
  }
  return null;
}

// The first topic that fits best wins, so a complaint about the project is about the project.
export const TOPICS = [
  { key: 'project', words: ['projecto', 'projeto', 'project', 'obra', 'obras', 'beneficios', 'preocupacoes'] },
  { key: 'water', words: ['agua', 'saneamento', 'latrina', 'latrinas', 'higiene', 'esgotos', 'lavar', 'water', 'sanitation', 'hygiene', 'toilet'] },
  { key: 'health', words: ['saude', 'hospital', 'doente', 'doenca', 'doencas', 'maternidade', 'malaria', 'mosquiteira', 'vacinas', 'health', 'illness', 'clinic'] },
  { key: 'education', words: ['escola', 'escolas', 'educacao', 'ensino', 'alfabetizacao', 'school', 'education'] },
  { key: 'food', words: ['comida', 'comer', 'alimentacao', 'alimentos', 'alimentar', 'fome', 'food', 'hunger'] },
  { key: 'livelihood', words: ['rendimento', 'rendimentos', 'sustento', 'dinheiro', 'poupanca', 'credito', 'emprego', 'income', 'livelihood', 'livelihoods'] },
  { key: 'land', words: ['terra', 'terras', 'terreno', 'lavra', 'lavras', 'heranca', 'recursos', 'floresta', 'culturas', 'pesca', 'land', 'crops', 'fishing'] },
  { key: 'housing', words: ['habitacao', 'paredes', 'cobertura', 'alojamento', 'housing', 'dwelling', 'roof', 'walls'] },
  { key: 'energy', words: ['energia', 'electricidade', 'eletricidade', 'iluminacao', 'cozinhar', 'energy', 'electricity', 'cooking'] },
  { key: 'nature', words: ['especie', 'especies', 'fauna', 'flora', 'biodiversidade', 'habitat', 'habitats', 'species', 'wildlife', 'biodiversity'] },
  { key: 'heritage', words: ['patrimonio', 'sagrados', 'cultural', 'culturais', 'heritage', 'sacred'] },
  { key: 'safety', words: ['seguranca', 'seguras', 'violencia', 'conflito', 'conflitos', 'convivencia', 'safety', 'violence', 'conflict', 'conflicts'] },
  { key: 'community', words: ['participacao', 'participam', 'reunioes', 'associacao', 'inclusao', 'exclusao', 'informacao', 'informacoes', 'noticias', 'organizacao', 'meetings', 'participation', 'inclusion', 'information'] },
];
const fitting = (text, topics) => topics.map((t) => ({ t, n: new Set(words(text).filter((w) => t.words.includes(w))).size })).filter((x) => x.n).sort((a, b) => b.n - a.n).map((x) => x.t);

// By the question itself, then by its section. In a section such as "Água, higiene e saúde" the options decide.
export function topicOf(q, form) {
  const own = fitting(q.label, TOPICS);
  if (own.length) return own[0].key;
  const around = fitting(form.sections.get(q.path)?.label, TOPICS);
  if (around.length < 2) return around[0]?.key ?? null;
  return fitting((form.choices[q.list] ?? []).map((c) => c.label).join(' '), around)[0]?.key ?? null;
}

// A topic is studied when a section is named after it, or when a few questions are about it.
function topicsStudied(surveys) {
  const named = new Set();
  const asked = [];
  for (const { form } of surveys) {
    for (const q of form.questions) {
      for (const t of fitting(form.sections.get(q.path)?.label, TOPICS)) named.add(t.key);
      const topic = topicOf(q, form);
      if (topic) asked.push(topic);
    }
  }
  const count = tally(asked);
  const keys = TOPICS.map((t) => t.key).filter((k) => count.get(k) && (named.has(k) || count.get(k) >= PROJECT.minTopicQuestions));
  return [...keys.filter((k) => k !== 'project'), ...keys.filter((k) => k === 'project')];
}

/* ---------- who was heard ---------- */
const PRESENT = ['participantes', 'participants', 'presentes', 'sessao', 'session'];
const COUNT = /^(?:numero|n o|n|no|total|quantos|quantas|number)(?: total)?(?: de| of)? (participantes|pessoas|mulheres|homens|participants|people|women|men)(?: presentes| participantes| present)?$/;
const WOMEN = ['mulheres', 'women', 'raparigas', 'girls'];
const MEN = ['homens', 'men', 'rapazes', 'boys'];
const RESPONDENT = ['inquirido', 'inquirida', 'entrevistado', 'entrevistada', 'respondente', 'respondent', 'interviewee'];
const INSTITUTION = ['instituicao', 'instituicoes', 'institucional', 'institucionais', 'entidade', 'entidades', 'institution', 'institutions', 'institutional'];

// Counts written down in a group session: "Número de mulheres", but not "Dos quais, jovens".
function headcount(form) {
  const found = {};
  for (const q of outside(form)) {
    const of = q.type === 'integer' && COUNT.exec(keyOf(q.label))?.[1];
    if (!of || !(has(PRESENT, q.label) || has(PRESENT, form.sections.get(q.path)?.label))) continue;
    found[WOMEN.includes(of) ? 'women' : MEN.includes(of) ? 'men' : 'all'] ??= q;
  }
  return found.all || found.women || found.men ? found : null;
}

function respondentSex(form) {
  const asked = outside(form).filter((q) => q.type === 'select_one' && mentions(q, ['sexo', 'sex', 'genero', 'gender']) && wordCount(q.label) <= 6 && sexCodes(q, form.choices));
  const q = asked.find((x) => has(RESPONDENT, x.label)) ?? (asked.length === 1 && wordCount(asked[0].label) <= 2 ? asked[0] : null);
  return q && { q, ...sexCodes(q, form.choices) };
}

// people: null when the submissions are not conversations, such as field observations. unknown: sessions
// that did not write down how many people took part.
function whoWasHeard({ title, form }, done) {
  const heads = headcount(form);
  if (heads) {
    const value = (s, q) => { const n = q && answered([s], q).length ? Number(s[q.path]) : NaN; return n >= 0 ? n : null; };
    const total = { kind: 'session', people: 0, women: 0, men: 0, unknown: 0 };
    for (const s of done) {
      const [all, women, men] = [value(s, heads.all), value(s, heads.women), value(s, heads.men)];
      const people = all ?? (women === null && men === null ? null : (women ?? 0) + (men ?? 0));
      if (people === null) { total.unknown++; continue; }
      total.people += people;
      const onlyOne = !heads.women && !heads.men && has(WOMEN, title) !== has(MEN, title) && (has(WOMEN, title) ? 'women' : 'men');
      if (onlyOne) total[onlyOne] += people;
      else { total.women += women ?? 0; total.men += men ?? 0; }
    }
    return total;
  }
  const sex = respondentSex(form);
  const count = (code) => done.filter((s) => s[sex.q.path] === code).length;
  const people = form.repeats.map((r) => peopleQuestions(r, form.choices) && repeatRows(done, r).length).find(Boolean) ?? 0;
  if (!sex && !form.consent && !people && !has(INSTITUTION, title)) return { kind: 'record', people: null, women: 0, men: 0, unknown: 0 };
  return { kind: has(INSTITUTION, title) ? 'institution' : 'interview', people: done.length, women: sex ? count(sex.female) : 0, men: sex ? count(sex.male) : 0, unknown: 0, members: people };
}

/* ---------- where ---------- */
const FINE = ['bairro', 'aldeia', 'localidade', 'comunidade', 'povoacao', 'village', 'locality', 'community', 'neighbourhood', 'neighborhood'];
const shortQuestion = (form, list, most) => outside(form).find((q) => (q.type === 'text' || q.type === 'select_one') && wordCount(q.label) <= most && has(list, q.label) && !has(['tipo', 'type'], q.label));
const labelsOf = (form, subs, q) => (q ? groupLabels(subs, q, form.choices) : subs.map(() => null));

// The same place typed with other capitals or accents is one place. Any other spelling counts as another.
function placesOf(surveys) {
  const places = new Map();
  const nouns = [];
  surveys.forEach(({ form, done }, i) => {
    const q = shortQuestion(form, FINE, 5);
    if (!q || !done.length) return;
    nouns.push(['bairro', 'aldeia', 'comunidade'].filter((w) => has([w], q.label)).join(' ') || 'local');
    const areaQ = outside(form).find((x) => x.type === 'select_one' && (form.choices[x.list] ?? []).some((c) => has(['rural'], c.label)));
    const areas = labelsOf(form, done, areaQ);
    labelsOf(form, done, q).forEach((label, k) => {
      const key = label === null ? null : keyOf(label);
      if (!places.has(key)) places.set(key, { label, areas: [], counts: surveys.map(() => 0) });
      const place = places.get(key);
      place.counts[i]++;
      if (areas[k]) place.areas.push(areas[k]);
    });
  });
  const list = [...places.values()].map(({ areas, ...p }) => ({ ...p, area: mostCommon(areas) }));
  const region = (...names) => distinct(surveys.flatMap(({ form, done }) => labelsOf(form, done, shortQuestion(form, names, 3))));
  return {
    list: list.filter((p) => p.label !== null).sort((a, b) => a.label.localeCompare(b.label, 'pt', { numeric: true })),
    without: list.find((p) => p.label === null)?.counts ?? null,
    asked: surveys.map(({ form }) => !!shortQuestion(form, FINE, 5)),
    noun: new Set(nouns).size === 1 ? nouns[0] : 'local',
    municipalities: region('municipio', 'municipality'),
    provinces: region('provincia', 'province'),
  };
}

/* ---------- the effort ---------- */
const STAFF = ['entrevistador', 'entrevistadora', 'inquiridor', 'inquiridora', 'facilitador', 'facilitadora', 'relator', 'relatora', 'moderador', 'moderadora', 'enumerator', 'interviewer', 'facilitator', 'notetaker', 'moderator'];
const isStaff = (q) => (q.type === 'text' || q.type === 'select_one') && wordCount(q.label) <= 6 && has(STAFF, q.label) && has(['nome', 'codigo', 'name', 'code', ...STAFF], words(q.label).slice(0, 1).join(' '));
const isLanguage = (q) => isChoice(q) && has(['lingua', 'linguas', 'idioma', 'idiomas', 'language', 'languages'], q.label) && has(['usada', 'usadas', 'used'], q.label);
const isInterpreting = (q) => q.type === 'select_one' && wordCount(q.label) <= 5 && has(['interpretacao', 'interprete', 'traducao', 'tradutor', 'interpreter', 'interpretation', 'translation'], q.label);
const isLeaders = (q) => q.type === 'select_multiple' && has(['lideres', 'autoridades', 'leaders', 'authorities'], q.label) && has(['presentes', 'present'], q.label);
const NONE = ['nenhum', 'nenhuma', 'none', 'ninguem', 'nobody'];

function effortOf(surveys) {
  const staff = new Set();
  const spoken = [];
  const languages = { base: 0, sessions: true };
  const interpreted = { base: 0, n: 0, sessions: true };
  const leaders = [];
  for (const { title, form, done, heard } of surveys) {
    for (const q of outside(form)) {
      const label = new Map((form.choices[q.list] ?? []).map((c) => [c.name, c.label]));
      const given = answered(done, q);
      if (!given.length) continue;
      if (isStaff(q)) for (const s of given) staff.add(keyOf(s[q.path]));
      if (isLanguage(q)) {
        languages.base += given.length;
        languages.sessions &&= heard.kind === 'session';
        spoken.push(...given.flatMap((s) => codesOf(s, q).map((c) => label.get(c) ?? c)));
      }
      const yes = isInterpreting(q) && [...label].find(([, l]) => has(['sim', 'yes'], l))?.[0];
      if (yes) {
        interpreted.base += given.length;
        interpreted.n += given.filter((s) => String(s[q.path]) === yes).length;
        interpreted.sessions &&= heard.kind === 'session';
      }
      if (isLeaders(q)) {
        const rows = [...tally(given.flatMap((s) => codesOf(s, q)))].map(([c, n]) => ({ label: label.get(c) ?? c, n })).filter((r) => !has(NONE, r.label)).sort((a, b) => b.n - a.n);
        if (rows.length) leaders.push({ title, base: given.length, rows });
      }
    }
  }
  languages.rows = [...tally(spoken)].map(([label, n]) => ({ label, n })).filter((r) => !has(['outro', 'outra', 'other'], r.label)).sort((a, b) => b.n - a.n);
  return { staff: staff.size, languages, interpreted, leaders };
}

// Days with fieldwork, refusals included. A day with a wrong date is left out, as in each survey.
function daysOf(surveys) {
  const days = new Map();
  for (const { form, subs } of surveys) {
    for (const s of subs) {
      const day = !hasOddDate(s, form) && ((form.meta.start && dayOf(s[form.meta.start])) || dayOf(s._submission_time));
      if (day) days.set(day, (days.get(day) ?? 0) + (isRefusal(s, form) ? 0 : 1));
    }
  }
  const sorted = [...days].sort(([a], [b]) => (a < b ? -1 : 1));
  if (!sorted.length) return null;
  const [first, last] = [sorted[0][0], sorted.at(-1)[0]];
  const [day, n] = sorted.reduce((a, b) => (b[1] > a[1] ? b : a));
  return { count: sorted.length, first, last, span: Math.round((Date.parse(last) - Date.parse(first)) / 86400000) + 1, mean: sum(sorted.map((d) => d[1])) / sorted.length, busiest: { day, n } };
}

/* ---------- what the surveys say ---------- */
const SUBJECTS = [
  { key: 'benefits', words: ['beneficio', 'beneficios', 'vantagens', 'benefits'] },
  { key: 'concerns', words: ['preocupacao', 'preocupacoes', 'receios', 'concerns'] },
  { key: 'complaints', words: ['queixa', 'queixas', 'reclamacao', 'reclamacoes', 'complaint', 'complaints'], also: ['preferem', 'preferia', 'prefere', 'preferiam', 'prefer'] },
];
const optionsOf = (r, form) => new Set((form.choices[r.question.list] ?? []).map((c) => keyOf(c.label)));
const inCommon = (a, b) => [...a].filter((x) => b.has(x)).length / Math.max(1, Math.min(a.size, b.size));

// The same subject asked in several surveys. Counts of one survey are never added to another's: a share of
// households and a number of group sessions measure different things.
function comparisons(surveys) {
  const asked = surveys.map((s) => ({ ...s, results: s.results.filter((r) => optionsOf(r, s.form).size >= PROJECT.minOptions) }));
  const used = new Set();
  const compare = (key, pick) => {
    const parts = asked.map((s) => ({ title: s.title, form: s.form, result: pick(s.results.filter((r) => !used.has(r))) })).filter((p) => p.result);
    if (parts.length < 2) return null;
    const lists = parts.map((p) => optionsOf(p.result, p.form));
    // The surveys whose options differ from those of the others: their answers cannot coincide.
    const apart = parts.map((_, i) => !lists.some((l, j) => j !== i && inCommon(lists[i], l) >= PROJECT.sameOptions));
    const tops = parts.map((p) => p.result.tied.map((r) => r.label));
    const leads = parts.map(({ result: r }) => [...r.tied, ...(r.tied.length === 1 && r.next.length === 1 ? r.next : [])].map((x) => keyOf(x.label)).sort());
    const together = leads[0].length === 2 && leads.every((l) => l.join('|') === leads[0].join('|'));
    const shared = together ? [...parts[0].result.tied, ...parts[0].result.next].slice(0, 2).map((r) => r.label)
      : tops[0].filter((l) => tops.every((t) => t.some((x) => keyOf(x) === keyOf(l))));
    for (const p of parts) used.add(p.result);
    const share = (p, label) => { const r = [...p.result.tied, ...p.result.next].find((x) => keyOf(x.label) === keyOf(label)); return r.n; };
    return { key, question: parts[0].result.question.label, shared, parts: parts.map((p, i) => ({ title: p.title, base: p.result.base, top: p.result.tied, apart: apart[i], counts: shared.map((l) => share(p, l)) })) };
  };
  const found = SUBJECTS.map((subject) => compare(subject.key, (results) => results.find((r) => has(subject.words, r.question.label) && (!subject.also || has(subject.also, r.question.label)))));
  // The same question, word for word, as when one form is used in two places.
  const labels = asked.flatMap((s) => s.results.filter((r) => !used.has(r)).sort((a, b) => b.score - a.score)).map((r) => keyOf(r.question.label));
  for (const label of new Set(labels)) {
    if (found.filter(Boolean).length >= PROJECT.sentences) break;
    found.push(compare(null, (results) => results.find((r) => keyOf(r.question.label) === label)));
  }
  return { list: found.filter(Boolean).slice(0, PROJECT.sentences), used };
}

// One line per survey in each topic: its clearest answer. The question itself must be about the topic. When none
// is, the sections decide, and a project without any known topic still shows its clearest answers (key: null).
function topicResults(surveys, used) {
  const by = (topic) => [...TOPICS.slice(1), TOPICS[0], { key: null }].map(({ key }) => ({ key, rows: surveys.flatMap(({ title, form, results }) => {
    const own = results.filter((r) => !used.has(r) && topic(r.question, form) === key).sort((a, b) => (a.tied.length > 1) - (b.tied.length > 1) || b.score - a.score);
    return own.length ? [{ title, result: own[0] }] : [];
  }) })).filter((t) => t.rows.length);
  const known = (topics) => topics.filter((t) => t.key);
  const all = [known(by((q) => fitting(q.label, TOPICS)[0]?.key ?? null)), known(by(topicOf)), by(() => null)].find((t) => t.length) ?? [];
  all.sort((a, b) => (a.key === 'project') - (b.key === 'project') || b.rows.length - a.rows.length); // stable: the order of TOPICS decides between equals
  const several = all.filter((t) => t.rows.length > 1);
  return several.length >= PROJECT.topics ? several : all.slice(0, PROJECT.topics);
}

// given: [{ title, form, subs }], the submissions that Kobo held at the last sync.
export function projectOverview(given) {
  const surveys = given.map((s) => {
    const done = s.subs.filter((x) => !isRefusal(x, s.form));
    return { ...s, done, heard: whoWasHeard(s, done), results: done.length ? standaloneResults(done, s.form) : [] };
  });
  const minutes = surveys.map(({ form, subs, done, heard }) => (heard.people === null ? 0 : (summary(subs, form).medianDuration ?? 0) * done.length));
  const { list, used } = comparisons(surveys);
  const contacts = surveys.filter((s) => s.form.consent && s.heard.kind !== 'session');
  return {
    study: mostCommon(surveys.map((s) => studyOf(s.form)).filter(Boolean)),
    topics: topicsStudied(surveys),
    surveys: surveys.map(({ title, done, heard }) => ({ title, done: done.length, ...heard })),
    total: { done: sum(surveys.map((s) => s.done.length)), people: sum(surveys.map((s) => s.heard.people ?? 0)), women: sum(surveys.map((s) => s.heard.women)), men: sum(surveys.map((s) => s.heard.men)),
      members: sum(surveys.map((s) => s.heard.members ?? 0)), unknown: sum(surveys.map((s) => s.heard.unknown)) },
    refused: { n: sum(contacts.map((s) => s.subs.length - s.done.length)), of: sum(contacts.map((s) => s.subs.length)) },
    days: daysOf(surveys),
    hours: sum(minutes) / 60,
    places: placesOf(surveys),
    effort: effortOf(surveys),
    comparisons: list,
    results: topicResults(surveys, used),
  };
}
