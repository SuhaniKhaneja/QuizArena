import { lazy, Suspense } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import AuthPage from './pages/AuthPage.jsx';
import Home from './pages/Home.jsx';
import Report from './pages/Report.jsx';

// PixiJS is large, so the game screen loads only when needed.
const Game = lazy(() => import('./pages/Game.jsx'));

export default function App() {
  const { user, logout } = useAuth();
  if (!user) return <AuthPage />; // the URL is kept, so a game link still works after login

  return (
    <main>
      <header className="line">
        <Link to="/" className="brand">QuizArena</Link>
        <span>{user.name} ({user.role}) <button className="secondary" onClick={logout}>Log out</button></span>
      </header>
      <Suspense fallback={<p>Loading...</p>}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/game/:code" element={<Game />} />
          <Route path="/report/:code" element={user.role === 'teacher' ? <Report /> : <Navigate to="/" />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </Suspense>
    </main>
  );
}
