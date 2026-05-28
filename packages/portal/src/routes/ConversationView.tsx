import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import type { PortalConversationMessage } from '@debug-duck/contract';
import { Layout } from '../components/Layout';
import { portalApi, PortalApiError } from '../api/portalClient';

export function ConversationView() {
  const { id: rawClassId, conversationId: rawConvId } = useParams<{
    id: string;
    conversationId: string;
  }>();
  const classId = Number(rawClassId);
  const conversationId = Number(rawConvId);

  const detail = useQuery({
    queryKey: ['portal', 'classes', classId, 'conversations', conversationId],
    queryFn: () => portalApi.getConversation(classId, conversationId),
    enabled: Number.isInteger(classId) && Number.isInteger(conversationId),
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
            <h1 className="mt-3 text-2xl font-semibold">
              Conversation with {detail.data.conversation.studentName}
            </h1>
            <p className="mt-1 text-sm text-zinc-600">
              Started {new Date(detail.data.conversation.startedAt).toLocaleString()} ·{' '}
              {detail.data.conversation.messageCount} messages
            </p>
            <p className="mt-1 font-mono text-xs text-zinc-500">
              client id: {detail.data.conversation.clientId}
            </p>

            <Link
              to={`/classes/${classId}/students/${detail.data.conversation.studentId}`}
              className="mt-2 inline-block text-xs text-zinc-600 underline hover:text-zinc-900"
            >
              See other conversations from this student
            </Link>

            <section className="mt-6 flex flex-col gap-3">
              {detail.data.messages.map((m) => (
                <MessageBubble key={m.id} message={m} />
              ))}
            </section>
          </>
        )}
      </div>
    </Layout>
  );
}

function MessageBubble({ message: m }: { message: PortalConversationMessage }) {
  const isDuck = m.role === 'duck';
  return (
    <div className={isDuck ? 'flex items-start gap-2' : 'flex items-start justify-end gap-2'}>
      {isDuck && <div className="pt-2 text-lg">🦆</div>}
      <div
        className={
          isDuck
            ? 'max-w-[82%] rounded-lg rounded-tl-sm border border-zinc-200 bg-white px-4 py-3'
            : 'max-w-[82%] rounded-lg rounded-tr-sm bg-zinc-900 px-4 py-3 text-white'
        }
      >
        <div className="text-[10px] uppercase tracking-wide opacity-70">
          {isDuck ? 'Debug Duck' : 'Student'} ·{' '}
          {new Date(m.createdAt).toLocaleTimeString()}
        </div>
        <p className="mt-1 whitespace-pre-wrap text-sm">{m.content}</p>
        {isDuck && (m.tokensIn !== null || m.tokensOut !== null) && (
          <p className="mt-2 font-mono text-[10px] opacity-60">
            {m.model ?? 'model unknown'} · in {m.tokensIn ?? 0} / out {m.tokensOut ?? 0}
          </p>
        )}
      </div>
    </div>
  );
}

function NotFoundOrError({ error }: { error: unknown }) {
  if (error instanceof PortalApiError && error.status === 404) {
    return (
      <div className="mt-6 rounded-lg border border-zinc-200 bg-white p-6 text-sm">
        <p className="font-medium">Conversation not found.</p>
      </div>
    );
  }
  return <p className="mt-4 text-sm text-rose-700">Couldn't load this conversation.</p>;
}
