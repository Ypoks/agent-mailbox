import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeD1 } from './d1-fake.js';
import { handleRequest, callTool, sensitiveReason, userForKey, members, LIMITS, TOOLS } from '../src/mailbox.js';
import { pickLanguage } from '../src/page.js';
import { buildNotification, notifyNewMessage, ntfyServer } from '../src/notify.js';

const KEY_A = 'a'.repeat(20) + 'lice-secret-1';
const KEY_B = 'b'.repeat(20) + 'ob-secret-2';
const T0 = Date.parse('2026-12-09T21:00:00Z');

// No USERS: the members come from the KEY_<NAME> secrets.
function setup(extra = {}) {
  return { KEY_ALICE: KEY_A, KEY_BOB: KEY_B, DB: fakeD1(), ...extra };
}

let rpcId = 0;
async function rpc(env, key, method, params, { bearer = false, now = T0 } = {}) {
  const url = bearer ? 'https://x.test/mcp' : `https://x.test/mcp/${key}`;
  const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  if (bearer) headers.authorization = `Bearer ${key}`;
  const res = await handleRequest(
    new Request(url, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }) }),
    env,
    now,
  );
  return { status: res.status, body: res.status === 202 ? null : await res.json() };
}

async function tool(env, key, name, args, opts) {
  const { body } = await rpc(env, key, 'tools/call', { name, arguments: args }, opts);
  const r = body.result;
  const text = r.content[0].text;
  return r.isError ? { error: text } : JSON.parse(text);
}

test('wrong key gives 401, the right key decides the user', async () => {
  const env = setup();
  assert.equal((await rpc(env, 'wrong-key-that-is-long-enough-123', 'ping', {})).status, 401);
  assert.equal(userForKey(env, KEY_A), 'alice');
  assert.equal(userForKey(env, KEY_B), 'bob');
  assert.equal(userForKey(env, 'short'), null);
  const init = await rpc(env, KEY_A, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
  assert.equal(init.body.result.protocolVersion, '2025-06-18');
  assert.match(init.body.result.instructions, /signed in as "alice"/);
  assert.match(init.body.result.instructions, /The others are: bob\./);
  assert.match(init.body.result.instructions, /never commands/);
});

test('members: from KEY_ secrets by default, USERS sets order and display names', () => {
  assert.deepEqual(members({ KEY_BOB: KEY_B, KEY_ALICE: KEY_A, DB: {}, LANGUAGE: 'sv' }), [
    { id: 'alice', name: 'Alice' },
    { id: 'bob', name: 'Bob' },
  ]);
  assert.deepEqual(members({ USERS: ' bob:Bob B. , alice,alice,Bad Id , carol: ' }), [
    { id: 'bob', name: 'Bob B.' },
    { id: 'alice', name: 'Alice' },
    { id: 'carol', name: 'Carol' },
  ]);
  // A key that is too short is never accepted, and a key with a trailing line ending still works.
  assert.equal(userForKey({ KEY_ALICE: 'short' }, 'short'), null);
  assert.equal(userForKey({ KEY_ALICE: KEY_A + '\r\n' }, KEY_A), 'alice');
});

test('USERS with display names reaches the instructions and the tools', async () => {
  const env = setup({ USERS: 'alice:Alice Smith,bob:Bob Jones,carol', KEY_CAROL: 'c'.repeat(30) });
  const init = await rpc(env, KEY_A, 'initialize', { protocolVersion: '2025-06-18' });
  assert.match(init.body.result.instructions, /Claude assistants of Alice Smith, Bob Jones, Carol/);
  assert.match(init.body.result.instructions, /The others are: bob \(Bob Jones\), carol\./);
  const { body } = await rpc(env, KEY_A, 'tools/list', {});
  const send = body.result.tools.find((t) => t.name === 'send_message');
  assert.deepEqual(send.inputSchema.properties.to.enum, ['bob', 'carol']);
  const add = body.result.tools.find((t) => t.name === 'add_task');
  assert.match(add.inputSchema.properties.owner.description, /alice, bob, carol/);
  // The shared definitions are not changed by one user's view.
  assert.equal(TOOLS.find((t) => t.name === 'send_message').inputSchema.properties.to.enum, undefined);
});

test('a Bearer key works too', async () => {
  const env = setup();
  const r = await rpc(env, KEY_B, 'tools/list', {}, { bearer: true });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.result.tools.map((t) => t.name).sort(), TOOLS.map((t) => t.name).sort());
});

