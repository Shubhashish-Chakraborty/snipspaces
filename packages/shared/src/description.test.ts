import { describe, expect, it } from 'vitest';
import {
  displayTitle,
  moveToFolders,
  parseDescription,
  sanitizeFolders,
  serializeDescription,
  type ParsedDescription,
} from './description.ts';

const p = (
  folders: string[],
  title: string,
  notes = '',
  tags: string[] = [],
): ParsedDescription => ({
  folders,
  title,
  notes,
  tags,
});

describe('parseDescription', () => {
  it.each<[string, ParsedDescription]>([
    [
      'Work/Infra/Nginx config - reverse proxy notes #nginx #ops',
      p(['Work', 'Infra'], 'Nginx config', 'reverse proxy notes', ['nginx', 'ops']),
    ],
    ['Work/Infra/Nginx config', p(['Work', 'Infra'], 'Nginx config')],
    ['Plain description', p([], 'Plain description')],
    ['Plain - with notes', p([], 'Plain', 'with notes')],
    ['Title - notes - more notes', p([], 'Title', 'notes - more notes')],
    ['A/B - x - y #t', p(['A'], 'B', 'x - y', ['t'])],
    ['', p([], '')],
    ['   ', p([], '')],
    ['#only #tags', p([], '', '', ['only', 'tags'])],
    ['Retry with backoff #python', p([], 'Retry with backoff', '', ['python'])],
    ['See https://example.com/docs/x - link', p([], 'See https://example.com/docs/x', 'link')],
    ['https://example.com/a/b', p([], 'https://example.com/a/b')],
    [' Work / Infra / Title ', p(['Work', 'Infra'], 'Title')],
    ['Work//Infra///Title', p(['Work', 'Infra'], 'Title')],
    ['Work/', p([], 'Work')],
    ['/Title', p([], 'Title')],
    ['/ - only notes', p([], '', 'only notes')],
    ['Work/Title-with-dash', p(['Work'], 'Title-with-dash')],
    ['Title#notatag', p([], 'Title#notatag')],
    ['C# tips', p([], 'C# tips')],
    ['Notes about #1 issue', p([], 'Notes about #1 issue')],
    [
      'Unicode/Größe - Über #straße #日本語 #a_b-c',
      p(['Unicode'], 'Größe', 'Über', ['straße', '日本語', 'a_b-c']),
    ],
    ['Dup #a #a', p([], 'Dup', '', ['a'])],
    ['Tabs\tand\nnewlines - n', p([], 'Tabs and newlines', 'n')],
    ['Title -no space dash', p([], 'Title -no space dash')],
  ])('%j', (input, expected) => {
    expect(parseDescription(input)).toEqual(expected);
  });

  it('treats null and undefined as empty', () => {
    expect(parseDescription(null)).toEqual(p([], ''));
    expect(parseDescription(undefined)).toEqual(p([], ''));
  });
});

describe('serializeDescription', () => {
  it.each<[ParsedDescription, string]>([
    [
      p(['Work', 'Infra'], 'Nginx', 'notes', ['ops', 'nginx']),
      'Work/Infra/Nginx - notes #ops #nginx',
    ],
    [p([], 'Title'), 'Title'],
    [p([], 'Title', '', ['a']), 'Title #a'],
    [p([], '', '', ['a', 'b']), '#a #b'],
    [p([], '', 'only notes'), '/ - only notes'],
    [p(['A'], ''), 'A'],
    [p([], 'a/b'), 'a∕b'],
    [p([], 'x', '', ['bad tag', 'ok']), 'x #ok'],
    [p([], '#x', '', ['x']), '#x/ #x'],
    [p(['A'], 'B #x'), 'A/B #x/'],
  ])('%j → %j', (input, expected) => {
    expect(serializeDescription(input)).toBe(expected);
  });
});

/** Seeded generator: deterministic "property-style" tests without an extra dependency. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ALPHABET = [
  'a',
  'Z',
  '0',
  ' ',
  ' ',
  '/',
  '/',
  '-',
  ' - ',
  '#',
  '#tag',
  ' #x',
  ':',
  '://',
  '_',
  'é',
  '日',
  '\t',
  '.',
  'C#',
  '//',
];

function randomDescription(next: () => number): string {
  const length = Math.floor(next() * 14);
  let out = '';
  for (let i = 0; i < length; i++) out += ALPHABET[Math.floor(next() * ALPHABET.length)] ?? '';
  return out;
}

describe('round-trip stability (property-style, 5,000 seeded cases)', () => {
  it('parse(serialize(parse(d))) equals parse(d)', () => {
    const next = rng(20261206);
    for (let i = 0; i < 5000; i++) {
      const description = randomDescription(next);
      const parsed = parseDescription(description);
      const again = parseDescription(serializeDescription(parsed));
      expect(again, JSON.stringify(description)).toEqual(parsed);
    }
  });

  it('serialize is a fixed point after one normalization', () => {
    const next = rng(7);
    for (let i = 0; i < 2000; i++) {
      const once = serializeDescription(parseDescription(randomDescription(next)));
      expect(serializeDescription(parseDescription(once))).toBe(once);
    }
  });
});

describe('sanitizeFolders', () => {
  it('cleans typed folder paths', () => {
    expect(sanitizeFolders(' Work / Infra/ ')).toEqual(['Work', 'Infra']);
    expect(sanitizeFolders(['a/b', '  ', 'c'])).toEqual(['a b', 'c']);
  });
});

describe('moveToFolders', () => {
  it('keeps title, notes and tags and reports success', () => {
    expect(moveToFolders('Old/Title - notes #a', ['New'], 'a.ts')).toBe('New/Title - notes #a');
    expect(moveToFolders('Work/Title', [], 'a.ts')).toBe('Title');
  });

  it('names an untitled gist after its first file, so the folder is not read as the title', () => {
    const moved = moveToFolders('', ['Work'], 'hello.py');
    expect(moved).toBe('Work/hello.py');
    expect(parseDescription(moved)).toMatchObject({ folders: ['Work'], title: 'hello.py' });
    expect(moveToFolders('#tag', ['Work', 'Sub'], 'hello.py')).toBe('Work/Sub/hello.py #tag');
  });

  it('refuses when the convention cannot express the move (a link in the title)', () => {
    // "://" in the head means "not a folder path", so the folder would silently not apply.
    expect(moveToFolders('See https://example.test/docs', ['Work'], 'a.ts')).toBeNull();
  });

  it('lets a gist with a link title stay at the root', () => {
    expect(moveToFolders('See https://example.test/docs', [], 'a.ts')).toBe(
      'See https://example.test/docs',
    );
  });

  it('always lands in exactly the folders asked for, or refuses (property-style)', () => {
    const next = rng(99);
    const folders = ['A', 'B c'];
    for (let i = 0; i < 2000; i++) {
      const description = randomDescription(next);
      const moved = moveToFolders(description, folders, 'file.txt');
      if (moved !== null) expect(parseDescription(moved).folders, description).toEqual(folders);
    }
  });
});

describe('displayTitle', () => {
  it('falls back to the first filename, then the id', () => {
    expect(displayTitle(p([], 'T'), ['a.ts'], 'id')).toBe('T');
    expect(displayTitle(p([], ''), ['a.ts', 'b.ts'], 'id')).toBe('a.ts');
    expect(displayTitle(p([], ''), [], 'abc')).toBe('abc');
  });
});
