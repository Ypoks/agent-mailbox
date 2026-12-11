// The web page: the same secret address the assistant uses (/mcp/<key>) shows a page when it is opened in a browser
// (GET with Accept: text/html): the inbox, the shared task list and what you have sent. The forms on it post back to
// the same address and are handled in web.js.

import { displayName, members } from './members.js';
import { LIMITS } from './index.js';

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
    prioChoice: { low: 'Low priority', normal: 'Normal priority', high: 'Important' },
    owner: (n) => `Owner: ${n}`,
    noOwner: 'No owner',
    changed: (when, who) => `changed ${when} by ${who}`,
    emptyInbox: 'No messages for you yet.',
    emptyTasks: 'No open tasks.',
    emptySent: 'You have not sent anything yet.',
    closed: (n) => `Done and declined (${n})`,
    today: (t) => `today ${t}`,
    yesterday: (t) => `yesterday ${t}`,
    markRead: 'Mark read',
    markDone: 'Done',
    markDeclined: 'Decline',
    notePh: 'Note to the sender (optional)',
    reply: 'Reply',
    replyPh: 'Your reply',
    send: 'Send',
    newMessage: 'New message',
    messagePh: 'Your message',
    toLabel: 'To',
    addTask: 'Add a task',
    titlePh: 'Title',
    taskNotePh: 'Note (optional)',
    add: 'Add',
    start: 'Start',
    reopen: 'Reopen',
    ok: { sent: 'Message sent.', saved: 'Saved.', added: 'Task added.' },
    errPrefix: 'Not saved:',
    noSecrets: 'Never write passwords, codes or card numbers here.',
    refresh: 'Refresh',
    footer: 'The page does not refresh by itself. The address is your key: do not share it.',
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
    prioChoice: { low: 'Låg prioritet', normal: 'Normal prioritet', high: 'Viktigt' },
    owner: (n) => `Ansvarig: ${n}`,
    noOwner: 'Ingen ansvarig',
    changed: (when, who) => `ändrad ${when} av ${who}`,
    emptyInbox: 'Inga meddelanden till dig än.',
    emptyTasks: 'Inga öppna uppgifter.',
    emptySent: 'Du har inte skickat något än.',
    closed: (n) => `Klara och avböjda (${n})`,
    today: (t) => `i dag ${t}`,
    yesterday: (t) => `i går ${t}`,
    markRead: 'Markera läst',
    markDone: 'Klart',
    markDeclined: 'Avböj',
    notePh: 'Anteckning till avsändaren (valfritt)',
    reply: 'Svara',
    replyPh: 'Ditt svar',
    send: 'Skicka',
    newMessage: 'Nytt meddelande',
    messagePh: 'Ditt meddelande',
    toLabel: 'Till',
    addTask: 'Lägg till en uppgift',
    titlePh: 'Titel',
    taskNotePh: 'Anteckning (valfritt)',
    add: 'Lägg till',
    start: 'Påbörja',
    reopen: 'Öppna igen',
    ok: { sent: 'Meddelandet är skickat.', saved: 'Sparat.', added: 'Uppgiften är tillagd.' },
    errPrefix: 'Inte sparat:',
    noSecrets: 'Skriv aldrig lösenord, koder eller kortnummer här.',
    refresh: 'Uppdatera',
    footer: 'Sidan uppdateras inte av sig själv. Adressen är din nyckel: dela den inte.',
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

// A form that posts back to this same address (no action attribute, so the key never has to be written into the page).
const form = (action, inner, cls = 'form') => `<form method="post" class="${cls}"><input type="hidden" name="action" value="${action}">${inner}</form>`;
const hidden = (name, value) => `<input type="hidden" name="${name}" value="${esc(value)}">`;
const button = (name, value, label, cls = '') => `<button name="${name}" value="${esc(value)}"${cls ? ` class="${cls}"` : ''}>${label}</button>`;

