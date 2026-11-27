// A PixiJS "race track": each runner's distance is proportional to their score.
import 'pixi.js/unsafe-eval';
import { Application, Container, Graphics, Text } from 'pixi.js';
import { useEffect, useRef } from 'react';

const ROW = 34;
const COLORS = [0xf59e0b, 0x38bdf8, 0x34d399, 0xf472b6, 0xa78bfa, 0xfb7185];

export default function Race({ players }) {
  const hostRef = useRef(null);
  const playersRef = useRef(players);
  playersRef.current = players; // the ticker reads the latest data without recreating the canvas

  useEffect(() => {
    const host = hostRef.current;
    const app = new Application();
    const runners = new Map();
    let cancelled = false;
    let ready = false;

    function createRunner(player, index) {
      const view = new Container();
      const dot = new Graphics().circle(0, 0, 10).fill(COLORS[index % COLORS.length]);
      const label = new Text({ text: '', style: { fontSize: 13, fill: 0xe2e8f0 } });
      label.position.set(16, -8);
      view.addChild(dot, label);
      view.position.set(14, index * ROW + ROW / 2);
      app.stage.addChild(view);
      return { view, label };
    }

    function tick() {
      const list = playersRef.current.slice(0, 10);
      const height = Math.max(list.length, 1) * ROW;
      if (app.screen.height !== height || app.screen.width !== host.clientWidth) {
        app.renderer.resize(host.clientWidth, height);
      }
      const best = Math.max(...list.map((p) => p.score), 1);
      const track = Math.max(app.screen.width - 190, 20);

      list.forEach((player, i) => {
        if (!runners.has(player.userId)) runners.set(player.userId, createRunner(player, runners.size));
        const { view, label } = runners.get(player.userId);
        const text = `${player.rank}. ${player.name.slice(0, 14)}  ${player.score}`;
        if (label.text !== text) label.text = text;
        view.visible = true;
        // Ease towards the target position.
        view.x += (14 + (player.score / best) * track - view.x) * 0.08;
        view.y += (i * ROW + ROW / 2 - view.y) * 0.12;
      });
      const shown = new Set(list.map((p) => p.userId));
      runners.forEach((r, id) => { if (!shown.has(id)) r.view.visible = false; });
    }

    app.init({ backgroundAlpha: 0, antialias: true, width: host.clientWidth, height: ROW }).then(() => {
      if (cancelled) return app.destroy(true);
      ready = true;
      host.appendChild(app.canvas);
      app.ticker.add(tick);
    }).catch((error) => console.error('Race view unavailable:', error));

    return () => {
      cancelled = true;
      if (ready) app.destroy(true, { children: true });
    };
  }, []);

  // Text list for screen readers and as a fallback if WebGL is unavailable.
  return (
    <section className="card" aria-label="Leaderboard">
      <h2>Top 10</h2>
      <div ref={hostRef} className="race" aria-hidden="true" />
      <ol className="sr-only">
        {players.slice(0, 10).map((p) => <li key={p.userId}>{p.name}: {p.score}</li>)}
      </ol>
    </section>
  );
}
