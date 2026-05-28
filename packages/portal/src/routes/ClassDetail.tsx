import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import type { PortalStudent, PortalStudentStatus } from '@debug-duck/contract';
import { AssignmentsSection } from '../components/AssignmentsSection';
import { Layout } from '../components/Layout';
import { ClassActivityCard } from '../components/ClassActivityCard';
import { ClassSettingsCard } from '../components/ClassSettingsCard';
import { CopyButton } from '../components/CopyButton';
import { RosterUpload } from '../components/RosterUpload';
import { portalApi, PortalApiError } from '../api/portalClient';

export function ClassDetail() {
  const { id: rawId } = useParams<{ id: string }>();
  const id = Number(rawId);

  const detail = useQuery({
    queryKey: ['portal', 'classes', id],
    queryFn: () => portalApi.getClass(id),
    enabled: Number.isInteger(id) && id > 0,
    retry: false,
  });

  return (
    <Layout>
      <div>
        <Link to="/" className="text-sm text-zinc-600 hover:underline">
          ← All classes
        </Link>

        {detail.isLoading && <p className="mt-4 text-sm text-zinc-500">Loading…</p>}
        {detail.isError && <NotFoundOrError error={detail.error} />}

        {detail.data && (
          <>
            <h1 className="mt-3 text-2xl font-semibold">{detail.data.class.name}</h1>

            <section className="mt-6 rounded-lg border border-zinc-200 bg-white p-5">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                    Class code
                  </p>
                  <p className="mt-1 font-mono text-2xl font-semibold tracking-wider text-zinc-900">
                    {detail.data.class.code}
                  </p>
                  <p className="mt-1 text-sm text-zinc-600">
                    Students enter this code in the VS Code extension to join.
                  </p>
                </div>
                <CopyButton value={detail.data.class.code} label="Copy code" />
              </div>
            </section>

            <div className="mt-8">
              <ClassActivityCard classId={id} />
            </div>

            <div className="mt-8">
              <ClassSettingsCard classId={id} />
            </div>

            <div className="mt-8">
              <AssignmentsSection classId={id} />
            </div>

            <section className="mt-8">
              <h2 className="text-lg font-semibold">Roster</h2>
              <p className="mt-1 text-sm text-zinc-600">
                {detail.data.students.length === 0
                  ? 'No students yet. Upload a CSV to seed the roster, or wait for the first student to redeem the class code.'
                  : `${detail.data.students.length} ${
                      detail.data.students.length === 1 ? 'student' : 'students'
                    }`}
              </p>

              <div className="mt-3">
                <RosterUpload classId={id} />
              </div>

              {detail.data.students.length > 0 && (
                <table className="mt-4 w-full overflow-hidden rounded-lg border border-zinc-200 bg-white text-sm">
                  <thead className="bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500">
                    <tr>
                      <th className="px-4 py-2">Name</th>
                      <th className="px-4 py-2">Email</th>
                      <th className="px-4 py-2">Status</th>
                      <th className="px-4 py-2">Last active</th>
                      <th className="px-4 py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {detail.data.students.map((s) => (
                      <StudentRow key={s.id} student={s} classId={id} />
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </>
        )}
      </div>
    </Layout>
  );
}

function StudentRow({ student, classId }: { student: PortalStudent; classId: number }) {
  const qc = useQueryClient();
  const del = useMutation({
    mutationFn: () => portalApi.deleteStudent(classId, student.id),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['portal', 'classes', classId] });
      await qc.invalidateQueries({ queryKey: ['portal', 'classes'] });
    },
  });

  return (
    <tr>
      <td className="px-4 py-2 font-medium">
        <Link
          to={`/classes/${classId}/students/${student.id}`}
          className="text-zinc-900 hover:underline"
        >
          {student.name}
        </Link>
      </td>
      <td className="px-4 py-2 text-zinc-600">{student.email ?? '—'}</td>
      <td className="px-4 py-2">
        <StatusBadge status={student.status} />
      </td>
      <td className="px-4 py-2 text-zinc-600">
        {student.lastActiveAt ? new Date(student.lastActiveAt).toLocaleString() : '—'}
      </td>
      <td className="px-4 py-2 text-right">
        <button
          type="button"
          onClick={() => {
            if (confirm(`Remove ${student.name} from this class?`)) del.mutate();
          }}
          disabled={del.isPending}
          className="text-xs text-rose-700 hover:underline disabled:opacity-50"
        >
          {del.isPending ? 'Removing…' : 'Remove'}
        </button>
      </td>
    </tr>
  );
}

const STATUS_STYLES: Record<PortalStudentStatus, string> = {
  active: 'bg-emerald-50 text-emerald-800',
  invited: 'bg-zinc-100 text-zinc-700',
  unrostered: 'bg-amber-50 text-amber-800',
};

function StatusBadge({ status }: { status: PortalStudentStatus }) {
  return (
    <span className={`rounded px-2 py-0.5 text-xs ${STATUS_STYLES[status]}`}>{status}</span>
  );
}

function NotFoundOrError({ error }: { error: unknown }) {
  if (error instanceof PortalApiError && error.status === 404) {
    return (
      <div className="mt-6 rounded-lg border border-zinc-200 bg-white p-6 text-sm">
        <p className="font-medium">Class not found.</p>
        <p className="mt-2 text-zinc-600">
          It may have been deleted, or it belongs to a different account.
        </p>
      </div>
    );
  }
  return <p className="mt-4 text-sm text-rose-700">Couldn't load this class. Try refreshing.</p>;
}