export async function renderPage(env, user, { now = Date.now(), lang = 'en', notice = {} } = {}) {
  const db = env.DB;
  const t = STRINGS[lang] || STRINGS.en;
  const when = makeWhen(t, timeZone(env, lang), now);
  const name = (id) => esc(displayName(env, id));
  const all = members(env);
  const others = all.filter((m) => m.id !== user);

  const inbox = (await db.prepare('SELECT * FROM messages WHERE recipient = ? ORDER BY id DESC LIMIT 50').bind(user).all()).results || [];
  const sent = (await db.prepare('SELECT * FROM messages WHERE sender = ? ORDER BY id DESC LIMIT 30').bind(user).all()).results || [];
  const tasks = (await db.prepare('SELECT * FROM tasks ORDER BY id DESC LIMIT 100').bind().all()).results || [];
  const active = tasks.filter((x) => x.status === 'open' || x.status === 'doing');
  const closed = tasks.filter((x) => !(x.status === 'open' || x.status === 'doing'));
  const unread = inbox.filter((m) => m.status === 'unread').length;

  const textarea = (nm, ph, max) => `<textarea name="${nm}" required maxlength="${max}" rows="3" placeholder="${ph}"></textarea>`;

  const message = (m, dir) => {
    const who = dir === 'in' ? t.from(name(m.sender)) : t.to(name(m.recipient));
    const prio = t.prio[m.priority] ? `<span class="tag prio-${esc(m.priority)}">${t.prio[m.priority]}</span>` : '';
    const note = m.status_note ? `<p class="note">${esc(m.status_note)}</p>` : '';
    const st = dir === 'out' && m.status === 'unread' ? t.notReadYet : t.msgStatus[m.status] || esc(m.status);
    let actions = '';
    if (dir === 'in') {
      const open = m.status === 'unread' || m.status === 'read';
      const mark = open
        ? form('mark', `${hidden('id', m.id)}<input name="note" maxlength="${LIMITS.noteMax}" placeholder="${t.notePh}">
    <div class="buttons">${m.status === 'unread' ? button('status', 'read', t.markRead) : ''}${button('status', 'done', t.markDone)}${button('status', 'declined', t.markDeclined, 'quiet')}</div>`)
        : '';
      const reply = `<details class="reply"><summary>${t.reply}</summary>${form('reply', `${hidden('id', m.id)}${textarea('text', t.replyPh, LIMITS.textMax)}
    <div class="buttons"><button>${t.send}</button></div>`)}</details>`;
      actions = mark + reply;
    }
    return `<li class="card ${dir === 'in' ? 'status-' + esc(m.status) : ''}">
  <div class="row"><span class="who">${who}</span>${prio}<span class="tag st-${esc(m.status)}">${st}</span><time>${when(m.created_at)}</time></div>
  <p class="text">${esc(m.text)}</p>${note}${actions}
</li>`;
  };

  const task = (x) => {
    const note = x.note ? `<p class="note">${esc(x.note)}</p>` : '';
    const buttons =
      x.status === 'open' || x.status === 'doing'
        ? `${x.status === 'open' ? button('status', 'doing', t.start) : ''}${button('status', 'done', t.markDone)}${button('status', 'declined', t.markDeclined, 'quiet')}`
        : button('status', 'open', t.reopen, 'quiet');
    return `<li class="card task status-${esc(x.status)}">
  <div class="row"><span class="who">${esc(x.title)}</span><span class="tag st-${esc(x.status)}">${t.taskStatus[x.status] || esc(x.status)}</span></div>
  <div class="meta">${x.owner ? t.owner(name(x.owner)) : t.noOwner} · ${t.changed(when(x.updated_at), name(x.updated_by))}</div>${note}
  ${form('task_status', `${hidden('id', x.id)}<div class="buttons">${buttons}</div>`, 'form inline')}
</li>`;
  };

  const options = (list, selected) => list.map((m) => `<option value="${esc(m.id)}"${m.id === selected ? ' selected' : ''}>${esc(m.name)}</option>`).join('');

  const newTask = `<details class="new"><summary>${t.addTask}</summary>${form('add_task', `<input name="title" required maxlength="${LIMITS.titleMax}" placeholder="${t.titlePh}">
    <select name="owner"><option value="">${t.noOwner}</option>${options(all, user)}</select>
    <input name="note" maxlength="${LIMITS.noteMax}" placeholder="${t.taskNotePh}">
    <div class="buttons"><button>${t.add}</button></div>`)}</details>`;

  const newMessage = others.length
    ? `<details class="new"><summary>${t.newMessage}</summary>${form('send', `<label>${t.toLabel} <select name="to">${options(others)}</select></label>
    ${textarea('text', t.messagePh, LIMITS.textMax)}
    <select name="priority">${['normal', 'high', 'low'].map((p) => `<option value="${p}">${t.prioChoice[p]}</option>`).join('')}</select>
    <div class="buttons"><button>${t.send}</button></div>`)}</details>`
    : '';

  const banner = notice.err
    ? `<p class="notice err" role="alert">${t.errPrefix} ${esc(notice.err)}</p>`
    : t.ok[notice.ok]
      ? `<p class="notice ok" role="status">${t.ok[notice.ok]}</p>`
      : '';

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<title>${unread ? `(${unread}) ` : ''}Agent Mailbox · ${name(user)}</title>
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
  details summary { cursor:pointer; color:var(--muted); margin: 10px 0 0; font-size:14px; }
  details.new { background:var(--card); border:1px solid var(--line); border-radius:14px; padding:4px 16px 12px; margin-bottom:10px; }
  .form { display:grid; gap:8px; margin-top:10px; }
  .form.inline { margin-top:8px; }
  input, textarea, select { font:inherit; font-size:15px; padding:8px 10px; border:1px solid var(--line); border-radius:8px; background:#fff; color:var(--text); width:100%; }
  textarea { resize:vertical; }
  label { display:grid; gap:4px; font-size:14px; color:var(--muted); }
  .buttons { display:flex; gap:8px; flex-wrap:wrap; }
  button { font:inherit; font-size:14px; padding:6px 14px; border-radius:999px; border:1px solid var(--text); background:var(--text); color:#fff; cursor:pointer; }
  button.quiet { background:transparent; color:var(--text); border-color:var(--line); }
  button:focus-visible, input:focus-visible, textarea:focus-visible, select:focus-visible, summary:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
  .notice { border-radius:10px; padding:10px 14px; margin:0 0 16px; }
  .notice.ok { background:#e5f0e7; color:var(--green); }
  .notice.err { background:#f6e6e8; color:var(--accent); }
  .hint { color:var(--muted); font-size:13px; margin:0 0 8px; }
  footer { margin-top:40px; color:var(--muted); font-size:13px; }
  footer a { color:inherit; }
</style>
</head>
<body>
<main>
<header>
  <h1>Agent Mailbox</h1>
  <p class="sub">${t.signedIn(name(user))}</p>
  <nav>
    <a href="#inbox">${t.inbox}${unread ? ` <b>${t.unread(unread)}</b>` : ''}</a>
    <a href="#tasks">${t.tasks} (${active.length})</a>
    <a href="#sent">${t.sent}</a>
    <a href="?">${t.refresh}</a>
  </nav>
</header>
${banner}
<p class="hint">${t.noSecrets}</p>

<h2 id="inbox">${t.inbox}</h2>
${list(inbox.map((m) => message(m, 'in')), t.emptyInbox)}

<h2 id="tasks">${t.tasks}</h2>
${newTask}
${list(active.map(task), t.emptyTasks)}
${closed.length ? `<details><summary>${t.closed(closed.length)}</summary>${list(closed.map(task), '')}</details>` : ''}

<h2 id="sent">${t.sent}</h2>
${newMessage}
${list(sent.map((m) => message(m, 'out')), t.emptySent)}

<footer>${t.footer}</footer>
</main>
</body>
</html>`;
}
