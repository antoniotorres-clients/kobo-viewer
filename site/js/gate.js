// The splash, shown on every load, and the login screen that is part of it. The login keeps passers-by out of
// the page, and nothing more: this code is public and runs in the visitor's browser, so it can be bypassed.
// It protects no data: submissions still need a Kobo token.
import { LOGIN } from './config.js';
import { $, $$ } from './charts.js';
import { justChanged, tx } from './i18n.js';

const KEY = 'kc.login';
const SPLASH = 1900; // ms on screen for who is already in: the drawing in app.css takes about as long
const FADE = 450; // as .gate in app.css
const ROUNDS = 1_000_000; // slow on purpose: the result is public, and each guess should cost something

// User names ignore case and outer spaces, because phones add both.
export async function digest(user, password, salt) {
  const bytes = (text) => new TextEncoder().encode(text);
  const key = await crypto.subtle.importKey('raw', bytes(`${user.trim().toLowerCase()}\n${password}`), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(salt), iterations: ROUNDS }, key, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Takes the splash away after some time, or at once on a click or key. Resolves when it is gone.
function clear(ms) {
  return new Promise((gone) => {
    const out = () => {
      clearTimeout(timer);
      removeEventListener('keydown', out);
      $('#gate').classList.add('out');
      setTimeout(() => { $('#gate').hidden = true; gone(); }, FADE);
    };
    const timer = setTimeout(out, ms);
    addEventListener('keydown', out);
    $('#gate').addEventListener('click', out, { once: true });
  });
}

// Runs start(gone) once the visitor is in. The page starts behind the splash, so the splash delays nothing;
// "gone" is for what must wait for it. The browser remembers the hash, so new credentials ask everyone again.
export function enter(start) {
  const open = (ms) => {
    document.body.classList.remove('locked');
    const gone = clear(ms);
    start(gone);
    return gone;
  };
  const again = justChanged();
  if (again) $('#gate').classList.add('still');
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch { /* storage blocked: asks on every visit */ }
  if (saved === LOGIN.hash) {
    const painted = performance.getEntriesByType('paint')[0]?.startTime ?? performance.now(); // a slow download counts as splash
    open(again ? 0 : Math.max(0, painted + SPLASH - performance.now()));
    return;
  }

  const error = $('#gateError');
  $('#gateForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = $('#gateBtn');
    if (button.disabled) return;
    button.disabled = true;
    error.hidden = true;
    try {
      if (await digest($('#gateUser').value, $('#gatePass').value, LOGIN.salt) === LOGIN.hash) {
        $('#gatePass').value = '';
        try { localStorage.setItem(KEY, LOGIN.hash); } catch { /* storage blocked */ }
        open(0);
        return;
      }
      error.textContent = tx`Utilizador ou palavra-passe errados.`;
    } catch {
      error.textContent = tx`Este navegador não conseguiu verificar o login. Experimenta atualizá-lo ou usar outro.`;
    }
    error.hidden = false;
    button.disabled = false;
    $('#gatePass').select();
  });
  // The demos, for who has no account: each button names the study that opens (demo.js). Once demo.js has isolated the
  // page, the login stays off until a reload.
  $$('[data-demo]').forEach((b) => b.addEventListener('click', async (e) => {
    const kind = b.dataset.demo;
    e.stopPropagation(); // a click on the splash closes it
    const button = $('#gateBtn');
    if (button.disabled) return;
    button.disabled = true;
    error.hidden = true;
    let demo = null;
    try {
      demo = await import('./demo.js');
      await demo.prepareDemo(kind);
    } catch {
      error.textContent = tx`Não foi possível abrir a demonstração. Recarrega a página e tenta de novo.`;
      error.hidden = false;
      button.disabled = !!demo;
      return;
    }
    demo.guide(open(demo.walk()));
  }));
  $('#gate').classList.add('ask');
  $('#gateUser').focus();
}

// Only the login is forgotten: the token, the keys and the local copies stay in this browser.
export function leave() {
  try { localStorage.removeItem(KEY); } catch { /* nothing was saved */ }
  location.reload();
}
