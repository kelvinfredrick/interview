# Queue Management API

REST API for a bank branch queue, built with Node.js and Express. Storage is in memory.

## Getting started

```bash
npm install
npm start       # http://localhost:3000
npm run dev     # restart on file changes
npm test        # node:test suite
```

Set `PORT` to override the default port.

## Endpoints

| Method | Path                                   | Success | Purpose                            |
| ------ | -------------------------------------- | ------- | ---------------------------------- |
| POST   | `/api/tickets`                         | 201     | Create a `waiting` ticket          |
| GET    | `/api/branches/:branchId/tickets`      | 200     | List waiting tickets, oldest first |
| POST   | `/api/branches/:branchId/tickets/next` | 200     | Call the next waiting ticket       |
| PATCH  | `/api/tickets/:ticketId/complete`      | 200     | Complete a `serving` ticket        |

### Create a ticket

```bash
curl -X POST http://localhost:3000/api/tickets \
  -H 'content-type: application/json' \
  -d '{"customerName":"John Doe","serviceType":"Cash Deposit","branchId":1}'
```

```json
{
  "id": "0f7d4f2e-8b8a-4f1a-9a5e-3c1f6d2b7e10",
  "customerName": "John Doe",
  "serviceType": "Cash Deposit",
  "branchId": 1,
  "status": "waiting",
  "createdAt": "2026-12-03T10:15:00.000Z",
  "calledAt": null,
  "completedAt": null
}
```

### Other endpoints

```bash
curl http://localhost:3000/api/branches/1/tickets
curl -X POST http://localhost:3000/api/branches/1/tickets/next
curl -X PATCH http://localhost:3000/api/tickets/<ticketId>/complete
```

### Error responses

Errors are returned as `{ "error": "message" }`, with `details` (an array) when multiple field errors apply.

| Status | When                                                                 |
| ------ | -------------------------------------------------------------------- |
| 400    | Invalid body/route params: missing or blank fields, wrong types, text over 100 chars or with control characters, non-integer `branchId`, malformed UUID, non-object JSON body, malformed JSON |
| 404    | Unknown route, unknown ticket, or no waiting tickets in the branch   |
| 409    | Completing a ticket that is not `serving` (waiting or completed)     |
| 413    | Request body larger than the 100kb JSON limit                        |
| 500    | Unexpected server error                                              |

Validation rules enforced in `src/services/tickets.service.js`:

- `customerName` and `serviceType` must be strings; surrounding whitespace is trimmed, and blank, >100-char, or control-character values are rejected.
- `branchId` in the body must be a positive safe integer (numbers only — `"1"` is rejected). In the route it must be canonical digits (`01`, `+1`, `1.0` are rejected).
- `:ticketId` must be a UUID; matching is case-insensitive.

## Structure

```
index.js                       entry point
src/app.js                     Express app (middleware + routes)
src/server.js                  HTTP listener
src/routes/                    route definitions
src/controllers/               request/response handling
src/services/                  business rules and input validation
src/store/                     in-memory ticket storage
src/middleware/                404 and error handling
src/utils/                     shared helpers
tests/                         automated tests (node:test)
```

Business rules live in `src/services/tickets.service.js`. The store exposes only `addTicket`, `getTicketById`, `getBranchTickets`, and `resetTickets`, so it can be replaced by a database-backed repository without touching the controllers.

## Assumptions

- `branchId` is any positive integer. There is no branch registry to validate against; adding one would be a lookup in `createTicket`.
- No authentication or officer identity is in scope, so any caller can create, call, or complete tickets.
- Storage is in memory and process-local: data is lost on restart and is not shared across instances.
- Ticket lifecycle is strictly `waiting → serving → completed`. Cancellation and re-queuing are out of scope.
- `callNextTicket` is atomic in this single-process implementation because the read-check-write is synchronous with no `await` between steps.

## Discussion

**Preventing two officers from calling the same ticket (PostgreSQL).**
Run the selection and update in one transaction and lock the selected row: `SELECT id FROM tickets WHERE branch_id = $1 AND status = 'waiting' ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED`, then update it to `serving`. `SKIP LOCKED` lets a second officer immediately lock the next row instead of blocking or double-serving. Alternatively use a single `UPDATE ... WHERE id = (SELECT ... FOR UPDATE SKIP LOCKED) RETURNING *` or an optimistic `version` column with a conditional update; either way the database, not the application, arbitrates the race.

**Restricting officers to their branches.**
Authenticate the officer (e.g. JWT or session) and load their assigned `branchId` server-side. Authorize every branch-scoped route against that value (reject 403 on mismatch) rather than trusting `:branchId` from the URL. For multi-branch officers, check membership in an `officer_branches` table. Enforce the same filter in queries so a missing middleware check cannot leak data.

**Notifying a customer-facing display immediately.**
Emit an event when a ticket is called — WebSockets or Server-Sent Events for the display clients, with the payload carrying the ticket number and counter. SSE is a good fit because displays only need one-way updates and it reconnects automatically. For multiple API instances, publish through Redis pub/sub or Postgres `LISTEN/NOTIFY` so every instance pushes to its connected displays.

**Supporting thousands of concurrent users.**
Keep the API stateless and scale it horizontally behind a load balancer; move tickets and queues to PostgreSQL/Redis. Index `(branch_id, status, created_at)`, use `SKIP LOCKED` for calls, and avoid in-process state. Add rate limiting, request timeouts, connection pooling, structured logs/metrics/tracing, and idempotency keys for ticket creation. Push reads to replicas or cache branch queues if listing becomes hot, and run several WebSocket/SSE instances behind sticky routing or a pub/sub fan-out.
# interview
