// Public configuration. Nothing here is secret: tokens are pasted by the user at runtime.
import { tx } from './i18n.js';

// URL of the deployed relay Worker (worker/relay.js), without a trailing slash.
// Left empty until the Worker is deployed; the page then asks for it on the Connect form.
export const RELAY_URL = 'https://kobo-relay.atorresferreira.workers.dev';

export const KOBO_SERVER_LABEL = tx`Servidor UE do KoboToolbox`;

// Shared login of the page (gate.js): only a salted hash, never the credentials. README says how to change it.
export const LOGIN = {
  salt: 'eca696aaa451c2f6aeb6a17c2c6f8676',
  hash: 'f87a5c74253c9bbebfc2e099f35713595ef95e9c5ec3f416f6984ab55899876c',
};
