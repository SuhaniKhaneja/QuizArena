import { Router } from 'express';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import rateLimit from 'express-rate-limit';
import { User, Quiz, Session, Answer } from '../models/index.js';
import { AppError } from '../lib/errors.js';
import { signToken, requireAuth, requireRole } from '../lib/auth.js';
import { generateDraft } from '../lib/generate.js';

export function createRouter(engine) {
  const router = Router();
  const limiter = (max) =>
    rateLimit({ windowMs: 60_000, limit: max, standardHeaders: 'draft-8', legacyHeaders: false, message: { message: 'Too many requests' } });
  const authLimit = limiter(Number(process.env.AUTH_RATE_LIMIT) || 20);
  const publicUser = (u) => ({ id: u.id, name: u.name, role: u.role });

  router.get('/health', (req, res) => res.json({ status: 'ok' }));

  router.post('/auth/register', authLimit, async (req, res) => {
    const { name, email, password, role } = req.body ?? {};
    if (typeof password !== 'string' || password.length < 8 || password.length > 72) {
      throw new AppError(400, 'Password must be 8 to 72 characters');
    }
    // Open teacher sign-up keeps the demo simple; a real school would invite teachers.
    const user = await User.create({ name, email, role, passwordHash: await bcrypt.hash(password, 10) });
    res.status(201).json({ token: signToken(user), user: publicUser(user) });
  });

  router.post('/auth/login', authLimit, async (req, res) => {
    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string') {
      throw new AppError(400, 'Email and password are required');
    }
    const user = await User.findOne({ email: email.toLowerCase().trim() }).select('+passwordHash');
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      throw new AppError(401, 'Invalid credentials');
    }
    res.json({ token: signToken(user), user: publicUser(user) });
  });

  router.get('/auth/me', requireAuth, (req, res) => res.json({ user: req.user }));

  const teacher = [requireAuth, requireRole('teacher')];
  const quizInput = (body = {}) => ({ title: body.title, questions: body.questions });
  const checkId = (id) => {
    if (!mongoose.isValidObjectId(id)) throw new AppError(400, 'Invalid id');
    return id;
  };

  router.get('/quizzes', teacher, async (req, res) => {
    res.json({ quizzes: await Quiz.find({ owner: req.user.id }).sort({ createdAt: -1 }).limit(100).lean() });
  });

  router.post('/quizzes', teacher, async (req, res) => {
    res.status(201).json({ quiz: await Quiz.create({ ...quizInput(req.body), owner: req.user.id }) });
  });

  router.post('/quizzes/generate', teacher, limiter(5), async (req, res) => {
    res.json({ draft: await generateDraft(req.body ?? {}) });
  });

  router.delete('/quizzes/:id', teacher, async (req, res) => {
    const quiz = await Quiz.findOneAndDelete({ _id: checkId(req.params.id), owner: req.user.id });
    if (!quiz) throw new AppError(404, 'Quiz not found');
    res.status(204).end();
  });

  router.post('/sessions', teacher, async (req, res) => {
    const session = await engine.createSession(req.user.id, req.body?.quizId);
    res.status(201).json({ code: session.code });
  });

  router.get('/sessions', teacher, async (req, res) => {
    const sessions = await Session.find({ host: req.user.id })
      .select('code title status createdAt')
      .sort({ createdAt: -1 })
      .limit(20)
      .lean();
    res.json({ sessions });
  });

  // Per-question accuracy and speed, so a teacher can see what to re-teach.
  router.get('/sessions/:code/report', teacher, async (req, res) => {
    const session = await engine.findSession(req.params.code);
    if (String(session.host) !== req.user.id) throw new AppError(403, 'Not your game');
    if (session.status !== 'finished') throw new AppError(409, 'The game is still running');
    const countByQuestion = (match) =>
      Answer.aggregate([
        { $match: { session: session._id, ...match } },
        { $group: { _id: '$questionIndex', count: { $sum: 1 }, totalMs: { $sum: '$responseMs' } } },
      ]);
    const [all, right] = await Promise.all([countByQuestion({}), countByQuestion({ isCorrect: true })]);
    const byIndex = new Map(all.map((s) => [s._id, s]));
    const correct = new Map(right.map((s) => [s._id, s.count]));
    res.json({
      title: session.title,
      questions: session.questions.map((q, i) => {
        const s = byIndex.get(i);
        return {
          text: q.text,
          answers: s?.count ?? 0,
          accuracy: s ? Math.round(((correct.get(i) ?? 0) / s.count) * 100) : null,
          avgSeconds: s ? Math.round(s.totalMs / s.count / 100) / 10 : null,
        };
      }),
    });
  });

  return router;
}
