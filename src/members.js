// Who belongs to the mailbox, and what they are called.

const ID_RE = /^[a-z0-9_]{1,32}$/;
export const capitalize = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

// The members of this mailbox, as [{ id, name }].
// USERS is optional: "alice,bob" or "alice:Alice Smith,bob" sets the order and display names.
// Without it, every secret KEY_<NAME> is a member, with the id <name> in lower case.
export function members(env) {
  const configured = String(env.USERS || '').trim();
  const list = [];
  if (configured) {
    for (const part of configured.split(',')) {
      const [rawId, ...rest] = part.split(':');
      const id = rawId.trim().toLowerCase();
      if (!ID_RE.test(id) || list.some((m) => m.id === id)) continue;
      list.push({ id, name: rest.join(':').trim() || capitalize(id) });
    }
    return list;
  }
  for (const k of Object.keys(env).sort()) {
    const m = k.match(/^KEY_([A-Z0-9_]{1,32})$/);
    if (!m) continue;
    const id = m[1].toLowerCase();
    list.push({ id, name: capitalize(id) });
  }
  return list;
}

export function users(env) {
  return members(env).map((m) => m.id);
}

export function displayName(env, id) {
  if (!id) return '';
  return members(env).find((m) => m.id === id)?.name || capitalize(id);
}
