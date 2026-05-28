import type {
  PortalAuthMeResponse,
  PortalAuthRedeemBody,
  PortalAuthRedeemResponse,
  PortalAuthRequestBody,
  PortalAuthRequestResponse,
  PortalClassCreateBody,
  PortalClassCreateResponse,
  PortalClassDetailResponse,
  PortalClassListResponse,
  PortalClassPatchBody,
  PortalClassSettingsPatchBody,
  PortalClassSettingsResponse,
  PortalClassUsageResponse,
  PortalConversationDetailResponse,
  PortalConversationListResponse,
  PortalErrorResponse,
  PortalRosterUploadResult,
  PortalAssignmentCreateBody,
  PortalAssignmentDetailResponse,
  PortalAssignmentListResponse,
  PortalAssignmentPatchBody,
  PortalBillingCheckoutResponse,
  PortalBillingPortalResponse,
  PortalBillingResponse,
} from '@debug-duck/contract';

export class PortalApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = 'PortalApiError';
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    credentials: 'include',
    headers: {
      'content-type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) {
    let message = res.statusText;
    try {
      const body = (await res.json()) as PortalErrorResponse;
      if (body.error?.message) message = body.error.message;
    } catch {
      // fall through with statusText
    }
    throw new PortalApiError(res.status, message);
  }
  return (await res.json()) as T;
}

export const portalApi = {
  requestMagicLink: (body: PortalAuthRequestBody) =>
    request<PortalAuthRequestResponse>('/portal/auth/request', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  redeemMagicLink: (body: PortalAuthRedeemBody) =>
    request<PortalAuthRedeemResponse>('/portal/auth/redeem', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  me: () => request<PortalAuthMeResponse>('/portal/auth/me'),

  signout: () =>
    request<{ ok: true }>('/portal/auth/signout', {
      method: 'POST',
    }),

  listClasses: () => request<PortalClassListResponse>('/portal/classes'),

  createClass: (body: PortalClassCreateBody) =>
    request<PortalClassCreateResponse>('/portal/classes', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getClass: (id: number) => request<PortalClassDetailResponse>(`/portal/classes/${id}`),

  updateClass: (id: number, body: PortalClassPatchBody) =>
    request<PortalClassCreateResponse>(`/portal/classes/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  uploadRoster: async (classId: number, file: File): Promise<PortalRosterUploadResult> => {
    const form = new FormData();
    form.append('file', file);
    const res = await fetch(`/portal/classes/${classId}/students/roster`, {
      method: 'POST',
      credentials: 'include',
      body: form,
    });
    if (!res.ok) {
      let message = res.statusText;
      try {
        const body = (await res.json()) as PortalErrorResponse;
        if (body.error?.message) message = body.error.message;
      } catch {
        // fall through
      }
      throw new PortalApiError(res.status, message);
    }
    return (await res.json()) as PortalRosterUploadResult;
  },

  deleteStudent: (classId: number, studentId: number) =>
    request<{ ok: true }>(`/portal/classes/${classId}/students/${studentId}`, {
      method: 'DELETE',
    }),

  getSettings: (classId: number) =>
    request<PortalClassSettingsResponse>(`/portal/classes/${classId}/settings`),

  updateSettings: (classId: number, body: PortalClassSettingsPatchBody) =>
    request<PortalClassSettingsResponse>(`/portal/classes/${classId}/settings`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  getUsage: (classId: number, windowSeconds?: number) => {
    const query = windowSeconds ? `?windowSeconds=${windowSeconds}` : '';
    return request<PortalClassUsageResponse>(`/portal/classes/${classId}/usage${query}`);
  },

  listStudentConversations: (classId: number, studentId: number) =>
    request<PortalConversationListResponse>(
      `/portal/classes/${classId}/students/${studentId}/conversations`,
    ),

  getConversation: (classId: number, conversationId: number) =>
    request<PortalConversationDetailResponse>(
      `/portal/classes/${classId}/conversations/${conversationId}`,
    ),

  listAssignments: (classId: number) =>
    request<PortalAssignmentListResponse>(`/portal/classes/${classId}/assignments`),

  createAssignment: (classId: number, body: PortalAssignmentCreateBody) =>
    request<PortalAssignmentDetailResponse>(`/portal/classes/${classId}/assignments`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getAssignment: (classId: number, assignmentId: number) =>
    request<PortalAssignmentDetailResponse>(
      `/portal/classes/${classId}/assignments/${assignmentId}`,
    ),

  updateAssignment: (classId: number, assignmentId: number, body: PortalAssignmentPatchBody) =>
    request<PortalAssignmentDetailResponse>(
      `/portal/classes/${classId}/assignments/${assignmentId}`,
      { method: 'PATCH', body: JSON.stringify(body) },
    ),

  uploadAssignmentMaterial: async (classId: number, assignmentId: number, file: File) => {
    const form = new FormData();
    form.append('file', file);
    const res = await fetch(
      `/portal/classes/${classId}/assignments/${assignmentId}/materials`,
      { method: 'POST', credentials: 'include', body: form },
    );
    if (!res.ok) {
      let message = res.statusText;
      try {
        const body = (await res.json()) as PortalErrorResponse;
        if (body.error?.message) message = body.error.message;
      } catch {
        // fall through
      }
      throw new PortalApiError(res.status, message);
    }
    return (await res.json()) as { material: { id: number } };
  },

  deleteAssignmentMaterial: (classId: number, assignmentId: number, materialId: number) =>
    request<{ ok: true }>(
      `/portal/classes/${classId}/assignments/${assignmentId}/materials/${materialId}`,
      { method: 'DELETE' },
    ),

  assignmentMaterialDownloadUrl: (classId: number, assignmentId: number, materialId: number) =>
    `/portal/classes/${classId}/assignments/${assignmentId}/materials/${materialId}/download`,

  getBilling: () => request<PortalBillingResponse>('/portal/billing'),
  startCheckout: () =>
    request<PortalBillingCheckoutResponse>('/portal/billing/checkout', { method: 'POST' }),
  openBillingPortal: () =>
    request<PortalBillingPortalResponse>('/portal/billing/portal', { method: 'POST' }),
};
