import { useEffect, useState } from 'react';

export default function Countdown({ endsAt, offset }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);
  return <strong className="timer">{Math.max(Math.ceil((endsAt - now - offset) / 1000), 0)}s</strong>;
}
