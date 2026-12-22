// Mirrors server/src/schemas.ts (zod is the source of truth) — keep in sync by hand.

export type Language = "uk" | "en";

/** The most text one description or one invitation field may hold. Mirrors
 *  `TEXT_MAX` in schemas.ts; over it the server answers 400. */
export const TEXT_MAX = 2000;

// Share-loop attribution (adr-013 §3, widened by adr-017 §7): where the host
// arrived from. A closed enum and never the referring invitation id — what
// adr-013 forbade is per-invitation credit, which would build the host graph
// adr-012 and adr-005 both refused. A third origin carries no id and builds no
// graph, so `gallery` respects that rule rather than bending it.
export type GenerateSource = "direct" | "guest" | "gallery";

export interface EventBrief {
  event_type: string;
  hosts: string[];
  date: string | null;
  time: string | null;
  venue: string | null;
  city: string | null;
  tone: string;
  language: Language;
  extra_details: string | null;
}

export const COPY_FIELDS = [
  "title",
  "greeting",
  "body",
  "details_line",
  "rsvp_prompt",
  "closing",
] as const;
export type CopyField = (typeof COPY_FIELDS)[number];

export type InvitationCopy = Record<CopyField, string>;

export const PALETTES = ["warm", "elegant", "playful", "minimal", "festive", "romantic"] as const;
export const TYPOGRAPHIES = ["serif", "sans", "script"] as const;
export const LAYOUTS = ["classic", "banner", "split"] as const;
export const ORNAMENTS = ["none", "floral", "geometric", "sparkle"] as const;

export interface DesignTokens {
  palette: (typeof PALETTES)[number];
  typography: (typeof TYPOGRAPHIES)[number];
  layout: (typeof LAYOUTS)[number];
  ornament: (typeof ORNAMENTS)[number];
}

// Opaque server-issued asset reference for the optional AI background layer
// (adr-009); absent/null = CSS-only card.
export interface BackgroundRef {
  id: string;
}

export interface Invitation {
  brief: EventBrief;
  copy: InvitationCopy;
  design: DesignTokens;
  background?: BackgroundRef | null;
}

// Publish + RSVP

export interface PublishResult {
  id: string;
  version: number;
  manage_token: string;
}

export interface PublishedInvitation {
  id: string;
  version: number;
  /** ISO time of the first publish. A brief's date usually has no year, so
   *  read it against this, never against today (FR-4.9). */
  published_at: string;
  invitation: Invitation;
}

/** What a guest said (adr-019 §9.1). Mirrors `RsvpAnswer` in schemas.ts. */
export type RsvpAnswer = "yes" | "no" | "maybe";

export interface RsvpInput {
  name: string;
  answer: RsvpAnswer;
  /** True for a yes only: "counts toward the headcount". Sent beside
   *  `answer` so a server that predates the maybe, after a revert, still
   *  reads the reply. Read `answer` to know what a guest said. */
  attending: boolean;
  guests_count: number;
  note: string | null;
}

export interface RsvpEntry extends RsvpInput {
  created_at: string;
  /** Computed server-side, never stored: a later answer from the same guest
   *  replaced this one (adr-010 §5). Superseded entries stay in the list as
   *  history but are excluded from `RsvpSummary.counts`. */
  superseded: boolean;
}

export interface RsvpCounts {
  yes: number;
  no: number;
  /** Reported beside yes and no, never added to `guests` (adr-019 §9.1). */
  maybe: number;
  guests: number;
}

export interface RsvpSummary {
  rsvps: RsvpEntry[];
  counts: RsvpCounts;
}

// Batch response counts for the returning-host landing list (adr-012, FR-5.7).
// Mirrors the server's CountsRequest/CountsResponse by hand (NFR-8).
export interface CountsRequestItem {
  id: string;
  token: string;
  /** The browser's `inv-manage-seen:<id>` marker; absent on a first visit. */
  seen_at?: string;
}

export type CountsResultStatus = "ok" | "forbidden" | "not_found";

export interface CountsResult {
  id: string;
  status: CountsResultStatus;
  /** Present only when `status` is "ok". */
  counts?: RsvpCounts;
  new_since?: number;
}

export interface CountsResponse {
  results: CountsResult[];
}

// Host accounts (adr-014 §5). Mirrors the server's KeyringEntry by hand
// (NFR-8). Deliberately field-for-field compatible with `HostInvitation` in
// `hostInvitations.ts` plus the token: the keyring seeds the browser-local
// state the app already runs on rather than introducing a second one.
export interface KeyringEntry {
  id: string;
  manage_token: string;
  title: string;
  published_at: string;
  palette: DesignTokens["palette"];
}

export interface KeyringResponse {
  invitations: KeyringEntry[];
}

/** Filing this browser's invitations into the account's keyring on sign-in
 *  (adr-014 §5). Mirrors the server's `ClaimResult`/`ClaimResponse` by hand
 *  (NFR-8). Per-item statuses, so one token that no longer resolves cannot
 *  cost the host the rest of the batch. */
export type ClaimResultStatus = "ok" | "forbidden" | "not_found";

export interface ClaimResult {
  id: string;
  status: ClaimResultStatus;
}

export interface ClaimResponse {
  results: ClaimResult[];
  /** Rows actually inserted — not items that succeeded. Re-claiming what the
   *  account already holds is a no-op, and only this number can tell the host
   *  something changed without saying so on every sign-in. */
  linked: number;
}

/** What deleting an account returns (adr-014 §9). The invitations are
 *  deliberately retained: guests hold their share links, the RSVPs are the
 *  guests' data, and the manage token survives on the record. */
export interface AccountDeletion {
  deleted: boolean;
  invitations_retained: number;
}

/** What `/api/auth/session` reports. `configured` is the deployment's answer
 *  to "is sign-in available at all" (adr-014 §7) — the client must not show a
 *  sign-in affordance when it is false. */
export interface AuthSession {
  configured: boolean;
  /** Whether a first publish will be refused without an account (adr-014 §2).
   *  Read before the host presses Publish, so the gate can be the first frame
   *  of the share panel rather than a reaction to a 401. */
  publish_gate: boolean;
  /** Whether this deployment can send reply notifications at all (adr-015 §8).
   *  False means the share panel shows no notification line — a promise of
   *  email a mail-less deployment will never keep is worse than saying
   *  nothing. */
  notifications: boolean;
  signed_in: boolean;
  email: string | null;
}

/** A host's reply-notification preference for one invitation (adr-015 §7).
 *  Mirrors the server's `NotificationPref` by hand (NFR-8). */
export interface NotificationPref {
  enabled: boolean;
}

// BYOK (ADR-006): the host's own provider key, kept in this browser only.
export type ByokProvider = "anthropic" | "gemini" | "openai";

export interface ByokKey {
  provider: ByokProvider;
  key: string;
}
