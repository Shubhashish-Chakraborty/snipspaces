/**
 * POST /api/contact: mails a message from the Contact page to the owner through Resend. Public
 * (no sign-in), so it is limited per address; the recipient is fixed by configuration. Nothing of
 * the message or the sender is stored or logged (D-072).
 */
import { contactMessageSchema, CONTACT_TOPICS } from '@snipspaces/shared/contact';
import { Hono, type Context } from 'hono';
import type { AppEnv, Services } from '../app-env.ts';
import { jsonError } from '../http.ts';
import { callUpstream, USER_AGENT } from '../upstream.ts';

export const RESEND_ENDPOINT = 'https://api.resend.com/emails';
/** Resend's shared sender: needs no domain, and delivers only to the account's own address. */
const SENDER = 'SnipSpaces <onboarding@resend.dev>';
const MAX_BODY_CHARS = 20_000;

export function createContactRoute(
  services: Services,
  clientIp: (c: Context) => string | undefined,
): Hono<AppEnv> {
  const { config, upstream, contactLimiter } = services;
  const app = new Hono<AppEnv>();

  app.post('/', async (c) => {
    const text = await c.req.text();
    if (text.length > MAX_BODY_CHARS) {
      return jsonError(c, 413, 'payload_too_large', 'That message is too long.');
    }
    let body: unknown = null;
    try {
      body = JSON.parse(text);
    } catch {
      // Not JSON: refused below like any other wrong shape.
    }
    const parsed = contactMessageSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(c, 400, 'bad_request', 'Check the form: something is missing or not valid.');
    }
    const { topic, name, email, subject, message, website } = parsed.data;
    if (website) return c.json({ sent: true }); // a robot: let it think it worked

    if (!config.contact) {
      return jsonError(
        c,
        503,
        'internal_error',
        'The form is not set up yet. Please email instead.',
      );
    }
    const limit = contactLimiter.take(`contact:${clientIp(c) ?? 'unknown'}`);
    if (!limit.allowed) {
      return jsonError(
        c,
        429,
        'too_many_requests',
        'You have sent several messages. Try again in a few minutes, or email instead.',
        { 'Retry-After': String(limit.retryAfterSeconds) },
      );
    }

    const failed = () =>
      jsonError(c, 502, 'upstream_error', 'The message could not be sent. Please email instead.');
    let response: Response;
    try {
      response = await callUpstream(upstream, RESEND_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.contact.apiKey}`,
          'Content-Type': 'application/json',
          'User-Agent': USER_AGENT,
        },
        body: JSON.stringify({
          from: SENDER,
          to: [config.contact.to],
          reply_to: email,
          subject: `[SnipSpaces: ${CONTACT_TOPICS[topic]}] ${subject}`,
          text: `${message}\n\n--\n${name} <${email}>\nSent from the SnipSpaces contact page.`,
        }),
      });
    } catch {
      c.get('log').warn({ topic }, 'contact message: mail service unreachable');
      return failed();
    }
    if (!response.ok) {
      // The status only: Resend's error text can repeat the addresses.
      c.get('log').warn({ topic, status: response.status }, 'contact message refused');
      return failed();
    }
    c.get('log').info({ topic }, 'contact message sent');
    return c.json({ sent: true });
  });

  return app;
}
