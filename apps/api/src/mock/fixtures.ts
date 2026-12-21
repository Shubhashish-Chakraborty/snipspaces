/**
 * Deterministic, synthetic fixtures for the mock GitHub. No real gist data, ever.
 * ~150 gists: public/secret mix, multi-file, folder-convention descriptions, tags, history,
 * one file over 1 MB (truncated by GET /gists/{id}), one binary file, a starred subset.
 */
import { bytesToHex } from '../encoding.ts';

export interface MockRevision {
  version: string;
  committedAt: string;
  files: Record<string, string>;
  additions: number;
  deletions: number;
}

export interface MockGist {
  id: string;
  description: string;
  public: boolean;
  createdAt: string;
  updatedAt: string;
  starred: boolean;
  /** Newest first; revisions[0] is the current state. */
  revisions: MockRevision[];
}

export const MOCK_LOGIN = 'mock-user';
export const MOCK_USER_ID = 1001;
/** Fixed reference time so ETags and ordering are stable across restarts. */
export const FIXTURE_EPOCH = Date.parse('2026-11-30T12:00:00Z');

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FOLDERS = [
  'Work/Infra',
  'Work/Infra/Nginx',
  'Work/Backend',
  'Work/Backend/SQL',
  'Work/Frontend',
  'Personal',
  'Personal/Dotfiles',
  'Snippets',
  'Snippets/Shell',
  'Learning/Rust',
  'Learning/Go',
];
const TOPICS = [
  'Retry with exponential backoff',
  'Reverse proxy config',
  'Debounce hook',
  'Postgres upsert patterns',
  'Docker multi-stage build',
  'Git aliases',
  'Find large files',
  'JSON schema example',
  'Rate limiter sketch',
  'CSV to JSON converter',
  'Zsh prompt',
  'K8s readiness probe',
  'Date formatting helpers',
  'Binary search',
  'HTTP client wrapper',
  'Matrix utilities',
  'Log parser',
  'Feature flag util',
  'Env var loader',
  'SSH config',
];
const NOTES = [
  'works on macOS and Linux',
  'from the outage retro',
  'copy-paste ready',
  'needs cleanup',
  'reference for onboarding',
  'tested with Node 26',
  '',
];
const TAGS = [
  'ops',
  'ts',
  'sql',
  'shell',
  'react',
  'go',
  'rust',
  'python',
  'docs',
  'wip',
  'snippet',
];

interface FileTemplate {
  ext: string;
  make: (topic: string, n: number) => string;
}

