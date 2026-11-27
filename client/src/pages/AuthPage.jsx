import { useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';

export default function AuthPage() {
  const { authenticate } = useAuth();
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'student' });
  const [error, setError] = useState('');
  const registering = mode === 'register';
  const change = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError('');
    try {
      await authenticate(mode, form);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <main className="narrow">
      <h1>QuizArena</h1>
      <p className="muted">Live classroom quiz races.</p>
      <form className="card" onSubmit={submit}>
        <h2>{registering ? 'Create account' : 'Log in'}</h2>
        {registering && (
          <>
            <input name="name" aria-label="Name" placeholder="Name" maxLength={40} value={form.name} onChange={change} required />
            <select name="role" aria-label="Role" value={form.role} onChange={change}>
              <option value="student">Student</option>
              <option value="teacher">Teacher</option>
            </select>
          </>
        )}
        <input type="email" name="email" aria-label="Email" placeholder="Email" value={form.email} onChange={change} required />
        <input type="password" name="password" aria-label="Password" placeholder="Password (8+ characters)" minLength={8} maxLength={72} value={form.password} onChange={change} required />
        {error && <p className="error" role="alert">{error}</p>}
        <button>{registering ? 'Register' : 'Log in'}</button>
        <button type="button" className="secondary" onClick={() => { setMode(registering ? 'login' : 'register'); setError(''); }}>
          {registering ? 'I have an account' : 'Create an account'}
        </button>
      </form>
    </main>
  );
}
