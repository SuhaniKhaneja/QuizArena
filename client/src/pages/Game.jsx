import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useGame } from '../useGame.js';
import Countdown from '../components/Countdown.jsx';
import Race from '../components/Race.jsx';

const NEXT_LABEL = { lobby: 'Start game', question: 'Close question', reveal: 'Next' };

export default function Game() {
  const { code } = useParams();
  const { user } = useAuth();
  const { game, myChoice, progress, connected, error, offset, answer, advance } = useGame(code);

  if (!game) return <p role="status">{error || 'Connecting...'}</p>;
  const { status, question, isHost, currentIndex, leaderboard } = game;
  const me = leaderboard.find((p) => p.userId === user.id);

  return (
    <>
      {!connected && <p className="error" role="status">Reconnecting...</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <section className="card">
        <div className="line">
          <h2>{game.title}</h2>
          <span>Code <strong className="code">{game.code}</strong></span>
        </div>
        {status === 'lobby' && <p>{leaderboard.length} player(s) joined. Waiting to start.</p>}
        {question && (
          <>
            <div className="line">
              <span className="muted">Question {currentIndex + 1} of {game.totalQuestions}</span>
              {status === 'question' && <Countdown endsAt={game.endsAt} offset={offset} />}
            </div>
            <h3>{question.text}</h3>
            <div className="options">
              {question.options.map((option, i) => {
                const correct = status === 'reveal' && question.correctIndex === i;
                return (
                  <button
                    key={i}
                    className={`option${myChoice === i ? ' mine' : ''}${correct ? ' correct' : ''}`}
                    disabled={isHost || status !== 'question' || myChoice !== null || !connected}
                    onClick={() => answer(currentIndex, i)}
                  >
                    {option}
                    {status === 'reveal' && <small> ({question.distribution[i]}){correct && ' ✓'}</small>}
                  </button>
                );
              })}
            </div>
            {status === 'question' && myChoice !== null && <p>Answer locked in.</p>}
            {isHost && progress && status === 'question' && <p>{progress.answered} of {progress.players} answered</p>}
          </>
        )}
        {status === 'finished' && <p>Game over. {leaderboard[0] && `Winner: ${leaderboard[0].name}`}</p>}
        {me && <p>Your score: <strong>{me.score}</strong> (rank {me.rank})</p>}
        {isHost && status !== 'finished' && (
          <button onClick={() => advance({ status, index: currentIndex })} disabled={!connected}>{NEXT_LABEL[status]}</button>
        )}
        {isHost && status === 'finished' && <Link to={`/report/${game.code}`}>View report</Link>}
      </section>
      <Race players={leaderboard} />
    </>
  );
}
