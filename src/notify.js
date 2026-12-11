// Push notifications through ntfy (https://ntfy.sh, free, or your own ntfy server).
//
// Each member who wants notifications sets the secret NTFY_<ID> to a topic name, e.g. NTFY_ALICE.
// Anyone who knows a topic name can read it, so use a long random name and keep it secret.
// The notification only says THAT something has arrived and from whom, never the text.
// NTFY_SERVER (optional) points to your own ntfy server; the default is https://ntfy.sh.

import { displayName } from './members.js';

const TOPIC_RE = /^[A-Za-z0-9_-]{1,64}$/;
const PRIORITY = { low: 2, normal: 3, high: 4 };

const TEXT = {
  en: { title: 'Agent Mailbox', body: (from) => `New message from ${from}`, high: (from) => `Important message from ${from}` },
  sv: { title: 'Agent Mailbox', body: (from) => `Nytt meddelande från ${from}`, high: (from) => `Viktigt meddelande från ${from}` },
};

export function ntfyTopic(env, user) {
  const topic = String(env['NTFY_' + String(user).toUpperCase()] || '').trim();
  return TOPIC_RE.test(topic) ? topic : null;
}

export function ntfyServer(env) {
  const raw = String(env.NTFY_SERVER || '').trim() || 'https://ntfy.sh';
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') return null;
    return u.origin + u.pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

// The request we send, or null when the recipient has no notifications. Exported for the tests.
export function buildNotification(env, recipient, { sender, priority = 'normal' }) {
  const topic = ntfyTopic(env, recipient);
  const server = ntfyServer(env);
  if (!topic || !server) return null;
  const t = TEXT[String(env.LANGUAGE || '').trim().toLowerCase()] || TEXT.en;
  const from = displayName(env, sender);
  return {
    url: server + '/',
    init: {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      // JSON publishing: the topic stays out of the URL, and names with å, ö and the like work.
      body: JSON.stringify({
        topic,
        title: t.title,
        message: priority === 'high' ? t.high(from) : t.body(from),
        priority: PRIORITY[priority] || 3,
        tags: ['email'],
      }),
    },
  };
}

// Sends the notification. Never throws: a failed notification must not stop the message.
export async function notifyNewMessage(env, recipient, message, fetchImpl = globalThis.fetch) {
  const req = buildNotification(env, recipient, message);
  if (!req) return false;
  try {
    const res = await fetchImpl(req.url, req.init);
    if (!res.ok) console.warn(`ntfy answered ${res.status}`);
    return res.ok;
  } catch (e) {
    console.warn('ntfy failed:', e?.name || 'error');
    return false;
  }
}
