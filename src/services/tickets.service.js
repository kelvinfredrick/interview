import { randomUUID } from 'node:crypto';
import { HttpError } from '../utils/httpError.js';
import { addTicket, getBranchTickets, getTicketById } from '../store/tickets.store.js';

const MAX_TEXT_LENGTH = 100;

// Route params are strings, so only canonical digits are accepted: "01", "1.0" and "+1" are rejected.
const BRANCH_ID_PATTERN = /^[1-9]\d*$/;
const BRANCH_ID_MESSAGE = 'branchId must be a positive integer';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001f\u007f]/;

function timestamp() {
  return new Date().toISOString();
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

export function createTicket(input) {
  const { customerName, serviceType, branchId } = parseTicketInput(input);

  const ticket = {
    id: randomUUID(),
    customerName,
    serviceType,
    branchId,
    status: 'waiting',
    createdAt: timestamp(),
    calledAt: null,
    completedAt: null,
  };

  addTicket(ticket);
  return ticket;
}

export function listWaitingTickets(rawBranchId) {
  const branchId = parseBranchIdParam(rawBranchId);

  // Tickets are stored in arrival order, so filtering keeps them oldest first.
  return getBranchTickets(branchId).filter((ticket) => ticket.status === 'waiting');
}

export function callNextTicket(rawBranchId) {
  const branchId = parseBranchIdParam(rawBranchId);
  const ticket = getBranchTickets(branchId).find((candidate) => candidate.status === 'waiting');

  if (!ticket) {
    throw new HttpError(404, `No waiting tickets for branch ${branchId}`);
  }

  ticket.status = 'serving';
  ticket.calledAt = timestamp();
  return ticket;
}

export function completeTicket(rawTicketId) {
  const ticketId = parseTicketId(rawTicketId);
  const ticket = getTicketById(ticketId);

  if (!ticket) {
    throw new HttpError(404, `Ticket ${ticketId} not found`);
  }

  if (ticket.status !== 'serving') {
    throw new HttpError(409, `Ticket ${ticketId} cannot be completed from status "${ticket.status}"`);
  }

  ticket.status = 'completed';
  ticket.completedAt = timestamp();
  return ticket;
}
