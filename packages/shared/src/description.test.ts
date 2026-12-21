import { describe, expect, it } from 'vitest';
import {
  composeDescription,
  displayTitle,
  moveToFolders,
  parseDescription,
  sanitizeFolders,
  serializeDescription,
  splitDescription,
  type ParsedDescription,
} from './description.ts';

const p = (folders: string[], title: string, tags: string[] = []): ParsedDescription => ({
  folders,
  title,
  tags,
});

describe('parseDescription', () => {
  it.each<[string, ParsedDescription]>([
    // What people write on github.com stays exactly as written: nothing becomes a folder.
    [
      'this is for germany/italy/france any of this',
      p([], 'this is for germany/italy/france any of this'),
    ],
    ['CI/CD notes', p([], 'CI/CD notes')],
    ['src/components', p([], 'src/components')],
    ['Login fix - urgent', p([], 'Login fix - urgent')],
    ['Python - sorting examples', p([], 'Python - sorting examples')],
    ['See https://example.com/a/b', p([], 'See https://example.com/a/b')],
    ['[WIP] not a folder', p([], '[WIP] not a folder')],
    ['arrays [[1, 2]] in the middle', p([], 'arrays [[1, 2]] in the middle')],
    // Folders only from the marker at the very start.
    ['[[src/compo]]', p(['src', 'compo'], '')],
    ['[[src/compo]] A/B testing - draft', p(['src', 'compo'], 'A/B testing - draft')],
    [' [[ Work / Infra ]]  Nginx ', p(['Work', 'Infra'], 'Nginx')],
    ['[[Work//Infra/]] x', p(['Work', 'Infra'], 'x')],
    ['[[]] [[literal]] text', p([], '[[literal]] text')],
    // Tags at the end; a number is not a tag.
    ['Nginx config #nginx #ops', p([], 'Nginx config', ['nginx', 'ops'])],
    ['[[A]] #only #tags', p(['A'], '', ['only', 'tags'])],
    ['Fix for issue #42', p([], 'Fix for issue #42')],
    ['Fix #42 #bug', p([], 'Fix #42', ['bug'])],
    ['Release #2026-12', p([], 'Release #2026-12')],
    ['C# tips', p([], 'C# tips')],
    ['Title#notatag', p([], 'Title#notatag')],
    ['Über #straße #日本語 #a_b-c #v2', p([], 'Über', ['straße', '日本語', 'a_b-c', 'v2'])],
    ['Dup #a #a', p([], 'Dup', ['a'])],
    ['Tabs\tand\nnewlines', p([], 'Tabs and newlines')],
    ['', p([], '')],
    ['   ', p([], '')],
  ])('%j', (input, expected) => {
    expect(parseDescription(input)).toEqual(expected);
  });

  it('treats null and undefined as empty', () => {
    expect(parseDescription(null)).toEqual(p([], ''));
    expect(parseDescription(undefined)).toEqual(p([], ''));
  });
});

describe('composeDescription and splitDescription (the two boxes)', () => {
  it.each<[string, string, string]>([
    ['', 'germany/italy/france', 'germany/italy/france'],
    ['src/compo', '', '[[src/compo]]'],
    [' src / compo/ ', 'My notes #a', '[[src/compo]] My notes #a'],
    ['', '[[not a folder]] x', '[[]] [[not a folder]] x'],
    ['we[ir]d', 'x', '[[we ir d]] x'],
  ])('folder %j and text %j → %j', (folder, text, expected) => {
    expect(composeDescription(folder, text)).toBe(expected);
  });

  it('gives each box back what was typed in it', () => {
    expect(splitDescription('[[src/compo]] A - b/c #t')).toEqual({
      folder: 'src/compo',
      text: 'A - b/c #t',
    });
    expect(splitDescription('CI/CD')).toEqual({ folder: '', text: 'CI/CD' });
    expect(splitDescription('[[]] [[x]] y')).toEqual({ folder: '', text: '[[x]] y' });
    expect(splitDescription(null)).toEqual({ folder: '', text: '' });
  });
});

describe('serializeDescription', () => {
  it.each<[ParsedDescription, string]>([
    [p(['Work', 'Infra'], 'Nginx', ['ops', 'nginx']), '[[Work/Infra]] Nginx #ops #nginx'],
    [p([], 'Title'), 'Title'],
    [p([], '', ['a', 'b']), '#a #b'],
    [p(['A'], ''), '[[A]]'],
    [p([], 'a/b'), 'a/b'],
    [p([], 'x', ['bad tag', '42', 'ok']), 'x #ok'],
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
  '4',
  ' ',
  ' ',
  '/',
  '-',
  ' - ',
  '#',
  '#tag',
  ' #x',
  ' #7',
  '[[',
  ']]',
  '[',
  ']',
  ':',
  '_',
  'é',
  '日',
  '\t',
  'C#',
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

  it('moving keeps the name and tags and lands in exactly the folders asked for', () => {
    const next = rng(99);
    for (let i = 0; i < 3000; i++) {
      const description = randomDescription(next);
      const before = parseDescription(description);
      const after = parseDescription(moveToFolders(description, ['A', 'B c']));
      expect(after, JSON.stringify(description)).toEqual({ ...before, folders: ['A', 'B c'] });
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
  it('rewrites only the folder marker', () => {
    expect(moveToFolders('[[Old]] Title - x #a', ['New', 'Sub'])).toBe('[[New/Sub]] Title - x #a');
    expect(moveToFolders('[[Work]] CI/CD', [])).toBe('CI/CD');
    expect(moveToFolders('', ['Work'])).toBe('[[Work]]');
    expect(moveToFolders(null, [])).toBe('');
  });
});

describe('displayTitle', () => {
  it('falls back to the first filename, then the id', () => {
    expect(displayTitle(p([], 'T'), ['a.ts'], 'id')).toBe('T');
    expect(displayTitle(p([], ''), ['a.ts', 'b.ts'], 'id')).toBe('a.ts');
    expect(displayTitle(p([], ''), [], 'abc')).toBe('abc');
  });
});
