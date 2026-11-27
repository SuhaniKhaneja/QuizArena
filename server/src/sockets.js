import { verifyToken } from './lib/auth.js';
import { toResponse } from './lib/errors.js';

export function attachSockets(io, engine) {
  // Authenticate once, during the handshake.
  io.use((socket, next) => {
    try {
      socket.data.user = verifyToken(socket.handshake.auth?.token);
      next();
    } catch (error) {
      next(new Error(error.message));
    }
  });

  io.on('connection', (socket) => {
    const { user } = socket.data;

    // Every event answers through an acknowledgement: { ok, data } or { ok: false, message }.
    const handle = (event, action) =>
      socket.on(event, async (payload, ack) => {
        if (typeof ack !== 'function') return;
        try {
          ack({ ok: true, data: await action(payload ?? {}) });
        } catch (error) {
          ack({ ok: false, ...toResponse(error) });
        }
      });

    handle('game:join', async ({ code }) => {
      const session = await engine.findSession(code);
      // Subscribe before reading state so no update can slip in between.
      await socket.join(session.code);
      try {
        return await engine.join(session.code, user);
      } catch (error) {
        await socket.leave(session.code);
        throw error;
      }
    });
    handle('game:advance', async ({ code, expected }) => {
      await engine.advance(code, user.id, expected);
    });
    handle('game:answer', ({ code, questionIndex, choice }) =>
      engine.submit(code, user.id, { questionIndex, choice }));
  });
}
