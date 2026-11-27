# QuizArena

Real-time multiplayer classroom quizzes. A teacher writes (or AI-drafts) a quiz and hosts
a game; students join with a code, answer against a server clock and race up a live
leaderboard.

**Stack:** MongoDB, Mongoose, Express 5, React (Context + useReducer), Node.js, Socket.io,
PixiJS, Gemini API (optional), Docker, GitHub Actions.

## Design

    React ── REST (accounts, quizzes, reports) ──> Express ──┐
      └──── Socket.io (join, advance, answer) ──> Game engine ┴─> MongoDB

| Problem | Approach |
|---|---|
| Students cheating | Server owns timing and scoring; the correct option is sent only after a question closes |
| Double taps and retries | Unique index on (session, user, question) |
| Host double click or stale tab | Advance must name the state it expects, otherwise 409 |
| Answers racing the question close | Readers/writer lock: answers run together, closing runs alone |
| Refresh or dropped network | Client rejoins on every connect and receives its current state |
| Server restart mid-question | Deadlines are stored; timers are re-armed on boot |
| Quiz edited during a game | The session stores a snapshot of the questions |
| Bad AI output | Validated against the quiz schema; the teacher reviews before saving |
| Scores drifting from answers | Leaderboard is aggregated from answers, never stored separately |

## Run locally
Needs Node.js 22+ and MongoDB (Atlas free cluster or local).

    cd server
    npm install
    Copy-Item .env.example .env     # PowerShell; then edit the values
    npm run dev

    cd client                       # second terminal
    npm install
    npm run dev

Open http://localhost:5173. Register a teacher in one tab and a student in another.

## Test
    cd server
    $env:TEST_MONGODB_URI="<throwaway database; it gets dropped>"
    npm test

Without `TEST_MONGODB_URI` the end-to-end tests are skipped.

## Load test
Start the server with `AUTH_RATE_LIMIT=10000` against a throwaway database, then:

    $env:PLAYERS="100"; npm run loadtest

It checks that every student's duplicate submission is stored once and prints latency.

## Deploy
One service serves API and client. Build with the Dockerfile, or on a Node host:
build command `cd client && npm ci && npm run build && cd ../server && npm ci`,
start command `node server/src/server.js`. Set `MONGODB_URI`, `JWT_SECRET`,
`CLIENT_ORIGIN` (the public URL) and `TRUST_PROXY=1` behind a proxy.

## Limitations
- One server instance only: the lock and timers live in memory. Scaling out needs the
  Socket.io Redis adapter plus a distributed lock or transactions.
- Each state change recomputes the leaderboard, and each join broadcasts it; cost grows
  with class size.
- Anyone can register as a teacher.
- The token is kept in sessionStorage, readable by script if there is an XSS bug.
- No refresh tokens; no quiz editing after save.
