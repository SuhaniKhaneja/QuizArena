import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const ref = (name) => ({ type: Schema.Types.ObjectId, ref: name, required: true });

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 40 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, match: /^\S+@\S+\.\S+$/ },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ['teacher', 'student'], required: true },
  },
  { timestamps: true },
);

// Questions are embedded: they are always read together with their quiz.
const questionSchema = new Schema(
  {
    text: { type: String, required: true, trim: true, maxlength: 300 },
    options: {
      type: [{ type: String, required: true, trim: true, maxlength: 120 }],
      validate: [(v) => v.length >= 2 && v.length <= 4, 'A question needs 2 to 4 options'],
    },
    correctIndex: {
      type: Number,
      required: true,
      validate: {
        validator(value) {
          return Number.isInteger(value) && value >= 0 && value < this.options.length;
        },
        message: 'correctIndex must point to an option',
      },
    },
    timeLimitSec: { type: Number, default: 20, min: 5, max: 120 },
  },
  { _id: false },
);

const quizSchema = new Schema(
  {
    owner: ref('User'),
    title: { type: String, required: true, trim: true, maxlength: 100 },
    questions: {
      type: [questionSchema],
      validate: [(v) => v.length >= 1 && v.length <= 50, 'A quiz needs 1 to 50 questions'],
    },
  },
  { timestamps: true },
);
quizSchema.index({ owner: 1, createdAt: -1 });

// A session keeps a snapshot of the questions, so editing a quiz cannot change a live game.
const sessionSchema = new Schema(
  {
    code: { type: String, required: true, unique: true },
    host: ref('User'),
    title: { type: String, required: true },
    questions: [questionSchema],
    status: { type: String, enum: ['lobby', 'question', 'reveal', 'finished'], default: 'lobby' },
    currentIndex: { type: Number, default: -1 },
    startedAt: Date,
    endsAt: Date,
  },
  { timestamps: true },
);
sessionSchema.index({ status: 1 });
sessionSchema.index({ host: 1, createdAt: -1 });

const participantSchema = new Schema({
  session: ref('Session'),
  user: ref('User'),
  name: { type: String, required: true },
});
participantSchema.index({ session: 1, user: 1 }, { unique: true });

const answerSchema = new Schema(
  {
    session: ref('Session'),
    user: ref('User'),
    questionIndex: { type: Number, required: true },
    choice: { type: Number, required: true },
    isCorrect: { type: Boolean, required: true },
    points: { type: Number, required: true },
    responseMs: { type: Number, required: true },
  },
  { timestamps: true },
);
// The database itself guarantees one answer per student per question.
answerSchema.index({ session: 1, user: 1, questionIndex: 1 }, { unique: true });
answerSchema.index({ session: 1, questionIndex: 1 });

export const User = model('User', userSchema);
export const Quiz = model('Quiz', quizSchema);
export const Session = model('Session', sessionSchema);
export const Participant = model('Participant', participantSchema);
export const Answer = model('Answer', answerSchema);