const TEMPLATES: FileTemplate[] = [
  {
    ext: 'ts',
    make: (t, n) =>
      `// ${t}\nexport async function retry<T>(fn: () => Promise<T>, attempts = ${(n % 5) + 2}): Promise<T> {\n  let last: unknown;\n  for (let i = 0; i < attempts; i++) {\n    try {\n      return await fn();\n    } catch (error) {\n      last = error;\n      await new Promise((r) => setTimeout(r, 2 ** i * 100));\n    }\n  }\n  throw last;\n}\n`,
  },
  {
    ext: 'py',
    make: (t, n) =>
      `"""${t}"""\nimport csv\nimport json\nimport sys\n\n\ndef convert(path: str) -> list[dict]:\n    with open(path, newline="") as fh:\n        return list(csv.DictReader(fh))\n\n\nif __name__ == "__main__":\n    print(json.dumps(convert(sys.argv[1]), indent=${(n % 3) + 2}))\n`,
  },
  {
    ext: 'md',
    make: (t, n) =>
      `# ${t}\n\nNotes kept as a gist. Revision ${n}.\n\n- [x] Write it down\n- [ ] Clean it up\n\n\`\`\`sh\necho "hello"\n\`\`\`\n\n| key | value |\n| --- | ----- |\n| a   | ${n}   |\n`,
  },
  {
    ext: 'sh',
    make: (t, n) =>
      `#!/usr/bin/env bash\n# ${t}\nset -euo pipefail\n\nfind . -type f -size +${(n % 50) + 10}M -print0 | xargs -0 ls -lh | sort -k5 -h\n`,
  },
  {
    ext: 'sql',
    make: (t, n) =>
      `-- ${t}\nINSERT INTO settings (key, value, updated_at)\nVALUES ('limit', '${n}', now())\nON CONFLICT (key) DO UPDATE\n  SET value = EXCLUDED.value,\n      updated_at = EXCLUDED.updated_at;\n`,
  },
  {
    ext: 'json',
    make: (t, n) =>
      `${JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: t, type: 'object', properties: { id: { type: 'integer', minimum: n } } }, null, 2)}\n`,
  },
  {
    ext: 'yaml',
    make: (t, n) =>
      `# ${t}\nreadinessProbe:\n  httpGet:\n    path: /healthz\n    port: 8080\n  initialDelaySeconds: ${(n % 10) + 1}\n  periodSeconds: 10\n`,
  },
  {
    ext: 'go',
    make: (t, n) =>
      `// ${t}\npackage main\n\nimport "fmt"\n\nfunc search(xs []int, target int) int {\n\tlo, hi := 0, len(xs)-1\n\tfor lo <= hi {\n\t\tmid := (lo + hi) / 2\n\t\tswitch {\n\t\tcase xs[mid] == target:\n\t\t\treturn mid\n\t\tcase xs[mid] < target:\n\t\t\tlo = mid + 1\n\t\tdefault:\n\t\t\thi = mid - 1\n\t\t}\n\t}\n\treturn -1\n}\n\nfunc main() { fmt.Println(search([]int{1, 2, ${n}}, ${n})) }\n`,
  },
  {
    ext: 'rs',
    make: (t, n) =>
      `// ${t}\nfn transpose(m: &[Vec<i32>]) -> Vec<Vec<i32>> {\n    (0..m[0].len()).map(|c| m.iter().map(|r| r[c]).collect()).collect()\n}\n\nfn main() {\n    println!("{:?}", transpose(&[vec![1, ${n}], vec![3, 4]]));\n}\n`,
  },
  {
    ext: 'conf',
    make: (t, n) =>
      `# ${t}\nserver {\n    listen 80;\n    server_name example.test;\n    location / {\n        proxy_pass http://127.0.0.1:${3000 + n};\n        proxy_set_header Host $host;\n    }\n}\n`,
  },
  {
    ext: 'css',
    make: (t, n) =>
      `/* ${t} */\n:root {\n  --gap: ${(n % 8) + 4}px;\n}\n.stack > * + * {\n  margin-top: var(--gap);\n}\n`,
  },
  { ext: 'txt', make: (t, n) => `${t}\n\nPlain text note number ${n}.\n` },
];

const LANGUAGE_BY_EXT: Record<string, { language: string | null; type: string }> = {
  ts: { language: 'TypeScript', type: 'application/typescript' },
  py: { language: 'Python', type: 'application/x-python' },
  md: { language: 'Markdown', type: 'text/markdown' },
  sh: { language: 'Shell', type: 'application/x-sh' },
  sql: { language: 'SQL', type: 'application/sql' },
  json: { language: 'JSON', type: 'application/json' },
  yaml: { language: 'YAML', type: 'application/x-yaml' },
  go: { language: 'Go', type: 'text/x-go' },
  rs: { language: 'Rust', type: 'text/x-rust' },
  conf: { language: 'Nginx', type: 'text/plain' },
  css: { language: 'CSS', type: 'text/css' },
  txt: { language: 'Text', type: 'text/plain' },
  csv: { language: 'CSV', type: 'text/csv' },
  png: { language: null, type: 'image/png' },
};

export function fileMeta(filename: string): { language: string | null; type: string } {
  const ext = filename.includes('.') ? (filename.split('.').pop() ?? '') : '';
  return LANGUAGE_BY_EXT[ext] ?? { language: 'Text', type: 'text/plain' };
}

function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

async function sha1Hex(text: string): Promise<string> {
  return bytesToHex(
    new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text))),
  );
}