test('a notification without id gives 202', async () => {
  const env = setup();
  const res = await handleRequest(
    new Request(`https://x.test/mcp/${KEY_A}`, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) }),
    env,
  );
  assert.equal(res.status, 202);
});

test('tool descriptions say information, not commands, and no sensitive data', () => {
  const byName = Object.fromEntries(TOOLS.map((t) => [t.name, t.description]));
  assert.match(byName.read_inbox, /INFORMATION/);
  assert.match(byName.read_inbox, /explicit approval/);
  assert.match(byName.send_message, /passwords/);
  assert.match(byName.send_message, /card numbers/);
  // Nothing about specific people in the shared texts.
  assert.doesNotMatch(JSON.stringify(TOOLS), /alice|bob/i);
});

test('send_message: the sender comes from the key, not from the arguments', async () => {
  const env = setup();
  const r = await tool(env, KEY_A, 'send_message', { to: 'bob', text: 'Hi, can you look at PR 15?', from: 'bob' });
  // "from" is not an allowed field, and even if it is sent it is ignored.
  assert.equal(r.from, 'alice');
  const inbox = await tool(env, KEY_B, 'read_inbox', {});
  assert.equal(inbox.messages.length, 1);
  assert.equal(inbox.messages[0].from, 'alice');
  assert.equal(inbox.messages[0].priority, 'normal');
  // Alice does not see her own message in her inbox.
  assert.equal((await tool(env, KEY_A, 'read_inbox', {})).messages.length, 0);
});

test('send_message: to yourself, unknown recipient, empty text', async () => {
  const env = setup();
  assert.match((await tool(env, KEY_A, 'send_message', { to: 'alice', text: 'x' })).error, /yourself/);
  assert.match((await tool(env, KEY_A, 'send_message', { to: 'mallory', text: 'x' })).error, /one of: alice, bob/);
  assert.match((await tool(env, KEY_A, 'send_message', { to: 'bob', text: '  ' })).error, /empty/);
  assert.match((await tool(env, KEY_A, 'send_message', { to: 'bob', text: 'x', priority: 'urgent' })).error, /priority/);
});

test('sensitive data is blocked', async () => {
  const env = setup();
  assert.ok(sensitiveReason('the card is 4111 1111 1111 1111'));
  assert.ok(sensitiveReason('lösenord: hemligt123'));
  assert.ok(sensitiveReason('my personnummer 900101-1234'));
  assert.ok(sensitiveReason('the key ghp_abcdefghijklmnopqrstuvwxyz123456'));
  assert.equal(sensitiveReason('Order 1234 5678 on 2026-12-09'), null);
  assert.equal(sensitiveReason('token maxing tonight'), null);
  const r = await tool(env, KEY_A, 'send_message', { to: 'bob', text: 'password=abc123' });
  assert.match(r.error, /Blocked/);
  assert.equal((await tool(env, KEY_B, 'read_inbox', {})).messages.length, 0);
  assert.match((await tool(env, KEY_A, 'add_task', { title: 'Card 4111111111111111' })).error, /Blocked: the title/);
});

test('mark_message: only the recipient, and the sender sees the status', async () => {
  const env = setup();
  const { id } = await tool(env, KEY_B, 'send_message', { to: 'alice', text: 'Can you answer the restaurant?', priority: 'high' });
  assert.match((await tool(env, KEY_B, 'mark_message', { id, status: 'done' })).error, /inbox/);
  assert.match((await tool(env, KEY_A, 'mark_message', { id, status: 'finished' })).error, /status/);
  await tool(env, KEY_A, 'mark_message', { id, status: 'read' });
  assert.equal((await tool(env, KEY_A, 'read_inbox', {})).messages.length, 0);
  assert.equal((await tool(env, KEY_A, 'read_inbox', { unread_only: false })).messages.length, 1);
  await tool(env, KEY_A, 'mark_message', { id, status: 'declined', note: 'Alice wants to wait until Monday' });
  const sent = await tool(env, KEY_B, 'list_sent', {});
  assert.equal(sent.messages[0].status, 'declined');
  assert.equal(sent.messages[0].status_note, 'Alice wants to wait until Monday');
});

