import { describe, expect, it } from 'vitest';
import {
  displayTitle,
  parseDescription,
  sanitizeFolders,
  serializeDescription,
  withFolders,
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

describe('withFolders', () => {
  it('rewrites only the folder path', () => {
    expect(withFolders('Old/Path/Title - notes #a', ['New', 'Place'])).toBe(
      'New/Place/Title - notes #a',
    );
    expect(withFolders('Title #t', ['Work'])).toBe('Work/Title #t');
    expect(withFolders('Work/Title', [])).toBe('Title');
  });

  it('cleans typed folder paths', () => {
    expect(sanitizeFolders(' Work / Infra/ ')).toEqual(['Work', 'Infra']);
    expect(sanitizeFolders(['a/b', '  ', 'c'])).toEqual(['a b', 'c']);
  });
});

describe('displayTitle', () => {
  it('falls back to the first filename, then the id', () => {
    expect(displayTitle(p([], 'T'), ['a.ts'], 'id')).toBe('T');
    expect(displayTitle(p([], ''), ['a.ts', 'b.ts'], 'id')).toBe('a.ts');
    expect(displayTitle(p([], ''), [], 'abc')).toBe('abc');
  });
});
