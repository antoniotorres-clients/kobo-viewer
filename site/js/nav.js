// The section bar: marks the section being read, by click or by scroll. The slide to a section is CSS (scroll-behavior).
import { $, $$ } from './charts.js';

const READING = 0.3; // a section is being read once its top is in the upper 30% of the window

// tops: where each section starts on the page, in order. The last sections can be too short to ever reach
// the reading line, so they share what is left of the scroll and the last one gets the bottom of the page.
export function sectionAt(tops, scroll, maxScroll, line) {
  const starts = tops.map((top, i) => (i ? top - line : 0));
  const first = starts.findIndex((y, i) => i && y >= maxScroll);
  if (first > 0 && maxScroll > 0) {
    const from = starts[first - 1];
    const count = starts.length - first;
    for (let j = 0; j < count; j++) starts[first + j] = from + ((maxScroll - from) * (j + 1)) / count;
  }
  return Math.max(0, starts.findLastIndex((y) => scroll + 1 >= y)); // browsers round the scroll position
}

// Sections are left out when the survey does not have them, in the project view and in the list of projects.
const onPage = (link) => $(link.getAttribute('href')).getClientRects().length > 0;

let clicked = null; // stays marked until the user moves the page, even if the section cannot reach the top

// Where the user is, taken before the page shows something else. null: the hero is still above the bar.
export function readingPlace() {
  if ($('.menu').getBoundingClientRect().top > 0) return null;
  return (document.body.dataset.view === 'survey' && $('nav.areas a[aria-current]')?.getAttribute('href')) || '#overview';
}

// Goes back to that section, or to the first one when what is open now does not have it. The page does not
// move while the hero is in sight, so the tabs stay under the pointer.
export function returnTo(place) {
  if (!place) return;
  const link = $$('nav.areas a').find((a) => a.getAttribute('href') === place && onPage(a));
  if (link && place !== '#overview') $(place).scrollIntoView({ behavior: 'instant' });
  else window.scrollTo({ top: Math.ceil($('main').getBoundingClientRect().top + scrollY - $('.menu').offsetHeight), behavior: 'instant' }); // the bar just reaches the top
  if (link) { clicked = link; mark(link); }
}

function mark(link) {
  if (link.hasAttribute('aria-current')) return;
  for (const a of $$('nav.areas a')) a.removeAttribute('aria-current');
  link.setAttribute('aria-current', 'true');
  // On a narrow screen the bar slides too, to keep the marked tab in view.
  const bar = $('nav.areas .wrap');
  bar.scrollTo({ left: link.offsetLeft - bar.offsetLeft - (bar.clientWidth - link.offsetWidth) / 2 });
}

export function initNav() {
  const bar = $('nav.areas .wrap');
  let waiting = false;

  function update() {
    waiting = false;
    if (clicked && onPage(clicked)) { mark(clicked); return; }
    const links = $$('nav.areas a').filter(onPage);
    if (!links.length) return; // the list of projects has no sections
    const tops = links.map((a) => $(a.getAttribute('href')).getBoundingClientRect().top + scrollY);
    mark(links[sectionAt(tops, scrollY, document.documentElement.scrollHeight - innerHeight, innerHeight * READING)]);
  }
  const later = () => { if (!waiting) { waiting = true; requestAnimationFrame(update); } };

  for (const type of ['wheel', 'touchmove', 'pointerdown', 'keydown']) addEventListener(type, () => { clicked = null; }, { passive: true, capture: true });
  bar.addEventListener('click', (e) => {
    const link = e.target.closest('a');
    if (link) { clicked = link; mark(link); }
  });
  addEventListener('scroll', later, { passive: true });
  addEventListener('resize', later);
  new ResizeObserver(later).observe($('main')); // sections appear, open and close
  update();
}