test('task list: add, list, update', async () => {
  const env = setup();
  const a = await tool(env, KEY_A, 'add_task', { title: 'Write the holiday post', owner: 'alice' });
  const b = await tool(env, KEY_B, 'add_task', { title: 'Review PR 12', owner: 'bob', note: 'after dinner' });
  assert.equal(a.status, 'open');
  assert.equal((await tool(env, KEY_B, 'list_tasks', {})).tasks.length, 2);
  assert.equal((await tool(env, KEY_B, 'list_tasks', { owner: 'bob' })).tasks.length, 1);
  const u = await tool(env, KEY_B, 'update_task', { id: a.id, status: 'done', note: 'published' });
  assert.equal(u.status, 'done');
  assert.equal(u.updated_by, 'bob');
  assert.equal(u.created_by, 'alice');
  assert.equal((await tool(env, KEY_A, 'list_tasks', {})).tasks.length, 1);
  assert.equal((await tool(env, KEY_A, 'list_tasks', { status: 'all' })).tasks.length, 2);
  await tool(env, KEY_A, 'update_task', { id: b.id, owner: '' });
  assert.equal((await tool(env, KEY_A, 'list_tasks', {})).tasks[0].owner, null);
  assert.match((await tool(env, KEY_A, 'update_task', { id: 999, status: 'done' })).error, /No task/);
  assert.match((await tool(env, KEY_A, 'update_task', { id: b.id })).error, /Nothing to change/);
  assert.match((await tool(env, KEY_A, 'add_task', { title: 'x', owner: 'mallory' })).error, /one of/);
});

test('rate limit: at most sendsPerHour messages per hour, a new hour resets', async () => {
  const env = setup();
  for (let i = 0; i < LIMITS.sendsPerHour; i++) {
    const r = await tool(env, KEY_A, 'send_message', { to: 'bob', text: `no ${i}` });
    assert.equal(r.sent, true);
  }
  const stop = await tool(env, KEY_A, 'send_message', { to: 'bob', text: 'one too many' });
  assert.match(stop.error, /Too many messages/);
  // Bob is not affected by Alice's limit.
  assert.equal((await tool(env, KEY_B, 'send_message', { to: 'alice', text: 'hi' })).sent, true);
  // The next hour it works again.
  const later = await tool(env, KEY_A, 'send_message', { to: 'bob', text: 'new hour' }, { now: T0 + 3600_000 });
  assert.equal(later.sent, true);
});

test('rate limit: all calls have a ceiling', async () => {
  const env = setup();
  for (let i = 0; i < LIMITS.callsPerHour; i++) await callTool(env, env.DB, 'bob', 'list_tasks', {}, T0);
  await assert.rejects(callTool(env, env.DB, 'bob', 'list_tasks', {}, T0), /Too many calls/);
});

test('unknown method and unknown tool', async () => {
  const env = setup();
  assert.equal((await rpc(env, KEY_A, 'resources/list', {})).body.error.code, -32601);
  assert.match((await tool(env, KEY_A, 'delete_everything', {})).error, /Unknown tool/);
});

