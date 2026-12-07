// The settings dialog ("Definições"): opening it, the two preferences and the protection of the local copy.
// The connection form is wired in main.js, and the AI provider in insights.js.
import { $, NF, toast } from './charts.js';

const safe = (fn, fallback = null) => { try { return fn(); } catch { return fallback; } };

export function openSettings(field) {
  const dialog = $('#settings');
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  if (field) $(field).focus();
  showStorage();
}
export const closeSettings = () => $('#settings').close();

/* ---------- preferences, off until the user turns them on ---------- */
const OPTIONS = { autosync: '#optAutosync', presentation: '#optPresentation' };
export const isOn = (name) => $(OPTIONS[name]).checked;

/* ---------- local copy: space used, and a request that the browser does not clear it by itself ---------- */
async function showStorage() {
  const text = $('#storageText');
  const { storage } = navigator;
  $('#storageBtn').hidden = true;
  if (!storage?.persisted || !storage.estimate) { text.textContent = 'Este navegador não permite proteger a cópia.'; return; }
  try {
    const [{ usage = 0 }, kept] = await Promise.all([storage.estimate(), storage.persisted()]);
    const mb = Math.round(usage / 1e6);
    text.textContent = `Ocupa ${mb ? `cerca de ${NF.format(mb)} MB` : 'menos de 1 MB'}. ` +
      (kept ? 'Está protegida: o navegador não a apaga para libertar espaço.' : 'O navegador pode apagá-la se faltar espaço no disco.');
    $('#storageBtn').hidden = kept;
  } catch { text.textContent = 'Não foi possível ver o estado da cópia.'; }
}

async function protect() {
  const kept = await navigator.storage.persist().catch(() => false);
  toast(kept ? 'Cópia local protegida.' : 'O navegador não aceitou por agora. Junte esta página aos favoritos e tente de novo.');
  showStorage();
}

export function initSettings({ presentationChanged }) {
  for (const [name, box] of Object.entries(OPTIONS)) {
    const key = `kc.opt.${name}`;
    $(box).checked = safe(() => localStorage.getItem(key)) === '1';
    $(box).addEventListener('change', (e) => safe(() => (e.target.checked ? localStorage.setItem(key, '1') : localStorage.removeItem(key))));
  }
  $(OPTIONS.presentation).addEventListener('change', presentationChanged);
  $('#settingsBtn').addEventListener('click', () => openSettings());
  $('#storageBtn').addEventListener('click', protect);
}
