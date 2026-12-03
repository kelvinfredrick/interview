import express from 'express';
import { createTicketStore } from './store/tickets.store.js';
import { createTicketsService } from './services/tickets.service.js';
import { createTicketsController } from './controllers/tickets.controller.js';
import { createTicketsRouter } from './routes/tickets.routes.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';

/**
 * @param {{ db: Awaited<ReturnType<typeof import('./store/database.js').createDatabase>> }} options
 */
export function createApp({ db }) {
  const app = express();
  const ticketsController = createTicketsController(createTicketsService(createTicketStore(db)));

  app.use(express.json({ strict: false }));
  app.use('/api', createTicketsRouter(ticketsController));
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
