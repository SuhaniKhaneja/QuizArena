import { useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';

const blank = () => ({ text: '', options: ['', '', '', ''], correctIndex: 0, timeLimitSec: 20 });

export default function QuizEditor({ onSaved }) {
  const { request } = useAuth();
  const [title, setTitle] = useState('');
  const [questions, setQuestions] = useState(() => [{ ...blank(), key: crypto.randomUUID() }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const update = (key, change) => setQuestions((qs) => qs.map((q) => (q.key === key ? { ...q, ...change } : q)));
  const withKey = (q) => ({ ...q, key: crypto.randomUUID() });

  async function run(task) {
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const draft = () => run(async () => {
    const { draft: d } = await request('/quizzes/generate', { body: { topic: title, count: 5 } });
    setQuestions(d.questions.map(withKey));
  });

  const save = (e) => {
    e.preventDefault();
    run(async () => {
      await request('/quizzes', { body: { title, questions: questions.map(({ key, ...q }) => q) } });
      setTitle('');
      setQuestions([withKey(blank())]);
      onSaved();
    });
  };

  return (
    <form className="card" onSubmit={save}>
      <h2>New quiz</h2>
      <div className="row">
        <input aria-label="Quiz title" placeholder="Title or topic" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} required />
        <button type="button" className="secondary" disabled={busy || !title.trim()} onClick={draft}>Draft with AI (replaces questions)</button>
      </div>
      {questions.map((q, n) => (
        <fieldset key={q.key}>
          <legend>Question {n + 1}</legend>
          <input aria-label={`Question ${n + 1}`} placeholder="Question" value={q.text} onChange={(e) => update(q.key, { text: e.target.value })} required />
          {q.options.map((option, i) => (
            <div className="row" key={i}>
              <input type="radio" name={q.key} aria-label={`Option ${i + 1} is correct`} checked={q.correctIndex === i} onChange={() => update(q.key, { correctIndex: i })} />
              <input aria-label={`Question ${n + 1} option ${i + 1}`} placeholder={`Option ${i + 1}`} value={option} onChange={(e) => update(q.key, { options: q.options.map((o, j) => (j === i ? e.target.value : o)) })} required />
            </div>
          ))}
          <label className="row">Seconds
            <input type="number" min={5} max={120} value={q.timeLimitSec} onChange={(e) => update(q.key, { timeLimitSec: Number(e.target.value) })} />
          </label>
          {questions.length > 1 && (
            <button type="button" className="secondary" onClick={() => setQuestions((qs) => qs.filter((x) => x.key !== q.key))}>Remove</button>
          )}
        </fieldset>
      ))}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row">
        <button type="button" className="secondary" disabled={questions.length >= 50} onClick={() => setQuestions((qs) => [...qs, withKey(blank())])}>Add question</button>
        <button disabled={busy}>Save quiz</button>
      </div>
    </form>
  );
}
