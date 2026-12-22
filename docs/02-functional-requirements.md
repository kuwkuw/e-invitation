# 02 — Functional requirements

IDs are stable; reference them in PRs and ADRs. "Status: built" means
implemented and covered by the current code; file references point at the
implementation.

## FR-1 Generate invitation from one sentence

**Status: built** — `POST /api/invitations/generate`
([routes/invitations.ts](../server/src/routes/invitations.ts),
[pipeline/generate.ts](../server/src/pipeline/generate.ts))

- FR-1.1 Input is a free-text description (`GenerateRequest`), typically one
  sentence. A chat message holds up to 500 characters; the editor re-sends
  the accumulated description every turn, so the description as a whole holds
  up to 2000 (`TEXT_MAX`). A message that would pass that is not sent, and the
  chat says the description is full. *Amended 2026-12-22: the limit was 500 on
  the whole description, so a long chat failed without saying why.*
- FR-1.2 The system extracts a structured `EventBrief`: event type, hosts,
  date, time, venue, city, tone, language, extra details. Facts absent from the
  sentence are `null` — never invented.
- FR-1.3 From the brief the system produces, **in parallel**, the invitation
  copy (6 fields: title, greeting, body, details_line, rsvp_prompt, closing)
  and the design tokens (palette, typography, layout, ornament).
- FR-1.4 The response is a complete `Invitation` JSON (brief + copy + design);
  the client renders it immediately as an editable preview.
- FR-1.5 The copy is written in the language of the input sentence
  (`EventBrief.language`, `uk` or `en`).
- FR-1.6 If all routed models fail, respond `502` with a user-safe error.
- FR-1.7 When the resulting brief carries no date a calendar can read — absent,
  or written too vaguely to yield a day ("у вересні") — the editor chat asks the
  host for one, once, after the invitation appears
  ([useInvitationEditor.ts](../web/src/hooks/useInvitationEditor.ts)). The test
  is the same `parseEventStart` the guest page uses, because a date that fails
  it is exactly the date that hides add-to-calendar there (FR-4.5) — and FR-1.2
  plus the copy stage's write-around-it rule otherwise leave the host with a
  card that looks complete. The prompt never blocks generating or publishing: a
  save-the-date without a day is a valid invitation.
- FR-1.8 An invitation whose date reads as a **day already gone by cannot be
  published**. The chat says so on every turn the date is still stale, the
  Publish button is disabled, and `usePublishing.publish` refuses the same
  invitation whatever path asks — the press, a republish, or the resume a host
  lands in after signing in. One rule behind all three: `isPastDate` in
  [calendar.ts](../web/src/calendar.ts), the same parser FR-1.7 and FR-4.5 use.
  Only an explicit year can trip it: FR-1.2 has the model copy the date as the
  host wrote it, and a year-less date is rolled forward to its next occurrence,
  so this is a stale year and nothing else. The comparison is by **calendar
  day** in the host's own local time, so an event that started earlier today is
  not past — and the check is client-side for that reason, where "today" is the
  host's day rather than the server's UTC one. A date **no** calendar can read
  is not a past date: a save-the-date stays publishable and gets FR-1.7's nudge
  instead. Nothing else is blocked — the invitation still generates, edits,
  regenerates and takes a background; only the share link waits for a date the
  event can actually happen on.

## FR-2 Edit and regenerate per field

**Status: built** — `POST /api/invitations/regenerate-field`
([pipeline/copy.ts](../server/src/pipeline/copy.ts), [App.tsx](../web/src/App.tsx))

- FR-2.1 Every copy field is directly editable in the UI; edits are local state
  until published.
- FR-2.2 Any single copy field can be regenerated: request carries the brief,
  the field name, and the current value; response is one rewritten value.
- FR-2.3 Whole-invitation regeneration is intentionally not offered
  (see [decisions/adr-004-per-field-regeneration.md](decisions/adr-004-per-field-regeneration.md)).
- FR-2.4 Each regeneration is counted per field for the regenerate-rate metric.

## FR-3 Publish & share

**Status: built** — `POST /api/invitations/publish`
([store.ts](../server/src/store.ts))

- FR-3.1 Publishing snapshots the current invitation and returns `{id, version,
  manage_token}`. The share URL is `/i/:id`.
- FR-3.2 Republishing (same `id` + valid `manage_token`) appends a new
  **version**; the guest page always serves the latest version. Old versions
  are retained.
- FR-3.3 The `manage_token` is the only host credential (capability token — no
  accounts). The web client stores it at publish under `inv-manage:<id>` and
  reads it back at `/manage/:id` (FR-5.4), so host access outlives the editor
  session that published it.
- FR-3.4 **One editor session is one event, and keeps one link.** A chat turn
  adds a detail to the description and re-runs generation on all of it
  ([useInvitationEditor.ts](../web/src/hooks/useInvitationEditor.ts)), so it
  refines the event rather than starting another; it, a field edit, a design
  change and a background all change what the next Publish sends as a new
  version of the same link (FR-3.2). The sign-in round trip keeps the link
  too: the parked draft carries it (adr-014 §2). A new event is a new
  session: leaving `/create` discards the editor's state, so the next
  publish there mints a new link, and a gallery sample opens one with a full
  page load. *Amended 2026-10-24:* this said "a fresh generation detaches
  from any previously published link", which was true of the form editor,
  where each generate replaced the description. The chat editor (2026-07-16)
  made each generate a refinement of the same event and kept the link on
  purpose; the requirement's text had not followed it.
