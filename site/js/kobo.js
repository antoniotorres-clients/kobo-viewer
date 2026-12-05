// Read-only client for the KoboToolbox API, through the relay Worker.
// Only GET requests to the three endpoints the relay allows.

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
    if (!this.base) throw new KoboError('Indique primeiro o endereço da ponte.');
    if (!this.token) throw new KoboError('Indique primeiro o seu token da API do KoboToolbox.');
    const qs = new URLSearchParams({ format: 'json', ...params });
    let res;
    try {
      res = await fetch(`${this.base}${path}?${qs}`, {
        method: 'GET',
        headers: { Authorization: `Token ${this.token}`, Accept: 'application/json' },
      });
    } catch {
      throw new KoboError('Não foi possível contactar a ponte. Verifique o endereço e a ligação à internet.');
    }
    if (res.status === 401 || res.status === 403) {
      throw new KoboError('O KoboToolbox não aceitou este token, ou a ponte não autoriza esta página.', res.status);
    }
    if (!res.ok) throw new KoboError(`O KoboToolbox respondeu com um erro (${res.status}).`, res.status);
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
    if (!UID.test(uid)) throw new KoboError('Identificador de projeto inválido.');
    return this.get(`/api/v2/assets/${uid}/`);
  }

  // Full pull, oldest first, in pages of 1000. onProgress(received, total).
  async pullAll(uid, onProgress = () => {}) {
    if (!UID.test(uid)) throw new KoboError('Identificador de projeto inválido.');
    const all = [];
    for (let start = 0, guard = 0; guard < 10000; guard++) {
      const page = await this.get(`/api/v2/assets/${uid}/data/`, { limit: PAGE_SIZE, start, sort: '{"_id":1}' });
      const rows = page.results || [];
      all.push(...rows);
      onProgress(all.length, page.count ?? all.length);
      if (!page.next || !rows.length) break;
      start += rows.length;
    }
    return all;
  }
}
