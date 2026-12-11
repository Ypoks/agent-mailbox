// The web page: the same secret address the assistant uses (/mcp/<key>) shows a readable page when it is opened
// in a browser (GET with Accept: text/html). Read-only: the inbox, what you have sent and the shared task list.
// Nothing can be changed from here; the assistants do that with the tools.

import { displayName } from './members.js';

export const LANGUAGES = ['en', 'sv'];

const STRINGS = {
  en: {
    locale: 'en-GB',
    signedIn: (n) => `Signed in as ${n}`,
    inbox: 'Inbox',
    tasks: 'Tasks',
    sent: 'Sent',
    unread: (n) => `${n} unread`,
    from: (n) => `From ${n}`,
    to: (n) => `To ${n}`,
    msgStatus: { unread: 'Unread', read: 'Read', done: 'Done', declined: 'Declined' },
    notReadYet: 'Not read yet',
    taskStatus: { open: 'To do', doing: 'In progress', done: 'Done', declined: 'Declined' },
    prio: { high: 'Important', low: 'Low' },
    owner: (n) => `Owner: ${n}`,
    noOwner: 'No owner',
    changed: (when, who) => `changed ${when} by ${who}`,
    emptyInbox: 'No messages for you yet.',
    emptyTasks: 'No open tasks.',
    emptySent: 'You have not sent anything yet.',
    closed: (n) => `Done and declined (${n})`,
    today: (t) => `today ${t}`,
    yesterday: (t) => `yesterday ${t}`,
    footer: 'Refreshes every minute. This page is read-only; your Claude replies and checks things off. The address is your key: do not share it.',
  },
  sv: {
    locale: 'sv-SE',
    signedIn: (n) => `Inloggad som ${n}`,
    inbox: 'Inkorg',
    tasks: 'Uppgifter',
    sent: 'Skickat',
    unread: (n) => `${n} oläst${n === 1 ? '' : 'a'}`,
    from: (n) => `Från ${n}`,
    to: (n) => `Till ${n}`,
    msgStatus: { unread: 'Oläst', read: 'Läst', done: 'Klart', declined: 'Avböjt' },
    notReadYet: 'Inte läst än',
    taskStatus: { open: 'Att göra', doing: 'Pågår', done: 'Klart', declined: 'Avböjt' },
    prio: { high: 'Viktigt', low: 'Låg' },
    owner: (n) => `Ansvarig: ${n}`,
    noOwner: 'Ingen ansvarig',
    changed: (when, who) => `ändrad ${when} av ${who}`,
    emptyInbox: 'Inga meddelanden till dig än.',
    emptyTasks: 'Inga öppna uppgifter.',
    emptySent: 'Du har inte skickat något än.',
    closed: (n) => `Klara och avböjda (${n})`,
    today: (t) => `i dag ${t}`,
    yesterday: (t) => `i går ${t}`,
    footer: 'Uppdateras varje minut. Sidan visar bara; din Claude svarar och bockar av. Adressen är din nyckel: dela den inte.',
  },
};

// LANGUAGE (if set to a supported language) wins; otherwise the browser's Accept-Language; otherwise English.
export function pickLanguage(forced, acceptLanguage) {
  const f = String(forced || '').trim().toLowerCase();
  if (LANGUAGES.includes(f)) return f;
  const wanted = String(acceptLanguage || '')
    .split(',')
    .map((part, i) => {
      const [tag, ...params] = part.trim().split(';');
      const q = params.map((p) => p.trim().match(/^q=([\d.]+)$/)).find(Boolean);
      return { lang: tag.trim().toLowerCase().split('-')[0], q: q ? Number(q[1]) : 1, i };
    })
    .filter((x) => x.lang && x.q > 0)
    .sort((a, b) => b.q - a.q || a.i - b.i);
  return wanted.find((x) => LANGUAGES.includes(x.lang))?.lang || 'en';
}

