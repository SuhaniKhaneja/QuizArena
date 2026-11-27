export const BASE_POINTS = 500;
export const SPEED_POINTS = 500;

// Correct answers earn a base score plus a bonus that falls linearly with time.
export function scoreAnswer({ isCorrect, responseMs, limitMs }) {
  if (!isCorrect) return 0;
  const remaining = Math.min(Math.max(1 - responseMs / limitMs, 0), 1);
  return BASE_POINTS + Math.round(SPEED_POINTS * remaining);
}

// Ties on score go to the faster student; equal on both share a rank.
export function rankPlayers(players) {
  const sorted = [...players].sort(
    (a, b) => b.score - a.score || a.totalMs - b.totalMs || a.name.localeCompare(b.name),
  );
  let rank = 0;
  return sorted.map((player, i) => {
    const prev = sorted[i - 1];
    if (!prev || prev.score !== player.score || prev.totalMs !== player.totalMs) rank = i + 1;
    return { ...player, rank };
  });
}
