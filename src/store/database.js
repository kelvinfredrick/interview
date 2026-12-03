import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const DEFAULT_DATA = () => ({ tickets: [] });
const NOOP_PERSIST = async () => {};

async function loadDatabaseFile(file) {
  let contents;

  try {
    contents = await readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') {
      return DEFAULT_DATA();
    }

    throw error;
  }

  try {
    const parsed = JSON.parse(contents);

    if (!Array.isArray(parsed.tickets)) {
      throw new Error('"tickets" must be an array');
    }

    return parsed;
  } catch (error) {
    // Never silently start empty: that would look like the queue was wiped.
    throw new Error(`Cannot read database file ${file}: ${error.message}`);
  }
}

async function saveDatabaseFile(file, data) {
  await mkdir(dirname(file), { recursive: true });

  const temporaryFile = `${file}.tmp`;
  await writeFile(temporaryFile, `${JSON.stringify(data, null, 2)}\n`);
  // Rename is atomic on the same filesystem, so readers never see a partial file.
  await rename(temporaryFile, file);
}

function createPersist(file, getData) {
  let pendingWrite = Promise.resolve();

  return () => {
    // Writes are serialised and a failed write must not poison the queue.
    const write = pendingWrite.then(() => saveDatabaseFile(file, getData()));
    pendingWrite = write.catch(() => {});
    return write;
  };
}

/**
 * Creates a JSON-file-backed store. Omit `file` for a throwaway in-memory store (used by tests).
 * @param {{ file?: string }} [options]
 */
export async function createDatabase({ file } = {}) {
  const database = {
    data: file ? await loadDatabaseFile(file) : DEFAULT_DATA(),
    persist: NOOP_PERSIST,
  };

  if (file) {
    database.persist = createPersist(file, () => database.data);
  }

  return database;
}
