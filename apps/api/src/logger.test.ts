import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger } from './logger.ts';

function capture() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _enc, done) {
      lines.push(chunk.toString());
      done();
    },
  });
  return { logger: createLogger('trace', stream), output: () => lines.join('') };
}

const SECRETS = {
  bearer: 'Bearer gho_LEAKED_ACCESS_TOKEN',
  cookie: 'snipspaces_session=v1.LEAKEDCOOKIE.abc',
  refresh: 'ghr_LEAKED_REFRESH_TOKEN',
  content: 'const LEAKED_GIST_CONTENT = 1;',
  clientSecret: 'LEAKED_CLIENT_SECRET',
};

describe('logger redaction', () => {
  it('redacts tokens, cookies, auth headers and content at any common depth', () => {
    const { logger, output } = capture();
    logger.info({ authorization: SECRETS.bearer, cookie: SECRETS.cookie }, 'top level');
    logger.info({ headers: { authorization: SECRETS.bearer, cookie: SECRETS.cookie } }, 'headers');
    logger.info(
      { req: { headers: { Authorization: SECRETS.bearer, 'set-cookie': SECRETS.cookie } } },
      'req',
    );
    logger.info({ session: { accessToken: 'gho_LEAKED', refreshToken: SECRETS.refresh } }, 's');
    logger.info({ access_token: 'gho_LEAKED', refresh_token: SECRETS.refresh }, 'token response');
    logger.info({ client_secret: SECRETS.clientSecret, code: 'LEAKEDCODE' }, 'exchange');
    logger.info({ gist: { files: { 'a.ts': { content: SECRETS.content } } } }, 'gist');
    logger.info({ body: SECRETS.content }, 'body');
    logger.info({ err: { request: { headers: { authorization: SECRETS.bearer } } } }, 'deep');

    const text = output();
    expect(text).not.toContain('LEAKED');
    expect(text).toContain('[REDACTED]');
  });

  it('keeps non-sensitive fields', () => {
    const { logger, output } = capture();
    logger.info({ method: 'GET', path: '/api/github/gists', status: 200, reqId: 'r1' }, 'request');
    const line = JSON.parse(output()) as Record<string, unknown>;
    expect(line).toMatchObject({
      method: 'GET',
      path: '/api/github/gists',
      status: 200,
      reqId: 'r1',
    });
  });
});
