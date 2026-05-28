import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import type { PortalAssignmentMaterial, PortalAssignmentPatchBody } from '@debug-duck/contract';
import { Layout } from '../components/Layout';
import { portalApi, PortalApiError } from '../api/portalClient';

export function AssignmentDetail() {
  const { id: rawClassId, assignmentId: rawAssignmentId } = useParams<{
    id: string;
    assignmentId: string;
  }>();
  const classId = Number(rawClassId);
  const assignmentId = Number(rawAssignmentId);
  const qc = useQueryClient();

  const detail = useQuery({
    queryKey: ['portal', 'classes', classId, 'assignments', assignmentId],
    queryFn: () => portalApi.getAssignment(classId, assignmentId),
    enabled: Number.isInteger(classId) && Number.isInteger(assignmentId),
    retry: false,
  });

  const invalidate = () =>
    qc.invalidateQueries({
      queryKey: ['portal', 'classes', classId, 'assignments', assignmentId],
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
            <h1 className="mt-3 text-2xl font-semibold">{detail.data.assignment.name}</h1>
            {detail.data.assignment.archivedAt && (
              <p className="mt-1 inline-block rounded bg-zinc-100 px-2 py-0.5 text-xs text-zinc-700">
                archived — students won't see this in their dropdown
              </p>
            )}

            <AssignmentEditor
              classId={classId}
              assignmentId={assignmentId}
              initialName={detail.data.assignment.name}
              initialDescription={detail.data.assignment.description}
              archived={detail.data.assignment.archivedAt !== null}
              onSaved={invalidate}
            />

            <section className="mt-8 rounded-lg border border-zinc-200 bg-white p-5">
              <h2 className="text-lg font-semibold">Materials</h2>
              <p className="mt-1 text-xs text-zinc-600">
                Text-like files (Markdown, plain text, source code) are inlined into the duck's
                system prompt when a student picks this assignment. Binary files are listed by name
                only. Cap: 5 MB per file, 20 files per assignment.
              </p>

              <MaterialUploader
                classId={classId}
                assignmentId={assignmentId}
                onUploaded={invalidate}
              />

              {detail.data.assignment.materials.length === 0 ? (
                <p className="mt-3 text-sm text-zinc-600">No materials yet.</p>
              ) : (
                <ul className="mt-3 divide-y divide-zinc-100 rounded border border-zinc-200">
                  {detail.data.assignment.materials.map((m) => (
                    <MaterialRow
                      key={m.id}
                      classId={classId}
                      assignmentId={assignmentId}
                      material={m}
                      onChanged={invalidate}
                    />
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

function AssignmentEditor({
  classId,
  assignmentId,
  initialName,
  initialDescription,
  archived,
  onSaved,
}: {
  classId: number;
  assignmentId: number;
  initialName: string;
  initialDescription: string;
  archived: boolean;
  onSaved: () => void;
}) {
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const save = useMutation({
    mutationFn: (patch: PortalAssignmentPatchBody) =>
      portalApi.updateAssignment(classId, assignmentId, patch),
    onSuccess: () => {
      setSavedAt(Date.now());
      onSaved();
    },
  });

  const dirty = name !== initialName || description !== initialDescription;

  return (
    <section className="mt-6 rounded-lg border border-zinc-200 bg-white p-5">
      <h2 className="text-lg font-semibold">Details</h2>
      <form
        className="mt-3 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() && dirty) save.mutate({ name: name.trim(), description });
        }}
      >
        <label className="block">
          <span className="text-xs font-medium text-zinc-700">Name</span>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={120}
            className="mt-1 block w-full rounded border border-zinc-300 px-3 py-2 text-sm shadow-sm focus:border-zinc-500 focus:outline-none focus:ring-1 focus:ring-zinc-500"
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-zinc-700">Description</span>
          <textarea
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={4000}
            className="mt-1 block w-full rounded border border-zinc-300 px-3 py-2 text-sm shadow-sm focus:border-zinc-500 focus:outline-none focus:ring-1 focus:ring-zinc-500"
          />
        </label>
        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={!dirty || !name.trim() || save.isPending}
            className="rounded bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
          >
            {save.isPending ? 'Saving…' : 'Save details'}
          </button>
          <button
            type="button"
            onClick={() => save.mutate({ archived: !archived })}
            disabled={save.isPending}
            className="text-xs text-zinc-700 underline hover:text-zinc-900 disabled:opacity-50"
          >
            {archived ? 'Unarchive' : 'Archive'}
          </button>
          {savedAt && Date.now() - savedAt < 1500 && (
            <span className="text-xs text-emerald-700">Saved.</span>
          )}
          {save.isError && (
            <span className="text-xs text-rose-700">
              {(save.error as Error)?.message ?? 'Failed.'}
            </span>
          )}
        </div>
      </form>
    </section>
  );
}

function MaterialUploader({
  classId,
  assignmentId,
  onUploaded,
}: {
  classId: number;
  assignmentId: number;
  onUploaded: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const upload = useMutation({
    mutationFn: (file: File) => portalApi.uploadAssignmentMaterial(classId, assignmentId, file),
    onSuccess: () => {
      if (inputRef.current) inputRef.current.value = '';
      onUploaded();
    },
  });

  return (
    <div className="mt-3 flex items-center gap-3">
      <input
        ref={inputRef}
        type="file"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) upload.mutate(f);
        }}
        disabled={upload.isPending}
        className="block text-xs file:mr-3 file:rounded file:border file:border-zinc-300 file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-medium hover:file:bg-zinc-50"
      />
      {upload.isPending && <span className="text-xs text-zinc-500">Uploading…</span>}
      {upload.isError && (
        <span className="text-xs text-rose-700">
          {(upload.error as Error)?.message ?? 'Upload failed.'}
        </span>
      )}
    </div>
  );
}

function MaterialRow({
  classId,
  assignmentId,
  material,
  onChanged,
}: {
  classId: number;
  assignmentId: number;
  material: PortalAssignmentMaterial;
  onChanged: () => void;
}) {
  const del = useMutation({
    mutationFn: () => portalApi.deleteAssignmentMaterial(classId, assignmentId, material.id),
    onSuccess: onChanged,
  });

  return (
    <li className="flex items-center justify-between gap-4 px-4 py-3">
      <div className="min-w-0">
        <p className="truncate font-medium text-zinc-900">{material.filename}</p>
        <p className="text-[11px] text-zinc-500">
          {material.mime} · {formatBytes(material.sizeBytes)} ·{' '}
          {material.isTextLike ? 'inlined into prompt' : 'attachment only'}
        </p>
      </div>
      <div className="flex items-center gap-3">
        <a
          className="text-xs text-zinc-700 underline hover:text-zinc-900"
          href={portalApi.assignmentMaterialDownloadUrl(classId, assignmentId, material.id)}
        >
          Download
        </a>
        <button
          type="button"
          onClick={() => {
            if (confirm(`Delete ${material.filename}?`)) del.mutate();
          }}
          disabled={del.isPending}
          className="text-xs text-rose-700 underline hover:text-rose-900 disabled:opacity-50"
        >
          {del.isPending ? 'Removing…' : 'Remove'}
        </button>
      </div>
    </li>
  );
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

function NotFoundOrError({ error }: { error: unknown }) {
  if (error instanceof PortalApiError && error.status === 404) {
    return (
      <div className="mt-6 rounded-lg border border-zinc-200 bg-white p-6 text-sm">
        <p className="font-medium">Assignment not found.</p>
      </div>
    );
  }
  return <p className="mt-4 text-sm text-rose-700">Couldn't load this assignment.</p>;
}
