import { createApp } from './app.js';
import { createDatabase } from './store/database.js';

const port = Number(process.env.PORT) || 3000;
const databaseFile = process.env.DB_FILE || 'data/db.json';
const db = await createDatabase({ file: databaseFile });

createApp({ db }).listen(port, () => {
  console.log(`Queue API listening on http://localhost:${port} (data: ${databaseFile})`);
});
