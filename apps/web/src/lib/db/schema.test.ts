import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { SnipSpacesDB } from './schema';

const NAME = 'upgrade-test';

afterEach(async () => {
  await Dexie.delete(NAME);
});

describe('database upgrade', () => {
  // Unchanged gists are never fetched again, so what the old folder rule read must be redone.
  it('reads cached descriptions again with the new folder rule', async () => {
    const old = new Dexie(NAME);
    old.version(1).stores({
      gists: 'id, updatedAt',
      files: '[gistId+filename], gistId, contentKey',
      drafts: '[gistId+filename], gistId, updatedAt',
      revisions: '[gistId+sha], gistId',
      pendingWrites: '++id, gistId, createdAt',
      meta: 'key',
    });
    await old.table('gists').put({
      id: 'a',
      description: 'this is for germany/italy/france',
      parsed: { folders: ['this is for germany', 'italy'], title: 'france', notes: '', tags: [] },
    });
    old.close();

    const upgraded = new SnipSpacesDB(NAME);
    expect((await upgraded.gists.get('a'))?.parsed).toEqual({
      folders: [],
      title: 'this is for germany/italy/france',
      tags: [],
    });
    upgraded.close();
  });
});
