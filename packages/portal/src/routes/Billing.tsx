import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type { PortalBillingStatus } from '@debug-duck/contract';
import { Layout } from '../components/Layout';
import { portalApi } from '../api/portalClient';

const STATUS_LABEL: Record<PortalBillingStatus['status'], string> = {
  none: 'No subscription',
  trialing: 'Trial',
  active: 'Active',
  past_due: 'Past due',
  canceled: 'Canceled',
  incomplete: 'Incomplete',
  incomplete_expired: 'Incomplete (expired)',
  unpaid: 'Unpaid',
  paused: 'Paused',
};

const STATUS_STYLE: Record<PortalBillingStatus['status'], string> = {
  active: 'bg-emerald-50 text-emerald-800',
  trialing: 'bg-sky-50 text-sky-800',
  past_due: 'bg-amber-50 text-amber-900',
  unpaid: 'bg-amber-50 text-amber-900',
  paused: 'bg-zinc-100 text-zinc-700',
  none: 'bg-zinc-100 text-zinc-700',
  canceled: 'bg-rose-50 text-rose-800',
  incomplete: 'bg-zinc-100 text-zinc-700',
  incomplete_expired: 'bg-zinc-100 text-zinc-700',
};

export function Billing() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [banner, setBanner] = useState<string | null>(null);

  useEffect(() => {
    const checkout = params.get('checkout');
    if (checkout === 'success') {
      setBanner('Subscription updated. Stripe is sending us a confirmation — refresh in a few seconds if the status here is still stale.');
      params.delete('checkout');
      setParams(params, { replace: true });
    } else if (checkout === 'cancel') {
      setBanner('Checkout was cancelled. No charges were made.');
      params.delete('checkout');
      setParams(params, { replace: true });
    }
  }, [params, setParams]);

  const billing = useQuery({
    queryKey: ['portal', 'billing'],
    queryFn: () => portalApi.getBilling(),
  });

  const checkout = useMutation({
    mutationFn: () => portalApi.startCheckout(),
    onSuccess: ({ url }) => {
      window.location.href = url;
    },
  });
  const openPortal = useMutation({
    mutationFn: () => portalApi.openBillingPortal(),
    onSuccess: ({ url }) => {
      window.location.href = url;
    },
  });

  return (
    <Layout>
      <div>
        <h1 className="text-2xl font-semibold">Billing</h1>
        <p className="mt-1 text-sm text-zinc-600">
          Per-seat monthly subscription. A "seat" is a student who chatted with the duck during the
          current billing period.
        </p>

        {banner && (
          <div className="mt-4 rounded border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
            {banner}{' '}
            <button
              type="button"
              className="ml-2 underline"
              onClick={() => {
                qc.invalidateQueries({ queryKey: ['portal', 'billing'] });
                setBanner(null);
              }}
            >
              Refresh now
            </button>
          </div>
        )}

        {billing.isLoading && <p className="mt-4 text-sm text-zinc-500">Loading…</p>}
        {billing.isError && (
          <p className="mt-4 text-sm text-rose-700">Couldn't load billing.</p>
        )}

        {billing.data && (
          <>
            {!billing.data.billing.stripeConfigured && (
              <div className="mt-4 rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                Stripe isn't configured on this wrapper instance ({' '}
                <span className="font-mono">STRIPE_SECRET_KEY</span> and{' '}
                <span className="font-mono">STRIPE_PRICE_ID</span>). The page below shows the seat
                counter from your DB so you can still see usage, but checkout won't work until those
                env vars are set.
              </div>
            )}

            <section className="mt-6 rounded-lg border border-zinc-200 bg-white p-5">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs uppercase tracking-wide text-zinc-500">Status</p>
                  <span
                    className={`mt-1 inline-block rounded px-2 py-0.5 text-sm font-medium ${
                      STATUS_STYLE[billing.data.billing.status]
                    }`}
                  >
                    {STATUS_LABEL[billing.data.billing.status]}
                  </span>
                  {billing.data.billing.planLabel && (
                    <p className="mt-1 text-sm text-zinc-700">{billing.data.billing.planLabel}</p>
                  )}
                </div>
                <div className="text-right">
                  {billing.data.billing.status === 'none' ? (
                    <button
                      type="button"
                      onClick={() => checkout.mutate()}
                      disabled={
                        checkout.isPending ||
                        !billing.data.billing.stripeConfigured
                      }
                      className="rounded bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
                    >
                      {checkout.isPending ? 'Opening Stripe…' : 'Subscribe'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openPortal.mutate()}
                      disabled={openPortal.isPending || !billing.data.billing.hasCustomer}
                      className="rounded border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50 disabled:opacity-50"
                    >
                      {openPortal.isPending ? 'Opening…' : 'Manage billing'}
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
                <Stat label="Seats purchased" value={billing.data.billing.seatsPurchased} />
                <Stat
                  label="Seats used this period"
                  value={billing.data.billing.seatsUsed}
                  warn={
                    billing.data.billing.seatsUsed > billing.data.billing.seatsPurchased &&
                    billing.data.billing.status === 'active'
                  }
                />
                <Stat
                  label="Period ends"
                  display={
                    billing.data.billing.currentPeriodEnd
                      ? new Date(billing.data.billing.currentPeriodEnd).toLocaleDateString()
                      : '—'
                  }
                />
              </div>

              {billing.data.billing.cancelAtPeriodEnd && (
                <p className="mt-4 text-sm text-amber-900">
                  Subscription is set to cancel at the end of this period.
                </p>
              )}

              {billing.data.billing.seatsUsed > billing.data.billing.seatsPurchased &&
                billing.data.billing.status === 'active' && (
                  <p className="mt-4 text-sm text-amber-900">
                    You're over your purchased seat count. We won't cut off student access — you can
                    adjust your subscription quantity in Stripe.
                  </p>
                )}
            </section>

            <section className="mt-8 rounded-lg border border-zinc-200 bg-white p-5">
              <h2 className="text-lg font-semibold">Recent invoices</h2>
              {billing.data.invoices.length === 0 ? (
                <p className="mt-2 text-sm text-zinc-600">
                  No invoices yet. Stripe creates one at the end of each billing period.
                </p>
              ) : (
                <table className="mt-3 w-full overflow-hidden rounded border border-zinc-200 text-sm">
                  <thead className="bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500">
                    <tr>
                      <th className="px-4 py-2">Date</th>
                      <th className="px-4 py-2">Number</th>
                      <th className="px-4 py-2">Amount</th>
                      <th className="px-4 py-2">Status</th>
                      <th className="px-4 py-2"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {billing.data.invoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className="px-4 py-2 text-zinc-700">
                          {new Date(inv.createdAt).toLocaleDateString()}
                        </td>
                        <td className="px-4 py-2 font-mono text-xs text-zinc-700">
                          {inv.number ?? '—'}
                        </td>
                        <td className="px-4 py-2 text-zinc-700">
                          {formatMoney(inv.amountDue, inv.currency)}
                        </td>
                        <td className="px-4 py-2 text-zinc-700">{inv.status ?? '—'}</td>
                        <td className="px-4 py-2 text-right">
                          {inv.hostedInvoiceUrl && (
                            <a
                              href={inv.hostedInvoiceUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="text-xs text-zinc-700 underline hover:text-zinc-900"
                            >
                              View
                            </a>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </>
        )}
      </div>
    </Layout>
  );
}

function Stat({
  label,
  value,
  display,
  warn,
}: {
  label: string;
  value?: number;
  display?: string;
  warn?: boolean;
}) {
  return (
    <div
      className={`rounded border p-3 ${
        warn ? 'border-amber-300 bg-amber-50' : 'border-zinc-200 bg-zinc-50'
      }`}
    >
      <div className="text-xs uppercase tracking-wide text-zinc-500">{label}</div>
      <div className={`mt-1 font-mono text-lg font-semibold ${warn ? 'text-amber-900' : 'text-zinc-900'}`}>
        {display ?? (value !== undefined ? value.toLocaleString() : '—')}
      </div>
    </div>
  );
}

function formatMoney(amountInMinor: number, currency: string): string {
  const amount = amountInMinor / 100;
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency.toUpperCase()}`;
  }
}
