// Plays one question with many concurrent students against a running server and
// reports answer latency. The server needs a high AUTH_RATE_LIMIT for sign-ups.
//   BASE_URL=http://localhost:5000 PLAYERS=100 npm run loadtest
import { io } from 'socket.io-client';

const base = process.env.BASE_URL || 'http://localhost:5000';
const count = Number(process.env.PLAYERS) || 100;
const run = Date.now();

async function post(path, body, token) {
  const res = await fetch(`${base}/api${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`${path}: ${data.message}`);
  return data;
}

const register = async (name, role) =>
  (await post('/auth/register', { name, email: `${name}-${run}@load.test`, password: 'password123', role })).token;

async function join(token, code) {
  const socket = io(base, { auth: { token }, transports: ['websocket'], forceNew: true });
  const res = await socket.timeout(30000).emitWithAck('game:join', { code });
  if (!res.ok) throw new Error(res.message);
  return socket;
}

const host = await register('host', 'teacher');
const { quiz } = await post('/quizzes', {
  title: 'Load test',
  questions: [{ text: 'Pick B', options: ['A', 'B'], correctIndex: 1, timeLimitSec: 60 }],
}, host);
const { code } = await post('/sessions', { quizId: quiz._id }, host);
const hostSocket = await join(host, code);

const players = [];
for (let i = 0; i < count; i += 10) {
  const batch = Array.from({ length: Math.min(10, count - i) }, async (_, j) =>
    join(await register(`p${i + j}`, 'student'), code));
  players.push(...(await Promise.all(batch)));
}

const revealed = new Promise((resolve) =>
  hostSocket.on('game:state', (s) => s.status === 'reveal' && resolve(s)));
const started = await hostSocket.emitWithAck('game:advance', { code, expected: { status: 'lobby', index: -1 } });
if (!started.ok) throw new Error(started.message);

const t0 = performance.now();
const results = await Promise.all(players.map(async (socket) => {
  const sent = performance.now();
  // Each student sends the same answer twice, as a double tap would.
  const send = () => socket.timeout(60000).emitWithAck('game:answer', { code, questionIndex: 0, choice: 1 });
  const replies = await Promise.all([send(), send()]);
  return { ms: performance.now() - sent, accepted: replies.filter((r) => r.ok).length };
}));
const state = await revealed;

const times = results.map((r) => r.ms).sort((a, b) => a - b);
const pct = (p) => Math.round(times[Math.ceil(times.length * p) - 1]);
const accepted = results.reduce((sum, r) => sum + r.accepted, 0);
const recorded = state.question.distribution.reduce((a, b) => a + b, 0);
console.log({ players: count, attempts: count * 2, accepted, recorded, p50Ms: pct(0.5), p95Ms: pct(0.95), totalMs: Math.round(performance.now() - t0) });

[hostSocket, ...players].forEach((s) => s.close());
process.exit(accepted === count && recorded === count ? 0 : 1);
