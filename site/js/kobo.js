// Read-only client for the KoboToolbox API, through the relay Worker.
// Only GET requests to the three endpoints the relay allows.
import { tx } from './i18n.js';

const PAGE_SIZE = 1000; // Kobo's documented maximum per request

export class KoboError extends Error {
  constructor(message, status = 0) { super(message); this.status = status; }
}

const UID = /^[A-Za-z0-9]+$/;

export class KoboClient {
  constructor(relayUrl, token) {
    this.base = String(relayUrl || '').replace(/\/+$/, '');
    this.token = String(token || '').trim();
  }

  async get(path, params = {}) {
    if (!this.base) throw new KoboError(tx`Indica primeiro o endereço da ponte.`);
    if (!this.token) throw new KoboError(tx`Indica primeiro o teu token da API do KoboToolbox.`);
    const qs = new URLSearchParams({ format: 'json', ...params });
    let res;
    try {
      res = await fetch(`${this.base}${path}?${qs}`, {
        method: 'GET',
        headers: { Authorization: `Token ${this.token}`, Accept: 'application/json' },
      });
    } catch {
      throw new KoboError(tx`Não foi possível contactar a ponte. Verifica o endereço e a ligação à internet.`);
    }
    if (res.status === 401 || res.status === 403) {
      throw new KoboError(tx`O KoboToolbox não aceitou este token, ou a ponte não autoriza esta página.`, res.status);
    }
    if (!res.ok) throw new KoboError(tx`O KoboToolbox respondeu com um erro (${res.status}).`, res.status);
    return res.json();
  }

  async listAssets() {
    const out = [];
    for (let start = 0, guard = 0; guard < 50; guard++) {
      const page = await this.get('/api/v2/assets/', { limit: 200, start });
      const rows = page.results || [];
      out.push(...rows);
      if (!page.next || !rows.length) break;
      start += rows.length;
    }
    return out.filter((a) => a.asset_type === 'survey');
  }

  async getAsset(uid) {
    if (!UID.test(uid)) throw new KoboError(tx`Identificador de inquérito inválido.`);
    return this.get(`/api/v2/assets/${uid}/`);
  }

  // Full pull, oldest first, in pages of 1000. onProgress(received, total).
  // Each page asks for the ids after the last one received. Asking by position would skip a submission
  // when another is deleted during the download, and the local copy would mark it as missing.
  async pullAll(uid, onProgress = () => {}) {
    if (!UID.test(uid)) throw new KoboError(tx`Identificador de inquérito inválido.`);
    const all = [];
    let last = null;
    for (let guard = 0; guard < 10000; guard++) {
      const page = await this.get(`/api/v2/assets/${uid}/data/`, { limit: PAGE_SIZE, start: 0, sort: '{"_id":1}',
        ...(last === null ? {} : { query: JSON.stringify({ _id: { $gt: last } }) }) });
      const rows = page.results || [];
      if (last !== null || page.next) {
        // Out of order means that Kobo ignored the request: stop before anything is saved.
        for (const { _id } of rows) {
          if (!Number.isFinite(_id) || (last !== null && _id <= last)) throw new KoboError(tx`O KoboToolbox devolveu as submissões por uma ordem inesperada. Tenta de novo.`);
          last = _id;
        }
      }
      const before = all.length;
      all.push(...rows);
      onProgress(all.length, before + (page.count ?? rows.length)); // count: what was left to download
      if (!page.next || !rows.length) break;
    }
    return all;
  }
}
