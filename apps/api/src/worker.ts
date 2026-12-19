/** Cloudflare Workers entry point (wrangler.jsonc). */
import { createWorkerHandler } from './worker-handler.ts';

export default createWorkerHandler();
