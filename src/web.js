// Forms on the web page: reply, mark messages, send a new message, add tasks and change their status.
// Every action goes through callTool, so it gets the same checks as the assistants: the sender comes from the key,
// the sensitive-data filter and the rate limits apply.
//
// CSRF: there are no cookies, and the key in the address is needed to post at all. On top of that, a form post is only
// accepted when the browser says it comes from this same site (Origin, or Sec-Fetch-Site when Origin is missing or null).

import { callTool, ToolError } from './mailbox.js';

export const FORM_TYPE = 'application/x-www-form-urlencoded';

export function isFormPost(request) {
  return request.method === 'POST' && (request.headers.get('content-type') || '').toLowerCase().startsWith(FORM_TYPE);
}

// Origin must be this site. Browsers send "Origin: null" in some cases (privacy settings, a no-referrer policy);
// then, and when Origin is missing, the browser's own Sec-Fetch-Site must say same-origin.
export function sameOrigin(request, url) {
  const origin = request.headers.get('origin');
  if (origin && origin !== 'null') return origin === url.origin;
  return request.headers.get('sec-fetch-site') === 'same-origin';
}

const field = (form, name) => {
  const v = form.get(name);
  return typeof v === 'string' ? v : undefined;
};
const optional = (v) => (v === undefined || v.trim() === '' ? undefined : v);

// Back to the page with a short result, as a 303 so that reloading does not post again.
function back(where, params) {
  const q = new URLSearchParams(params).toString();
  return new Response(null, {
    status: 303,
    headers: { location: `?${q}#${where}`, 'cache-control': 'no-store', 'referrer-policy': 'same-origin' },
  });
}

export async function handleForm(request, env, user, url, now = Date.now(), ctx = null) {
  if (!sameOrigin(request, url)) return new Response('Forbidden: the form must be sent from this page.\n', { status: 403 });
  let form;
  try {
    form = await request.formData();
  } catch {
    return new Response('Bad form\n', { status: 400 });
  }
  const db = env.DB;
  const action = field(form, 'action');
  const where = { reply: 'inbox', mark: 'inbox', send: 'sent', add_task: 'tasks', task_status: 'tasks' }[action] || 'top';
  try {
    switch (action) {
      case 'reply': {
        const id = Number(field(form, 'id'));
        const row = Number.isInteger(id) && id > 0 ? await db.prepare('SELECT sender, recipient, status FROM messages WHERE id = ?').bind(id).first() : null;
        if (!row || row.recipient !== user) throw new ToolError(`No message ${field(form, 'id')} in your inbox.`);
        await callTool(env, db, user, 'send_message', { to: row.sender, text: field(form, 'text') }, now, ctx);
        if (row.status === 'unread') await callTool(env, db, user, 'mark_message', { id, status: 'read' }, now);
        return back(where, { ok: 'sent' });
      }
      case 'send':
        await callTool(env, db, user, 'send_message', {
          to: field(form, 'to'),
          text: field(form, 'text'),
          priority: optional(field(form, 'priority')),
        }, now, ctx);
        return back(where, { ok: 'sent' });
      case 'mark':
        await callTool(env, db, user, 'mark_message', {
          id: Number(field(form, 'id')),
          status: field(form, 'status'),
          note: optional(field(form, 'note')),
        }, now);
        return back(where, { ok: 'saved' });
      case 'add_task':
        await callTool(env, db, user, 'add_task', {
          title: field(form, 'title'),
          owner: optional(field(form, 'owner')),
          note: optional(field(form, 'note')),
        }, now);
        return back(where, { ok: 'added' });
      case 'task_status':
        await callTool(env, db, user, 'update_task', { id: Number(field(form, 'id')), status: field(form, 'status') }, now);
        return back(where, { ok: 'saved' });
      default:
        throw new ToolError('Unknown action.');
    }
  } catch (e) {
    if (e instanceof ToolError) return back(where, { err: e.message.slice(0, 300) });
    throw e;
  }
}
