import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Navigate } from 'react-router-dom';
import { portalApi } from '../api/portalClient';
import { useCurrentTeacher } from '../hooks/useCurrentTeacher';

export function SignIn() {
  const { data: teacher, isLoading } = useCurrentTeacher();
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const request = useMutation({
    mutationFn: (e: string) => portalApi.requestMagicLink({ email: e }),
    onSuccess: () => setSubmitted(true),
  });

  if (isLoading) return null;
  if (teacher) return <Navigate to="/" replace />;

  return (
    <div className="flex min-h-full items-center justify-center">
      <div className="w-full max-w-md rounded-lg border border-zinc-200 bg-white p-8 shadow-sm">
        <div className="mb-6 text-center">
          <div className="text-5xl">🦆</div>
          <h1 className="mt-2 text-2xl font-semibold">Debug Duck</h1>
          <p className="text-sm text-zinc-600">Teacher portal</p>
        </div>

        {submitted ? (
          <div className="rounded border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900">
            <p className="font-medium">Check your inbox.</p>
            <p className="mt-1">
              If <span className="font-mono">{email}</span> belongs to a Debug Duck account, we just sent
              a sign-in link there. It expires in 15 minutes.
            </p>
            <p className="mt-3 text-xs text-emerald-800">
              In dev with no <span className="font-mono">RESEND_API_KEY</span> set, the link is printed
              to the wrapper's terminal instead.
            </p>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (email.trim()) request.mutate(email.trim());
            }}
            className="space-y-4"
          >
            <label className="block">
              <span className="text-sm font-medium text-zinc-700">Email</span>
              <input
                type="email"
                required
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@school.edu"
                className="mt-1 block w-full rounded border border-zinc-300 px-3 py-2 text-sm shadow-sm focus:border-zinc-500 focus:outline-none focus:ring-1 focus:ring-zinc-500"
              />
            </label>
            <button
              type="submit"
              disabled={request.isPending}
              className="w-full rounded bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
            >
              {request.isPending ? 'Sending…' : 'Send magic link'}
            </button>
            {request.isError && (
              <p className="text-sm text-rose-700">
                Something went wrong. Try again in a moment.
              </p>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