- FR-3.5 OG image for messenger link unfurling: `GET
  /api/invitations/:id/og.png` renders a 1200×630 PNG server-side from the
  design tokens ([render.ts](../server/src/og/render.ts)); `GET /i/:id` serves
  the SPA shell with `og:*` meta injected for crawlers.
- FR-3.6 Where the browser has `navigator.share`, the share panel's primary
  action opens the native share sheet with the **guest** link, and copying
  steps down to a secondary button beside it
  ([SharePanel.tsx](../web/src/components/editor/SharePanel.tsx)); everywhere
  else the panel is copy-only as before. The sheet carries the title *as
  published*, never the manage token (FR-3.3) — its targets are the group
  chats that link must not reach. Dismissing the sheet does nothing: only a
  genuine failure falls back to the clipboard, so a cancel is never answered
  with "Copied!". The panel's one-filled-accent hierarchy
  ([adr-010](decisions/adr-010-host-manage-link.md) §3) is a rule about count
  and survives unchanged; both buttons act on the public link and sit above
  the divider.
- FR-3.7 **The editor on paper**
  ([adr-019](decisions/adr-019-paper-direction.md) §7). The card sits on the
  guest page's deckled mat at the guest's width: a 460 px mat on desktop, the
  guest page's 20 px sides on a phone. The design controls are five underlined
  tabs under the card — Палітра, Шрифт, Макет (composition and ornament),
  Конверт, Фон — that stay pinned to the pane's bottom; «Конверт» shows the
  envelope a guest opens first, with the hosts' seal, and asks nothing. The
  header is a bar with the hosts' seal beside the title. **After a publish**
  it links to `/manage/:id` with the replies so far, «16 буде · 3 ні · 2
  можливо»: the headcount (FR-5.2's `guests`), then the declines and the
  maybes, each only when someone gave it. The counts come from
  `POST /api/invitations/counts` for the one invitation (FR-5.7's endpoint),
  never `/rsvps`, so no guest's name or note reaches the editor; they refresh
  after each publish and when the tab comes back, and a failure leaves the
  link reading «Відповіді». On a phone the link takes a row of its own under
  the bar.

## FR-4 Guest page & RSVP

**Status: built** — `GET /api/invitations/:id`,
`POST /api/invitations/:id/rsvp`, `POST /api/invitations/:id/view`
([GuestPage.tsx](../web/src/GuestPage.tsx))

- FR-4.1 The share link renders the published invitation publicly — no
  authentication, no registration.
- FR-4.2 The public payload contains only the latest invitation version: never
  the manage token, never other guests' RSVPs.
- FR-4.3 A guest RSVPs with: name (≤100 chars), an answer — yes, no or
  «Ще не знаю» — a party size 1–10 for a yes only, and an optional note
  (≤500 chars). The record stores the answer as `answer` beside `attending`,
  which is true for a yes only, so a reader that predates the maybe still
  counts right; a record written before it has `attending` alone and reads
  as yes or no (adr-019 §9.1). A client that sends `attending` alone is still
  accepted. *Amended 2026-10-24: the answer was yes or no.*
- FR-4.4 RSVPs append to the invitation record and are never mutated or
  removed — a guest changes their mind by submitting again. Collapsing those
  re-submissions is a read-time concern of the host view (FR-5.5), so the
  stored record stays a full history.
- FR-4.5 The guest can download an `.ics` calendar event built client-side
  from the brief ([calendar.ts](../web/src/calendar.ts)), before or after
  replying: best-effort bilingual parsing of the free-text date/time (all-day
  without a time, 2 hours with one); the action is hidden when no date
  parses. *Amended 2026-10-24 ([adr-019](decisions/adr-019-paper-direction.md)
  §5.2): it was offered only after an attending RSVP.*
- FR-4.6 A share link that cannot resolve — unpublished, deleted, truncated in
  a chat app, or otherwise malformed — renders the dead-link state, never the
  marketing page. An id that cannot be one the server minted is answered
  without a request, since there is nothing to ask about
  ([adr-011](decisions/adr-011-client-router.md) §3). On a direct load the
  server answers a dead `/i/:id` with the app shell and a 404 status
  (`noindex, nofollow`, no canonical, no prerendered copy), so the app can say
  so in words. *Fixed 2026-10-24: it used to answer with a JSON body, which is
  what a guest saw.*
- FR-4.7 The guest page carries exactly one link back to the product
  ([GuestCta.tsx](../web/src/components/guest/GuestCta.tsx),
  [adr-013](decisions/adr-013-share-loop-instrumentation.md) §7): the INVINTO
  wordmark plus one muted line, below the reply card, in the guest's chrome
  language (FR-6.3), present in both the form and post-RSVP states. It links to
  `/create?ref=guest` and never becomes a modal, a card, or an accent-coloured
  action — the guest experience must not degrade for it, since that experience
  is what makes the link worth having ([07-monetization.md](07-monetization.md)
  §5.2). One placement, not two: measuring one yields a number, measuring two
  yields neither.
- FR-4.8 A guest's first open in a browser starts on an envelope
  ([Envelope.tsx](../web/src/components/guest/Envelope.tsx),
  [adr-019](decisions/adr-019-paper-direction.md) §5.1): the invitation's
  title and a seal carrying the hosts' monogram. The seal, «Пропустити» or
  Escape opens it in ≤ 1.2 s, and the page is loaded beneath it from the start
  (inert while it is up). "First open" is `inv-viewed:<id>` read once at mount,
  before the view beacon writes it. A returning guest, or one who asks for
  reduced motion, never sees it; blocked storage shows it every time. The view
  is still counted on load, not on open (adr-013).
- FR-4.9 Around the card: a pinned bar with the seal, `details_line` (its first
  line, then the rest joined), and a «Відповісти» link to the reply card; a
  countdown, «До свята N днів» or «Свято сьогодні!», hidden when the date
  doesn't parse or has passed (a date with no year is read against the
  invitation's first publish, `published_at`, never against today, here, in
  the calendar file and on `/manage/:id`); and «Маршрут», a maps search for the venue and
  city, hidden when both are null (adr-019 §5.2, §9.4). The monogram is the
  first two hosts' initials from `brief.hosts` («М&А»), one letter for one
  host, and INVINTO's letter for none, so nothing new is stored (§9.2). After a
  yes, sharing the link is offered in the thanks card.
- FR-4.10 The reply card offers «Ще не знаю» as a third radio in the same
  group, on a quieter full-width row beneath yes and no
  ([adr-019](decisions/adr-019-paper-direction.md) §9.1). A maybe asks no
  party size and sends one. Its thanks card takes a no's muted seal and pill,
  «Дякуємо, що відповіли», «Ви ще вирішуєте», and a line pointing at «Змінити
  відповідь»; sharing the link stays a yes's.
## FR-5 Host views responses

**Status: built** — `GET /api/invitations/:id/rsvps`,
`POST /api/invitations/counts`,
[adr-010](decisions/adr-010-host-manage-link.md),
[adr-012](decisions/adr-012-batch-response-counts.md),
[ManagePage.tsx](../web/src/ManagePage.tsx)

- FR-5.1 Requires the `x-manage-token` header matching the record's token
  (constant-time comparison).
- FR-5.2 Returns the full RSVP list plus aggregate counts: yes, no, maybe, and
  total guests among attendees. A maybe is reported beside yes and no and
  never added to the guests. Counts cover the live answers only (FR-5.5).
  Every entry carries `answer`, read from either era of record (FR-4.3).
- FR-5.3 The dashboard exports the list as CSV, built client-side from the
  fetched data ([csv.ts](../web/src/csv.ts)): UTF-8 BOM (so Excel reads
  Cyrillic), localized headers/answers (yes, no or «Можливо»), guest count
  blank on a no or a maybe, and a status column marking superseded rows —
  every row is exported, so the file is a full record.
- FR-5.4 **Durable host access.** `/manage/:id` is a read-only response
  dashboard ([useHostManage.ts](../web/src/hooks/useHostManage.ts)), composed
  from the public invitation endpoint plus the token-gated RSVP one. The token
  resolves in order: `#t=` URL fragment → `localStorage` → an empty state
  asking the host to paste their manage link. A fragment token is persisted
  and then stripped from the URL; it rides the fragment and never the query
  string, so the credential stays out of server logs and referrer headers.
  Missing token, refused token (`403`), unknown invitation (`404`) and network
  failure are four distinct states with their own wording, and the two
  recoverable ones share one way out.
- FR-5.5 **Re-submissions collapse per guest.** At read time the server groups
  entries by normalized name (trimmed, inner whitespace collapsed,
  case-folded); the latest `created_at` is live, earlier ones are flagged
  `superseded` and excluded from the counts. The full list is still returned
  and the dashboard shows a superseded answer as history beneath the live one.
  Only an exact name match collapses, so two guests sharing a name stay
  visible as two rows rather than silently merging.
- FR-5.6 The share panel offers the manage link as an explicitly subordinate,
  masked action beside the public share link, and the landing page lists a
  returning host's invitations so they find their events by name. **The list is
  the view of whichever store owns the identity** (adr-014 §1, amended): the
  account's keyring where accounts exist, and only for a signed-in host; the
  browser's own `inv-invitations` (browser-local, no secrets) where sign-in is
  unavailable, since there is no other identity there. Signed out with accounts
  available, the page carries no list — only the nav link, bearing the count of
  invitations this browser holds tokens for, which is a statement about local
  state rather than an offer. No access changes with it: every manage token
  survives and `/manage/:id` is unaffected.
- FR-5.7 **Per-row response counts on the returning-host list.**
  `POST /api/invitations/counts` ([adr-012](decisions/adr-012-batch-response-counts.md))
  answers a batch of `{id, token, seen_at?}` items — the app's first request
  carrying more than one capability token. Each item is authorized on its own
  id through the same constant-time compare (FR-5.1), so the response is a
  per-item `status` (`ok`/`forbidden`/`not_found`) and a stale token blanks
  only its own row: the batch is a normal `200` even when every item fails,
  and a `400` is reserved for a malformed or over-cap (>25) body. An `ok`
  result carries the same live-answer `counts` as FR-5.2 (never the RSVP list)
  plus `new_since` — live answers newer than the client's `seen_at` baseline,
  0 when it is absent, computed by the same rule the dashboard uses. Response
  is `no-store`. The landing list renders synchronously from `localStorage`
  ([useHostInvitationCounts.ts](../web/src/hooks/useHostInvitationCounts.ts))
  and fills counts in after: no spinner, no layout shift, and a failed fetch
  is silent — rows show their reply count and a "new" marker where a token
  checked out, and stay plain title/time rows where it did not. The reply
  count is every live answer, a maybe included.
- FR-5.8 **The dashboard on paper** ([adr-019](decisions/adr-019-paper-direction.md)
  §8). A grained page whose header carries the hosts' seal (FR-4.9's
  monogram) beside the title, then `details_line`, then a countdown in the
  host's UI language («До свята N днів», «Свято сьогодні!»), hidden when the
  date doesn't parse or has passed. The summary leads with the headcount
  (FR-5.2's `guests`) over a thin bar of yes, no and maybe, each segment
  sized by its count and absent at zero, with the counts beneath as text; the
  bar is a proportion, never progress toward a total. The list marks a maybe
  with its own pill, «Можливо», and never a party size. Once someone has replied,
  «Нагадати гостям» copies the public link `/i/:id`; before that, the empty
  state's share row is the same action, so the two never show together, and
  a clipboard that refuses fails quietly in both. «Побажання від гостей»
  quotes the newest **live** answer that carries a note, with the guest's
  name, so a replaced answer's note is never quoted (FR-5.5); «Усі побажання
  · N» leads to the response list, and only when more than one live answer has
  a note. The list, CSV, refresh, "N new since your last visit" and the
  superseded history are FR-5.3–5.5 unchanged.

## FR-6 Bilingual UI

**Status: built** — [i18n.ts](../web/src/i18n.ts)

- FR-6.1 The landing page, editor, and guest page each toggle between
  Ukrainian and English (`LangSwitcher`; host surfaces share the persisted
  choice).
- FR-6.2 UI language is independent of invitation copy language (FR-1.5): a
  host can drive an English UI while producing a Ukrainian invitation.
- FR-6.3 On the guest page the toggle switches chrome only and defaults to
  the invitation's language; invitation text is host content and is never
  translated by the switcher.
- FR-6.4 The landing page's demo content — the sample invitation in the hero
  and the mocked reply rows under the RSVP pitch — follows the toggle like
  the rest of the page. Since [adr-019](decisions/adr-019-paper-direction.md)
  §6.1 the hero shows **one** sample, rising out of an envelope after the
  sentence that would make it types itself into a composer; it was three
  side by side, and range now lives in the gallery (FR-14). It is not host
  content: FR-6.3 protects someone's real invitation from being rewritten,
  and a mock-up of one is the single thing an English visitor arriving on
  `/?lang=en` (FR-13.6) is there to judge. Both languages stay in the same
  setting — the names are transliterated, not replaced — so the sample shows
  one product rather than two.

## FR-7 Operational metrics

**Status: built** — `GET /api/metrics` ([metrics.ts](../server/src/metrics.ts))

- FR-7.1 Expose counters: generations, per-field regenerations, backgrounds,
  publishes, RSVPs, and the derived regenerate-rate and publish-rate.
- FR-7.2 Counters persist to `DATA_DIR/metrics.json` (write-then-rename, same
  discipline as the store) and reload on boot, so the KPIs survive restarts
  and deploys. A missing or corrupt file starts them fresh. A counter absent
  from an older file starts at zero rather than resetting the file, so adding
  one never discards history — the whole value of these numbers is that they
  are measured over months.
- FR-7.3 Share-loop counters
  ([adr-013](decisions/adr-013-share-loop-instrumentation.md)):
  `invitation_views` counts guest-page views, and `referred_generations` counts
  generations that arrived from a guest page. Both are **global** — nothing is
  counted per invitation, and no host-facing surface shows reach.
- FR-7.4 The derived `views_per_publish` and `new_hosts_per_publish` accompany
  them. The second is the datum [07-monetization.md](07-monetization.md) §5.1
  gates every commercial option on; when publishing is gated on an account
  (FR-11.5) the baseline block reports it before and after the gate, since the
  gate moves the denominator for reasons unrelated to the share loop
  ([adr-014](decisions/adr-014-host-accounts.md) §7).
- FR-7.5 A view is counted by a beacon the guest page fires after a successful
  load, once per browser per invitation — never from the server-rendered
  `GET /i/:id`, which serves messenger crawlers (FR-3.5) and would count
  unfurls instead of guests. A dead link is not a view. "Unique" therefore
  means "unique browser that has not cleared storage", so the number floats
  high, consistently, by design (adr-013 §2).

## FR-8 BYOK — host's own AI key

**Status: built** — [adr-006](decisions/adr-006-byok-passthrough.md),
`x-llm-provider`/`x-llm-key` headers on the two LLM-backed endpoints

- FR-8.1 A host can save their own provider API key (Gemini, Anthropic, or
  OpenAI) in the editor; it is stored in the browser only and sent as
  headers on generate/regenerate requests.
- FR-8.2 The server uses the key transiently for that request's LLM calls:
  never persisted, never logged (log lines carry only `byok: true`).
- FR-8.3 A BYOK request's model walk is restricted to the key's provider —
  it never falls back onto operator keys.
- FR-8.4 Without the headers, operator-key routing applies unchanged.

## FR-9 Operator-cost guardrails

**Status: built** — [adr-008](decisions/adr-008-operator-cost-guardrails.md),
[guardrails.ts](../server/src/guardrails.ts)

- FR-9.1 Non-BYOK requests to the two LLM-backed endpoints are subject to a
  per-IP daily allowance (defaults: 10 generations, 30 regenerations per UTC
  day); over-limit requests return `429` with a user-safe message.
- FR-9.2 A daily global budget (`DAILY_BUDGET_USD`, default 5) caps operator
  LLM spend using the gateway's per-request cost estimates; once exhausted,
  operator-key requests return `503` until the next UTC day.
- FR-9.3 BYOK requests (FR-8) bypass both guardrails — they spend the
  caller's key. The web client maps `429`/`503` to a bilingual message
  pointing at the BYOK panel.
- FR-9.4 `GET /healthz` reports the configured limits and today's estimated
  spend.
- FR-9.5 A guest's replies (FR-4.3) are subject to a per-IP daily allowance
  of their own (`LIMIT_RSVPS_PER_DAY`, default 30 per UTC day, across every
  invitation), checked after the link resolves and the reply validates; over
  it the endpoint returns `429` and stores nothing. The guest page shows that
  as its own message in the invitation's language, saying to try tomorrow,
  never the generic "try again". No BYOK bypass applies, since no key is
  spent. *Added 2026-10-29, amending adr-008.*
- FR-9.6 The text in a request is bounded: 2000 characters for a description
  and for each brief or copy field, 50 hosts of 300 characters each. Over it
  the endpoint returns `400` and calls no model. The limits are on requests
  only, not on the schemas the models fill in. *Added 2026-12-22.*
- FR-9.7 "Per IP" means the nearest address in `X-Forwarded-For` that is not a
  known proxy, so an address the caller writes into the header changes
  nothing ([adr-008](decisions/adr-008-operator-cost-guardrails.md), amended
  2026-12-22).

## FR-10 Optional AI background layer

**Status: built** — [adr-009](decisions/adr-009-ai-background-layer.md),
`POST /api/invitations/background`, `GET /api/backgrounds/:id`
([imageGen.ts](../server/src/llm/imageGen.ts))

- FR-10.1 From the editor, a host can add an AI-generated background image to
  an existing invitation. The server builds the image prompt from the brief +
  design tokens (explicit no-text instruction), calls `gemini-2.5-flash-image`
  (single model, no fallback), and stores the PNG under `DATA_DIR/backgrounds`.
- FR-10.2 The invitation carries only an opaque `background.id`; the client
  composites `GET /api/backgrounds/:id` under the deterministically rendered
  copy with the DS-specified palette-tinted scrim. Text colors never change.
- FR-10.3 Regenerating replaces the reference; removing reverts to the
  CSS-only card; failure leaves the invitation untouched. The `minimal`
  palette rejects backgrounds (server and UI).
- FR-10.4 Guarded per adr-008: `LIMIT_BACKGROUNDS_PER_DAY` per IP (default 3)
  and $0.039/image against the daily budget. BYOK: Gemini keys only.
- FR-10.5 The OG share card stays token-only (v1 decision, adr-009 §7).

## FR-11 Host accounts

**Status: built** — [adr-014](decisions/adr-014-host-accounts.md),
`/api/auth/*`, `/api/account/*` ([accounts.ts](../server/src/accounts.ts),
[routes/auth.ts](../server/src/routes/auth.ts))

The first reversal of part of [adr-005](decisions/adr-005-capability-tokens.md).
An account is a **keyring, not an owner**: the `manage_token` remains the
credential every host-facing endpoint checks, and a session's only new powers
are reading back the tokens it holds and authorizing a first publish.

- FR-11.1 A host signs in with Google (OpenID Connect, authorization code +
  PKCE, scopes `openid email`). The account keys on the Google `sub`; the
  verified email is stored as data, never as identity. No password, no profile
  data, no other provider.
- FR-11.2 The session is an opaque id in an httpOnly `SameSite=Lax` cookie
  scoped to `Path=/api`, so it never rides `GET /i/:id` or the OG image
  request. Sign-out revokes it server-side, not just in the browser.
- FR-11.3 `GET /api/account/keyring` returns every invitation the account has
  published, with its manage token, title, publish date and palette — what
  `localStorage` would hold had this browser never been cleared. The client
  seeds `inv-manage:<id>` and `inv-invitations` from it, so every other host
  surface is unchanged.
- FR-11.4 Publishing while signed in links the invitation to the account.
  Republishing links too, which is how a host claims an invitation they first
  published anonymously.
- FR-11.5 A **first** publish requires an account when
  `PUBLISH_REQUIRES_ACCOUNT` is on (default once OAuth is configured).
  Generating, editing, per-field regeneration, backgrounds and the entire
  guest side stay anonymous. Republishing with a valid manage token is **never**
  gated — everything already published keeps working forever, signed in or not.
- FR-11.6 With no OAuth client configured, the server boots and publish stays
  anonymous; `GET /healthz` reports `auth.google` and `auth.publish_gate`
  separately. The client shows no sign-in affordance at all in that mode.
- FR-11.7 `DELETE /api/account` removes the user, their sessions and their
  keyring, and **not** the invitations they published or the RSVPs guests left:
  guests' share links must not break, RSVP rows are the guests' data, and the
  manage token survives on the record. The response reports how many
  invitations were retained.
- FR-11.8 Sign-out and deletion both leave this browser's manage tokens in
  place — neither revokes a capability the host held before signing in.
- FR-11.9 The gate is the first frame of the share sheet, not a separate
  screen: the invitation stays visible, and the editor's draft is parked before
  the redirect and restored on return, so a host comes back to exactly what
  they left. Declining at Google is a distinct, non-error state from a failed
  handshake, which carries a coarse `state`/`exchange`/`identity` class for
  support.
- FR-11.10 The returning-host list is served from the keyring for a signed-in
  host, laid over what this browser already knew and without a reload: an event
  published on one device appears on another that is already open, and a device
  that has published nothing shows the account's events on first load. An
  invitation this browser holds that the account does not — published before
  signing in, or anonymously — stays on the list.
- FR-11.11 The landing page carries one sign-in link for a host with no session
  on this device, so reaching their events never requires publishing something
  first. It is not a gate: nothing is refused and FR-11.5 is unchanged. It
  renders only where sign-in is configured (FR-11.6), and only while signed
  out. Declining at Google returns the host to where they started it. It
  stands on the far side of the language switcher from Create, as a quiet
  pair with it: beside the accent it would read as that button's caption
  ([adr-019](decisions/adr-019-paper-direction.md) §10, tested).

## FR-12 Reply notifications

**Status: built** — [adr-015](decisions/adr-015-rsvp-notifications.md),
`GET|POST /unsubscribe/:token`, `GET|PUT /api/account/notifications`
([email/](../server/src/email/), [notifications.ts](../server/src/notifications.ts))

Closes the latency gap FR-5 left open. adr-010 made the responses *reachable*
after a closed tab; this makes them *timely* — a host who checks once a week
otherwise learns about replies on a schedule unrelated to when guests sent
them.

- FR-12.1 When replies arrive for an invitation published while signed in, the
  host is emailed at the Google-verified address from FR-11.1 **if they have
  asked to be**. An account is the eligibility rule and asking is the second:
  an invitation published anonymously notifies nobody, silently and
  permanently, until someone republishes it signed in (FR-11.4), and an account
  that has never opted in notifies nobody either. There is no second address
  and no verification flow of our own.
- FR-12.2 The email carries the invitation title, **a count, and a link** — no
  guest name, no attendance, no party size, no note. Guest data does not leave
  the system: what a third-party mail provider learns is that this host has an
  event with replies ([adr-015](decisions/adr-015-rsvp-notifications.md) §3).
- FR-12.3 Links point at bare `/manage/:id` with **no `#t=` fragment**. The
  keyring supplies the manage token once the host signs in (FR-11.3), so a
  forwarded notification or a breached mailbox grants nothing. The unsubscribe
  URL is the only credential in the message.
- FR-12.4 At most one email per invitation per window
  (`NOTIFY_WINDOW_MINUTES`, default 60). The first reply mails immediately;
  replies inside the window mail nothing; the next one after it carries every
  reply since the last notification, counted by the same `countNewSince` the
  dashboard uses (FR-5.7) so the two can never disagree. A host who has never
  been told gets every live reply counted, since all of them are news.
- FR-12.5 Sending never blocks or fails an RSVP. It is dispatched after the
  guest's response, never awaited, and every failure is swallowed and logged —
  a dropped notification costs a nudge, and the next reply after the window
  carries the full count anyway. There is no retry queue.
- FR-12.6 A host can turn reply email off, **for their whole account**, from
  the share panel or from any message. The switch is account-wide because a
  mail client's one-click unsubscribe (RFC 8058) promises to stop the sender,
  not one message; honouring it per invitation earns the spam button instead,
  which costs deliverability for everything the product sends. Per-invitation
  control is deliberately deferred (adr-015 §7).
- FR-12.7 The **choice** is made where it is caused: the share panel asks, at
  the moment the host publishes, whether replies should be emailed and to which
  address — not in a settings screen this app does not have, and not discovered
  from the first email. It asks with FR-12.12's checkbox, which spends no fill,
  so the public link keeps the panel's only filled accent
  ([adr-010](decisions/adr-010-host-manage-link.md) §3.1). **The control also has a durable home** in the landing
  page's account footer and on the host dashboard (FR-12.11), because a moment
  is not an address; without them a host who declined at publish would have no
  way back to the choice at all. It is absent, never disabled, where the
  deployment cannot send mail or the host has published nothing yet.
- FR-12.8 `GET /unsubscribe/:token` never mutates — mail scanners and link
  prefetchers follow links without a human, so it renders a confirm step;
  `POST` is the mutation and RFC 8058's one-click posts to it. An unresolvable
  token says the link no longer works without revealing whether it ever
  existed, and never reads as an error. Unsubscribing touches no manage token,
  no keyring row and no invitation.
- FR-12.9 With no mail credentials the server boots and every other feature is
  unchanged; nothing in the UI offers a preference that cannot be honoured.
  `GET /healthz` reports `notifications.configured` and
  `notifications.window_minutes`, and `/api/auth/session` reports
  `notifications` so the share panel knows whether to promise anything.
- FR-12.10 Reply email is **opt-in**. The absence of a stored preference is
  *off*, so publishing while signed in starts no mail on its own, and the host
  is asked at publish rather than told. The reason is deliverability rather
  than consent: the sending domain is new, and a spam press on unasked-for mail
  costs inbox placement for every message the product sends, guests' share
  links included (adr-015 §7, amended). Asking once covers the whole account,
  including invitations published later.
- FR-12.11 The host dashboard carries the same control, stating in words that
  it governs every invitation in the account rather than the one on screen. It
  is absent, never disabled, for a host with no session on this device: the
  preference is session-authorized while `/manage/:id` is authorized by a
  manage token, so a host who arrived on a pasted link cannot reach it.
  *Amended 2026-10-24:* the control is FR-12.12's checkbox, and the scope is
  in its state line: on, it names the address and says "for all your
  invitations, not just this one"; off, it says no invitation is written
  about. Neither line names the event on screen.
- FR-12.12 On the landing page's account footer the control is **one
  checkbox** ([adr-019](decisions/adr-019-paper-direction.md) §10): a real
  input, reachable by keyboard, whose whole label is the target, at least
  44 px tall. Its first row is the setting's name and reads the same in both
  states; its second says what is true now and carries the scope — every
  invitation in the account — so the scope is read before the host agrees,
  not after. The checked box is ink, never the accent, which on host
  surfaces means the public link
  ([adr-010](decisions/adr-010-host-manage-link.md) §3). The host dashboard
  carries the same checkbox (FR-12.11), and so does the share panel
  (FR-12.7), since adr-019's editor step. There, off, its state line is an
  offer naming the address and "every invitation in your account"; on, it is
  the dashboard's "not just this one", because the panel is about one event
  too. The struck envelope left both surfaces that now carry a square, and
  keeps its job where nothing is pressable: the email footer and the
  unsubscribe page.

## FR-13 Public discoverability

**Status: built** — [adr-016](decisions/adr-016-public-discoverability.md),
`GET /robots.txt`, `GET /sitemap.xml`, per-path head metadata
([seo.ts](../server/src/seo.ts), [web/src/seo.ts](../web/src/seo.ts))

Organic search is the second of the two channels `07-monetization.md` §3 allows
at approximately zero acquisition cost, and the only one that reaches a host
nobody has invited yet. FR-4.7 and FR-7.3–7.5 took the first (the share loop);
this takes the other, without putting a single guest's event in a search
result.

- FR-13.1 Every path the server answers carries a head written for that path:
  a title, a description, a crawl instruction and a share card. The SPA ships
  one document, so these are **replaced** in it per request rather than added
  to — `og:title` is first-one-wins in every unfurler that matters, and an
  appended card would show every share link as the marketing page.
- FR-13.2 The landing page **and the gallery** (FR-14) are the pages offered
  for indexing — amended by
  [adr-017](decisions/adr-017-invitation-gallery.md) §1, which was written
  when the landing page was the only one. Each has a
  self-referencing canonical, `WebSite`/`WebApplication` structured data and a
  1200×630 share card — `/og-cover.png` for `/`, `/og-cover-en.png` for
  `/?lang=en`, since the card is copy and a share link is how the page mostly
  travels. The editor, the host dashboard, published invitations and unknown
  paths are `noindex` and name no canonical. `X-Robots-Tag` repeats the
  instruction in a header on every such response.
- FR-13.3 A published invitation stays shareable and unindexable at the same
  time. No unfurler consults `robots`, so the `og:*` tags of FR-3.5 are
  unaffected by the `noindex` beside them, and the host's date, venue and
  family name stay out of search results.
- FR-13.4 `robots.txt` closes `/api`, `/manage/` and `/unsubscribe/`, and
  **explicitly allows the OG image path** ahead of the `/api` rule. It does not
  close `/i/`: messenger link crawlers honour robots.txt, so disallowing that
  path would stop every published link unfurling rather than keeping it out of
  the index — which `noindex` already does, and can only do if the page is
  fetched.
- FR-13.5 `sitemap.xml` lists the landing page in both languages, each with the
  full reciprocal `hreflang` set. Nothing the crawl policy closes appears in
  it. Both files are generated per request, because the origin they must state
  absolutely is a deployment fact (`CANONICAL_HOST`, a preview URL, localhost).
- FR-13.6 The English landing page has an address of its own, `/?lang=en`. The
  UI toggle (FR-6) is a browser preference and a crawler holds none, so without
  it the English site could not be indexed at all. `/` is Ukrainian, the two
  declare each other as alternates, `?lang=uk` canonicalises back to `/`, and
  `x-default` is the Ukrainian form. The parameter wins over the stored
  preference and becomes it, so following an English link and then starting an
  invitation stays English.
- FR-13.7 A client-side navigation updates the title, description, robots and
  canonical to match the screen — the server's head is correct for the URL that
  was fetched, not for the one the router moved to. `og:*` is deliberately left
  alone: no unfurler runs JavaScript.
- FR-13.8 The app declares an icon set, a web manifest and a theme colour, so
  it has a name and a mark in a browser tab, a search listing, a shared link
  and on a phone's home screen.
- FR-13.10 The landing page's copy is served as HTML in the body, not only
  rendered by the app. A crawler that does not run JavaScript — or runs it on a
  queue days later, which is what Google does for a new domain — otherwise
  reads a title and a description over an empty container. Generated from the
  same strings the page renders, so the two cannot disagree, and stripped on
  every other path: a guest opening a share link must never see the marketing
  page underneath their invitation
  ([adr-016](decisions/adr-016-public-discoverability.md) §10). A side effect
  is that the landing page now reads with JavaScript disabled.
- FR-13.9 The product has **one** name, **INVINTO**, and it is the domain's
  spelling. It reads the same in the landing wordmark, on the guest page, on
  the host dashboard, in reply email, on the unsubscribe page, in `.ics` files
  and in every search title. A search listing has room for one name and shows
  it beside the URL, so a wordmark that disagrees with the address bar reads as
  someone else's site ([adr-016](decisions/adr-016-public-discoverability.md)
  §9). This is the one string on the landing page that is not translated.
