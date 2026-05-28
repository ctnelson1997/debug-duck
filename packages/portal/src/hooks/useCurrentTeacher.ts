import { useQuery } from '@tanstack/react-query';
import type { PortalTeacher } from '@debug-duck/contract';
import { PortalApiError, portalApi } from '../api/portalClient';

export function useCurrentTeacher() {
  return useQuery<PortalTeacher | null>({
    queryKey: ['portal', 'me'],
    queryFn: async () => {
      try {
        const { teacher } = await portalApi.me();
        return teacher;
      } catch (err) {
        if (err instanceof PortalApiError && err.status === 401) return null;
        throw err;
      }
    },
    staleTime: 60_000,
    retry: false,
  });
}
