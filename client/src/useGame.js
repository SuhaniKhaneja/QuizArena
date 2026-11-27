import { useCallback, useEffect, useReducer, useRef } from 'react';
import { io } from 'socket.io-client';
import { useAuth } from './context/AuthContext.jsx';

const initial = { game: null, myChoice: null, progress: null, connected: false, error: '', offset: 0 };

// All live-game state changes go through this reducer.
function reducer(state, action) {
  switch (action.type) {
    case 'connected':
      return { ...state, connected: action.value };
    case 'state': {
      const game = { ...state.game, ...action.game };
      const changed = game.currentIndex !== state.game?.currentIndex;
      const mine = action.game.myAnswer;
      return {
        ...state,
        game,
        offset: game.serverNow - Date.now(), // corrects a wrong device clock
        myChoice: mine !== undefined ? (mine?.choice ?? null) : changed ? null : state.myChoice,
        progress: changed ? null : state.progress,
        error: '',
      };
    }
    case 'progress':
      // Updates can arrive out of order, so the count only moves forward.
      return action.progress.questionIndex === state.game?.currentIndex &&
        action.progress.answered >= (state.progress?.answered ?? 0)
        ? { ...state, progress: action.progress }
        : state;
    case 'answered':
      return action.questionIndex === state.game?.currentIndex ? { ...state, myChoice: action.choice } : state;
    case 'error':
      return { ...state, error: action.message };
    default:
      return state;
  }
}

export function useGame(code) {
  const { token } = useAuth();
  const [state, dispatch] = useReducer(reducer, initial);
  const socketRef = useRef(null);

  useEffect(() => {
    const socket = io({ auth: { token } });
    socketRef.current = socket;

    // Runs on every (re)connection, so the client always resynchronises.
    socket.on('connect', async () => {
      dispatch({ type: 'connected', value: true });
      try {
        const res = await socket.timeout(8000).emitWithAck('game:join', { code });
        dispatch(res.ok ? { type: 'state', game: res.data } : { type: 'error', message: res.message });
      } catch {
        dispatch({ type: 'error', message: 'The server did not respond. Refresh to retry.' });
      }
    });
    socket.on('disconnect', () => dispatch({ type: 'connected', value: false }));
    socket.on('connect_error', (e) => dispatch({ type: 'error', message: e.message }));
    socket.on('game:state', (game) => dispatch({ type: 'state', game }));
    socket.on('game:progress', (progress) => dispatch({ type: 'progress', progress }));

    return () => socket.disconnect();
  }, [code, token]);

  const send = useCallback(async (event, payload) => {
    try {
      const res = await socketRef.current.timeout(8000).emitWithAck(event, { code, ...payload });
      if (!res.ok) dispatch({ type: 'error', message: res.message });
      return res;
    } catch {
      dispatch({ type: 'error', message: 'No response from the server' });
      return { ok: false };
    }
  }, [code]);

  const answer = useCallback(async (questionIndex, choice) => {
    const res = await send('game:answer', { questionIndex, choice });
    if (res.ok) dispatch({ type: 'answered', questionIndex, choice });
  }, [send]);

  const advance = useCallback(
    (expected) => send('game:advance', { expected }),
    [send],
  );

  return { ...state, answer, advance };
}