- FR-13.11 Every claim on the landing page is true today
  ([adr-019](decisions/adr-019-paper-direction.md) §6.3–6.4). The one number
  it states, «1 хвилина» from a sentence to an invitation, holds by NFR-1. A
  count of hosts or guests appears only once it comes from
  `GET /api/metrics` — none does yet, and the page fetches nothing for it —
  and no placeholder number ships. There are no testimonials until there are
  real ones, given with consent. The price is stated as free, and nothing
  says publishing costs money: publishing stays free under
  [07-monetization.md](07-monetization.md) §5.2, whose one-time unlock
  removes the badge, and the FAQ's cost answer gains that sentence only when
  §5.2 ships.
- FR-13.12 The landing page answers four common questions in `<details>`,
  closed until opened and prerendered with the rest of its copy (FR-13.10),
  so a crawler reads the answers. There is no `FAQPage` structured data:
  Google retired it as a rich result
  ([adr-016](decisions/adr-016-public-discoverability.md) §7).

| Path | Page | Audience |
| --- | --- | --- |
| `/` | Landing page; lists a signed-in host's invitations with response counts — or this browser's where sign-in is unavailable (FR-5.6, FR-5.7). `?lang=en` is the English page's own address (FR-13.6) | Public |
| `/create` | Editor (generate → edit → publish → share). `?ref=guest` attributes the session (FR-7.3) and is stripped from the URL at mount | Host |
| `/manage/:id` | Response dashboard; needs the manage token (FR-5.4) | Host |
| `/i/:id` | Published invitation + RSVP form | Guest |

