import { Link } from 'react-router-dom';
import type { PortalClassSummary } from '@debug-duck/contract';
import { CopyButton } from './CopyButton';

export function ClassCard({ klass }: { klass: PortalClassSummary }) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4 shadow-sm transition hover:shadow">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <Link
            to={`/classes/${klass.id}`}
            className="block text-lg font-semibold text-zinc-900 hover:underline"
          >
            {klass.name}
          </Link>
          <p className="mt-1 text-xs text-zinc-500">
            {klass.studentCount} {klass.studentCount === 1 ? 'student' : 'students'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <code className="rounded bg-zinc-100 px-2 py-1 font-mono text-sm text-zinc-800">
            {klass.code}
          </code>
          <CopyButton value={klass.code} />
        </div>
      </div>
    </div>
  );
}