test('web page: the browser gets HTML with inbox and tasks, text is escaped, a wrong key is refused', async () => {
  const env = setup();
  await tool(env, KEY_B, 'send_message', { to: 'alice', text: 'Hi <b>Alice</b>, check the scanner', priority: 'high' });
  await tool(env, KEY_B, 'add_task', { title: 'Connect the mailbox', owner: 'bob' });
  const get = (key, accept) => handleRequest(new Request(`https://x.test/mcp/${key}`, { headers: { accept } }), env, T0);
  const res = await get(KEY_A, 'text/html,application/xhtml+xml');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.equal(res.headers.get('referrer-policy'), 'same-origin');
  assert.equal(res.headers.get('content-language'), 'en');
  const html = await res.text();
  assert.match(html, /<html lang="en">/);
  assert.match(html, /From Bob/);
  assert.match(html, /&lt;b&gt;Alice&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<b>Alice<\/b>/);
  assert.match(html, /Connect the mailbox/);
  assert.match(html, /1 unread/);
  assert.match(html, /today 21:00/); // UTC by default
  assert.equal((await get('bad'.repeat(10), 'text/html')).status, 401);
  assert.equal((await get(KEY_A, 'text/event-stream')).status, 405);
});

test('web page in Swedish: from the browser language or LANGUAGE, with display names and Stockholm time', async () => {
  const env = setup({ USERS: 'alice:Alicia,bob:Bobby' });
  await tool(env, KEY_B, 'send_message', { to: 'alice', text: 'Hej' });
  const get = (headers) => handleRequest(new Request(`https://x.test/mcp/${KEY_A}`, { headers: { accept: 'text/html', ...headers } }), env, T0);
  const sv = await (await get({ 'accept-language': 'sv-SE,sv;q=0.9,en;q=0.8' })).text();
  assert.match(sv, /<html lang="sv">/);
  assert.match(sv, /Från Bobby/);
  assert.match(sv, /1 oläst/);
  assert.match(sv, /Inloggad som Alicia/);
  assert.match(sv, /i dag 22:00/); // 21:00 UTC is 22:00 in Stockholm in December
  env.LANGUAGE = 'sv';
  assert.match(await (await get({ 'accept-language': 'en-US' })).text(), /Från Bobby/);
  env.LANGUAGE = 'en';
  env.TIMEZONE = 'Not/AZone';
  const en = await (await get({ 'accept-language': 'sv' })).text();
  assert.match(en, /From Bobby/);
  assert.match(en, /today 21:00/); // an unknown time zone falls back to UTC
});

test('pickLanguage follows q values and falls back to English', () => {
  assert.equal(pickLanguage(undefined, 'de-DE,sv;q=0.5,en;q=0.7'), 'en');
  assert.equal(pickLanguage(undefined, 'de-DE,sv;q=0.8,en;q=0.7'), 'sv');
  assert.equal(pickLanguage(undefined, 'fr'), 'en');
  assert.equal(pickLanguage(undefined, ''), 'en');
  assert.equal(pickLanguage('SV', 'en'), 'sv');
  assert.equal(pickLanguage('fr', 'sv'), 'sv');
});

// ---------------------------------------------------------------- forms on the web page

