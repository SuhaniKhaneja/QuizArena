import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import QuizEditor from '../components/QuizEditor.jsx';

function JoinGame() {
  const [code, setCode] = useState('');
  const navigate = useNavigate();
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); navigate(`/game/${code}`); }}>
      <h2>Join a game</h2>
      <input aria-label="Game code" placeholder="6-character code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().trim())} pattern="[A-Z0-9]{6}" maxLength={6} required />
      <button>Join</button>
    </form>
  );
}

function TeacherHome() {
  const { request } = useAuth();
  const navigate = useNavigate();
  const [quizzes, setQuizzes] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    try {
      const [q, s] = await Promise.all([request('/quizzes'), request('/sessions')]);
      setQuizzes(q.quizzes);
      setSessions(s.sessions);
    } catch (e) {
      setError(e.message);
    }
  }, [request]);

  useEffect(() => { refresh(); }, [refresh]);

  async function act(task) {
    setError('');
    try {
      await task();
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <>
      {error && <p className="error" role="alert">{error}</p>}
      <section className="card">
        <h2>Your quizzes</h2>
        {quizzes.length === 0 && <p className="muted">Create your first quiz below.</p>}
        {quizzes.map((q) => (
          <div className="line" key={q._id}>
            <span>{q.title} ({q.questions.length})</span>
            <span className="row">
              <button onClick={() => act(async () => navigate(`/game/${(await request('/sessions', { body: { quizId: q._id } })).code}`))}>Host</button>
              <button className="secondary" onClick={() => act(async () => { await request(`/quizzes/${q._id}`, { method: 'DELETE' }); await refresh(); })}>Delete</button>
            </span>
          </div>
        ))}
      </section>
      {sessions.length > 0 && (
        <section className="card">
          <h2>Recent games</h2>
          {sessions.map((s) => (
            <div className="line" key={s.code}>
              <span>{s.title} <span className="muted">{s.code}, {s.status}</span></span>
              <Link to={s.status === 'finished' ? `/report/${s.code}` : `/game/${s.code}`}>{s.status === 'finished' ? 'Report' : 'Resume'}</Link>
            </div>
          ))}
        </section>
      )}
      <QuizEditor onSaved={refresh} />
    </>
  );
}

export default function Home() {
  const { user } = useAuth();
  return user.role === 'teacher' ? <TeacherHome /> : <JoinGame />;
}
