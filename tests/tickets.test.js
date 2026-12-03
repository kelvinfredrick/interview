import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { apiRequest, closeServer, createTestServer } from './helpers/server.js';

let server;
let db;
let baseUrl;

before(async () => {
  ({ server, db, baseUrl } = await createTestServer());
});

after(() => closeServer(server));

beforeEach(() => {
  db.data.tickets = [];
});

function ticketPayload(overrides = {}) {
  return {
    customerName: 'John Doe',
    serviceType: 'Cash Deposit',
    branchId: 1,
    ...overrides,
  };
}

async function createTicket(overrides = {}) {
  const response = await apiRequest(baseUrl, '/api/tickets', {
    method: 'POST',
    body: ticketPayload(overrides),
  });

  assert.equal(response.status, 201);
  return response.body;
}

describe('POST /api/tickets', () => {
  it('creates a waiting ticket with a unique id and timestamps', async () => {
    const response = await apiRequest(baseUrl, '/api/tickets', {
      method: 'POST',
      body: ticketPayload(),
    });

    assert.equal(response.status, 201);
    assert.equal(response.body.status, 'waiting');
    assert.equal(response.body.customerName, 'John Doe');
    assert.equal(response.body.serviceType, 'Cash Deposit');
    assert.equal(response.body.branchId, 1);
    assert.ok(response.body.id);
    assert.ok(!Number.isNaN(Date.parse(response.body.createdAt)));
    assert.equal(response.body.calledAt, null);
    assert.equal(response.body.completedAt, null);

    const second = await createTicket({ customerName: 'Jane Doe' });
    assert.notEqual(response.body.id, second.id);
  });

  it('gives each ticket a queue number and a queue position', async () => {
    const first = await createTicket({ customerName: 'First' });
    const second = await createTicket({ customerName: 'Second' });
    const otherBranch = await createTicket({ customerName: 'Other', branchId: 2 });

    assert.equal(first.number, 1);
    assert.equal(first.position, 1);
    assert.equal(second.number, 2);
    assert.equal(second.position, 2);
    assert.equal(otherBranch.number, 1, 'numbering is per branch');
    assert.equal(otherBranch.position, 1);
  });

  it('rejects missing and invalid fields with 400', async () => {
    const response = await apiRequest(baseUrl, '/api/tickets', {
      method: 'POST',
      body: { customerName: '  ', branchId: -1 },
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.error, 'Invalid ticket input');
    assert.deepEqual(response.body.details, [
      'customerName is required',
      'serviceType is required',
      'branchId must be a positive integer',
    ]);
  });
});

describe('duplicate customer names', () => {
  it('rejects a second active ticket for the same name in a branch', async () => {
    const first = await createTicket({ customerName: 'John Doe' });

    const response = await apiRequest(baseUrl, '/api/tickets', {
      method: 'POST',
      body: ticketPayload({ customerName: 'John Doe' }),
    });

    assert.equal(response.status, 409);
    assert.match(response.body.error, new RegExp(`already has ticket ${first.number}`));
  });

  it('treats names case- and whitespace-insensitively', async () => {
    await createTicket({ customerName: 'John Doe' });

    const response = await apiRequest(baseUrl, '/api/tickets', {
      method: 'POST',
      body: ticketPayload({ customerName: '  john   DOE  ' }),
    });

    assert.equal(response.status, 409);
  });

  it('keeps blocking duplicate names while the ticket is being served', async () => {
    await createTicket({ customerName: 'John Doe' });
    await apiRequest(baseUrl, '/api/branches/1/tickets/next', { method: 'POST' });

    const response = await apiRequest(baseUrl, '/api/tickets', {
      method: 'POST',
      body: ticketPayload({ customerName: 'John Doe' }),
    });

    assert.equal(response.status, 409);
  });

  it('allows the same name in a different branch', async () => {
    await createTicket({ customerName: 'John Doe', branchId: 1 });

    const response = await apiRequest(baseUrl, '/api/tickets', {
      method: 'POST',
      body: ticketPayload({ customerName: 'John Doe', branchId: 2 }),
    });

    assert.equal(response.status, 201);
    assert.equal(response.body.number, 1);
  });

  it('allows the name again once the previous ticket is completed', async () => {
    const first = await createTicket({ customerName: 'John Doe' });
    await apiRequest(baseUrl, '/api/branches/1/tickets/next', { method: 'POST' });
    await apiRequest(baseUrl, `/api/tickets/${first.id}/complete`, { method: 'PATCH' });

    const response = await apiRequest(baseUrl, '/api/tickets', {
      method: 'POST',
      body: ticketPayload({ customerName: 'John Doe' }),
    });

    assert.equal(response.status, 201);
    assert.equal(response.body.number, 2);
  });
});

describe('input validation', () => {
  it('rejects non-string and oversized text fields', async () => {
    const response = await apiRequest(baseUrl, '/api/tickets', {
      method: 'POST',
      body: { customerName: 42, serviceType: 'x'.repeat(101), branchId: 1 },
    });

    assert.equal(response.status, 400);
    assert.deepEqual(response.body.details, [
      'customerName must be a string',
      'serviceType must be at most 100 characters',
    ]);
  });

  it('rejects control characters in text fields', async () => {
    const response = await apiRequest(baseUrl, '/api/tickets', {
      method: 'POST',
      body: ticketPayload({ customerName: 'John\u0000Doe' }),
    });

    assert.equal(response.status, 400);
    assert.deepEqual(response.body.details, [
      'customerName must not contain control characters',
    ]);
  });

  it('requires branchId to be a positive integer number, not a string', async () => {
    const asString = await apiRequest(baseUrl, '/api/tickets', {
      method: 'POST',
      body: ticketPayload({ branchId: '1' }),
    });
    const asFraction = await apiRequest(baseUrl, '/api/tickets', {
      method: 'POST',
      body: ticketPayload({ branchId: 1.5 }),
    });

    assert.equal(asString.status, 400);
    assert.deepEqual(asString.body.details, ['branchId must be a positive integer']);
    assert.equal(asFraction.status, 400);
    assert.deepEqual(asFraction.body.details, ['branchId must be a positive integer']);
  });

  it('rejects a body that is not a JSON object', async () => {
    for (const body of [[], null, 'John Doe', 42]) {
      const response = await apiRequest(baseUrl, '/api/tickets', { method: 'POST', body });

      assert.equal(response.status, 400, `body ${JSON.stringify(body)}`);
      assert.equal(response.body.error, 'Request body must be a JSON object');
    }
  });

  it('trims surrounding whitespace before storing', async () => {
    const ticket = await createTicket({ customerName: '  Jane Doe  ', serviceType: ' Cash Deposit ' });

    assert.equal(ticket.customerName, 'Jane Doe');
    assert.equal(ticket.serviceType, 'Cash Deposit');
  });
});

describe('GET /api/branches/:branchId/tickets', () => {
  it('returns only that branch waiting tickets, oldest first', async () => {
    const first = await createTicket({ customerName: 'First' });
    const otherBranch = await createTicket({ customerName: 'Other', branchId: 2 });
    const second = await createTicket({ customerName: 'Second' });

    const response = await apiRequest(baseUrl, '/api/branches/1/tickets');

    assert.equal(response.status, 200);
    assert.deepEqual(
      response.body.map((ticket) => ticket.id),
      [first.id, second.id],
    );
    assert.deepEqual(
      response.body.map((ticket) => ticket.position),
      [1, 2],
    );
    assert.ok(!response.body.some((ticket) => ticket.id === otherBranch.id));
  });

  it('stops returning a ticket once it is called', async () => {
    const first = await createTicket({ customerName: 'First' });
    const second = await createTicket({ customerName: 'Second' });

    await apiRequest(baseUrl, '/api/branches/1/tickets/next', { method: 'POST' });
    const response = await apiRequest(baseUrl, '/api/branches/1/tickets');

    assert.deepEqual(
      response.body.map((ticket) => ticket.id),
      [second.id],
    );
    assert.deepEqual(
      response.body.map((ticket) => ticket.position),
      [1],
      'positions renumber from 1 for the customers still waiting',
    );
  });

  it('rejects an invalid branch id', async () => {
    const response = await apiRequest(baseUrl, '/api/branches/abc/tickets');

    assert.equal(response.status, 400);
    assert.equal(response.body.error, 'branchId must be a positive integer');
  });
});

describe('POST /api/branches/:branchId/tickets/next', () => {
  it('serves the oldest waiting ticket and records calledAt', async () => {
    const first = await createTicket({ customerName: 'First' });
    await createTicket({ customerName: 'Second' });

    const response = await apiRequest(baseUrl, '/api/branches/1/tickets/next', { method: 'POST' });

    assert.equal(response.status, 200);
    assert.equal(response.body.id, first.id);
    assert.equal(response.body.number, first.number);
    assert.equal(response.body.status, 'serving');
    assert.equal(response.body.position, null, 'a serving ticket is no longer in the queue');
    assert.ok(!Number.isNaN(Date.parse(response.body.calledAt)));
  });

  it('moves through the queue without calling a ticket twice', async () => {
    const first = await createTicket({ customerName: 'First' });
    const second = await createTicket({ customerName: 'Second' });

    const firstCall = await apiRequest(baseUrl, '/api/branches/1/tickets/next', { method: 'POST' });
    const secondCall = await apiRequest(baseUrl, '/api/branches/1/tickets/next', { method: 'POST' });
    const thirdCall = await apiRequest(baseUrl, '/api/branches/1/tickets/next', { method: 'POST' });

    assert.equal(firstCall.body.id, first.id);
    assert.equal(secondCall.body.id, second.id);
    assert.equal(thirdCall.status, 404);
  });

  it('returns 404 when the branch has no waiting tickets', async () => {
    const response = await apiRequest(baseUrl, '/api/branches/99/tickets/next', { method: 'POST' });

    assert.equal(response.status, 404);
    assert.match(response.body.error, /no waiting tickets/i);
  });

  it('does not take tickets from another branch', async () => {
    await createTicket({ branchId: 2 });

    const response = await apiRequest(baseUrl, '/api/branches/1/tickets/next', { method: 'POST' });

    assert.equal(response.status, 404);
  });
});

describe('PATCH /api/tickets/:ticketId/complete', () => {
  it('completes a serving ticket and records completedAt', async () => {
    const ticket = await createTicket();
    await apiRequest(baseUrl, '/api/branches/1/tickets/next', { method: 'POST' });

    const response = await apiRequest(baseUrl, `/api/tickets/${ticket.id}/complete`, {
      method: 'PATCH',
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.status, 'completed');
    assert.equal(response.body.position, null);
    assert.ok(!Number.isNaN(Date.parse(response.body.completedAt)));
  });

  it('rejects completing a waiting ticket with 409', async () => {
    const ticket = await createTicket();

    const response = await apiRequest(baseUrl, `/api/tickets/${ticket.id}/complete`, {
      method: 'PATCH',
    });

    assert.equal(response.status, 409);
    assert.match(response.body.error, /cannot be completed/);
  });

  it('rejects completing the same ticket twice', async () => {
    const ticket = await createTicket();
    await apiRequest(baseUrl, '/api/branches/1/tickets/next', { method: 'POST' });

    const first = await apiRequest(baseUrl, `/api/tickets/${ticket.id}/complete`, {
      method: 'PATCH',
    });
    const second = await apiRequest(baseUrl, `/api/tickets/${ticket.id}/complete`, {
      method: 'PATCH',
    });

    assert.equal(first.status, 200);
    assert.equal(second.status, 409);
  });

  it('returns 404 for an unknown ticket', async () => {
    const response = await apiRequest(baseUrl, '/api/tickets/2b0f2c9e-1f1a-4d3b-8f6e-7a5c4d9e2b31/complete', {
      method: 'PATCH',
    });

    assert.equal(response.status, 404);
    assert.match(response.body.error, /not found/);
  });

  it('returns 400 for a malformed ticket id', async () => {
    const response = await apiRequest(baseUrl, '/api/tickets/not-a-uuid/complete', {
      method: 'PATCH',
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.error, 'ticketId must be a valid UUID');
  });

  it('accepts an uppercase ticket id', async () => {
    const ticket = await createTicket();
    await apiRequest(baseUrl, '/api/branches/1/tickets/next', { method: 'POST' });

    const response = await apiRequest(baseUrl, `/api/tickets/${ticket.id.toUpperCase()}/complete`, {
      method: 'PATCH',
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.id, ticket.id);
  });
});
