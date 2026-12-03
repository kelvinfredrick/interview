import { randomUUID } from 'node:crypto';
import { HttpError } from '../utils/httpError.js';

const MAX_TEXT_LENGTH = 100;

// Route params are strings, so only canonical digits are accepted: "01", "1.0" and "+1" are rejected.
const BRANCH_ID_PATTERN = /^[1-9]\d*$/;
const BRANCH_ID_MESSAGE = 'branchId must be a positive integer';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001f\u007f]/;
const ACTIVE_STATUSES = new Set(['waiting', 'serving']);

function timestamp() {
  return new Date().toISOString();
}

/** Case- and whitespace-insensitive key so "John  Doe" and "john doe" count as the same customer. */
function normalizeName(customerName) {
  return customerName.trim().replace(/\s+/g, ' ').toLowerCase();
}

function findActiveTicketByName(branchTickets, customerName) {
  const normalizedName = normalizeName(customerName);

  return branchTickets.find(
    (ticket) =>
      ACTIVE_STATUSES.has(ticket.status) && normalizeName(ticket.customerName) === normalizedName,
  );
}

function parseBranchIdParam(rawBranchId) {
  const isValid =
    typeof rawBranchId === 'string' &&
    BRANCH_ID_PATTERN.test(rawBranchId) &&
    Number.isSafeInteger(Number(rawBranchId));

  if (!isValid) {
    throw new HttpError(400, BRANCH_ID_MESSAGE);
  }

  return Number(rawBranchId);
}

function parseTicketId(rawTicketId) {
  if (typeof rawTicketId !== 'string' || !UUID_PATTERN.test(rawTicketId)) {
    throw new HttpError(400, 'ticketId must be a valid UUID');
  }

  // Stored IDs are lowercase, so normalise rather than 404 on an uppercase echo.
  return rawTicketId.toLowerCase();
}

/** Collects validation errors and returns the trimmed value (empty string when invalid). */
function parseTextField(value, fieldName, errors) {
  if (value === undefined || value === null) {
    errors.push(`${fieldName} is required`);
    return '';
  }

  if (typeof value !== 'string') {
    errors.push(`${fieldName} must be a string`);
    return '';
  }

  const trimmedValue = value.trim();

  if (trimmedValue === '') {
    errors.push(`${fieldName} is required`);
  } else if (trimmedValue.length > MAX_TEXT_LENGTH) {
    errors.push(`${fieldName} must be at most ${MAX_TEXT_LENGTH} characters`);
  } else if (CONTROL_CHARACTER_PATTERN.test(trimmedValue)) {
    errors.push(`${fieldName} must not contain control characters`);
  }

  return trimmedValue;
}

function parseBranchIdField(rawBranchId, errors) {
  if (!Number.isSafeInteger(rawBranchId) || rawBranchId <= 0) {
    errors.push(BRANCH_ID_MESSAGE);
    return null;
  }

  return rawBranchId;
}

function parseTicketInput(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new HttpError(400, 'Request body must be a JSON object');
  }

  const errors = [];
  const customerName = parseTextField(input.customerName, 'customerName', errors);
  const serviceType = parseTextField(input.serviceType, 'serviceType', errors);
  const branchId = parseBranchIdField(input.branchId, errors);

  if (errors.length > 0) {
    throw new HttpError(400, 'Invalid ticket input', errors);
  }

  return { customerName, serviceType, branchId };
}

/**
 * @param {ReturnType<typeof import('../store/tickets.store.js').createTicketStore>} store
 */
export function createTicketsService(store) {
  const countWaiting = (branchTickets) =>
    branchTickets.filter((ticket) => ticket.status === 'waiting').length;

  /** `position` is derived: 1-based place in the waiting queue, `null` once called. */
  const toTicketResponse = (ticket, position = null) => ({ ...ticket, position });

  async function createTicket(input) {
    const { customerName, serviceType, branchId } = parseTicketInput(input);
    const branchTickets = store.getBranchTickets(branchId);

    // Checked and inserted synchronously, so concurrent requests cannot both pass this guard.
    const existingTicket = findActiveTicketByName(branchTickets, customerName);

    if (existingTicket) {
      throw new HttpError(
        409,
        `"${customerName}" already has ticket ${existingTicket.number} (${existingTicket.status}) in branch ${branchId}`,
      );
    }

    const ticket = {
      id: randomUUID(),
      number: branchTickets.length + 1,
      customerName,
      serviceType,
      branchId,
      status: 'waiting',
      createdAt: timestamp(),
      calledAt: null,
      completedAt: null,
    };

    const position = countWaiting(branchTickets) + 1;
    await store.addTicket(ticket);
    return toTicketResponse(ticket, position);
  }

  async function listWaitingTickets(rawBranchId) {
    const branchId = parseBranchIdParam(rawBranchId);

    // Tickets are stored in arrival order, so filtering keeps them oldest first.
    return store
      .getBranchTickets(branchId)
      .filter((ticket) => ticket.status === 'waiting')
      .map((ticket, index) => toTicketResponse(ticket, index + 1));
  }

  async function callNextTicket(rawBranchId) {
    const branchId = parseBranchIdParam(rawBranchId);
    const ticket = store
      .getBranchTickets(branchId)
      .find((candidate) => candidate.status === 'waiting');

    if (!ticket) {
      throw new HttpError(404, `No waiting tickets for branch ${branchId}`);
    }

    const calledTicket = await store.updateTicket(ticket.id, {
      status: 'serving',
      calledAt: timestamp(),
    });

    return toTicketResponse(calledTicket);
  }

  async function completeTicket(rawTicketId) {
    const ticketId = parseTicketId(rawTicketId);
    const ticket = store.getTicketById(ticketId);

    if (!ticket) {
      throw new HttpError(404, `Ticket ${ticketId} not found`);
    }

    if (ticket.status !== 'serving') {
      throw new HttpError(
        409,
        `Ticket ${ticketId} cannot be completed from status "${ticket.status}"`,
      );
    }

    const completedTicket = await store.updateTicket(ticketId, {
      status: 'completed',
      completedAt: timestamp(),
    });

    return toTicketResponse(completedTicket);
  }

  return { createTicket, listWaitingTickets, callNextTicket, completeTicket };
}
