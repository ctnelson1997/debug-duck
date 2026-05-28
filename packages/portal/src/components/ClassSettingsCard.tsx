import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PortalClassSettingsPatchBody } from '@debug-duck/contract';
import { portalApi } from '../api/portalClient';

interface FormState {
  model: string;
  systemPromptAddendum: string;
  rateLimitEnabled: boolean;
  rateLimitPerPeriod: string;
  periodSeconds: string;
}

const PERIOD_OPTIONS = [
  { label: '1 hour', value: 3600 },
  { label: '6 hours', value: 6 * 3600 },
  { label: '1 day', value: 86_400 },
  { label: '1 week', value: 7 * 86_400 },
];

export function ClassSettingsCard({ classId }: { classId: number }) {
  const qc = useQueryClient();
  const settings = useQuery({
    queryKey: ['portal', 'classes', classId, 'settings'],
    queryFn: () => portalApi.getSettings(classId),
    enabled: Number.isInteger(classId) && classId > 0,
  });

  const [form, setForm] = useState<FormState | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!settings.data) return;
    setForm({
      model: settings.data.settings.model,
      systemPromptAddendum: settings.data.settings.systemPromptAddendum,
      rateLimitEnabled: settings.data.settings.rateLimitPerPeriod !== null,
      rateLimitPerPeriod: String(settings.data.settings.rateLimitPerPeriod ?? 20),
      periodSeconds: String(settings.data.settings.periodSeconds),
    });
  }, [settings.data]);

  const save = useMutation({
    mutationFn: async (input: PortalClassSettingsPatchBody) =>
      portalApi.updateSettings(classId, input),
    onSuccess: async (data) => {
      qc.setQueryData(['portal', 'classes', classId, 'settings'], data);
      setSavedMessage('Saved.');
      setTimeout(() => setSavedMessage(null), 1500);
    },
  });

  if (settings.isError) {
    return (
      <section className="rounded-lg border border-zinc-200 bg-white p-5">
        <h2 className="text-lg font-semibold">Settings</h2>
        <p className="mt-2 text-sm text-rose-700">Couldn't load settings.</p>
      </section>
    );
  }
  if (settings.isLoading || !form) {
    return (
      <section className="rounded-lg border border-zinc-200 bg-white p-5">
        <h2 className="text-lg font-semibold">Settings</h2>
        <p className="mt-2 text-sm text-zinc-500">Loading…</p>
      </section>
    );
  }

  const allowed = settings.data!.allowedModels;
  const dirty = isDirty(form, settings.data!.settings);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;

    const patch: PortalClassSettingsPatchBody = {
      model: form.model,
      systemPromptAddendum: form.systemPromptAddendum,
      periodSeconds: Number(form.periodSeconds),
    };
    if (form.rateLimitEnabled) {
      const n = Number(form.rateLimitPerPeriod);
      if (!Number.isFinite(n) || n < 1) return;
      patch.rateLimitPerPeriod = Math.floor(n);
    } else {
      patch.rateLimitPerPeriod = null;
    }
    save.mutate(patch);
  }

  return (
    <section className="rounded-lg border border-zinc-200 bg-white p-5">
      <div className="flex items-baseline justify-between">
        <h2 className="text-lg font-semibold">Settings</h2>
        {savedMessage && <span className="text-xs text-emerald-700">{savedMessage}</span>}
      </div>

      <form onSubmit={submit} className="mt-4 space-y-5">
        <div>
          <label className="block text-xs font-medium text-zinc-700">Model</label>
          <select
            value={form.model}
            onChange={(e) => setForm({ ...form, model: e.target.value })}
            className="mt-1 block w-full rounded border border-zinc-300 px-3 py-2 text-sm shadow-sm focus:border-zinc-500 focus:outline-none focus:ring-1 focus:ring-zinc-500"
          >
            {allowed.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
                {m.hint ? ` — ${m.hint}` : ''}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-zinc-500">
            All Duck responses for this class go through the selected model.
          </p>
        </div>

        <div>
          <label className="block text-xs font-medium text-zinc-700">
            System prompt addendum
          </label>
          <textarea
            rows={5}
            value={form.systemPromptAddendum}
            onChange={(e) => setForm({ ...form, systemPromptAddendum: e.target.value })}
            placeholder="e.g. Constrain examples to Python only. Refer to the lecture notes from week 5."
            className="mt-1 block w-full rounded border border-zinc-300 px-3 py-2 text-sm shadow-sm focus:border-zinc-500 focus:outline-none focus:ring-1 focus:ring-zinc-500"
            maxLength={8000}
          />
          <p className="mt-1 text-xs text-zinc-500">
            Appended to the base Socratic prompt before every chat. Up to 8000 characters.
          </p>
        </div>

        <div>
          <label className="flex items-center gap-2 text-xs font-medium text-zinc-700">
            <input
              type="checkbox"
              checked={form.rateLimitEnabled}
              onChange={(e) => setForm({ ...form, rateLimitEnabled: e.target.checked })}
            />
            Per-student rate limit
          </label>
          {form.rateLimitEnabled && (
            <div className="mt-2 grid grid-cols-2 gap-2 sm:max-w-md">
              <input
                type="number"
                min={1}
                max={10_000}
                value={form.rateLimitPerPeriod}
                onChange={(e) => setForm({ ...form, rateLimitPerPeriod: e.target.value })}
                className="block w-full rounded border border-zinc-300 px-3 py-2 text-sm shadow-sm focus:border-zinc-500 focus:outline-none focus:ring-1 focus:ring-zinc-500"
              />
              <select
                value={form.periodSeconds}
                onChange={(e) => setForm({ ...form, periodSeconds: e.target.value })}
                className="block w-full rounded border border-zinc-300 px-3 py-2 text-sm shadow-sm focus:border-zinc-500 focus:outline-none focus:ring-1 focus:ring-zinc-500"
              >
                {PERIOD_OPTIONS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {`per ${p.label}`}
                  </option>
                ))}
              </select>
            </div>
          )}
          <p className="mt-1 text-xs text-zinc-500">
            Students hitting the limit get a polite 429 from the chat endpoint.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={!dirty || save.isPending}
            className="rounded bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
          >
            {save.isPending ? 'Saving…' : 'Save settings'}
          </button>
          {save.isError && (
            <span className="text-sm text-rose-700">
              {(save.error as Error)?.message ?? 'Failed to save.'}
            </span>
          )}
        </div>
      </form>
    </section>
  );
}

function isDirty(
  form: FormState,
  current: {
    model: string;
    systemPromptAddendum: string;
    rateLimitPerPeriod: number | null;
    periodSeconds: number;
  },
): boolean {
  if (form.model !== current.model) return true;
  if (form.systemPromptAddendum !== current.systemPromptAddendum) return true;
  const currentEnabled = current.rateLimitPerPeriod !== null;
  if (form.rateLimitEnabled !== currentEnabled) return true;
  if (form.rateLimitEnabled) {
    if (Number(form.rateLimitPerPeriod) !== current.rateLimitPerPeriod) return true;
    if (Number(form.periodSeconds) !== current.periodSeconds) return true;
  }
  return false;
}
