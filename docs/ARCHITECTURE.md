# Data design

`payment_members` is the permanent financial recipient identity. Its optional `workspace_id` and `entra_object_id` link to Workspace, but activation, revenue shares and approved supplier data belong to Payment Center. Workspace suspension never removes royalty allocations. No HR profile is created for external recipients.

`payment_groups` contains an optional project label, calculation basis, additional field definitions and published report links. `payment_allocations` connects one recipient to one group with a percentage, per-person contract URL and custom values. Normal recipients receive only their own allocations and contract URLs. The chart shows their percentage and the anonymous remaining pool, never other people's financial data.

`company_share` means contractual Flat Reality revenue participation, not equity. It is explicitly assigned and never calculated by adding project percentages. Both company and group pools enforce totals at most 100%, including concurrent writes. Company updates use a transaction advisory lock; group updates lock the group row. Percentages retain four decimal places in PostgreSQL.

Supplier submissions are immutable snapshots in `payment_revisions`; one pending revision per recipient. `approved_supplier` changes only in the same transaction that approves a revision. Rejecting a revision preserves the prior approved record. Review timestamps, reviewer and reasons are retained. The append-only application audit records action names and target IDs, never bank account or tax details.

All exposed `payment_*` tables enable RLS and revoke access from `anon`/`authenticated`. A server-only Edge Function performs identity verification and ownership filtering; `service_role` alone can call the transactional command functions. Authorization flags are computed by the server, not trusted from browser fields. Contracts/report links must use HTTPS. The main Workspace JSON never receives supplier or tax submissions.

Email-code sessions have random opaque tokens; only SHA-256 token hashes are persisted. Six-digit codes are hashed with a server secret and email, expire in ten minutes, have at most five guesses, a resend cooldown and per-email/IP rate limits. Verification is serialized and consumes the code atomically. Tokens live in browser session storage, and expire after eight hours. Deactivation revokes sessions and outstanding codes; every request checks recipient activation again. Code request responses do not reveal account existence.

Entra uses the same Supabase Azure provider with a separate browser auth storage key and PKCE callback. Microsoft Graph verifies the provider token and stable object ID. Only the verified admin Entra identity matching the Workspace record and configured email receives Admin. No client-controlled user metadata or `isAdmin` Workspace flag is used to grant this role.

Invitations, review alerts and decisions are transactionally queued in the existing Workspace email outbox, using its current announcement type and sender. Login codes are sent immediately through the same SMTP credentials; SMTP failure invalidates the outstanding code without exposing membership information.

Production does not support local storage fallback, demo login, public signup, payroll or transfers. The dev-only preview is visibly marked and its sample mutations exist in memory only. Sensitive payloads are not written to application logs. Code/session/rate-limit cleanup and a retention schedule for superseded supplier revisions should be configured alongside the company's actual retention policy before collecting production data at scale.
