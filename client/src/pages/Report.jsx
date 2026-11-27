import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export default function Report() {
  const { code } = useParams();
  const { request } = useAuth();
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    request(`/sessions/${code}/report`)
      .then((data) => active && setReport(data))
      .catch((e) => active && setError(e.message));
    return () => { active = false; };
  }, [code, request]);

  if (!report) return <p role="status">{error || 'Loading...'}</p>;
  return (
    <section className="card">
      <h2>{report.title}: report</h2>
      {report.questions.map((q, i) => (
        <div key={i}>
          <p>{i + 1}. {q.text}</p>
          {q.accuracy === null ? (
            <p className="muted">No answers</p>
          ) : (
            <>
              <progress max={100} value={q.accuracy} />
              <p className="muted">{q.accuracy}% correct, {q.answers} answers, {q.avgSeconds}s average</p>
            </>
          )}
        </div>
      ))}
    </section>
  );
}
