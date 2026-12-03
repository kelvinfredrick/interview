/**
 * Wraps the ticket service in Express handlers. Express 5 forwards rejected
 * promises to the error middleware, so no try/catch is needed here.
 * @param {ReturnType<typeof import('../services/tickets.service.js').createTicketsService>} ticketsService
 */
export function createTicketsController(ticketsService) {
  return {
    async createTicket(req, res) {
      const ticket = await ticketsService.createTicket(req.body);
      res.status(201).json(ticket);
    },

    async listWaitingTickets(req, res) {
      const tickets = await ticketsService.listWaitingTickets(req.params.branchId);
      res.status(200).json(tickets);
    },

    async callNextTicket(req, res) {
      const ticket = await ticketsService.callNextTicket(req.params.branchId);
      res.status(200).json(ticket);
    },

    async completeTicket(req, res) {
      const ticket = await ticketsService.completeTicket(req.params.ticketId);
      res.status(200).json(ticket);
    },
  };
}
