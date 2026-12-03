/**
 * @typedef {Object} Ticket
 * @property {string} id
 * @property {number} number       Per-branch queue number, stable for the ticket's lifetime.
 * @property {string} customerName
 * @property {string} serviceType
 * @property {number} branchId
 * @property {'waiting' | 'serving' | 'completed'} status
 * @property {string} createdAt
 * @property {string | null} calledAt
 * @property {string | null} completedAt
 */

/**
 * Repository over the JSON database. Tickets are appended in arrival order,
 * so array order is oldest-first and no sorting is required.
 * @param {{ data: { tickets: Ticket[] }, persist: () => Promise<void> }} db
 */
export function createTicketStore(db) {
  const allTickets = () => db.data.tickets;

  return {
    async addTicket(ticket) {
      allTickets().push(ticket);
      await db.persist();
    },

    async updateTicket(ticketId, changes) {
      const ticket = allTickets().find((candidate) => candidate.id === ticketId);

      if (!ticket) {
        return undefined;
      }

      Object.assign(ticket, changes);
      await db.persist();
      return ticket;
    },

    getTicketById(ticketId) {
      return allTickets().find((ticket) => ticket.id === ticketId);
    },

    getBranchTickets(branchId) {
      return allTickets().filter((ticket) => ticket.branchId === branchId);
    },

    async resetTickets() {
      db.data.tickets = [];
      await db.persist();
    },
  };
}
