import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { portalApi } from '../api/portalClient';

const WINDOWS = [
  { label: '24 hours', value: 24 * 3600 },
  { label: '7 days', value: 7 * 24 * 3600 },
  { label: '30 days', value: 30 * 24 * 3600 },
];

export function ClassActivityCard({ classId }: { classId: number }) {
  const [windowSeconds, setWindowSeconds] = useState(WINDOWS[1].value);
  const usage = useQuery({
    queryKey: ['portal', 'classes', classId, 'usage', windowSeconds],
    queryFn: () => portalApi.getUsage(classId, windowSeconds),
  });

  return (
    <section className="rounded-lg border border-zinc-200 bg-white p-5">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-lg font-semibold">Activity</h2>
        <select
          value={windowSeconds}
          onChange={(e) => setWindowSeconds(Number(e.target.value))}
          className="rounded border border-zinc-300 px-2 py-1 text-xs"
        >
          {WINDOWS.map((w) => (
            <option key={w.value} value={w.value}>
              Last {w.label}
            </option>
          ))}
        </select>
      </div>

      {usage.isLoading && <p className="mt-3 text-sm text-zinc-500">Loading…</p>}
      {usage.isError && (
        <p className="mt-3 text-sm text-rose-700">Couldn't load activity.</p>
      )}

      {usage.data && (
        <>
          <div className="mt-4 grid grid-cols-3 gap-3">
            <Stat label="Turns" value={usage.data.totalTurnsInPeriod} />
            <Stat label="Input tokens" value={usage.data.totalTokensInInPeriod} />
            <Stat label="Output tokens" value={usage.data.totalTokensOutInPeriod} />
          </div>

          {usage.data.byStudent.length > 0 ? (
            <div className="mt-5">
              <h3 className="text-sm font-medium text-zinc-700">By student</h3>
              <ul className="mt-2 divide-y divide-zinc-100 rounded border border-zinc-200">
                {usage.data.byStudent.slice(0, 10).map((row) => (
                  <li key={row.studentId} className="flex items-center justify-between px-3 py-2 text-sm">
                    <Link
                      to={`/classes/${classId}/students/${row.studentId}`}
                      className="font-medium text-zinc-900 hover:underline"
                    >
                      {row.studentName}
                    </Link>
                    <span className="font-mono text-xs text-zinc-600">
                      {row.turnsInPeriod} turns · {row.tokensInInPeriod + row.tokensOutInPeriod} tokens
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="mt-4 text-sm text-zinc-500">No activity in this window yet.</p>
          )}
        </>
      )}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded border border-zinc-200 bg-zinc-50 p-3">
      <div className="text-xs uppercase tracking-wide text-zinc-500">{label}</div>
      <div className="mt-1 font-mono text-lg font-semibold text-zinc-900">{value.toLocaleString()}</div>
    </div>
  );
}