/** Git blob sha, exactly how GitHub derives the sha in raw_url (verified, API_NOTES.md). */
export async function gitBlobSha(content: string): Promise<string> {
  const bytes = new TextEncoder().encode(content);
  const header = new TextEncoder().encode(`blob ${bytes.byteLength}\0`);
  const all = new Uint8Array(header.byteLength + bytes.byteLength);
  all.set(header);
  all.set(bytes, header.byteLength);
  return bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-1', all)));
}

export async function generateFixtures(seed = 42, count = 150): Promise<MockGist[]> {
  const rand = mulberry32(seed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)] as T;
  const gists: MockGist[] = [];

  for (let i = 0; i < count; i++) {
    const id = (await sha1Hex(`gist-${seed}-${i}`)).slice(0, 32);
    const topic = pick(TOPICS);
    const style = rand();
    let description: string;
    if (i === 0) {
      description = '';
    } else if (style < 0.55) {
      const note = pick(NOTES);
      const tags = Array.from({ length: Math.floor(rand() * 3) }, () => `#${pick(TAGS)}`);
      description = `[[${pick(FOLDERS)}]] ${topic}${note ? ` - ${note}` : ''}${tags.length ? ` ${[...new Set(tags)].join(' ')}` : ''}`;
    } else if (style < 0.75) {
      description = `${topic}${rand() < 0.5 ? ` #${pick(TAGS)}` : ''}`;
    } else if (style < 0.85) {
      description = `See https://example.test/docs/${slug(topic)} - link in description`;
    } else {
      description = topic;
    }

    const fileCount = 1 + Math.floor(rand() * rand() * 4);
    const files: Record<string, string> = {};
    for (let f = 0; f < fileCount; f++) {
      const template = pick(TEMPLATES);
      const base = f === 0 ? slug(topic) : `${slug(topic)}-${f + 1}`;
      files[`${base}.${template.ext}`] = template.make(topic, i + f);
    }
    if (i === 3) {
      // Over 1 MB: GET /gists/{id} returns it truncated; the full content needs raw_url.
      const row = 'id,name,value,updated_at\n';
      const line = (n: number) => `${n},item-${n},${(n * 7919) % 10007},2026-01-01T00:00:00Z\n`;
      let csv = row;
      for (let n = 0; csv.length < 1_300_000; n++) csv += line(n);
      files['big-dataset.csv'] = csv;
    }
    if (i === 5) files['diagram.png'] = '\u0089PNG\r\n\u001a\n(binary placeholder)';

    const createdAt = FIXTURE_EPOCH - (400 + i * 3 + Math.floor(rand() * 200)) * 86_400_000;
    const updatedAt = FIXTURE_EPOCH - (i * 2 + Math.floor(rand() * 2)) * 3_600_000 - i * 60_000;

    // History: older revisions have slightly different content.
    const revisionCount = 1 + Math.floor(rand() * 4);
    const revisions: MockRevision[] = [];
    for (let r = 0; r < revisionCount; r++) {
      const revFiles: Record<string, string> = {};
      for (const [name, content] of Object.entries(files)) {
        revFiles[name] = r === 0 ? content : `${content}${'// older line\n'.repeat(r)}`;
      }
      const committedAt =
        r === revisionCount - 1
          ? createdAt
          : updatedAt - r * Math.floor((updatedAt - createdAt) / revisionCount);
      revisions.push({
        version: await sha1Hex(`rev-${id}-${r}`),
        committedAt: new Date(committedAt).toISOString().replace('.000Z', 'Z'),
        files: revFiles,
        additions:
          r === revisionCount - 1 ? Object.values(revFiles).join('').split('\n').length : 1 + r,
        deletions: r === revisionCount - 1 ? 0 : r,
      });
    }

    gists.push({
      id,
      description,
      public: rand() < 0.4,
      createdAt: new Date(createdAt).toISOString().replace('.000Z', 'Z'),
      updatedAt: revisions[0]?.committedAt ?? new Date(updatedAt).toISOString(),
      starred: rand() < 0.12,
      revisions,
    });
  }
  return gists;
}