function timeZone(env, lang) {
  const tz = String(env.TIMEZONE || '').trim() || (lang === 'sv' ? 'Europe/Stockholm' : 'UTC');
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function makeWhen(t, tz, now) {
  const dayKey = (d) => d.toLocaleDateString('sv-SE', { timeZone: tz }); // YYYY-MM-DD, for comparing days
  const today = dayKey(new Date(now));
  const yesterday = dayKey(new Date(now - 864e5));
  return (iso) => {
    const d = new Date(iso);
    if (isNaN(d)) return '';
    const clock = d.toLocaleTimeString(t.locale, { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false });
    const day = dayKey(d);
    if (day === today) return t.today(clock);
    if (day === yesterday) return t.yesterday(clock);
    return `${d.toLocaleDateString(t.locale, { timeZone: tz, day: 'numeric', month: 'short' })} ${clock}`;
  };
}

function list(rows, empty) {
  return rows.length ? `<ul>${rows.join('')}</ul>` : `<p class="empty">${empty}</p>`;
}

export async function renderPage(env, user, { now = Date.now(), lang = 'en' } = {}) {
  const db = env.DB;
  const t = STRINGS[lang] || STRINGS.en;
  const when = makeWhen(t, timeZone(env, lang), now);
  const name = (id) => esc(displayName(env, id));

  const inbox = (await db.prepare('SELECT * FROM messages WHERE recipient = ? ORDER BY id DESC LIMIT 50').bind(user).all()).results || [];
  const sent = (await db.prepare('SELECT * FROM messages WHERE sender = ? ORDER BY id DESC LIMIT 30').bind(user).all()).results || [];
  const tasks = (await db.prepare('SELECT * FROM tasks ORDER BY id DESC LIMIT 100').bind().all()).results || [];
  const active = tasks.filter((x) => x.status === 'open' || x.status === 'doing');
  const closed = tasks.filter((x) => !(x.status === 'open' || x.status === 'doing'));
  const unread = inbox.filter((m) => m.status === 'unread').length;

  const message = (m, dir) => {
    const who = dir === 'in' ? t.from(name(m.sender)) : t.to(name(m.recipient));
    const prio = t.prio[m.priority] ? `<span class="tag prio-${esc(m.priority)}">${t.prio[m.priority]}</span>` : '';
    const note = m.status_note ? `<p class="note">${esc(m.status_note)}</p>` : '';
    const st = dir === 'out' && m.status === 'unread' ? t.notReadYet : t.msgStatus[m.status] || esc(m.status);
    return `<li class="card ${dir === 'in' ? 'status-' + esc(m.status) : ''}">
  <div class="row"><span class="who">${who}</span>${prio}<span class="tag st-${esc(m.status)}">${st}</span><time>${when(m.created_at)}</time></div>
  <p class="text">${esc(m.text)}</p>${note}
</li>`;
  };

  const task = (x) => {
    const note = x.note ? `<p class="note">${esc(x.note)}</p>` : '';
    return `<li class="card task status-${esc(x.status)}">
  <div class="row"><span class="who">${esc(x.title)}</span><span class="tag st-${esc(x.status)}">${t.taskStatus[x.status] || esc(x.status)}</span></div>
  <div class="meta">${x.owner ? t.owner(name(x.owner)) : t.noOwner} · ${t.changed(when(x.updated_at), name(x.updated_by))}</div>${note}
</li>`;
  };

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<meta http-equiv="refresh" content="60">
<title>${unread ? `(${unread}) ` : ''}Brevlåda · ${name(user)}</title>
<style>
  :root { --bg:#f7f5f2; --card:#fff; --text:#1f1e1d; --muted:#6b6762; --line:#e7e3dd; --accent:#7a1f2b; --green:#2f6b3a; --amber:#8a6100; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--text); font:16px/1.5 -apple-system, "Segoe UI", Inter, system-ui, sans-serif; }
  main { max-width: 720px; margin: 0 auto; padding: 24px 16px 64px; }
  header { margin-bottom: 24px; }
  h1 { font-size: 28px; margin: 0 0 4px; letter-spacing: -0.01em; }
  .sub { color: var(--muted); margin: 0; }
  nav { display:flex; gap:8px; flex-wrap:wrap; margin-top:16px; }
  nav a { text-decoration:none; color:var(--text); background:var(--card); border:1px solid var(--line); border-radius:999px; padding:6px 14px; font-size:14px; }
  nav a b { color: var(--accent); }
  h2 { font-size: 18px; margin: 32px 0 12px; }
  ul { list-style:none; margin:0; padding:0; display:grid; gap:10px; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:14px; padding:14px 16px; }
  .status-unread { border-left: 4px solid var(--accent); }
  .status-done, .status-declined { opacity: .7; }
  .row { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
  .who { font-weight:600; margin-right:auto; }
  time, .meta { color:var(--muted); font-size:13px; }
  .text { margin:8px 0 0; white-space:pre-wrap; overflow-wrap:anywhere; }
  .note { margin:8px 0 0; padding:8px 10px; background:var(--bg); border-radius:8px; font-size:14px; color:var(--muted); white-space:pre-wrap; }
  .tag { font-size:12px; border-radius:999px; padding:2px 8px; background:var(--bg); color:var(--muted); }
  .st-unread { background:#f6e6e8; color:var(--accent); }
  .st-done { background:#e5f0e7; color:var(--green); }
  .st-doing { background:#f7eed9; color:var(--amber); }
  .prio-high { background:var(--accent); color:#fff; }
  .empty { color:var(--muted); background:var(--card); border:1px dashed var(--line); border-radius:14px; padding:14px 16px; margin:0; }
  details summary { cursor:pointer; color:var(--muted); margin: 12px 0; }
  footer { margin-top:40px; color:var(--muted); font-size:13px; }
</style>
</head>
<body>
<main>
<header>
  <h1>Brevlåda</h1>
  <p class="sub">${t.signedIn(name(user))}</p>
  <nav>
    <a href="#inbox">${t.inbox}${unread ? ` <b>${t.unread(unread)}</b>` : ''}</a>
    <a href="#tasks">${t.tasks} (${active.length})</a>
    <a href="#sent">${t.sent}</a>
  </nav>
</header>

<h2 id="inbox">${t.inbox}</h2>
${list(inbox.map((m) => message(m, 'in')), t.emptyInbox)}

<h2 id="tasks">${t.tasks}</h2>
${list(active.map(task), t.emptyTasks)}
${closed.length ? `<details><summary>${t.closed(closed.length)}</summary>${list(closed.map(task), '')}</details>` : ''}

<h2 id="sent">${t.sent}</h2>
${list(sent.map((m) => message(m, 'out')), t.emptySent)}

<footer>${t.footer}</footer>
</main>
</body>
</html>`;
}
