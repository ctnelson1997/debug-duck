import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { portalApi } from '../api/portalClient';

export function NewClassForm() {
  const [expanded, setExpanded] = useState(false);
  const [name, setName] = useState('');
  const [codePrefix, setCodePrefix] = useState('');
  const navigate = useNavigate();
  const qc = useQueryClient();

  const create = useMutation({
    mutationFn: () =>
      portalApi.createClass({
        name: name.trim(),
        codePrefix: codePrefix.trim() || undefined,
      }),
    onSuccess: async (data) => {
      await qc.invalidateQueries({ queryKey: ['portal', 'classes'] });
      navigate(`/classes/${data.class.id}`);
    },
  });

  if (!expanded) {
    return (
      <button
        type="button"
        onClick={() => setExpanded(true)}
        className="rounded-lg border border-dashed border-zinc-300 bg-white px-4 py-3 text-sm font-medium text-zinc-700 hover:border-zinc-400 hover:bg-zinc-50"
      >
        + New class
      </button>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) create.mutate();
      }}
      className="rounded-lg border border-zinc-200 bg-white p-4 shadow-sm"
    >
      <div className="flex items-center justify-between">
        <h3 className="text-base font-semibold">New class</h3>
        <button
          type="button"
          onClick={() => {
            setExpanded(false);
            setName('');
            setCodePrefix('');
          }}
          className="text-xs text-zinc-500 hover:underline"
        >
          Cancel
        </button>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="text-xs font-medium text-zinc-700">Class name</span>
          <input
            type="text"
            required
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Intro to Programming"
            className="mt-1 block w-full rounded border border-zinc-300 px-3 py-2 text-sm shadow-sm focus:border-zinc-500 focus:outline-none focus:ring-1 focus:ring-zinc-500"
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-zinc-700">Code prefix (optional)</span>
          <input
            type="text"
            value={codePrefix}
            onChange={(e) => setCodePrefix(e.target.value)}
            placeholder="CS101"
            maxLength={16}
            className="mt-1 block w-full rounded border border-zinc-300 px-3 py-2 text-sm font-mono uppercase shadow-sm focus:border-zinc-500 focus:outline-none focus:ring-1 focus:ring-zinc-500"
          />
          <span className="mt-1 block text-xs text-zinc-500">
            We'll append a 4-character random suffix. Letters and digits only.
          </span>
        </label>
      </div>

      <div className="mt-4 flex items-center gap-3">
        <button
          type="submit"
          disabled={create.isPending || !name.trim()}
          className="rounded bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
        >
          {create.isPending ? 'Creating…' : 'Create class'}
        </button>
        {create.isError && (
          <span className="text-sm text-rose-700">Could not create class — try again.</span>
        )}
      </div>
    </form>
  );
}
