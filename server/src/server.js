import mongoose from 'mongoose';
import { createApp } from './app.js';

const { MONGODB_URI, JWT_SECRET, PORT = 5000 } = process.env;

if (!MONGODB_URI || !JWT_SECRET || JWT_SECRET.length < 32) {
  console.error('Set MONGODB_URI and a JWT_SECRET of at least 32 characters');
  process.exit(1);
}

await mongoose.connect(MONGODB_URI);
await Promise.all(Object.values(mongoose.models).map((m) => m.init())); // indexes before traffic
const { server, io, engine } = createApp();
const recovered = await engine.recover();
server.listen(PORT, () => console.log(`QuizArena on :${PORT}, recovered ${recovered} live question(s)`));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    engine.shutdown();
    await io.close();
    await mongoose.disconnect();
    process.exit(0);
  });
}
