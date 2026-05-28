import { useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { portalApi } from '../api/portalClient';

export function MagicLinkLanding() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const token = params.get('token') ?? '';

  const redeem = useMutation({
    mutationFn: () => portalApi.redeemMagicLink({ token }),
    onSuccess: async (data) => {
      qc.setQueryData(['portal', 'me'], data.teacher);
      navigate('/', { replace: true });
    },
  });

  useEffect(() => {
    if (token) redeem.mutate();
    // run once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  if (!token) {
    return (
      <div className="flex min-h-full items-center justify-center">
        <Box title="Missing token">
          <p>This link is missing its token. Try requesting a new one.</p>
          <Link to="/sign-in" className="mt-3 inline-block text-sm underline">
            Back to sign-in
          </Link>
        </Box>
      </div>
    );
  }

  if (redeem.isError) {
    return (
      <div className="flex min-h-full items-center justify-center">
        <Box title="Link expired or invalid">
          <p>
            This sign-in link can't be used (it may have expired, been used already, or been mis-typed).
          </p>
          <Link to="/sign-in" className="mt-3 inline-block text-sm underline">
            Request a new one
          </Link>
        </Box>
      </div>
    );
  }

  return (
    <div className="flex min-h-full items-center justify-center">
      <Box title="Signing you in…">
        <p>One moment.</p>
      </Box>
    </div>
  );
}

function Box({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="w-full max-w-md rounded-lg border border-zinc-200 bg-white p-8 shadow-sm">
      <h1 className="text-xl font-semibold">{title}</h1>
      <div className="mt-3 text-sm text-zinc-700">{children}</div>
    </div>
  );
}
