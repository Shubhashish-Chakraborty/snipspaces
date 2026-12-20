import { describe, expect, it } from 'vitest';
import { createHarness, APP_URL } from '../testing/harness.ts';

const message = {
  topic: 'bug',
  name: 'Asha',
  email: 'asha@example.test',
  subject: 'Tabs\r\nBcc: someone@example.test',
  message: 'The tab closed when I pressed save.',
};

const post = (body: unknown) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});

describe('contact form', () => {
  it('mails the owner, with replies going to the sender, without any sign-in', async () => {
    const { client, mock } = await createHarness({ CONTACT_TO: 'owner@example.test' });
    const res = await client.request('/api/contact', post(message));
    expect(res.status).toBe(200);
    expect(mock.emails()).toEqual([
      expect.objectContaining({
        to: ['owner@example.test'],
        reply_to: 'asha@example.test',
        // A line break cannot smuggle a header into the mail.
        subject: '[SnipSpaces: Bug report] Tabs Bcc: someone@example.test',
      }),
    ]);
    expect(mock.emails()[0]?.text).toContain('The tab closed when I pressed save.');
  });

  it('only accepts posts from our own page', async () => {
    const { client, mock } = await createHarness();
    const bare = await client.request('/api/contact', { ...post(message), csrf: false });
    expect(bare.status).toBe(403);
    const foreign = await client.request('/api/contact', {
      ...post(message),
      headers: { 'Content-Type': 'application/json', Origin: `${APP_URL}.evil.example` },
    });
    expect(foreign.status).toBe(403);
    expect(mock.emails()).toEqual([]);
  });

  it('refuses incomplete, oversized or unreadable messages', async () => {
    const { client, mock } = await createHarness();
    for (const body of [
      { ...message, email: 'not-an-address' },
      { ...message, message: 'short' },
      { ...message, name: '   ' },
      { ...message, topic: 'other' },
      '{"topic":',
    ]) {
      expect((await client.request('/api/contact', post(body))).status).toBe(400);
    }
    const huge = { ...message, message: 'x'.repeat(30_000) };
    expect((await client.request('/api/contact', post(huge))).status).toBe(413);
    expect(mock.emails()).toEqual([]);
  });

  it('drops what a form-filling robot sends, without telling it', async () => {
    const { client, mock } = await createHarness();
    const res = await client.request('/api/contact', post({ ...message, website: 'spam.test' }));
    expect(res.status).toBe(200);
    expect(mock.emails()).toEqual([]);
  });

  it('limits how many messages one address can send', async () => {
    const { client, mock } = await createHarness();
    for (let i = 0; i < 5; i += 1) {
      expect((await client.request('/api/contact', post(message))).status).toBe(200);
    }
    const sixth = await client.request('/api/contact', post(message));
    expect(sixth.status).toBe(429);
    expect(sixth.headers.get('Retry-After')).not.toBeNull();
    expect(mock.emails()).toHaveLength(5);
  });

  it('says so when the mail service fails, so nothing seems sent that was not', async () => {
    const { client, mock } = await createHarness();
    mock.control.emailFails = true;
    const res = await client.request('/api/contact', post(message));
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: 'upstream_error' });
  });
});