### Account endpoints (FR-11)

| Endpoint | Purpose | Authorized by |
| --- | --- | --- |
| `GET /api/auth/google` | Start sign-in; redirects to Google | — (`503` when unconfigured) |
| `GET /api/auth/google/callback` | Finish sign-in; sets the session cookie | One-time `state` + verified `id_token` |
| `GET /api/auth/session` | Is sign-in available, and am I signed in | Session cookie (optional) |
| `POST /api/auth/signout` | Revoke this session | Session cookie + origin check |
| `GET /api/account/keyring` | This account's invitations + manage tokens | Session cookie |
| `DELETE /api/account` | Delete the account, keep the invitations | Session cookie + origin check |

### Notification endpoints (FR-12)

| Endpoint | Purpose | Authorized by |
| --- | --- | --- |
| `GET /api/account/notifications` | Is reply email on for this account | Session cookie |
| `PUT /api/account/notifications` | Turn it on or off | Session cookie + origin check |
| `GET /unsubscribe/:token` | Confirm step — never mutates | Unsubscribe token |
| `POST /unsubscribe/:token` | Turn reply email off; RFC 8058 one-click posts here | Unsubscribe token (no origin check — one-click is cross-origin by definition) |

### Discoverability endpoints (FR-13)

| Endpoint | Purpose | Authorized by |
| --- | --- | --- |
| `GET /robots.txt` | Crawl policy; names the sitemap absolutely | — (public) |
| `GET /sitemap.xml` | The landing page in both languages, with `hreflang` | — (public) |
| `GET /og-cover.png`, `GET /og-cover-en.png` | Site-level share card, 1200×630, one per language (static, `web/public/`) | — (public) |

