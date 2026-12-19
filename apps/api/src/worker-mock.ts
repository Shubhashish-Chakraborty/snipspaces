/**
 * The Workers build against the in-process mock GitHub, for testing it on this machine. Never
 * deployed: wrangler.jsonc points at worker.ts, and production refuses MOCK_GITHUB.
 */
import { createMockGitHub } from './mock/mock-github.ts';
import { createWorkerHandler } from './worker-handler.ts';

export default createWorkerHandler(async (config) => {
  if (!config.mockGithub) throw new Error('worker-mock.ts needs MOCK_GITHUB=true');
  const mock = await createMockGitHub({
    clientId: config.github.clientId,
    clientSecret: config.github.clientSecret,
    appUrl: config.appUrl,
  });
  return { upstream: mock.upstream, mock };
});