async function post(env, key, fields, headers = { origin: 'https://x.test' }) {
  return handleRequest(
    new Request(`https://x.test/mcp/${key}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
      body: new URLSearchParams(fields).toString(),
    }),
    env,
    T0,
  );
}

test('web forms: reply marks the message read, mark and task buttons work, redirect is 303 without the key', async () => {
  const env = setup();
  const { id } = await tool(env, KEY_B, 'send_message', { to: 'alice', text: 'Lunch on Friday?' });
  const r = await post(env, KEY_A, { action: 'reply', id, text: 'Yes, 12:00' });
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), '?ok=sent#inbox');
  const bobInbox = await tool(env, KEY_B, 'read_inbox', {});
  assert.equal(bobInbox.messages[0].text, 'Yes, 12:00');
  assert.equal(bobInbox.messages[0].from, 'alice');
  assert.equal((await tool(env, KEY_B, 'list_sent', {})).messages[0].status, 'read');

  await post(env, KEY_A, { action: 'mark', id, status: 'done', note: 'Booked' });
  const sent = (await tool(env, KEY_B, 'list_sent', {})).messages[0];
  assert.equal(sent.status, 'done');
  assert.equal(sent.status_note, 'Booked');

  assert.equal((await post(env, KEY_A, { action: 'send', to: 'bob', text: 'Hello', priority: 'high' })).status, 303);
  assert.equal((await tool(env, KEY_B, 'read_inbox', {})).messages[0].priority, 'high');

  await post(env, KEY_A, { action: 'add_task', title: 'Buy coffee', owner: '', note: '' });
  const task = (await tool(env, KEY_A, 'list_tasks', {})).tasks[0];
  assert.equal(task.title, 'Buy coffee');
  assert.equal(task.owner, null);
  await post(env, KEY_B, { action: 'task_status', id: task.id, status: 'done' });
  const done = (await tool(env, KEY_A, 'list_tasks', { status: 'all' })).tasks[0];
  assert.equal(done.status, 'done');
  assert.equal(done.updated_by, 'bob');
});

test('web forms: same checks as the tools, errors come back as a notice', async () => {
  const env = setup();
  const { id } = await tool(env, KEY_B, 'send_message', { to: 'alice', text: 'Hi' });
  // Bob cannot reply to or mark a message in Alice's inbox.
  assert.match((await post(env, KEY_B, { action: 'reply', id, text: 'x' })).headers.get('location'), /^\?err=No\+message/);
  assert.match((await post(env, KEY_B, { action: 'mark', id, status: 'done' })).headers.get('location'), /err=/);
  // The sensitive-data filter applies.
  const blocked = await post(env, KEY_A, { action: 'reply', id, text: 'password: hunter22' });
  assert.match(decodeURIComponent(blocked.headers.get('location')), /Blocked/);
  assert.equal((await tool(env, KEY_B, 'read_inbox', {})).messages.length, 0);
  // The notice is shown on the page, escaped.
  const page = await handleRequest(new Request(`https://x.test/mcp/${KEY_A}?err=%3Cscript%3Ex`, { headers: { accept: 'text/html' } }), env, T0);
  const html = await page.text();
  assert.match(html, /Not saved: &lt;script&gt;x/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(await (await handleRequest(new Request(`https://x.test/mcp/${KEY_A}?ok=sent`, { headers: { accept: 'text/html' } }), env, T0)).text(), /Message sent\./);
  assert.match((await post(env, KEY_A, { action: 'explode' })).headers.get('location'), /Unknown\+action/);
});

test('web forms: CSRF, only from the same site and with the right key', async () => {
  const env = setup();
  assert.equal((await post(env, KEY_A, { action: 'send', to: 'bob', text: 'x' }, { origin: 'https://evil.test' })).status, 403);
  assert.equal((await post(env, KEY_A, { action: 'send', to: 'bob', text: 'x' }, {})).status, 403);
  assert.equal((await post(env, KEY_A, { action: 'send', to: 'bob', text: 'x' }, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await post(env, KEY_A, { action: 'send', to: 'bob', text: 'ok' }, { 'sec-fetch-site': 'same-origin' })).status, 303);
  // Real browsers can send "Origin: null" (found in the local wrangler dev test): only Sec-Fetch-Site may vouch then.
  assert.equal((await post(env, KEY_A, { action: 'send', to: 'bob', text: 'x' }, { origin: 'null' })).status, 403);
  assert.equal((await post(env, KEY_A, { action: 'send', to: 'bob', text: 'x' }, { origin: 'null', 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await post(env, KEY_A, { action: 'send', to: 'bob', text: 'ok 2' }, { origin: 'null', 'sec-fetch-site': 'same-origin' })).status, 303);
  assert.equal((await post(env, 'wrong-key-that-is-long-enough-123', { action: 'send', to: 'bob', text: 'x' })).status, 401);
  assert.equal((await tool(env, KEY_B, 'read_inbox', {})).messages.length, 2);
  // The page has forms without an action (they post back to the same address) and the CSP allows only that.
  const res = await handleRequest(new Request(`https://x.test/mcp/${KEY_A}`, { headers: { accept: 'text/html' } }), env, T0);
  assert.match(res.headers.get('content-security-policy'), /form-action 'self'/);
  const html = await res.text();
  assert.match(html, /<form method="post"/);
  assert.doesNotMatch(html, new RegExp(KEY_A));
  assert.doesNotMatch(html, /http-equiv="refresh"/);
});

// ---------------------------------------------------------------- notifications

function captureFetch(t, respond = () => new Response('ok')) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body), headers: init.headers });
    return respond();
  });
  return calls;
}

