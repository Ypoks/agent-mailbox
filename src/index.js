// The Worker's entry point. The Workers runtime treats every export of this file as an entry point,
// so it exports only the handler; everything else lives in mailbox.js.
import { handleRequest } from './mailbox.js';

export default {
  fetch: (request, env, ctx) => handleRequest(request, env, Date.now(), ctx),
};
