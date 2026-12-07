// The login screen: the page starts closed, and the repository holds a hash instead of the credentials.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { digest } from '../site/js/gate.js';
import { LOGIN } from '../site/js/config.js';

const read = (path) => readFileSync(new URL(`../site/${path}`, import.meta.url), 'utf8');

test('the page starts locked and main.js starts only through the login', () => {
  assert.match(read('index.html'), /<body class="locked">/);
  assert.match(read('css/app.css'), /body\.locked > :not\(#gate\) \{ display: none !important; \}/);
  assert.match(read('js/main.js'), /^enter\(start\);$/m);
  assert.doesNotMatch(read('js/main.js'), /^start\(\);/m);
});

test('the login fields have no name, so they never end up in an address', () => {
  assert.doesNotMatch(read('index.html').match(/<form class="card" id="gateForm">[\s\S]*?<\/form>/)[0], /\sname=/);
});

test('the hash depends on user, password and salt; the user name ignores case and outer spaces', async () => {
  const hash = await digest('maria', 'Invented-1', 'salt');
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.match(LOGIN.hash, /^[0-9a-f]{64}$/);
  assert.equal(await digest(' Maria ', 'Invented-1', 'salt'), hash);
  for (const other of [['joana', 'Invented-1', 'salt'], ['maria', 'invented-1', 'salt'], ['maria', 'Invented-1', 'other']]) assert.notEqual(await digest(...other), hash);
});