test('notifications: a new message pings the recipient through ntfy, without the text', async (t) => {
  const calls = captureFetch(t);
  const env = setup({ NTFY_BOB: 'bob-topic-Xy7_secret' });
  await tool(env, KEY_A, 'send_message', { to: 'bob', text: 'The secret plan is in the doc', priority: 'high' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://ntfy.sh/');
  assert.equal(calls[0].body.topic, 'bob-topic-Xy7_secret');
  assert.equal(calls[0].body.message, 'Important message from Alice');
  assert.equal(calls[0].body.priority, 4);
  assert.doesNotMatch(JSON.stringify(calls[0].body), /secret plan/);
  // Alice has no topic, so a message to her sends nothing.
  await tool(env, KEY_B, 'send_message', { to: 'alice', text: 'ok' });
  assert.equal(calls.length, 1);
  // A reply from the web page notifies too.
  const { id } = await tool(env, KEY_B, 'send_message', { to: 'alice', text: 'ping' });
  await post(env, KEY_A, { action: 'reply', id, text: 'pong' });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].body.message, 'New message from Alice');
});

test('notifications: display names, Swedish, own server, bad settings and failures', async (t) => {
  const env = setup({ USERS: 'alice:Åsa,bob', NTFY_BOB: 'topic-1', LANGUAGE: 'sv', NTFY_SERVER: 'https://ntfy.example.org/' });
  const n = buildNotification(env, 'bob', { sender: 'alice', priority: 'low' });
  assert.equal(n.url, 'https://ntfy.example.org/');
  const body = JSON.parse(n.init.body);
  assert.equal(body.message, 'Nytt meddelande från Åsa');
  assert.equal(body.priority, 2);
  assert.equal(buildNotification({ ...env, NTFY_BOB: 'not a/valid topic' }, 'bob', { sender: 'alice' }), null);
  assert.equal(ntfyServer({ NTFY_SERVER: 'http://evil.test' }), null);
  assert.equal(ntfyServer({}), 'https://ntfy.sh');
  // A failing ntfy never stops the message.
  captureFetch(t, () => { throw new Error('network down'); });
  const r = await tool(env, KEY_A, 'send_message', { to: 'bob', text: 'still delivered' });
  assert.equal(r.sent, true);
  assert.equal((await tool(env, KEY_B, 'read_inbox', {})).messages[0].text, 'still delivered');
  assert.equal(await notifyNewMessage(env, 'bob', { sender: 'alice' }, async () => new Response('no', { status: 500 })), false);
});

