import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDatabase } from '../src/store/database.js';
import { createTicketStore } from '../src/store/tickets.store.js';

const tempDirs = [];

async function createTempDatabaseFile() {
  const directory = await mkdtemp(join(tmpdir(), 'queue-db-'));
  tempDirs.push(directory);
  return join(directory, 'db.json');
}

after(() => Promise.all(tempDirs.map((directory) => rm(directory, { recursive: true, force: true }))));

function buildTicket(overrides = {}) {
  return {
    id: 'ticket-1',
    number: 1,
    customerName: 'John Doe',
    serviceType: 'Cash Deposit',
    branchId: 1,
    status: 'waiting',
    createdAt: '2026-12-03T10:00:00.000Z',
    calledAt: null,
    completedAt: null,
    ...overrides,
  };
}

describe('JSON database', () => {
  it('persists tickets to disk and reloads them', async () => {
    const file = await createTempDatabaseFile();
    const store = createTicketStore(await createDatabase({ file }));

    await store.addTicket(buildTicket());

    const reloadedStore = createTicketStore(await createDatabase({ file }));
    assert.deepEqual(reloadedStore.getBranchTickets(1), [buildTicket()]);
  });

  it('does not lose tickets when writes are issued concurrently', async () => {
    const file = await createTempDatabaseFile();
    const store = createTicketStore(await createDatabase({ file }));

    await Promise.all(
      Array.from({ length: 10 }, (_value, index) =>
        store.addTicket(buildTicket({ id: `ticket-${index}`, number: index + 1 })),
      ),
    );

    const reloaded = await createDatabase({ file });
    assert.equal(reloaded.data.tickets.length, 10);
    assert.deepEqual(
      reloaded.data.tickets.map((ticket) => ticket.id),
      Array.from({ length: 10 }, (_value, index) => `ticket-${index}`),
    );
  });

  it('refuses to start with a corrupt database file', async () => {
    const file = await createTempDatabaseFile();
    await writeFile(file, '{not valid json');

    await assert.rejects(createDatabase({ file }), /Cannot read database file/);
  });

  it('starts empty when the file does not exist yet', async () => {
    const file = await createTempDatabaseFile();

    const db = await createDatabase({ file });

    assert.deepEqual(db.data, { tickets: [] });
  });
});
