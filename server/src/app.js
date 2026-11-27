import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { Server } from 'socket.io';
import { createEngine } from './game/engine.js';
import { createRouter } from './routes/api.js';
import { attachSockets } from './sockets.js';
import { toResponse } from './lib/errors.js';

export function createApp() {
  const origin = process.env.CLIENT_ORIGIN || 'http://localhost:5173';
  const app = express();
  const server = createServer(app);
  const io = new Server(server, { cors: { origin }, maxHttpBufferSize: 10_000 });
  const engine = createEngine({
    onState: (code, state) => io.to(code).emit('game:state', state),
    onProgress: (code, progress) => io.to(code).emit('game:progress', progress),
  });
  attachSockets(io, engine);

  app.set('trust proxy', Number(process.env.TRUST_PROXY) || 0);
  // PixiJS compiles shaders with eval unless its unsafe-eval shim is used, which the client does.
  app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }));
  app.use(cors({ origin }));
  app.use(express.json({ limit: '100kb' }));
  app.use('/api', createRouter(engine));
  app.use('/api', (req, res) => res.status(404).json({ message: 'Route not found' }));

  // In production the same service also serves the built React app.
  const dist = fileURLToPath(new URL('../../client/dist', import.meta.url));
  if (existsSync(dist)) {
    app.use(express.static(dist));
    app.get('/{*path}', (req, res) => res.sendFile('index.html', { root: dist }));
  }

  app.use((error, req, res, next) => {
    const { status, message } = toResponse(error);
    res.status(status).json({ message });
  });

  return { app, server, io, engine };
}
