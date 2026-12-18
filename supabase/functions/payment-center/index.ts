import { createClient } from "https://esm.sh/@supabase/supabase-js@2.119.0";
import nodemailer from "npm:nodemailer@7.0.10";
import {
  validateSupplier,
  safeUrl,
  countries,
  privacyPolicyUrl,
} from "../../../src/policy.ts";
import { processPaymentMail } from "./mail.ts";
import { royaltyPortfolio } from "../../../src/royalties.ts";

const db = createClient(
  Deno.env.get("SUPABASE_URL") || "",
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "",
);
const adminEmail = (
  Deno.env.get("PAYMENT_ADMIN_EMAIL") || "andy.scarlett@flatreality.eu"
).toLowerCase();
const allowed = (
  Deno.env.get("PAYMENT_ALLOWED_ORIGINS") ||
  "https://payments.flatreality.eu,https://workspace.flatreality.eu,https://flat-reality.github.io"
).split(",");
const emailPattern =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$/;
function fail(s: string): never {
  throw new Error(s);
}
const text = (v: unknown, n = 500) =>
  String(v ?? "")
    .trim()
    .slice(0, n);
const email = (v: unknown) => text(v, 254).toLowerCase();
async function hash(s: string) {
  return [
    ...new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)),
    ),
  ]
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("");
}
async function rpc(name: string, args: Record<string, unknown>) {
  const r = await db.rpc(name, args);
  if (r.error) throw r.error;
  return r.data;
}
async function result<T>(
  query: PromiseLike<{ data: T; error: unknown }>,
): Promise<T> {
  const r = await query;
  if (r.error) throw r.error;
  return r.data;
}
async function workspace() {
  const row = await result(
    db.from("workspace_state").select("state").eq("id", "workspace").single(),
  );
  if (!row) fail("Workspace data is unavailable.");
  return (row.state.members || []) as Record<string, unknown>[];
}
function method(w: Record<string, unknown>) {
  return w.upworkRequired === true ||
    (w.onboarding as Record<string, unknown> | undefined)?.contractType ===
      "UPWORK CONTRACT"
    ? "upwork"
    : "bank";
}
function oid(w: Record<string, unknown>) {
  return text(w.entraObjectId);
}
function mapWorkspace(w: Record<string, unknown>) {
  return {
    id: String(w.id),
    name: text(w.fullName || w.preferredName),
    email: email(w.personalEmail || w.entraEmail || w.workEmail),
    status: text(w.status),
    entra_object_id: oid(w) || null,
    payment_method: method(w),
  };
}
function country(v: unknown) {
  const s = text(v);
  return (
    countries.find(
      (c) =>
        c.code === s.toUpperCase() || c.name.toLowerCase() === s.toLowerCase(),
    )?.code || ""
  );
}
async function withIcons(groups: any[]) {
  return Promise.all(
    groups.map(async (g) => {
      if (!g.icon_path) return g;
      const r = await db.storage
        .from("payment-group-icons")
        .createSignedUrl(g.icon_path, 3600);
      return { ...g, icon_url: r.data?.signedUrl || "" };
    }),
  );
}
async function sendCode(to: string, code: string) {
  const user = Deno.env.get("WORKSPACE_SMTP_USERNAME"),
    pass = Deno.env.get("WORKSPACE_SMTP_PASSWORD");
  if (!user || !pass) fail("Workspace email is not configured.");
  const transport = nodemailer.createTransport({
    host: Deno.env.get("WORKSPACE_SMTP_HOST") || "smtp.purelymail.com",
    port: 465,
    secure: true,
    auth: { user, pass },
    connectionTimeout: 8000,
    socketTimeout: 12000,
    tls: { minVersion: "TLSv1.2" },
  });
  try {
    await transport.sendMail({
      from: {
        name: "FLAT REALITY ENTERTAINMENT GROUP",
        address: "hr@flatreality.eu",
      },
      to,
      subject: "Your Payment Center sign-in code",
      text: `Your Flat Reality Payment Center code is ${code}.\n\nIt expires in 10 minutes. If you did not request it, ignore this email.\n\nhttps://payments.flatreality.eu`,
      html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:32px auto;border:1px solid #e4e4e7;border-radius:12px;padding:32px"><p style="color:#7f00ff;font-size:12px;letter-spacing:1px">FLAT REALITY WORKSPACE</p><h1 style="font-size:24px">Your Payment Center code</h1><p>Use this code to sign in:</p><p style="font-size:36px;font-weight:600;letter-spacing:8px">${code}</p><p style="color:#71717a">Expires in 10 minutes. If you did not request this code, you can ignore this message.</p></div>`,
      headers: { "Auto-Submitted": "auto-generated" },
    });
  } finally {
    transport.close();
  }
}

