// Smoke test for the static site. No dependencies: runs on plain Node 22.
// Checks that site/index.html exists and has a non-empty <title>, and that every
// JavaScript file under site/ and worker/ parses (node --check).

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const failures = [];

const page = join('site', 'index.html');
if (!existsSync(page)) {
  failures.push(`${page} is missing`);
} else {
  const html = readFileSync(page, 'utf8');
  if (!html.startsWith('<!DOCTYPE html>')) failures.push(`${page} does not start with <!DOCTYPE html>`);
  const title = html.match(/<title>([^<]*)<\/title>/);
  if (!title || !title[1].trim()) failures.push(`${page} has no <title>`);
}

function jsFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : jsFiles(path);
    return /\.(m?js)$/.test(name) ? [path] : [];
  });
}

const scripts = [...jsFiles('site'), ...jsFiles('worker')];
for (const file of scripts) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (error) {
    failures.push(`${file} does not parse:\n${error.stderr}`);
  }
}

if (failures.length) {
  console.error(`Smoke test failed (${failures.length}):`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log(`Smoke test passed: ${page} and ${scripts.length} script file(s) checked.`);
