// What kind of project the page shows: surveys (every project so far) or Field Counter counts. Pure: no DOM, no network.
// A count form is recognised by the field names the Field Counter app sends (field-counter docs, KB-03), never by its
// labels, which change with the language. Extra fields are allowed; one missing field makes it a survey, so any doubt
// keeps the page as it is.
const SESSION = ['session_id', 'app_version', 'total_inside', 'total_outside'];
const TAP = ['events/zone', 'events/gender', 'events/age'];

// form: as parseForm returns it.
export function isCountForm(form) {
  const paths = form?.paths;
  if (!(paths instanceof Set)) return false;
  if (!(form.repeats ?? []).some((r) => r.path === 'events')) return false;
  return [...SESSION, ...TAP].every((p) => paths.has(p));
}

// forms: one per survey of the project, null when it has no copy in this browser yet. A project is of one kind only:
// 'count' when every survey is a count form, otherwise 'survey', mixed projects included.
export function projectKind(forms) {
  return Array.isArray(forms) && forms.length > 0 && forms.every(isCountForm) ? 'count' : 'survey';
}