Both generated files state an absolute origin, which is why they are routes
rather than static files — and why they are registered ahead of the SPA
fallback, which would otherwise answer a crawler's request for a policy with an
HTML page.

`/unsubscribe` sits **outside `/api`** on purpose: the session cookie is scoped
`Path=/api`, and this URL arrives from an inbox where a mail provider may fetch
it on the reader's behalf.

## FR-14 Invitation gallery

Public, indexed pages of ready-to-use invitation wording — the content the
organic-search channel FR-13 opened has to rank *for*. Settled in
[adr-017](decisions/adr-017-invitation-gallery.md) (accepted), amending
FR-13.2.

- FR-14.1 The gallery is seven pages: a hub at `/gallery` and one page per
  occasion at `/gallery/<occasion>` — `wedding`, `birthday`, `kids`,
  `christening`, `corporate`, `jubilee`. English keeps FR-13.6's scheme
  (`?lang=en`), so the site offers 16 indexed addresses rather than 2, each
  carrying the full hreflang set. The occasion list is mirrored by hand
  between `server/src/seo.ts` and `web/src/gallery/occasions.ts` (NFR-8).
- FR-14.2 An occasion page carries **four ready-to-use invitations**, each
  rendered through the same `InvitationPreview` the editor uses, each with its
  own call to action. There is no separate marketing prose: what a visitor
  searched for and what the product makes are the same object. Each card sits
  on the guest page's deckled mat, so a visitor sees it as a guest will
  ([adr-019](decisions/adr-019-paper-direction.md) §11, step 8).
