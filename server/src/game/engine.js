// The server is the only authority on game state, timing and scores.
import { randomInt } from 'node:crypto';
import mongoose from 'mongoose';
import { Quiz, Session, Participant, Answer } from '../models/index.js';
import { AppError } from '../lib/errors.js';
import { withLock, withShared } from '../lib/lock.js';
import { scoreAnswer, rankPlayers } from './scoring.js';

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no look-alike characters
const newCode = () => Array.from({ length: 6 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');
const oid = (id) => new mongoose.Types.ObjectId(String(id));

export function createEngine({ onState = () => {}, onProgress = () => {} } = {}) {
  const timers = new Map();

  async function findSession(code) {
    if (typeof code !== 'string') throw new AppError(400, 'Invalid game code');
    const session = await Session.findOne({ code: code.toUpperCase() });
    if (!session) throw new AppError(404, 'Game not found');
    return session;
  }

  async function createSession(hostId, quizId) {
    if (!mongoose.isValidObjectId(quizId)) throw new AppError(400, 'Invalid quiz id');
    const quiz = await Quiz.findOne({ _id: quizId, owner: hostId }).lean();
    if (!quiz) throw new AppError(404, 'Quiz not found');

    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        return await Session.create({ code: newCode(), host: hostId, title: quiz.title, questions: quiz.questions });
      } catch (error) {
        if (error.code !== 11000) throw error; // retry only on a code collision
      }
    }
    throw new AppError(503, 'Could not allocate a game code');
  }

  async function leaderboard(session) {
    const [players, totals] = await Promise.all([
      Participant.find({ session: session._id }).lean(),
      Answer.aggregate([
        // Only closed questions count, so live scores cannot reveal the answer.
        {
          $match: {
            session: oid(session._id),
            questionIndex: { $lte: session.status === 'question' ? session.currentIndex - 1 : session.currentIndex },
          },
        },
        { $group: { _id: '$user', score: { $sum: '$points' }, totalMs: { $sum: '$responseMs' } } },
      ]),
    ]);
    const byUser = new Map(totals.map((t) => [String(t._id), t]));
    return rankPlayers(
      players.map((p) => ({
        userId: String(p.user),
        name: p.name,
        score: byUser.get(String(p.user))?.score ?? 0,
        totalMs: byUser.get(String(p.user))?.totalMs ?? 0,
      })),
    );
  }

  // State that is safe to broadcast: the correct option appears only after the question closes.
  async function publicState(session) {
    const state = {
      code: session.code,
      title: session.title,
      status: session.status,
      currentIndex: session.currentIndex,
      totalQuestions: session.questions.length,
      endsAt: session.endsAt?.getTime() ?? null,
      serverNow: Date.now(),
      leaderboard: await leaderboard(session),
      question: null,
    };
    const q = session.questions[session.currentIndex];
    if (q && (session.status === 'question' || session.status === 'reveal')) {
      state.question = { text: q.text, options: [...q.options], timeLimitSec: q.timeLimitSec };
      if (session.status === 'reveal') {
        const answers = await Answer.find({ session: session._id, questionIndex: session.currentIndex }).lean();
        state.question.correctIndex = q.correctIndex;
        state.question.distribution = q.options.map((_, i) => answers.filter((a) => a.choice === i).length);
      }
    }
    return state;
  }

  // State for one user, including their own answer (needed after a refresh or reconnect).
  async function viewFor(session, userId) {
    const isHost = String(session.host) === String(userId);
    if (!isHost && !(await Participant.exists({ session: session._id, user: userId }))) {
      throw new AppError(403, 'You are not part of this game');
    }
    const mine =
      session.currentIndex >= 0
        ? await Answer.findOne({ session: session._id, user: userId, questionIndex: session.currentIndex }).lean()
        : null;
    return {
      ...(await publicState(session)),
      isHost,
      myAnswer: mine ? { questionIndex: mine.questionIndex, choice: mine.choice } : null,
    };
  }

  const broadcast = async (session) => onState(session.code, await publicState(session));

  function clearTimer(code) {
    clearTimeout(timers.get(code));
    timers.delete(code);
  }

  function schedule(session) {
    clearTimer(session.code);
    const { code, currentIndex } = session;
    const delay = Math.max(session.endsAt.getTime() - Date.now(), 0);
    timers.set(
      code,
      setTimeout(() => {
        withLock(code, async () => {
          const fresh = await findSession(code);
          if (fresh.status === 'question' && fresh.currentIndex === currentIndex) await reveal(fresh);
        }).catch((error) => console.error(`Timer failed for ${code}:`, error));
      }, delay),
    );
  }

  // Call only while holding the session lock.
  async function reveal(session) {
    clearTimer(session.code);
    session.status = 'reveal';
    session.endsAt = undefined;
    await session.save();
    await broadcast(session);
  }

  async function join(code, user) {
    const key = String(code).toUpperCase();
    return withLock(key, async () => {
      const session = await findSession(key);
      if (String(session.host) !== String(user.id)) {
        if (user.role !== 'student') throw new AppError(403, 'Only students can join as players');
        const already = await Participant.exists({ session: session._id, user: user.id });
        if (!already) {
          if (session.status === 'finished') throw new AppError(409, 'This game has ended');
          await Participant.updateOne(
            { session: session._id, user: user.id },
            { $setOnInsert: { name: user.name } },
            { upsert: true },
          );
          await broadcast(session);
        }
      }
      return viewFor(session, user.id);
    });
  }

  // `expected` is what the host's screen showed. A double click or a stale tab
  // therefore cannot skip a question.
  async function advance(code, userId, expected = {}) {
    const key = String(code).toUpperCase();
    return withLock(key, async () => {
      const session = await findSession(key);
      if (String(session.host) !== String(userId)) throw new AppError(403, 'Only the host can control the game');
      if (expected.status !== session.status || expected.index !== session.currentIndex) {
        throw new AppError(409, 'The game has already moved on');
      }
      if (session.status === 'finished') throw new AppError(409, 'This game has ended');
      if (session.status === 'question') return reveal(session);

      const next = session.currentIndex + 1;
      if (next >= session.questions.length) {
        session.status = 'finished';
        await session.save();
      } else {
        session.status = 'question';
        session.currentIndex = next;
        session.startedAt = new Date();
        session.endsAt = new Date(Date.now() + session.questions[next].timeLimitSec * 1000);
        await session.save();
        schedule(session);
      }
      await broadcast(session);
    });
  }

  async function submit(code, userId, { questionIndex, choice } = {}) {
    const receivedAt = Date.now(); // measured on arrival, before waiting for the lock
    const key = String(code).toUpperCase();
    // Answers share the lock, so students do not queue behind each other. Closing a
    // question is exclusive, so no answer can land while results are being computed.
    const result = await withShared(key, async () => {
      const session = await findSession(key);
      if (!(await Participant.exists({ session: session._id, user: userId }))) {
        throw new AppError(403, 'Join the game before answering');
      }
      if (session.status !== 'question' || questionIndex !== session.currentIndex) {
        throw new AppError(409, 'This question is closed');
      }
      if (receivedAt > session.endsAt.getTime()) throw new AppError(409, 'Time is up');

      const q = session.questions[questionIndex];
      if (!Number.isInteger(choice) || choice < 0 || choice >= q.options.length) {
        throw new AppError(400, 'Invalid choice');
      }
      const responseMs = Math.max(receivedAt - session.startedAt.getTime(), 0);
      const isCorrect = choice === q.correctIndex;
      try {
        await Answer.create({
          session: session._id,
          user: userId,
          questionIndex,
          choice,
          isCorrect,
          responseMs,
          points: scoreAnswer({ isCorrect, responseMs, limitMs: q.timeLimitSec * 1000 }),
        });
      } catch (error) {
        if (error.code === 11000) throw new AppError(409, 'You already answered');
        throw error;
      }

      const [answered, players] = await Promise.all([
        Answer.countDocuments({ session: session._id, questionIndex }),
        Participant.countDocuments({ session: session._id }),
      ]);
      onProgress(session.code, { questionIndex, answered, players });
      return { everyoneAnswered: answered >= players };
    });

    if (result.everyoneAnswered) {
      // Re-check under the exclusive lock: another request may have closed it already.
      await withLock(key, async () => {
        const session = await findSession(key);
        if (session.status === 'question' && session.currentIndex === questionIndex) await reveal(session);
      });
    }
    return { questionIndex, choice };
  }

  // After a restart, re-arm timers from the deadlines stored in the database.
  async function recover() {
    const live = await Session.find({ status: 'question' });
    live.forEach(schedule);
    return live.length;
  }

  const shutdown = () => [...timers.keys()].forEach(clearTimer);

  return { createSession, findSession, join, advance, submit, viewFor, recover, shutdown };
}
