// Debug Duck wire-format types.
// This package is types-only and shared between the extension client and the
// wrapper server. Keep it free of runtime code so both consumers can use
// `import type` and avoid any module-resolution surprises.

export type DuckRole = 'student' | 'duck';

export interface ChatMessage {
  role: DuckRole;
  content: string;
}

export type DiagnosticSeverity = 'error' | 'warning' | 'info' | 'hint';

export interface ChatContext {
  file?: { path: string; languageId: string; text: string };
  selection?: { text: string; startLine: number; endLine: number };
  diagnostics?: Array<{ severity: DiagnosticSeverity; message: string; line: number }>;
}

export interface ChatRequest {
  conversationId: string;
  messages: ChatMessage[];
  context?: ChatContext;
  /**
   * Optional teacher-defined assignment the student is working on. The wrapper
   * uses it to scope analytics and inject relevant material into the prompt.
   */
  assignmentId?: number | null;
}

/** Student-facing view of an assignment (returned by GET /v1/assignments). */
export interface StudentAssignment {
  id: number;
  name: string;
  description: string;
}

export interface StudentAssignmentListResponse {
  assignments: StudentAssignment[];
}

export interface AuthRedeemRequest {
  classCode: string;
  studentName?: string;
}

export interface AuthRedeemResponse {
  token: string;
  classId: string;
  displayName: string;
}

// =====================================================================
// Teacher portal API — POST/GET shapes under /portal/*. Cookie-authed.
// =====================================================================

export interface PortalTeacher {
  id: number;
  email: string;
  name: string | null;
}

export interface PortalAuthRequestBody {
  email: string;
}

export interface PortalAuthRequestResponse {
  ok: true;
}

export interface PortalAuthRedeemBody {
  token: string;
}

export interface PortalAuthRedeemResponse {
  teacher: PortalTeacher;
}

export interface PortalAuthMeResponse {
  teacher: PortalTeacher;
}

export interface PortalErrorResponse {
  error: { message: string };
}

export interface PortalClassSummary {
  id: number;
  name: string;
  code: string;
  studentCount: number;
  createdAt: string; // ISO 8601
}

export interface PortalClassListResponse {
  classes: PortalClassSummary[];
}

export interface PortalClassCreateBody {
  name: string;
  codePrefix?: string;
}

export interface PortalClassCreateResponse {
  class: PortalClassSummary;
}

export type PortalStudentStatus = 'invited' | 'active' | 'unrostered';

export interface PortalRosterUploadResult {
  added: number;
  matched: number;
  skipped: number;
  errors: Array<{ row: number; message: string }>;
}

export interface PortalStudent {
  id: number;
  name: string;
  email: string | null;
  status: PortalStudentStatus;
  lastActiveAt: string | null;
}

export interface PortalClassDetailResponse {
  class: PortalClassSummary;
  students: PortalStudent[];
}

export interface PortalClassPatchBody {
  name?: string;
}

// --- Class settings ---

export interface AllowedModel {
  id: string;
  label: string;
  hint?: string;
}

export const ALLOWED_MODELS: readonly AllowedModel[] = [
  { id: 'claude-haiku-4-5', label: 'Haiku 4.5', hint: 'Fastest, lowest cost.' },
  { id: 'claude-sonnet-4-6', label: 'Sonnet 4.6', hint: 'Balanced speed and intelligence.' },
  { id: 'claude-opus-4-7', label: 'Opus 4.7', hint: 'Most capable. Higher cost.' },
] as const;

export const DEFAULT_MODEL_ID = 'claude-sonnet-4-6';

export interface PortalClassSettings {
  classId: number;
  model: string;
  systemPromptAddendum: string;
  rateLimitPerPeriod: number | null;
  periodSeconds: number;
}

export interface PortalClassSettingsResponse {
  settings: PortalClassSettings;
  allowedModels: AllowedModel[];
}

export interface PortalClassSettingsPatchBody {
  model?: string;
  systemPromptAddendum?: string;
  rateLimitPerPeriod?: number | null;
  periodSeconds?: number;
}

// --- Phase 3: usage stats + conversation viewer ---

export interface PortalClassUsageRow {
  studentId: number;
  studentName: string;
  studentStatus: PortalStudentStatus;
  turnsInPeriod: number;
  tokensInInPeriod: number;
  tokensOutInPeriod: number;
  lastActiveAt: string | null;
}

export interface PortalClassUsageResponse {
  windowSeconds: number;
  totalTurnsInPeriod: number;
  totalTokensInInPeriod: number;
  totalTokensOutInPeriod: number;
  byStudent: PortalClassUsageRow[];
}

export interface PortalConversationSummary {
  id: number;
  clientId: string;
  startedAt: string;
  lastMessageAt: string;
  messageCount: number;
}

export interface PortalConversationListResponse {
  student: PortalStudent;
  conversations: PortalConversationSummary[];
}

export interface PortalConversationMessage {
  id: number;
  role: 'student' | 'duck';
  content: string;
  tokensIn: number | null;
  tokensOut: number | null;
  model: string | null;
  createdAt: string;
}

export interface PortalConversationDetailResponse {
  conversation: PortalConversationSummary & { studentId: number; studentName: string };
  messages: PortalConversationMessage[];
}

// --- Phase 4: assignments + materials ---

export interface PortalAssignmentMaterial {
  id: number;
  filename: string;
  mime: string;
  sizeBytes: number;
  createdAt: string;
  /** true iff the wrapper can read this file's bytes back into the prompt. */
  isTextLike: boolean;
}

export interface PortalAssignmentSummary {
  id: number;
  classId: number;
  name: string;
  description: string;
  archivedAt: string | null;
  materialCount: number;
  createdAt: string;
}

export interface PortalAssignmentDetail extends PortalAssignmentSummary {
  materials: PortalAssignmentMaterial[];
}

export interface PortalAssignmentListResponse {
  assignments: PortalAssignmentSummary[];
}

export interface PortalAssignmentDetailResponse {
  assignment: PortalAssignmentDetail;
}

export interface PortalAssignmentCreateBody {
  name: string;
  description?: string;
}

export interface PortalAssignmentPatchBody {
  name?: string;
  description?: string;
  archived?: boolean;
}

// --- Phase 5: billing ---

export type PortalSubscriptionStatus =
  | 'none'
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'canceled'
  | 'incomplete'
  | 'incomplete_expired'
  | 'unpaid'
  | 'paused';

export interface PortalInvoiceSummary {
  id: string;
  number: string | null;
  amountDue: number;
  amountPaid: number;
  currency: string;
  status: string | null;
  createdAt: string;
  hostedInvoiceUrl: string | null;
}

export interface PortalBillingStatus {
  status: PortalSubscriptionStatus;
  planLabel: string | null;
  seatsPurchased: number;
  /** Distinct students with chat activity in the current Stripe period (or the calendar month). */
  seatsUsed: number;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  stripeConfigured: boolean;
  hasCustomer: boolean;
}

export interface PortalBillingResponse {
  billing: PortalBillingStatus;
  invoices: PortalInvoiceSummary[];
}

export interface PortalBillingCheckoutResponse {
  url: string;
}

export interface PortalBillingPortalResponse {
  url: string;
}
