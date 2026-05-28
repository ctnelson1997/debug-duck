import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { PortalAssignmentSummary } from '@debug-duck/contract';
import { portalApi } from '../api/portalClient';

export function AssignmentsSection({ classId }: { classId: number }) {
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: ['portal', 'classes', classId, 'assignments'],
    queryFn: () => portalApi.listAssignments(classId),
  });

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [showForm, setShowForm] = useState(false);

  const create = useMutation({
    mutationFn: () => portalApi.createAssignment(classId, { name: name.trim(), description }),
    onSuccess: async () => {
      setName('');
      setDescription('');
      setShowForm(false);
      await qc.invalidateQueries({ queryKey: ['portal', 'classes', classId, 'assignments'] });
    },
  });

  return (
    <section className="rounded-lg border border-zinc-200 bg-white p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Assignments</h2>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="text-xs text-zinc-700 underline hover:text-zinc-900"
        >
          {showForm ? 'Cancel' : '+ New assignment'}
        </button>
      </div>

      {showForm && (
        <form
          className="mt-4 space-y-3 rounded border border-dashed border-zinc-300 bg-zinc-50 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) create.mutate();
          }}
        >
          <label className="block">
            <span className="text-xs font-medium text-zinc-700">Name</span>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="hw4 or exercise2"
              maxLength={120}
              className="mt-1 block w-full rounded border border-zinc-300 px-3 py-2 text-sm shadow-sm focus:border-zinc-500 focus:outline-none focus:ring-1 focus:ring-zinc-500"
            />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-zinc-700">Description (optional)</span>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Surfaces to the duck and students. Keep it short — material files carry the heavy detail."
              maxLength={4000}
              className="mt-1 block w-full rounded border border-zinc-300 px-3 py-2 text-sm shadow-sm focus:border-zinc-500 focus:outline-none focus:ring-1 focus:ring-zinc-500"
            />
          </label>
          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={create.isPending || !name.trim()}
              className="rounded bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
            >
              {create.isPending ? 'Creating…' : 'Create assignment'}
            </button>
            {create.isError && (
              <span className="text-xs text-rose-700">
                {(create.error as Error)?.message ?? 'Failed.'}
              </span>
            )}
          </div>
        </form>
      )}

      {list.isLoading && <p className="mt-3 text-sm text-zinc-500">Loading…</p>}
      {list.isError && (
        <p className="mt-3 text-sm text-rose-700">Couldn't load assignments.</p>
      )}

      {list.data && list.data.assignments.length === 0 && !showForm && (
        <p className="mt-3 text-sm text-zinc-600">
          No assignments yet. Add one to give the duck per-assignment context, and let students pick
          "What are you working on?" in the extension.
        </p>
      )}

      {list.data && list.data.assignments.length > 0 && (
        <ul className="mt-4 divide-y divide-zinc-100 rounded border border-zinc-200">
          {list.data.assignments.map((a) => (
            <AssignmentRow key={a.id} classId={classId} assignment={a} />
          ))}
        </ul>
      )}
    </section>
  );
}

function AssignmentRow({
  classId,
  assignment,
}: {
  classId: number;
  assignment: PortalAssignmentSummary;
}) {
  const qc = useQueryClient();
  const archive = useMutation({
    mutationFn: () =>
      portalApi.updateAssignment(classId, assignment.id, {
        archived: assignment.archivedAt === null,
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['portal', 'classes', classId, 'assignments'] });
    },
  });

  return (
    <li className="flex items-center justify-between gap-4 px-4 py-3">
      <div className="min-w-0">
        <Link
          to={`/classes/${classId}/assignments/${assignment.id}`}
          className="font-medium text-zinc-900 hover:underline"
        >
          {assignment.name}
          {assignment.archivedAt && (
            <span className="ml-2 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-600">
              archived
            </span>
          )}
        </Link>
        <p className="mt-0.5 line-clamp-1 text-xs text-zinc-600">
          {assignment.description || '— no description —'}
        </p>
        <p className="mt-0.5 text-[11px] text-zinc-500">
          {assignment.materialCount} material{assignment.materialCount === 1 ? '' : 's'}
        </p>
      </div>
      <button
        type="button"
        onClick={() => archive.mutate()}
        disabled={archive.isPending}
        className="text-xs text-zinc-700 underline hover:text-zinc-900 disabled:opacity-50"
      >
        {assignment.archivedAt ? 'Unarchive' : 'Archive'}
      </button>
    </li>
  );
}
