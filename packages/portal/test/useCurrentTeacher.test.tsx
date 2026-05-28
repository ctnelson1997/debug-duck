import { describe, expect, it, vi, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useCurrentTeacher } from '../src/hooks/useCurrentTeacher';
import { PortalApiError, portalApi } from '../src/api/portalClient';

function wrap() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

describe('useCurrentTeacher', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns the teacher when /portal/auth/me succeeds', async () => {
    vi.spyOn(portalApi, 'me').mockResolvedValue({
      teacher: { id: 42, email: 'teacher@school.edu' } as never,
    });

    const { result } = renderHook(() => useCurrentTeacher(), { wrapper: wrap() });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.data).toEqual({ id: 42, email: 'teacher@school.edu' });
  });

  it('returns null (not an error) when the API responds 401', async () => {
    vi.spyOn(portalApi, 'me').mockRejectedValue(new PortalApiError(401, 'unauthenticated'));

    const { result } = renderHook(() => useCurrentTeacher(), { wrapper: wrap() });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.data).toBeNull();
    expect(result.current.isError).toBe(false);
  });

  it('propagates non-401 errors', async () => {
    vi.spyOn(portalApi, 'me').mockRejectedValue(new PortalApiError(500, 'boom'));

    const { result } = renderHook(() => useCurrentTeacher(), { wrapper: wrap() });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toBeInstanceOf(PortalApiError);
  });
});
