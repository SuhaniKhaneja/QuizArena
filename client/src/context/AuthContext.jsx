import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { api } from '../api.js';

const AuthContext = createContext(null);
const KEY = 'quizarena.auth';

// sessionStorage keeps each tab separate, so a teacher and students can be tried in one browser.
function load() {
  try {
    return JSON.parse(sessionStorage.getItem(KEY));
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [auth, setAuth] = useState(load);

  const authenticate = useCallback(async (mode, form) => {
    const data = await api(`/auth/${mode}`, { body: form });
    sessionStorage.setItem(KEY, JSON.stringify(data));
    setAuth(data);
  }, []);

  const logout = useCallback(() => {
    sessionStorage.removeItem(KEY);
    setAuth(null);
  }, []);

  // Authenticated requests log out automatically when the token expires.
  const request = useCallback(
    async (path, options) => {
      try {
        return await api(path, { ...options, token: auth?.token });
      } catch (error) {
        if (error.status === 401) logout();
        throw error;
      }
    },
    [auth, logout],
  );

  const value = useMemo(
    () => ({ user: auth?.user, token: auth?.token, authenticate, logout, request }),
    [auth, authenticate, logout, request],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
