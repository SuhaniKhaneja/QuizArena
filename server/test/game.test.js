// End-to-end over real HTTP and Socket.io. Needs TEST_MONGODB_URI (a throwaway database).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { io as connect } from 'socket.io-client';
import { createApp } from '../src/app.js';
import { Answer } from '../src/models/index.js';

const uri = process.env.TEST_MONGODB_URI;
const options = { skip: !uri && 'TEST_MONGODB_URI not set', timeout: 30000 };
process.env.JWT_SECRET = 'test-secret-that-is-long-enough-123456';
process.env.AUTH_RATE_LIMIT = '1000';

let ctx;
let base;
const sockets = [];

before(async () => {
  if (!uri) return;
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  ctx = createApp();
  await new Promise((r) => ctx.server.listen(0, r));
  base = `http://127.0.0.1:${ctx.server.address().port}`;
});

after(async () => {
  if (!uri) return;
  sockets.forEach((s) => s.close());
  ctx.engine.shutdown();
  await ctx.io.close();
  await mongoose.disconnect();
});

async function call(path, { token, body, method = body ? 'POST' : 'GET' } = {}) {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: res.status === 204 ? null : await res.json() };
}

async function account(name, role) {
  const res = await call('/auth/register', { body: { name, email: `${name}@x.com`, password: 'password123', role } });
  assert.equal(res.status, 201);
  return res.body.token;
}

function client(token) {
  const socket = connect(base, { auth: { token }, transports: ['websocket'], forceNew: true });
  sockets.push(socket);
  const emit = (event, payload) => socket.timeout(5000).emitWithAck(event, payload);
  return { socket, emit };
}

const question = { text: 'Capital of France?', options: ['Rome', 'Paris'], correctIndex: 1, timeLimitSec: 5 };

async function newGame(teacher, questions = [question, question]) {
  const quiz = await call('/quizzes', { token: teacher, body: { title: 'Geo', questions } });
  const session = await call('/sessions', { token: teacher, body: { quizId: quiz.body.quiz._id } });
  return session.body.code;
}

test('full game: secrecy, duplicates, permissions, reconnect and report', options, async () => {
  const [t, a, b, outsider] = await Promise.all([
    account('teacher', 'teacher'), account('asha', 'student'), account('bela', 'student'), account('omar', 'student'),
  ]);
  assert.equal((await call('/quizzes', { token: a })).status, 403);

  const code = await newGame(t);
  const [host, asha, bela, omar] = [t, a, b, outsider].map(client);
  const states = [];
  asha.socket.on('game:state', (s) => states.push(s));
  for (const c of [host, asha, bela]) assert.ok((await c.emit('game:join', { code })).ok);

  const lobby = { status: 'lobby', index: -1 };
  assert.equal((await asha.emit('game:advance', { code, expected: lobby })).status, 403);

  // A double click must start exactly one question.
  const clicks = await Promise.all([1, 2].map(() => host.emit('game:advance', { code, expected: lobby })));
  assert.deepEqual(clicks.map((c) => c.ok).sort(), [false, true]);

  const live = states.at(-1);
  assert.equal(live.status, 'question');
  assert.equal(live.question.correctIndex, undefined);

  assert.equal((await omar.emit('game:answer', { code, questionIndex: 0, choice: 1 })).status, 403);
  assert.equal((await asha.emit('game:answer', { code, questionIndex: 0, choice: 9 })).status, 400);

  // Twenty simultaneous submissions from one student store exactly one answer.
  const burst = await Promise.all(
    Array.from({ length: 20 }, () => asha.emit('game:answer', { code, questionIndex: 0, choice: 1 })),
  );
  assert.equal(burst.filter((r) => r.ok).length, 1);
  assert.equal(await Answer.countDocuments(), 1);

  // A reconnecting student gets their own answer back, but not the solution.
  const again = client(a);
  const resumed = await again.emit('game:join', { code });
  assert.equal(resumed.data.myAnswer.choice, 1);
  assert.equal(resumed.data.question.correctIndex, undefined);
  assert.equal(resumed.data.leaderboard.every((p) => p.score === 0), true);

  // The last answer closes the question automatically.
  assert.ok((await bela.emit('game:answer', { code, questionIndex: 0, choice: 0 })).ok);
  const view = (await host.emit('game:join', { code })).data;
  assert.equal(view.status, 'reveal');
  assert.deepEqual(view.question.distribution, [1, 1]);
  assert.equal(view.leaderboard[0].name, 'asha');
  assert.ok(view.leaderboard[0].score >= 500);
  assert.equal(view.leaderboard[1].score, 0);

  assert.equal((await bela.emit('game:answer', { code, questionIndex: 0, choice: 1 })).status, 409);
  assert.equal((await call(`/sessions/${code}/report`, { token: t })).status, 409);

  for (const expected of [{ status: 'reveal', index: 0 }, { status: 'question', index: 1 }, { status: 'reveal', index: 1 }]) {
    assert.ok((await host.emit('game:advance', { code, expected })).ok);
  }
  const report = await call(`/sessions/${code}/report`, { token: t });
  assert.equal(report.body.questions[0].accuracy, 50);
  assert.equal(report.body.questions[1].accuracy, null);
});

test('the server timer closes a question, including after a restart', options, async () => {
  const t = await account('timer', 'teacher');
  const code = await newGame(t, [question]);
  const host = client(t);
  await host.emit('game:join', { code });
  await host.emit('game:advance', { code, expected: { status: 'lobby', index: -1 } });

  ctx.engine.shutdown(); // simulate losing in-memory timers
  assert.equal(await ctx.engine.recover(), 1);
  const state = await new Promise((resolve) => host.socket.once('game:state', resolve));
  assert.equal(state.status, 'reveal');
});

test('socket handshake rejects a bad token', options, async () => {
  const { socket } = client('nope');
  const error = await new Promise((resolve) => socket.once('connect_error', resolve));
  assert.match(error.message, /token/i);
});
