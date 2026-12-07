// The login screen. It keeps passers-by out of the page, and nothing more: this code is public and runs in
// the visitor's browser, so it can be bypassed. It protects no data: submissions still need a Kobo token.
import { LOGIN } from './config.js';
import { $ } from './charts.js';

const KEY = 'kc.login';
const ROUNDS = 1_000_000; // slow on purpose: the result is public, and each guess should cost something

// User names ignore case and outer spaces, because phones add both.
export async function digest(user, password, salt) {
  const bytes = (text) => new TextEncoder().encode(text);
  const key = await crypto.subtle.importKey('raw', bytes(`${user.trim().toLowerCase()}\n${password}`), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(salt), iterations: ROUNDS }, key, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Runs start() once the visitor is in. The browser remembers the hash, so new credentials ask everyone again.
export function enter(start) {
  const open = () => { $('#gate').hidden = true; document.body.classList.remove('locked'); start(); };
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch { /* storage blocked: asks on every visit */ }
  if (saved === LOGIN.hash) { open(); return; }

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
        open();
        return;
      }
      error.textContent = 'Utilizador ou palavra-passe errados.';
    } catch {
      error.textContent = 'Este navegador não conseguiu verificar o login. Experimenta atualizá-lo ou usar outro.';
    }
    error.hidden = false;
    button.disabled = false;
    $('#gatePass').select();
  });
  $('#gate').hidden = false;
  $('#gateUser').focus();
}

// Only the login is forgotten: the token, the keys and the local copies stay in this browser.
export function leave() {
  try { localStorage.removeItem(KEY); } catch { /* nothing was saved */ }
  location.reload();
}