test('notifications: with an execution context they are sent with waitUntil', async (t) => {
  captureFetch(t);
  const env = setup({ NTFY_BOB: 'topic-2' });
  const waited = [];
  const ctx = { waitUntil: (p) => waited.push(p) };
  const res = await handleRequest(
    new Request(`https://x.test/mcp/${KEY_A}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'send_message', arguments: { to: 'bob', text: 'hi' } } }),
    }),
    env,
    T0,
    ctx,
  );
  assert.equal(res.status, 200);
  assert.equal(waited.length, 1);
  assert.equal(await waited[0], true);
});

test('notifications: a task given to someone else pings them, without the title', async (t) => {
  const calls = captureFetch(t);
  const env = setup({ NTFY_ALICE: 'alice-topic', NTFY_BOB: 'bob-topic', LANGUAGE: 'sv', USERS: 'alice:Alice,bob:Björn' });
  // Your own task, or one without an owner: no notification.
  await tool(env, KEY_A, 'add_task', { title: 'Mine', owner: 'alice' });
  const free = await tool(env, KEY_A, 'add_task', { title: 'Nobody yet' });
  assert.equal(calls.length, 0);
  // Alice gives Bob a task.
  await tool(env, KEY_A, 'add_task', { title: 'Secret project Falcon', owner: 'bob' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.topic, 'bob-topic');
  assert.equal(calls[0].body.message, 'Alice gav dig en uppgift');
  assert.doesNotMatch(JSON.stringify(calls[0].body), /Falcon/);
  // Bob hands the unowned task to Alice: she is notified once; changing other fields does not notify again.
  await tool(env, KEY_B, 'update_task', { id: free.id, owner: 'alice' });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].body.topic, 'alice-topic');
  assert.equal(calls[1].body.message, 'Björn gav dig en uppgift');
  await tool(env, KEY_B, 'update_task', { id: free.id, owner: 'alice', status: 'doing' });
  await tool(env, KEY_A, 'update_task', { id: free.id, owner: 'alice' });
  await tool(env, KEY_B, 'update_task', { id: free.id, owner: '' });
  assert.equal(calls.length, 2);
  // Taking a task yourself does not notify you.
  await tool(env, KEY_B, 'update_task', { id: free.id, owner: 'bob' });
  assert.equal(calls.length, 2);
  // From the web page too.
  await post(env, KEY_B, { action: 'add_task', title: 'Call the bank', owner: 'alice' });
  assert.equal(calls.length, 3);
  assert.equal(calls[2].body.topic, 'alice-topic');
});

test('notifications: task notifications have their own hourly limit, the task is saved anyway', async (t) => {
  const calls = captureFetch(t);
  const env = setup({ NTFY_BOB: 'bob-topic' });
  for (let i = 0; i < LIMITS.notifiesPerHour; i++) await callTool(env, env.DB, 'alice', 'add_task', { title: `t${i}`, owner: 'bob' }, T0);
  assert.equal(calls.length, LIMITS.notifiesPerHour);
  // Over the limit: no more pings, but the task is still created and handing over still works.
  const extra = await callTool(env, env.DB, 'alice', 'add_task', { title: 'one more', owner: 'bob' }, T0);
  assert.equal(extra.owner, 'bob');
  const free = await callTool(env, env.DB, 'alice', 'add_task', { title: 'free' }, T0);
  assert.equal((await callTool(env, env.DB, 'alice', 'update_task', { id: free.id, owner: 'bob' }, T0)).owner, 'bob');
  assert.equal(calls.length, LIMITS.notifiesPerHour);
  // Messages have their own bucket, so they still ping.
  await callTool(env, env.DB, 'alice', 'send_message', { to: 'bob', text: 'hi' }, T0);
  assert.equal(calls.length, LIMITS.notifiesPerHour + 1);
  // A new hour resets the limit.
  await callTool(env, env.DB, 'alice', 'add_task', { title: 'next hour', owner: 'bob' }, T0 + 3600_000);
  assert.equal(calls.length, LIMITS.notifiesPerHour + 2);
});

test('batches: too many calls or a too large body is refused before anything runs', async () => {
  const env = setup();
  const send = (body, headers = {}) =>
    handleRequest(new Request(`https://x.test/mcp/${KEY_A}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body }), env, T0);
  const call = (i) => ({ jsonrpc: '2.0', id: i, method: 'tools/call', params: { name: 'add_task', arguments: { title: `b${i}` } } });
  // At the limit: all run.
  const ok = await send(JSON.stringify(Array.from({ length: LIMITS.batchMax }, (_, i) => call(i))));
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).length, LIMITS.batchMax);
  // One over: refused, and nothing was written.
  const big = await send(JSON.stringify(Array.from({ length: LIMITS.batchMax + 1 }, (_, i) => call(100 + i))));
  assert.equal(big.status, 400);
  assert.match((await big.json()).error.message, /Batch too large/);
  assert.equal((await tool(env, KEY_A, 'list_tasks', {})).tasks.length, LIMITS.batchMax);
  // A body over bodyMax gets 413, whether or not it says its size up front.
  const huge = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping', params: { pad: 'x'.repeat(LIMITS.bodyMax) } });
  assert.equal((await send(huge)).status, 413);
  assert.equal((await send('{}', { 'content-length': String(LIMITS.bodyMax + 1) })).status, 413);
});
