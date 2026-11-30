# Deployment and Workspace integration

## Current state

Production migrations and the payment-center Edge Function are deployed to FRWorkspace. GitHub Pages workflows for Payment Center and Workspace completed successfully. Test invitation SMTP delivery was confirmed. See LIVE-STATUS.md for the latest verification record.

## Backend installation

Target the existing **Workspace** Supabase project, not a new project. Review the migration first. It adds `payment_*` tables/functions and references the existing `workspace_state` and `workspace_email_queue`. It does not modify existing tables or grant browser access to them.

1. Authenticate the Supabase CLI or connect Supabase in Codex.
2. Apply `supabase/migrations/20261130191318_payment_center.sql` to the Workspace project. Do not blindly `db push` against Workspace from this separate repository: its migration history belongs to Workspace. Install the reviewed additive migration using SQL Editor, or move it into Workspace's established migration workflow.
3. Configure server-only Edge secrets:
   - `PAYMENT_ADMIN_EMAIL=andy.scarlett@flatreality.eu`
   - `PAYMENT_OTP_SECRET`: optional override; otherwise the server uses the random secret in the private payment_settings table installed by the live migration.
   - `PAYMENT_ALLOWED_ORIGINS=https://payments.flatreality.eu` (comma-separated; add localhost only for local integration testing).
   - Existing `WORKSPACE_SMTP_USERNAME`, `WORKSPACE_SMTP_PASSWORD`; optional `WORKSPACE_SMTP_HOST` (defaults to Workspace's current Purelymail host).
4. Deploy the `payment-center` Edge Function from this repository. Read `supabase functions deploy --help` for the installed CLI version and pass the Workspace project explicitly. Its `verify_jwt=false` is intentional: email-code endpoints must be public, while every private action validates a Payment Center session or a verified Entra session inside the function. Table grants and RPC execution are restricted to `service_role`.
5. Add `https://payments.flatreality.eu` to the existing Supabase Auth redirect allowlist. Retain all Workspace URLs. Keep the existing Entra provider and tenant setup. The flow requests delegated `User.Read` and verifies the returned provider token against Graph `/me` on each request. When that Microsoft token expires, sign in again.
6. Confirm Andy's Workspace record has its actual `entraObjectId` and `entraEmail=andy.scarlett@flatreality.eu`. First verified Entra login creates/binds only this admin profile. Other accounts must first be imported or invited. Email-code login never grants Admin, even for Andy's email. Active Workspace contributors are now provisioned on their first Entra sign-in.
7. Apply the live migration as well. Payment Center uses its own private outbox and a dedicated cron job, with the existing Workspace SMTP account. The global Workspace email automation may remain disabled. The templates link directly to Payment Center.

Do not change Supabase's global OTP/email templates for this app. Payment Center uses its own hashed, expiring email codes so Workspace Auth behavior remains unchanged.

## Frontend on GitHub Pages

The repository contains `.github/workflows/deploy-pages.yml` and `public/CNAME` for `payments.flatreality.eu`. Set repository Actions secrets `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to Workspace's **public** values, and enable Pages from GitHub Actions. Never put service keys or SMTP credentials into a `VITE_` variable. No SPA rewrite is required: internal sections use client state at the site root.

The configured remote is `https://github.com/Flat-Reality/payment-center.git`. The initial implementation was pushed to main and the GitHub Pages release completed successfully.

## First live verification

- Andy enters through Entra and sees Admin; an email code for the same address does not expose Admin.
- Import a suspended Workspace member and confirm Payment Center access does not restore Workspace access.
- Invite a controlled test email and verify queued invitation delivery and one-time sign-in code receipt.
- Submit supplier details, check admin notification, reject with a reason, resubmit, approve, and confirm only the approved version appears as effective.
- Assign a group, contract link, report and share; verify a different contributor cannot fetch that member's allocation, contract or supplier record.
- Deactivate the test contributor and verify both email-code and Entra requests are denied, including previously issued sessions.
- Inspect Supabase security/performance advisors after installation.

## Payout country policy

The first version uses a conservative supported-country allowlist in `src/policy.ts`; Russia and Belarus are excluded from payout setup. It is not a complete or automatically updated classification of EU sanctions. Tax residence and citizenship remain truthful country selectors, independent of payout availability. Bank country, transfer format and sanctions clearance are separate concepts. Review supported banking corridors before processing actual payments. This version does not process payments.

## Scope decisions

Tax ID is optional until the applicable contract/tax workflow establishes when it is required. Country of residence is not assumed to be tax residence: Workspace prefill suggests legal name, bank country and citizenship when present, but does not invent a tax country. Upwork routing is derived from Workspace’s upworkRequired flag or an onboarding contract type of UPWORK CONTRACT, not merely from the presence of a linked Upwork profile. Admin can refresh imported identity/name/channel from Workspace; bank details and royalty rights are not overwritten by that refresh.
