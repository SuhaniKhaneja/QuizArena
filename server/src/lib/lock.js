// Per-key readers/writer lock, first come first served.
// withShared tasks run together; withLock tasks run alone.
// This protects a single server process. Several instances would need a
// distributed lock or database transactions.
const locks = new Map();
const settled = (promise) => promise.catch(() => {}); // failures must not block the queue

function enter(key) {
  if (!locks.has(key)) locks.set(key, { writer: Promise.resolve(), readers: [], pending: 0 });
  const lock = locks.get(key);
  lock.pending += 1;
  return lock;
}

function leaveWhenDone(key, lock, done) {
  done.then(() => {
    lock.pending -= 1;
    if (lock.pending === 0) locks.delete(key);
  });
}

export function withLock(key, task) {
  const lock = enter(key);
  const result = Promise.all([lock.writer, ...lock.readers]).then(task);
  lock.writer = settled(result);
  lock.readers = [];
  leaveWhenDone(key, lock, lock.writer);
  return result;
}

export function withShared(key, task) {
  const lock = enter(key);
  const result = lock.writer.then(task);
  const done = settled(result);
  lock.readers.push(done);
  leaveWhenDone(key, lock, done);
  return result;
}
