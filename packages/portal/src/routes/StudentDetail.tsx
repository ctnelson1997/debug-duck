import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { portalApi, PortalApiError } from '../api/portalClient';

export function StudentDetail() {
  const { id: rawClassId, studentId: rawStudentId } = useParams<{ id: string; studentId: string }>();
  const classId = Number(rawClassId);
  const studentId = Number(rawStudentId);

  const detail = useQuery({
    queryKey: ['portal', 'classes', classId, 'students', studentId, 'conversations'],
    queryFn: () => portalApi.listStudentConversations(classId, studentId),
    enabled: Number.isInteger(classId) && Number.isInteger(studentId),
    retry: false,
  });

  return (
    <Layout>
      <div>
        <Link to={`/classes/${classId}`} className="text-sm text-zinc-600 hover:underline">
          ← Back to class
        </Link>

        {detail.isLoading && <p className="mt-4 text-sm text-zinc-500">Loading…</p>}
        {detail.isError && <NotFoundOrError error={detail.error} />}

        {detail.data && (
          <>
            <h1 className="mt-3 text-2xl font-semibold">{detail.data.student.name}</h1>
            <p className="mt-1 text-sm text-zinc-600">
              {detail.data.student.email ?? 'No email on file'} · status{' '}
              <span className="font-mono">{detail.data.student.status}</span>
            </p>

            <section className="mt-8">
              <h2 className="text-lg font-semibold">Conversations</h2>
              {detail.data.conversations.length === 0 ? (
                <p className="mt-2 text-sm text-zinc-600">
                  No conversations yet. They'll show up here after this student chats with Debug Duck.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-zinc-100 rounded-lg border border-zinc-200 bg-white">
                  {detail.data.conversations.map((c) => (
                    <li key={c.id}>
                      <Link
                        to={`/classes/${classId}/conversations/${c.id}`}
                        className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-zinc-50"
                      >
                        <div>
                          <p className="font-mono text-xs text-zinc-500">{c.clientId}</p>
                          <p className="text-sm text-zinc-700">
                            {c.messageCount} {c.messageCount === 1 ? 'message' : 'messages'}
                          </p>
                        </div>
                        <p className="text-xs text-zinc-500">
                          {new Date(c.lastMessageAt).toLocaleString()}
                        </p>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </Layout>
  );
}

function NotFoundOrError({ error }: { error: unknown }) {
  if (error instanceof PortalApiError && error.status === 404) {
    return (
      <div className="mt-6 rounded-lg border border-zinc-200 bg-white p-6 text-sm">
        <p className="font-medium">Student not found.</p>
      </div>
    );
  }
  return <p className="mt-4 text-sm text-rose-700">Couldn't load this student.</p>;
}
