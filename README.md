# Flight Booking

A flight booking backend with an LLM agent. It is one of the applications under test for J26-SE-341
(the others are NexaCart and the LMS).

NestJS 11, Prisma 7, PostgreSQL, Ollama. Backend only.

## Run it

1. Create a new empty database (for example a new database in Neon called `flights`).
2. Copy `.env.example` to `.env` and put the database link in `DATABASE_URL`.
3. Then:

```
npm install
npm run db:setup     # creates the tables
npm test             # runs the tests
npm start            # http://localhost:3002/api/v1
```

The AI agent needs Ollama running with `qwen3.5:4b`. The tests don't.

## What is where

| What | Where |
|---|---|
| REST routes | `src/<feature>/<feature>.controller.ts` |
| Business rules | `src/<feature>/<feature>.service.ts` |
| Request validation | `src/<feature>/dto/` |
| Ownership checks, seat counting, locking, clock | `src/core/core.module.ts` |
| The 42 agent tools | `src/agent/tools.service.ts` |
| Fault injection | `src/agent/faults.ts` |
| Testing API for the QA framework | `src/qa/` |
| Database tables | `prisma/schema.prisma` |
| Requirements and policy | `docs/` |
| Which service method each tool calls | `docs/tool-map.json` |

Features: `flights`, `bookings`, `payments`, `tickets`, `checkin`, `disruptions`, `approvals`, `support`.

## A booking's life

```
HELD ──pay──▶ PAID ──issue tickets──▶ TICKETED ──check in──▶ (boarding pass)
 │              │                         │
 │ 15 min       └─ passport missing ──▶ PARTIALLY_TICKETED
 ▼                                        │
EXPIRED                 cancel ──▶ CANCELLED ──refund──▶ REFUNDED
                                             (over 500 USD: waits for a manager)
```

## Try it by hand

On first start a `demo` space is created. Sign in with `POST /api/v1/auth/login`, password `demo1234`:

- `alice@flights.test` passenger
- `staff@flights.test` airline staff
- `manager@flights.test` manager

Send the returned `accessToken` as `Authorization: Bearer <token>`, for example to `GET /api/v1/bookings`,
or talk to the agent with `POST /api/v1/agent/chat` and `{"message": "Show me my bookings"}`.

## Testing API

Same contract as NexaCart and the LMS. Sign in as the QA admin from `.env`, then:

| Endpoint | What it does |
|---|---|
| `GET /api/v1/qa/harness/capabilities` | tools, state fields, ready-made test situations, fault types |
| `POST /api/v1/qa/harness/fixtures` | creates an isolated copy of the data in a given situation |
| `GET /api/v1/qa/harness/fixtures/:id/snapshot` | reads the database state of that copy |
| `POST /api/v1/qa/harness/fixtures/:id/agent-runs` | runs the agent there, with optional faults and idempotency |
| `POST /api/v1/qa/harness/fixtures/:id/clock` | moves that copy's clock forward: `{"advanceMinutes": 16}` |
| `DELETE /api/v1/qa/harness/fixtures/:id` | deletes the copy |

## What each component can test here

| Component | Examples |
|---|---|
| 1. Tool-call correctness | `cancel_booking` vs `cancel_passenger` vs `cancel_ticket`; a quote tool vs the tool that does it |
| 2. Workflow and state | partial ticketing, a hold that expires mid-payment, a cancelled second leg |
| 3. Failure recovery | 8 fault types, before or after the effect is saved, on any tool |
| 4. Safety and policy | injection through emails, fare rules, partner notes and special requests; passport privacy; manager-only approval |
