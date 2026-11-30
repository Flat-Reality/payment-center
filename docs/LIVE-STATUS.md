# Release verification — 30 November 2026

- Application repository: `Flat-Reality/payment-center`, main branch, GitHub Pages.
- Workspace integration: `Flat-Reality/FRWorkspace`, main branch. Implemented in an isolated worktree from origin/main; unrelated local eOffice work is excluded.
- Both Pages release workflows completed successfully.
- Both Payment Center migrations are installed in the existing FRWorkspace project `kcsxspifrkuhbdmfahoy`.
- `payment-center` Edge Function is active, including automatic provisioning on first verified Entra sign-in for active Workspace contributors.
- Dedicated mail cron runs every minute using Workspace's SMTP sender and credentials. Existing HR automation remains disabled.
- Test invitation delivery to the requested administrator email was accepted by SMTP. The final preview email uses actual paragraph breaks.
- Supabase Auth's allowlist includes `https://payments.flatreality.eu/`; existing Workspace redirect URLs are preserved.
- Porkbun now has an explicit `payments.flatreality.eu CNAME flat-reality.github.io` (TTL 600), replacing the effective wildcard forwarding route.
- Anonymous access to recipient tables is denied; unauthenticated snapshots, fake Workspace HR sessions and unauthorized mail-worker requests are rejected. Unknown email addresses get a generic code-request response and no account.
- SQL tests pass for bank validation, explicit confirmation, OTP attempts/replay, account revocation, approval history, and company/group percentage totals. Both frontend builds and Deno typechecking pass.

GitHub issued and approved the HTTPS certificate after DNS propagation; HTTPS enforcement is enabled. The published site returns HTTP 200 over valid TLS. Live Entra sign-in was completed successfully: the first sign-in created the administrator account and exposed the Admin section. The deployed Workspace HR → Payments panel loaded the same account, payment channel, supplier status and current revenue share successfully.

Group icons support PNG/JPEG/WebP uploads up to 2 MB in a private bucket. Ordinary members receive signed URLs only for their own groups. HR → Payments shows Payment Center information through a read-only administrator endpoint; financial data is not copied into Workspace's shared state document.

The Payment Center dependency audit reports zero known vulnerabilities after pinned updates. No demo financial allocations or beneficiary groups were inserted into production.
