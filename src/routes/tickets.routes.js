import { Router } from 'express';

export function createTicketsRouter(ticketsController) {
  const router = Router();

  router.post('/tickets', ticketsController.createTicket);
  router.get('/branches/:branchId/tickets', ticketsController.listWaitingTickets);
  router.post('/branches/:branchId/tickets/next', ticketsController.callNextTicket);
  router.patch('/tickets/:ticketId/complete', ticketsController.completeTicket);

  router.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  return router;
}
