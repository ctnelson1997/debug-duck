import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { portalApi } from '../api/portalClient';
import { useCurrentTeacher } from '../hooks/useCurrentTeacher';

interface LayoutProps {
  children: React.ReactNode;
}

export function Layout({ children }: LayoutProps) {
  const { data: teacher } = useCurrentTeacher();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const signout = useMutation({
    mutationFn: () => portalApi.signout(),
    onSuccess: async () => {
      qc.setQueryData(['portal', 'me'], null);
      await qc.invalidateQueries();
      navigate('/sign-in', { replace: true });
    },
  });

  return (
    <div className="flex min-h-full flex-col">
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-3">
          <Link to="/" className="flex items-center gap-2 text-lg font-semibold">
            <span className="text-2xl">🦆</span>
            <span>Debug Duck</span>
            <span className="rounded bg-zinc-100 px-2 py-0.5 text-xs font-normal text-zinc-600">
              teacher portal
            </span>
          </Link>
          {teacher && (
            <div className="flex items-center gap-3 text-sm text-zinc-700">
              <Link to="/billing" className="hidden text-xs hover:underline sm:inline">
                Billing
              </Link>
              <span className="hidden sm:inline">{teacher.email}</span>
              <button
                type="button"
                onClick={() => signout.mutate()}
                disabled={signout.isPending}
                className="rounded border border-zinc-300 px-2 py-1 text-xs hover:bg-zinc-50 disabled:opacity-50"
              >
                {signout.isPending ? 'Signing out…' : 'Sign out'}
              </button>
            </div>
          )}
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">{children}</main>
    </div>
  );
}
