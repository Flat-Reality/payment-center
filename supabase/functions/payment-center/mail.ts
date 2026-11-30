import nodemailer from "npm:nodemailer@7.0.10";
export function invitationEmail(title: string, message: string) {
  const escape = (s: string) =>
    s.replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c]!,
    );
  const url = "https://payments.flatreality.eu";
  return {
    subject: title,
    text: `${title}\n\nHi there,\n\n${message}\n\nOpen Payment Center: ${url}\n\nFlat Reality Workspace\nFLAT REALITY ENTERTAINMENT GROUP\nhr@flatreality.eu`,
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;padding:32px 12px;background:#f4f4f5;color:#18181b;font-family:Inter,Arial,sans-serif"><table role="presentation" width="100%"><tr><td align="center"><table role="presentation" width="600" style="width:100%;max-width:600px;background:#fff;border:1px solid #e4e4e7;border-radius:16px;overflow:hidden" cellspacing="0"><tr><td style="padding:28px 32px;border-bottom:1px solid #e4e4e7;color:#7f00ff;font-size:12px;font-weight:700;letter-spacing:1.5px">FLAT REALITY WORKSPACE</td></tr><tr><td style="padding:32px"><p style="color:#7f00ff;font-size:12px;font-weight:600;letter-spacing:1px;text-transform:uppercase">Payment Center</p><h1 style="font-size:28px;font-weight:600;line-height:1.25;margin:14px 0 24px">${escape(title)}</h1><p style="font-size:15px;line-height:1.8">Hi there,</p><p style="font-size:15px;line-height:1.8;white-space:pre-line">${escape(message)}</p><table role="presentation" style="margin:28px 0 12px"><tr><td bgcolor="#7f00ff" style="border-radius:8px"><a href="${url}" style="display:inline-block;padding:15px 24px;color:#fff;text-decoration:none;font-size:14px;font-weight:600">Open Payment Center →</a></td></tr></table><p style="font-size:12px;line-height:1.8;color:#71717a">Use your invited email to receive a sign-in code, or continue with your linked Flat Reality Entra ID.</p></td></tr><tr><td style="padding:24px 32px;border-top:1px solid #e4e4e7;font-size:12px;color:#71717a;line-height:1.8"><strong style="color:#18181b">Flat Reality Entertainment Group</strong><br>Sent through Flat Reality Workspace<br><a href="mailto:hr@flatreality.eu" style="color:#7f00ff;text-decoration:none">hr@flatreality.eu</a></td></tr></table></td></tr></table></body></html>`,
  };
}
export async function processPaymentMail(db: any) {
  const user = Deno.env.get("WORKSPACE_SMTP_USERNAME"),
    pass = Deno.env.get("WORKSPACE_SMTP_PASSWORD");
  if (!user || !pass) throw new Error("Workspace SMTP is not configured.");
  const claimed = await db.rpc("payment_mail_claim");
  if (claimed.error) throw claimed.error;
  const transport = nodemailer.createTransport({
    host: Deno.env.get("WORKSPACE_SMTP_HOST") || "smtp.purelymail.com",
    port: 465,
    secure: true,
    auth: { user, pass },
    connectionTimeout: 8000,
    socketTimeout: 12000,
    tls: { minVersion: "TLSv1.2" },
  });
  let sent = 0;
  try {
    for (const row of claimed.data || []) {
      try {
        await transport.sendMail({
          from: {
            name: "FLAT REALITY ENTERTAINMENT GROUP",
            address: "hr@flatreality.eu",
          },
          to: row.recipient,
          ...invitationEmail(row.content.title, row.content.message),
          messageId: `<${row.id}@payments.flatreality.eu>`,
          headers: {
            "Auto-Submitted": "auto-generated",
            "X-Auto-Response-Suppress": "All",
          },
        });
        const saved = await db
          .from("payment_mail_queue")
          .update({
            status: "sent",
            sent_at: new Date().toISOString(),
            last_error: null,
          })
          .eq("id", row.id)
          .eq("status", "sending");
        if (saved.error) throw saved.error;
        sent++;
      } catch (error) {
        const e = error as {
          code?: string;
          command?: string;
          responseCode?: number;
          message?: string;
        };
        const safe =
          ["ECONNECTION", "EDNS", "EAUTH", "ECONNREFUSED"].includes(
            e.code || "",
          ) ||
          (e.command &&
            !["DATA", "CONN"].includes(e.command) &&
            e.responseCode &&
            e.responseCode >= 400);
        await db
          .from("payment_mail_queue")
          .update({
            status:
              safe && row.attempts < 5
                ? "pending"
                : safe
                  ? "failed"
                  : "uncertain",
            available_at: new Date(
              Date.now() + Math.min(60, 2 ** row.attempts) * 60000,
            ).toISOString(),
            last_error: textError(e.message),
          })
          .eq("id", row.id)
          .eq("status", "sending");
      }
    }
  } finally {
    transport.close();
  }
  return { sent, processed: claimed.data?.length || 0 };
}
function textError(s: unknown) {
  return String(s || "Mail delivery failed.").slice(0, 500);
}
