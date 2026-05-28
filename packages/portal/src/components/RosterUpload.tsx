import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { PortalRosterUploadResult } from '@debug-duck/contract';
import { portalApi } from '../api/portalClient';

export function RosterUpload({ classId }: { classId: number }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<PortalRosterUploadResult | null>(null);
  const qc = useQueryClient();

  const upload = useMutation({
    mutationFn: (file: File) => portalApi.uploadRoster(classId, file),
    onSuccess: async (r) => {
      setResult(r);
      await qc.invalidateQueries({ queryKey: ['portal', 'classes', classId] });
      await qc.invalidateQueries({ queryKey: ['portal', 'classes'] });
      if (inputRef.current) inputRef.current.value = '';
    },
  });

  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4">
      <h3 className="text-sm font-semibold">Upload a roster</h3>
      <p className="mt-1 text-xs text-zinc-600">
        CSV with a <code className="font-mono">name</code> column. Optional columns:{' '}
        <code className="font-mono">email</code>, <code className="font-mono">external_id</code>.
        Re-uploading is safe — existing students are matched by name.{' '}
        <a
          href="/roster-example.csv"
          download="roster-example.csv"
          className="text-zinc-700 underline hover:text-zinc-900"
        >
          Download example
        </a>
        .
      </p>

      <div className="mt-3 flex items-center gap-3">
        <input
          ref={inputRef}
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) upload.mutate(f);
          }}
          disabled={upload.isPending}
          className="block text-xs file:mr-3 file:rounded file:border file:border-zinc-300 file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-medium hover:file:bg-zinc-50"
        />
        {upload.isPending && <span className="text-xs text-zinc-500">Uploading…</span>}
      </div>

      {upload.isError && (
        <p className="mt-3 text-sm text-rose-700">
          Upload failed: {(upload.error as Error)?.message ?? 'unknown error'}
        </p>
      )}

      {result && (
        <div className="mt-3 rounded border border-zinc-200 bg-zinc-50 p-3 text-xs">
          <p className="font-medium">Roster updated.</p>
          <ul className="mt-1 list-disc pl-5 text-zinc-700">
            <li>{result.added} added</li>
            <li>{result.matched} already present (matched by name)</li>
            {result.skipped > 0 && <li>{result.skipped} skipped due to errors</li>}
          </ul>
          {result.errors.length > 0 && (
            <details className="mt-2">
              <summary className="cursor-pointer text-zinc-700">View errors</summary>
              <ul className="mt-1 list-disc pl-5 text-rose-700">
                {result.errors.map((e, i) => (
                  <li key={i}>
                    {e.row > 0 ? `row ${e.row}: ` : ''}
                    {e.message}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
