# Flat Reality Payment Center

Separate React application for `payments.flatreality.eu`, using the Workspace visual foundations, icons, and temporarily its Supabase project. Source lives in this repository; Workspace is not modified.

## Local development

```sh
npm ci
npm run dev
```

Copy `.env.example` to `.env.local` and use the same public Supabase URL and anon key as Workspace. For the interactive design preview, set `VITE_PAYMENT_DEMO=true` and choose **Open design preview** on the login screen. Demo mutations are in memory, use sample data, send no email, and disappear on reload. Demo entry is compiled out of production builds even if the variable is set.

```sh
npm test
npm run build
```

The tests execute the SQL migration on an isolated PostgreSQL-compatible PGlite instance, including permissions, OTP replay/attempt limits, approval history, company/group share limits and session revocation. Deno typecheck:

```sh
npx deno check --no-lock --node-modules-dir=auto supabase/functions/payment-center/index.ts
```

## Included

- Invitation-only email code sign-in; Entra sign-in for imported Workspace identities.
- Supplier wizard: bank country, supported bank transfer method, legal name, tax residence, citizenship, optional tax ID, explicit confirmation.
- Workspace-linked Upwork payment channel. No bank details are collected for Upwork suppliers.
- Versioned supplier requests with approve/reject decisions. Approved details remain unchanged until approval.
- Separate Flat Reality **revenue share** and project/group participation; circular charts, personal contract links, group reports, custom group fields.
- Entra-only administrator restricted to `andy.scarlett@flatreality.eu`, matched to the stable Workspace Entra identity and verified with Microsoft Graph.
- Import all Workspace profiles, including suspended profiles. Invite an external contributor by email alone.
- Independent Payment Center activation and session revocation; Workspace employment state remains untouched.
- Workspace email queue for invitations, supplier review notifications, and decisions. OTP mail uses the same server-side Workspace SMTP credentials directly.
- GitHub Pages workflow and `CNAME`.

No payroll, money transfers, document signing, passport/selfie collection, or KYC provider is included. This is a recipient information and participation portal.

See [deployment and integration](docs/DEPLOYMENT.md) and [data design](docs/ARCHITECTURE.md). The live database migration, function deployment, SMTP delivery, and Entra end-to-end sign-in still require access to the existing Supabase project.