- FR-14.3 The four examples of an occasion are **visibly different** — a
  distinct palette each. Range is what the page promises, and it is held by a
  test rather than by care.
- FR-14.4 Every example states **no date, time, venue or city**. It reads as a
  finished save-the-date, so a template can never age into FR-1.8's refusal to
  publish, and a seeded editor gets FR-1.7's nudge instead.
- FR-14.5 "Use this one" opens `/create?sample=<id>` and the editor starts with
  **that exact invitation**, with no model call. The parameter is stripped by
  the router; the example's originating sentence seeds the chat, so the next
  turn builds on the event rather than replacing it.
- FR-14.6 An unrecognised occasion is a dead link on both sides: `noindex` in
  the served head, and a not-found state in the app rather than the marketing
  page.
- FR-14.7 The landing page carries one quiet `<a href="/gallery">` in its nav —
  a crawlable edge, and deliberately not a second action in the hero.
- FR-14.8 Gallery-sourced generations **and publishes** are counted separately
  (`gallery_generations`, `gallery_publishes`). Attribution is on the publish
  and not only the generate, because a gallery host can publish having
  generated nothing at all.

## Not yet built (backlog)

- ~~Optional AI background image layer~~ — ✅ shipped as FR-10
  ([adr-009](decisions/adr-009-ai-background-layer.md)).
