import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreAnswer, rankPlayers } from '../src/game/scoring.js';
import { withLock, withShared } from '../src/lib/lock.js';
import { generateDraft } from '../src/lib/generate.js';

test('scoring rewards speed and never rewards wrong answers', () => {
  const limitMs = 10000;
  assert.equal(scoreAnswer({ isCorrect: true, responseMs: 0, limitMs }), 1000);
  assert.equal(scoreAnswer({ isCorrect: true, responseMs: 5000, limitMs }), 750);
  assert.equal(scoreAnswer({ isCorrect: true, responseMs: 99999, limitMs }), 500);
  assert.equal(scoreAnswer({ isCorrect: false, responseMs: 0, limitMs }), 0);
});

test('ranking breaks ties by speed and shares equal ranks', () => {
  const ranked = rankPlayers([
    { name: 'c', score: 500, totalMs: 900 },
    { name: 'a', score: 900, totalMs: 500 },
    { name: 'b', score: 500, totalMs: 100 },
    { name: 'd', score: 500, totalMs: 900 },
  ]);
  assert.deepEqual(ranked.map((p) => `${p.name}${p.rank}`), ['a1', 'b2', 'c3', 'd3']);
});

test('lock serialises tasks per key and survives a failure', async () => {
  const log = [];
  const slow = withLock('k', async () => {
    await new Promise((r) => setTimeout(r, 20));
    log.push(1);
    throw new Error('boom');
  });
  const fast = withLock('k', async () => log.push(2));
  await assert.rejects(slow, /boom/);
  await fast;
  assert.deepEqual(log, [1, 2]);
});

test('shared tasks overlap, exclusive tasks wait for them and run alone', async () => {
  const log = [];
  const task = (name, ms) => async () => {
    log.push(`${name}+`);
    await new Promise((r) => setTimeout(r, ms));
    log.push(`${name}-`);
  };
  await Promise.all([
    withShared('rw', task('r1', 20)),
    withShared('rw', task('r2', 5)),
    withLock('rw', task('w', 5)),
    withShared('rw', task('r3', 1)),
  ]);
  assert.deepEqual(log, ['r1+', 'r2+', 'r2-', 'r1-', 'w+', 'w-', 'r3+', 'r3-']);
});

const reply = (text) => async () => ({
  ok: true,
  json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }),
});

test('AI drafts are validated before reaching the teacher', async () => {
  process.env.GEMINI_API_KEY = 'fake';
  const good = JSON.stringify({ questions: [{ text: '2+2?', options: ['3', '4'], correctIndex: 1 }] });
  const draft = await generateDraft({ topic: 'Math', count: 1 }, reply(good));
  assert.equal(draft.questions[0].correctIndex, 1);

  const bad = JSON.stringify({ questions: [{ text: '2+2?', options: ['3', '4'], correctIndex: 7 }] });
  await assert.rejects(generateDraft({ topic: 'Math', count: 1 }, reply(bad)), { status: 502 });
  await assert.rejects(generateDraft({ topic: 'Math', count: 1 }, reply('not json')), { status: 502 });
  await assert.rejects(generateDraft({ topic: '', count: 1 }, reply(good)), { status: 400 });
  delete process.env.GEMINI_API_KEY;
});
