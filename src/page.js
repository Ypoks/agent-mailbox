// The web page: the same secret address the assistant uses (/mcp/<key>) shows a page when it is opened in a browser
// (GET with Accept: text/html): the inbox, the shared task list and what you have sent. The forms on it post back to
// the same address and are handled in web.js.

import { displayName, members } from './members.js';
import { LIMITS } from './mailbox.js';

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

function list(rows, empty, cls = 'msgs') {
  return rows.length ? `<ul class="${cls}">${rows.join('')}</ul>` : `<p class="empty">${empty}</p>`;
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

  // A round badge with the member's initial and a colour that stays the same for the same id.
  const avatar = (id) => {
    let h = 0;
    for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const initial = esc((displayName(env, id) || '?').trim().charAt(0).toUpperCase());
    return `<span class="avatar a${h % 6}" aria-hidden="true">${initial}</span>`;
  };
  const chip = (cls, text) => `<span class="chip ${cls}">${text}</span>`;

  const message = (m, dir) => {
    const other = dir === 'in' ? m.sender : m.recipient;
    const who = dir === 'in' ? t.from(name(m.sender)) : t.to(name(m.recipient));
    const prio = t.prio[m.priority] ? chip(`prio-${esc(m.priority)}`, t.prio[m.priority]) : '';
    const note = m.status_note ? `<p class="note">${esc(m.status_note)}</p>` : '';
    const st = dir === 'out' && m.status === 'unread' ? t.notReadYet : t.msgStatus[m.status] || esc(m.status);
    let actions = '';
    if (dir === 'in') {
      const open = m.status === 'unread' || m.status === 'read';
      const mark = open
        ? form('mark', `${hidden('id', m.id)}<input name="note" maxlength="${LIMITS.noteMax}" placeholder="${t.notePh}" aria-label="${t.notePh}">
    <div class="buttons">${m.status === 'unread' ? button('status', 'read', t.markRead, 'ghost') : ''}${button('status', 'done', t.markDone)}${button('status', 'declined', t.markDeclined, 'ghost')}</div>`, 'form mark')
        : '';
      const reply = `<details class="reply"><summary>${t.reply}</summary>${form('reply', `${hidden('id', m.id)}${textarea('text', t.replyPh, LIMITS.textMax)}
    <div class="buttons"><button>${t.send}</button></div>`)}</details>`;
      actions = `<div class="actions">${mark}${reply}</div>`;
    }
    return `<li class="card msg ${dir === 'in' ? 'status-' + esc(m.status) : 'out'}">
  <div class="head">${avatar(other)}<div class="who"><strong>${who}</strong><time>${when(m.created_at)}</time></div><div class="chips">${prio}${chip(`st-${esc(m.status)}`, st)}</div></div>
  <p class="text">${esc(m.text)}</p>${note}${actions}
</li>`;
  };

  const task = (x) => {
    const note = x.note ? `<p class="note">${esc(x.note)}</p>` : '';
    const buttons =
      x.status === 'open' || x.status === 'doing'
        ? `${x.status === 'open' ? button('status', 'doing', t.start, 'ghost') : ''}${button('status', 'done', t.markDone)}${button('status', 'declined', t.markDeclined, 'ghost')}`
        : button('status', 'open', t.reopen, 'ghost');
    return `<li class="task status-${esc(x.status)}">
  <div class="head">${x.owner ? avatar(x.owner) : '<span class="avatar none" aria-hidden="true">–</span>'}<div class="who"><strong>${esc(x.title)}</strong><span class="meta">${x.owner ? t.owner(name(x.owner)) : t.noOwner} · ${t.changed(when(x.updated_at), name(x.updated_by))}</span></div><div class="chips">${chip(`st-${esc(x.status)}`, t.taskStatus[x.status] || esc(x.status))}</div></div>
  ${note}${form('task_status', `${hidden('id', x.id)}<div class="buttons">${buttons}</div>`, 'form inline')}
</li>`;
  };

  const options = (list, selected) => list.map((m) => `<option value="${esc(m.id)}"${m.id === selected ? ' selected' : ''}>${esc(m.name)}</option>`).join('');

  const newTask = `<details class="compose"><summary>${t.addTask}</summary>${form('add_task', `<input name="title" required maxlength="${LIMITS.titleMax}" placeholder="${t.titlePh}" aria-label="${t.titlePh}">
    <div class="pair"><select name="owner" aria-label="${t.noOwner}"><option value="">${t.noOwner}</option>${options(all, user)}</select>
    <input name="note" maxlength="${LIMITS.noteMax}" placeholder="${t.taskNotePh}" aria-label="${t.taskNotePh}"></div>
    <div class="buttons"><button>${t.add}</button></div>`)}</details>`;

  const newMessage = others.length
    ? `<details class="compose"><summary>${t.newMessage}</summary>${form('send', `<div class="pair"><label>${t.toLabel} <select name="to">${options(others)}</select></label>
    <label>&nbsp;<select name="priority" aria-label="${t.prioChoice.normal}">${['normal', 'high', 'low'].map((p) => `<option value="${p}">${t.prioChoice[p]}</option>`).join('')}</select></label></div>
    ${textarea('text', t.messagePh, LIMITS.textMax)}
    <div class="buttons"><button>${t.send}</button></div>`)}</details>`
    : '';

  const banner = notice.err
    ? `<p class="notice err" role="alert">${t.errPrefix} ${esc(notice.err)}</p>`
    : t.ok[notice.ok]
      ? `<p class="notice ok" role="status">${t.ok[notice.ok]}</p>`
      : '';

  const section = (id, title, count, body) =>
    `<section id="${id}"><h2>${title}${count ? ` <span class="count">${count}</span>` : ''}</h2>${body}</section>`;

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="same-origin">
<meta name="color-scheme" content="light dark">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 24 24%22%3E%3Crect x=%222%22 y=%224%22 width=%2220%22 height=%2216%22 rx=%223%22 fill=%22%23a8461f%22/%3E%3Cpath d=%22m3 7 9 6 9-6%22 fill=%22none%22 stroke=%22%23fffdf9%22 stroke-width=%222%22/%3E%3C/svg%3E">
<title>${unread ? `(${unread}) ` : ''}Agent Mailbox · ${name(user)}</title>
<style>
  /* Warm paper neutrals, ink for actions, one clay accent for what needs attention. */
  :root {
    --bg:#f4f2ee; --card:#fffdf9; --text:#1c1a17; --muted:#6f6a62; --line:#e3ded5; --soft:#ece8e1;
    --ink:#1c1a17; --on-ink:#fffdf9; --accent:#a8461f; --accent-soft:#f6e7df;
    --ok:#2e6b43; --ok-soft:#e3efe6; --warn:#8a5a00; --warn-soft:#f5ecd6; --bad:#a32a2a; --bad-soft:#f7e2e0;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg:#191816; --card:#211f1c; --text:#ece8e1; --muted:#a39d93; --line:#37332e; --soft:#2a2724;
      --ink:#ece8e1; --on-ink:#191816; --accent:#e0855c; --accent-soft:#3a271d;
      --ok:#7fbf92; --ok-soft:#1f2e23; --warn:#d9a94a; --warn-soft:#332a17; --bad:#e8857d; --bad-soft:#3a201e;
    }
  }
  * { box-sizing:border-box; }
  html { scroll-padding-top:112px; }
  body { margin:0; background:var(--bg); color:var(--text); font:15px/1.55 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  .top { position:sticky; top:0; z-index:1; background:var(--bg); border-bottom:1px solid var(--line); }
  .bar, main { max-width:740px; margin:0 auto; padding:0 16px; }
  .bar { display:flex; align-items:center; gap:12px; min-height:56px; }
  h1 { display:flex; align-items:center; gap:8px; margin:0 auto 0 0; white-space:nowrap; font:600 19px/1.2 ui-serif, Georgia, "Times New Roman", serif; letter-spacing:-.005em; }
  h1 svg { color:var(--accent); }
  .me { display:flex; align-items:center; gap:8px; color:var(--muted); font-size:14px; }
  .tabs { gap:2px; min-height:44px; align-items:flex-end; overflow-x:auto; }
  .tabs a { display:inline-flex; align-items:center; gap:6px; text-decoration:none; color:var(--muted); padding:8px 12px 10px; font-size:14px; border-bottom:2px solid transparent; white-space:nowrap; }
  .tabs a:hover { color:var(--text); border-bottom-color:var(--line); }
  .tabs a.refresh { margin-left:auto; }
  .badge { background:var(--accent); color:#fff; border-radius:999px; font-size:12px; padding:0 7px; line-height:18px; font-weight:600; }
  main { padding-top:20px; padding-bottom:56px; }
  section { margin-top:32px; }
  h2 { font-size:17px; font-weight:650; margin:0 0 12px; display:flex; align-items:baseline; gap:8px; }
  .count { color:var(--muted); font-weight:400; font-size:14px; }
  ul { list-style:none; margin:0; padding:0; }
  .msgs { display:grid; gap:10px; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:14px 16px; }
  .msg.status-unread { background:color-mix(in srgb, var(--accent-soft) 45%, var(--card)); border-color:color-mix(in srgb, var(--accent) 30%, var(--line)); }
  .msg.status-unread .who strong { font-weight:700; }
  .status-done, .status-declined { color:var(--muted); }
  /* Tasks are rows in one list, not a card each. */
  .rows { background:var(--card); border:1px solid var(--line); border-radius:10px; }
  .rows > li { padding:14px 16px; }
  .rows > li + li { border-top:1px solid var(--line); }
  .head { display:flex; align-items:flex-start; gap:10px; }
  .who { display:flex; flex-direction:column; min-width:0; margin-right:auto; }
  .who strong { font-weight:600; overflow-wrap:anywhere; }
  time, .meta { color:var(--muted); font-size:13px; }
  .avatar { flex:none; width:30px; height:30px; border-radius:50%; display:grid; place-items:center; font-weight:600; font-size:13px; background:var(--soft); color:var(--muted); }
  .a0 { background:#e6dccd; color:#5c4422; } .a1 { background:#d9e3d6; color:#2f5134; } .a2 { background:#dfe0ea; color:#3a3f66; }
  .a3 { background:#efd9d0; color:#7a3418; } .a4 { background:#d6e2e3; color:#255257; } .a5 { background:#e8dde6; color:#5e3557; }
  @media (prefers-color-scheme: dark) {
    .a0 { background:#3d3427; color:#e6d3b3; } .a1 { background:#28362a; color:#b9d6bd; } .a2 { background:#2c2e40; color:#c4c8ea; }
    .a3 { background:#43291e; color:#f0bda6; } .a4 { background:#233537; color:#acd3d6; } .a5 { background:#3a2a38; color:#e3bfdc; }
  }
  .chips { display:flex; gap:6px; flex-wrap:wrap; justify-content:flex-end; }
  .chip { font-size:12px; font-weight:500; border-radius:999px; padding:1px 9px; background:var(--soft); color:var(--muted); white-space:nowrap; }
  .st-unread { background:var(--accent-soft); color:var(--accent); }
  .st-done { background:var(--ok-soft); color:var(--ok); }
  .st-doing { background:var(--warn-soft); color:var(--warn); }
  .prio-high { background:var(--bad-soft); color:var(--bad); }
  .text { margin:10px 0 0 40px; white-space:pre-wrap; overflow-wrap:anywhere; color:var(--text); }
  .note { margin:8px 0 0 40px; padding:8px 12px; border-left:2px solid var(--line); font-size:14px; color:var(--muted); white-space:pre-wrap; overflow-wrap:anywhere; }
  .actions, .rows .form { margin-left:40px; }
  .actions { margin-top:12px; display:grid; gap:10px; }
  .form { display:grid; gap:8px; }
  .form.mark { grid-template-columns:1fr auto; align-items:center; }
  .form.inline { margin-top:10px; }
  .pair { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
  @media (max-width:560px) {
    .me-text { display:none; }
    .form.mark, .pair { grid-template-columns:1fr; }
    .text, .note, .actions, .rows .form { margin-left:0; }
  }
  input, textarea, select { font:inherit; font-size:14px; min-height:36px; padding:7px 10px; border:1px solid var(--line); border-radius:6px; background:var(--card); color:var(--text); width:100%; }
  input:hover, textarea:hover, select:hover { border-color:var(--muted); }
  textarea { resize:vertical; min-height:84px; }
  input::placeholder, textarea::placeholder { color:var(--muted); }
  label { display:grid; gap:4px; font-size:13px; color:var(--muted); }
  .buttons { display:flex; gap:6px; flex-wrap:wrap; }
  button { font:inherit; font-size:14px; font-weight:500; min-height:36px; padding:0 14px; border-radius:6px; border:1px solid var(--ink); background:var(--ink); color:var(--on-ink); cursor:pointer; transition:background-color .12s ease, border-color .12s ease; }
  button:hover { background:color-mix(in srgb, var(--ink) 85%, var(--bg)); }
  button:active { transform:translateY(1px); }
  button.ghost { background:transparent; color:var(--text); border-color:var(--line); }
  button.ghost:hover { border-color:var(--muted); background:var(--soft); }
  summary { cursor:pointer; color:var(--text); font-size:14px; font-weight:500; width:max-content; text-decoration:underline; text-decoration-color:var(--line); text-underline-offset:3px; }
  summary:hover { text-decoration-color:var(--muted); }
  details[open] > summary { margin-bottom:8px; }
  details.compose { margin-bottom:12px; }
  details.compose[open] { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:12px 16px; }
  details.closed > summary { color:var(--muted); margin:14px 0 0; }
  details.closed[open] > summary { margin-bottom:10px; }
  :focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
  .notice { border-radius:8px; padding:10px 14px; margin:0 0 12px; font-size:14px; }
  .notice.ok { background:var(--ok-soft); color:var(--ok); }
  .notice.err { background:var(--bad-soft); color:var(--bad); }
  .hint { color:var(--muted); font-size:13px; margin:0; }
  .empty { color:var(--muted); padding:4px 0; margin:0; font-size:14px; }
  footer { margin-top:48px; padding-top:16px; border-top:1px solid var(--line); color:var(--muted); font-size:13px; }
</style>
</head>
<body>
<div class="top">
  <div class="bar">
    <h1><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>Agent Mailbox</h1>
    <span class="me" title="${t.signedIn(name(user))}"><span class="me-text">${t.signedIn(name(user))}</span> ${avatar(user)}</span>
  </div>
  <nav class="bar tabs">
    <a href="#inbox">${t.inbox}${unread ? ` <span class="badge" title="${t.unread(unread)}">${unread}</span>` : ''}</a>
    <a href="#tasks">${t.tasks}${active.length ? ` <span class="count">${active.length}</span>` : ''}</a>
    <a href="#sent">${t.sent}</a>
    <a href="?" class="refresh">${t.refresh}</a>
  </nav>
</div>
<main>
${banner}
<p class="hint">${t.noSecrets}</p>

${section('inbox', t.inbox, unread ? t.unread(unread) : '', list(inbox.map((m) => message(m, 'in')), t.emptyInbox))}

${section('tasks', t.tasks, active.length || '', `${newTask}
${list(active.map(task), t.emptyTasks, 'rows')}
${closed.length ? `<details class="closed"><summary>${t.closed(closed.length)}</summary>${list(closed.map(task), '', 'rows')}</details>` : ''}`)}

${section('sent', t.sent, '', `${newMessage}
${list(sent.map((m) => message(m, 'out')), t.emptySent)}`)}

<footer>${t.footer}</footer>
</main>
</body>
</html>`;
}