// Only verified provider identity data is used; user_metadata is never authorization input.
async function identity(request: Request, providerToken: string) {
  const bearer =
    request.headers.get("authorization")?.replace(/^Bearer /i, "") || "";
  const auth = await db.auth.getUser(bearer);
  if (auth.error || !auth.data.user) fail("Sign in to Payment Center.");
  const u = auth.data.user,
    azure = u.identities?.find((i) => i.provider === "azure");
  if (!azure) fail("Use your linked Entra ID.");
  const claims = JSON.parse(
    atob(bearer.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
  );
  const amr = (claims.amr || []) as { method: string; timestamp: number }[];
  const latest = amr.reduce((a, b) => (a.timestamp > b.timestamp ? a : b), {
    method: "",
    timestamp: 0,
  });
  if (latest.method !== "oauth")
    fail("Sign in with Microsoft Entra ID to continue.");
  if (!providerToken)
    fail("Your Microsoft session expired. Sign in with Entra ID again.");
  const graph = await fetch(
    "https://graph.microsoft.com/v1.0/me?$select=id,mail,userPrincipalName,displayName",
    { headers: { Authorization: `Bearer ${providerToken}` } },
  );
  if (!graph.ok)
    fail("Your Microsoft session expired. Sign in with Entra ID again.");
  const profile = await graph.json(),
    id = text(profile.id),
    d = azure.identity_data || {};
  const linkedId = text(d.oid || d.custom_claims?.oid);
  const providerEmail = email(d.email),
    microsoftEmails = [email(profile.userPrincipalName), email(profile.mail)];
  if (
    !id ||
    (linkedId
      ? id !== linkedId
      : !providerEmail || !microsoftEmails.includes(providerEmail))
  )
    fail("Microsoft identity does not match your signed-in account.");
  return {
    id,
    email: email(profile.userPrincipalName || profile.mail),
    name: text(profile.displayName),
    authId: u.id,
  };
}

Deno.serve(async (request) => {
  const origin = request.headers.get("origin") || "",
    cors = {
      "Access-Control-Allow-Origin": allowed.includes(origin)
        ? origin
        : allowed[0],
      "Access-Control-Allow-Headers":
        "authorization, apikey, content-type, x-client-info, x-workspace-sync-token",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      Vary: "Origin",
    };
  const json = (value: unknown, status = 200) =>
    new Response(JSON.stringify(value), {
      status,
      headers: {
        ...cors,
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    });
  if (origin && !allowed.includes(origin))
    return json({ error: "Origin is not allowed." }, 403);
  if (request.method === "OPTIONS")
    return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST")
    return json({ error: "Method not allowed." }, 405);
  try {
    const raw = await request.text();
    if (raw.length > 3000000) return json({ error: "Request too large." }, 413);
    const p = JSON.parse(raw),
      action = text(p.action),
      who = email(p.email);
    if (action !== "upload_group_icon" && raw.length > 32000)
      return json({ error: "Request too large." }, 413);
    if (action === "process_mail") {
      const expected = String(await rpc("get_workspace_sync_cron_token", {}));
      const provided = request.headers.get("x-workspace-sync-token") || "";
      if (!provided || (await hash(provided)) !== (await hash(expected)))
        return json({ error: "Unauthorized." }, 401);
      return json(await processPaymentMail(db));
    }
    if (action === "workspace_hr_snapshot") {
      const session = await result(
        db
          .from("workspace_sessions")
          .select("member_id,expires_at,idle_expires_at,auth_method")
          .eq("token_hash", await hash(String(p.workspaceToken || "")))
          .maybeSingle(),
      );
      if (
        !session ||
        Date.parse(session.expires_at) < Date.now() ||
        (session.auth_method === "entra" &&
          session.idle_expires_at &&
          Date.parse(session.idle_expires_at) < Date.now())
      )
        return json({ error: "Workspace session expired." }, 401);
      const all = await workspace(),
        hr = all.find((w) => w.id === session.member_id);
      if (
        !hr?.isAdmin ||
        hr.status === "suspended" ||
        session.auth_method === "impersonation"
      )
        return json({ error: "Workspace administrator access required." }, 403);
      const member = await result(
        db
          .from("payment_members")
          .select("*")
          .eq("workspace_id", text(p.workspaceId))
          .maybeSingle(),
      );
      if (!member)
        return json({
          member: null,
          allocations: [],
          groups: [],
          revision: null,
        });
      const allocations = await result(
        db.from("payment_allocations").select("*").eq("member_id", member.id),
      );
      const ids = (allocations || []).map((a) => a.group_id);
      const groups = ids.length
        ? await result(db.from("payment_groups").select("*").in("id", ids))
        : [];
      const revision = await result(
        db
          .from("payment_revisions")
          .select("status,reason,created_at")
          .eq("member_id", member.id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
      );
      const approved = member.approved_supplier;
      const portfolioGroups = await result(
        db.from("payment_groups").select("id,project"),
      );
      const portfolio = royaltyPortfolio(
        portfolioGroups || [],
        allocations || [],
      );
      return json({
        member: {
          active: member.active,
          email: member.email,
          payment_method: member.payment_method,
          company_share: portfolio.share,
          royalty_portfolio_share: portfolio.share,
          approved_supplier: approved
            ? {
                legalName: approved.legalName,
                taxCountry: approved.taxCountry,
                citizenship: approved.citizenship,
                country: approved.country,
                accountHolder: approved.accountHolder,
                iban: String(approved.iban || "").slice(-4),
                accountNumber: String(approved.accountNumber || "").slice(-4),
                method: approved.method,
              }
            : null,
        },
        allocations,
        groups: await withIcons(groups || []),
        revision,
      });
    }
    if (["request_code", "verify_code"].includes(action)) {
      const ip =
        request.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
        "unknown";
      if (
        !(await rpc("payment_rate", {
          p_key: `${action}:ip:${await hash(ip)}`,
          p_limit: action === "request_code" ? 20 : 60,
        }))
      )
        return json({ error: "Too many attempts. Try again later." }, 429);
      if (!emailPattern.test(who))
        return json({ error: "Enter a valid email address." }, 400);
      if (
        !(await rpc("payment_rate", {
          p_key: `${action}:email:${await hash(who)}`,
          p_limit: action === "request_code" ? 6 : 20,
        }))
      )
        return json({ error: "Too many attempts. Try again later." }, 429);
      const settings = await result(
        db
          .from("payment_settings")
          .select("otp_secret")
          .eq("id", true)
          .single(),
      );
      const pepper = Deno.env.get("PAYMENT_OTP_SECRET") || settings?.otp_secret;
      if (!pepper || pepper.length < 32)
        fail("Sign-in is awaiting secure email configuration.");
      if (action === "request_code") {
        const code = String(
          crypto.getRandomValues(new Uint32Array(1))[0] % 1000000,
        ).padStart(6, "0");
        const created = await rpc("payment_request_code", {
          p_email: who,
          p_hash: await hash(`${pepper}:${who}:${code}`),
        });
        if (created) {
          try {
            await sendCode(who, code);
          } catch {
            await db.from("payment_codes").delete().eq("email", who);
            console.error("Payment Center OTP mail failed");
          }
        }
        // Same response for unknown, inactive, recently requested, and invited emails.
        return json({ ok: true });
      }
      if (!/^\d{6}$/.test(String(p.code)))
        return json({ error: "Enter the six-digit email code." }, 400);
      const token = crypto.randomUUID() + crypto.randomUUID();
      const ok = await rpc("payment_verify_code", {
        p_email: who,
        p_hash: await hash(`${pepper}:${who}:${p.code}`),
        p_token_hash: await hash(token),
      });
      return ok
        ? json({ token })
        : json(
            { error: "The code is incorrect or expired. Request a new code." },
            401,
          );
    }
    let actor: any,
      admin = false;
    if (p.paymentToken) {
      const session = await result(
        db
          .from("payment_sessions")
          .select("member_id")
          .eq("token_hash", await hash(String(p.paymentToken)))
          .gt("expires_at", new Date().toISOString())
          .maybeSingle(),
      );
      if (!session)
        return json({ error: "Your session expired. Sign in again." }, 401);
      actor = await result(
        db
          .from("payment_members")
          .select("*")
          .eq("id", session.member_id)
          .maybeSingle(),
      );
    } else {
      const ident = await identity(request, text(p.entraAccessToken, 12000)),
        all = await workspace();
      const linkedWorkspace = all.find((person) => oid(person) === ident.id);
      const emailMatches = all.filter(
        (person) =>
          email(person.entraEmail || person.workEmail) === ident.email,
      );
      const w =
        linkedWorkspace ??
        (emailMatches.length === 1 && !oid(emailMatches[0])
          ? emailMatches[0]
          : undefined);
      if (!w && emailMatches.length) fail("Workspace identity mismatch.");
      const adminWorkspace =
        w &&
        email(w.entraEmail || w.workEmail) === adminEmail &&
        ident.email === adminEmail;
      admin = Boolean(adminWorkspace);
      actor = await result(
        db
          .from("payment_members")
          .select("*")
          .eq("entra_object_id", ident.id)
          .maybeSingle(),
      );
      // Only a verified sign-in through the tenant-scoped Azure provider can provision.
      if (action === "snapshot" && (!actor || (!actor.workspace_id && w))) {
        if (w?.status === "suspended")
          fail("This Workspace account cannot be linked.");
        if (!emailPattern.test(ident.email))
          fail("Microsoft did not return a valid sign-in email.");
        const workspaceId = w ? text(w.id) : null;
        const existingByWorkspace = workspaceId
          ? await result(
              db
                .from("payment_members")
                .select("*")
                .eq("workspace_id", workspaceId)
                .maybeSingle(),
            )
          : null;
        const existing =
          actor ||
          existingByWorkspace ||
          (await result(
            db
              .from("payment_members")
              .select("*")
              .eq("email", ident.email)
              .maybeSingle(),
          ));
        if (existing) {
          if (
            (existing.entra_object_id &&
              existing.entra_object_id !== ident.id) ||
            (existing.workspace_id && existing.workspace_id !== workspaceId)
          )
            fail("Account identity mismatch.");
          const link = db
            .from("payment_members")
            .update({ entra_object_id: ident.id, workspace_id: workspaceId })
            .eq("id", existing.id);
          actor = await result(
            (existing.entra_object_id
              ? link.eq("entra_object_id", ident.id)
              : link.is("entra_object_id", null)
            )
              .select("*")
              .maybeSingle(),
          );
        } else {
          const created = await db
            .from("payment_members")
            .insert({
              email: ident.email,
              name: w ? text(w.fullName || w.preferredName) : ident.name,
              workspace_id: workspaceId,
              entra_object_id: ident.id,
              payment_method: w ? method(w) : "bank",
            })
            .select("*")
            .single();
          if (created.error && created.error.code !== "23505")
            throw created.error;
          actor = created.data;
        }
        // A concurrent first login can complete the link before this request.
        if (!actor)
          actor = await result(
            db
              .from("payment_members")
              .select("*")
              .eq("entra_object_id", ident.id)
              .maybeSingle(),
          );
      }
    }
    if (!actor?.active)
      return json(
        {
          error:
            "Your Payment Center account is unavailable. Contact the administrator.",
        },
        403,
      );
    if (action === "upload_group_icon") {
      if (!admin)
        return json({ error: "Entra administrator access required." }, 403);
      const group = await result(
        db.from("payment_groups").select("id").eq("id", text(p.id)).single(),
      );
      if (!group) fail("Group not found.");
      const encoded = String(p.image || "").replace(
          /^data:image\/(png|jpeg|webp);base64,/,
          "",
        ),
        bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
      if (!bytes.length || bytes.length > 2 * 1024 * 1024)
        fail("Choose a PNG, JPEG or WebP image up to 2 MB.");
      const sig = Array.from(bytes.slice(0, 12))
        .map((n) => n.toString(16).padStart(2, "0"))
        .join("");
      const type = sig.startsWith("89504e470d0a1a0a")
        ? "image/png"
        : sig.startsWith("ffd8ff")
          ? "image/jpeg"
          : sig.startsWith("52494646") && sig.slice(16) === "57454250"
            ? "image/webp"
            : "";
      if (!type) fail("Only PNG, JPEG and WebP files are accepted.");
      const path = `${group.id}/${crypto.randomUUID()}`;
      const saved = await db.storage
        .from("payment-group-icons")
        .upload(path, bytes, { contentType: type });
      if (saved.error) throw saved.error;
      await result(
        db
          .from("payment_groups")
          .update({ icon_path: path })
          .eq("id", group.id),
      );
      const signed = await db.storage
        .from("payment-group-icons")
        .createSignedUrl(path, 3600);
      if (signed.error) throw signed.error;
      return json({ icon_url: signed.data.signedUrl });
    }
    if (action === "logout") {
      if (p.paymentToken)
        await result(
          db
            .from("payment_sessions")
            .delete()
            .eq("token_hash", await hash(String(p.paymentToken))),
        );
      return json({ ok: true });
    }
    if (action === "snapshot") {
      const all = await workspace(),
        w = all.find((w) => String(w.id) === actor.workspace_id);
      const allocations = await result(
        admin
          ? db.from("payment_allocations").select("*")
          : db
              .from("payment_allocations")
              .select("*")
              .eq("member_id", actor.id),
      );
      const ids = (allocations || []).map((a) => a.group_id);
      const groups = admin
        ? await result(db.from("payment_groups").select("*"))
        : ids.length
          ? await result(db.from("payment_groups").select("*").in("id", ids))
          : [];
      const portfolioGroups = admin
        ? groups
        : await result(db.from("payment_groups").select("id,project"));
      const revisions = await result(
        (admin
          ? db.from("payment_revisions").select("*")
          : db.from("payment_revisions").select("*").eq("member_id", actor.id)
        ).order("created_at", { ascending: false }),
      );
      const members = admin
        ? await result(
            db.from("payment_members").select("*").order("created_at"),
          )
        : [];
      return json({
        member: actor,
        royaltyPortfolio: royaltyPortfolio(
          portfolioGroups || [],
          (allocations || []).filter(
            (allocation) => allocation.member_id === actor.id,
          ),
        ),
        admin,
        members,
        groups: await withIcons(groups || []),
        allocations,
        revisions,
        workspace: admin ? all.map(mapWorkspace) : [],
        prefill: w
          ? {
              legalName: text(w.fullName),
              country: country(w.addressCountry),
              taxCountry: "",
              citizenship: country(w.citizenshipCountry),
            }
          : {},
      });
    }
    if (action !== "submit_supplier" && !admin)
      return json({ error: "Entra administrator access required." }, 403);
    let data: Record<string, unknown> = { ...p };
    delete data.paymentToken;
    delete data.entraAccessToken;
    if (action === "submit_supplier") {
      const keys = [
        "legalName",
        "country",
        "method",
        "accountHolder",
        "iban",
        "bankName",
        "swift",
        "accountNumber",
        "routingNumber",
        "citizenship",
        "taxId",
        "supplierType",
        "nationalIdType",
        "nationalIdNumber",
        "contactPhone",
        "residentialAddress",
      ];
      const supplier: Record<string, unknown> = Object.fromEntries(
        keys.map((k) => [
          k,
          text(
            typeof p.data?.[k] === "string" ? p.data[k] : "",
            k === "residentialAddress" ? 500 : 180,
          ),
        ]),
      );
      supplier.confirmed = p.data?.confirmed === true;
      supplier.privacyAccepted = p.data?.privacyAccepted === true;
      supplier.taxCountry = supplier.country;
      supplier.iban = String(supplier.iban).replace(/\s/g, "").toUpperCase();
      supplier.swift = String(supplier.swift).toUpperCase();
      const problem = validateSupplier(
        supplier,
        actor.payment_method === "upwork",
      );
      if (problem) return json({ error: problem }, 400);
      supplier.privacyPolicyUrl = privacyPolicyUrl;
      supplier.privacyAcceptedAt = new Date().toISOString();
      // Do not store stale hidden bank fields after switching method or using Upwork.
      if (supplier.method === "upwork")
        for (const k of [
          "accountHolder",
          "iban",
          "bankName",
          "swift",
          "accountNumber",
          "routingNumber",
        ])
          supplier[k] = "";
      if (supplier.method === "iban")
        for (const k of ["bankName", "swift", "accountNumber", "routingNumber"])
          supplier[k] = "";
      if (supplier.method === "swift")
        for (const k of ["iban", "routingNumber"]) supplier[k] = "";
      data = { data: supplier };
    }
    if (action === "invite") {
      if (!emailPattern.test(who)) fail("Enter a valid email.");
      data = { email: who };
    }
    if (action === "import_member" || action === "refresh_member") {
      const all = await workspace();
      let w;
      if (action === "refresh_member") {
        const m = await result(
          db
            .from("payment_members")
            .select("workspace_id")
            .eq("id", text(p.id))
            .single(),
        );
        if (!m) fail("Contributor not found.");
        w = all.find((w) => String(w.id) === m.workspace_id);
      } else w = all.find((w) => String(w.id) === text(p.workspaceId));
      if (!w) fail("Workspace profile not found.");
      const mapped = mapWorkspace(w);
      if (!emailPattern.test(mapped.email))
        fail("This Workspace profile needs a valid email.");
      data = { ...mapped, id: p.id, workspace_id: mapped.id };
    }
    if (action === "company_share")
      return json(
        { error: "Portfolio share is calculated from project royalties." },
        400,
      );
    if (action === "save_allocation") {
      const share = Number(p.share);
      if (!Number.isFinite(share) || share < 0 || share > 100)
        fail("Share must be between 0 and 100.");
      data.share = share;
    }
    if (action === "save_allocation") {
      if (p.contractUrl && !safeUrl(String(p.contractUrl)))
        fail("Contract links must use HTTPS.");
      const g = await result(
        db
          .from("payment_groups")
          .select("fields")
          .eq("id", text(p.groupId))
          .single(),
      );
      if (!g) fail("Group not found.");
      data = {
        memberId: text(p.memberId),
        groupId: text(p.groupId),
        share: Number(p.share),
        contractUrl: text(p.contractUrl, 2000),
        values: Object.fromEntries(
          (g.fields as string[]).map((k) => [k, text(p.values?.[k])]),
        ),
      };
    }
    if (action === "save_group") {
      const g = p.group || {};
      if (!text(g.name) || !text(g.basis))
        fail("Group name and share calculation basis are required.");
      const reports = (Array.isArray(g.reports) ? g.reports : [])
        .slice(0, 30)
        .map((r: any) => ({
          title: text(r.title, 160),
          url: text(r.url, 2000),
        }));
      if (reports.some((r: any) => !r.title || !safeUrl(r.url)))
        fail("Reports require titles and HTTPS links.");
      data = {
        group: {
          id: text(g.id),
          name: text(g.name, 180),
          project: text(g.project, 180),
          description: text(g.description),
          basis: text(g.basis),
          fields: [
            ...new Set(
              (Array.isArray(g.fields) ? g.fields : [])
                .map((f: unknown) => text(f, 80))
                .filter(Boolean),
            ),
          ].slice(0, 20),
          reports,
        },
      };
    }
    if (action === "set_active" && typeof p.active !== "boolean")
      fail("Choose an account status.");
    if (
      action === "review_supplier" &&
      !["approved", "rejected"].includes(p.decision)
    )
      fail("Invalid review decision.");
    await rpc("payment_command", {
      p_actor: actor.id,
      p_admin: admin,
      p_action: action,
      p_data: data,
      p_admin_email: adminEmail,
    });
    return json({ ok: true });
  } catch (error) {
    const e = error as { message?: string; code?: string };
    const message =
      e.code === "23505"
        ? "This entry already exists or an update is already pending."
        : e.message || "Payment Center could not complete this request.";
    return json({ error: message }, 400);
  }
});
