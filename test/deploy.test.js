// The Deploy to Cloudflare button reads package.json, .dev.vars.example and wrangler.toml. Keep them consistent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SERVER_INFO } from '../src/mailbox.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const pkg = JSON.parse(read('package.json'));

test('deploy button: every secret it asks for has a description and is a valid member key', () => {
  const secrets = read('.dev.vars.example')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => l.split('=')[0]);
  assert.deepEqual(secrets, ['KEY_ALICE', 'KEY_BOB']);
  for (const s of secrets) {
    assert.match(s, /^KEY_[A-Z0-9_]{1,32}$/);
    assert.ok(pkg.cloudflare.bindings[s]?.description, `${s} has a description`);
  }
  // No real values in the example file.
  assert.doesNotMatch(read('.dev.vars.example'), /^KEY_\w+=\S/m);
});

test('deploy button: the deploy command creates the tables, wrangler.toml has no ids', () => {
  assert.match(pkg.scripts.deploy, /wrangler deploy/);
  assert.match(pkg.scripts.deploy, /d1 migrations apply DB --remote/);
  assert.ok(pkg.cloudflare.bindings.DB.description);
  const toml = read('wrangler.toml');
  assert.match(toml, /binding = "DB"/);
  assert.doesNotMatch(toml, /database_id/);
  // Found when testing the button on a new account: the workers.dev address was off.
  assert.match(toml, /^workers_dev = true$/m);
  assert.equal(pkg.version, SERVER_INFO.version);
  assert.match(read('README.md'), /deploy\.workers\.cloudflare\.com\/\?url=https:\/\/github\.com\/Ypoks\/agent-mailbox/);
});

test('the Worker entry point exports only the handler (the Workers runtime refuses other exports)', async () => {
  const entry = await import('../src/index.js');
  assert.deepEqual(Object.keys(entry), ['default']);
  assert.equal(typeof entry.default.fetch, 'function');
  assert.match(read('wrangler.toml'), /^main = "src\/index.js"$/m);
});

test('a key with symbols does not work, and the docs say so', async () => {
  const { userForKey, handleRequest } = await import('../src/mailbox.js');
  const env = { KEY_ALICE: 'abc!def#ghi$jkl%mno^pqr&stu', DB: {} };
  assert.equal(userForKey(env, env.KEY_ALICE), 'alice'); // the comparison itself works...
  const res = await handleRequest(new Request(`https://x.test/mcp/${encodeURIComponent(env.KEY_ALICE)}`, { method: 'POST', body: '{}' }), env);
  assert.equal(res.status, 401); // ...but such a key cannot be used in the address
  assert.match(read('README.md'), /only letters, digits, `-` and `_`/);
  assert.match(pkg.cloudflare.bindings.KEY_ALICE.description, /only letters, digits/);
});

test('the README shows the screenshot in light and dark mode', async () => {
  const fs = await import('node:fs');
  const readme = read('README.md');
  for (const scheme of ['light', 'dark']) {
    const file = `docs/screenshot-${scheme}.png`;
    assert.ok(readme.includes(file), `README links ${file}`);
    const bytes = fs.readFileSync(new URL(`../${file}`, import.meta.url));
    assert.equal(bytes.subarray(1, 4).toString(), 'PNG', `${file} is a PNG`);
    assert.ok(bytes.length < 600_000, `${file} stays small`);
  }
  // The picture comes before the first section, so it is the first thing people see.
  assert.ok(readme.indexOf('docs/screenshot-light.png') < readme.indexOf('## How it works'));
});

test('glama.json lets the maintainer claim the Glama listing', () => {
  const glama = JSON.parse(read('glama.json'));
  assert.equal(glama.$schema, 'https://glama.ai/mcp/schemas/server.json');
  assert.deepEqual(glama.maintainers, ['Ypoks']);
  // The README links to the claimed listing with its score badge.
  assert.match(read('README.md'), /\(https:\/\/glama\.ai\/mcp\/servers\/Ypoks\/agent-mailbox\/badges\/score\.svg\)\]\(https:\/\/glama\.ai\/mcp\/servers\/Ypoks\/agent-mailbox\)/);
});
