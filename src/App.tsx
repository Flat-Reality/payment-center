import {
  useEffect,
  useState,
  useRef,
  type ReactNode,
  type FormEvent,
} from "react";
import {
  UserRound,
  ChartPie,
  ShieldCheck,
  ArrowUpRight,
  ArrowRight,
  ArrowLeft,
  Check,
  ChevronRight,
  LogOut,
  Mail,
  Plus,
  Search,
  X,
  FileText,
  CircleCheck,
  Layers3,
  RefreshCw,
} from "lucide-react";
import {
  api,
  supabase,
  entraLogin,
  logout,
  demoMode,
  setPaymentToken,
} from "./api";

import { royaltyPortfolio } from "./royalties";
import type {
  Snapshot,
  SupplierData,
  Group,
  Member,
  Allocation,
} from "./types";
import {
  countries,
  payoutCodes,
  paymentMethodFor,
  validatePaymentDetails,
  nationalIdTypes,
  privacyPolicyUrl,
  validateSupplier,
  percentage,
  safeUrl,
} from "./policy";

const empty: SupplierData = {
  legalName: "",
  country: "",
  method: "iban",
  accountHolder: "",
  iban: "",
  bankName: "",
  swift: "",
  accountNumber: "",
  routingNumber: "",
  taxCountry: "",
  citizenship: "",
  taxId: "",
  confirmed: false,
};
const methodNames = {
  iban: "IBAN bank transfer",
  swift: "International SWIFT transfer",
  us_wire: "US wire transfer",
  upwork: "Upwork",
};
const icon = "/resources/favicon/favicon-32x32.png",
  entra = "/resources/logos/entra-id.png";
function Button({
  children,
  onClick,
  secondary = false,
  disabled = false,
  type = "button",
}: {
  children: ReactNode;
  onClick?: () => void;
  secondary?: boolean;
  disabled?: boolean;
  type?: "button" | "submit";
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`btn ${secondary ? "secondary" : ""}`}
    >
      {children}
    </button>
  );
}
function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: string;
}) {
  return <span className={`badge ${tone}`}>{children}</span>;
}
function Field({
  label,
  value,
  onChange,
  type = "text",
  required = false,
}: {
  label: string;
  value: string;
  onChange: (s: string) => void;
  type?: string;
  required?: boolean;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        type={type}
        step={type === "number" ? "any" : undefined}
        required={required}
        maxLength={500}
      />
    </label>
  );
}
function Country({
  label,
  value,
  onChange,
  payout = false,
}: {
  label: string;
  value: string;
  onChange: (s: string) => void;
  payout?: boolean;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <select required value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Select country</option>
        {countries
          .filter((c) => !payout || payoutCodes.includes(c.code))
          .map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
      </select>
    </label>
  );
}
function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const controls = () =>
      Array.from(
        dialog.current?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]',
        ) || [],
      );
    controls()[0]?.focus();
    const f = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab") {
        const items = controls(),
          first = items[0],
          last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", f);
    return () => {
      document.removeEventListener("keydown", f);
      previous?.focus();
    };
  }, [onClose]);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section
        ref={dialog}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="section-heading">
          <h2>{title}</h2>
          <button
            className="icon-btn"
            aria-label="Close dialog"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}
function Donut({ share, size = 170 }: { share: number; size?: number }) {
  const bounded = Math.min(100, Math.max(0, share));
  return (
    <div
      className="donut"
      style={{ width: size, height: size }}
      role="img"
      aria-label={`${percentage(share)} your share; ${percentage(100 - bounded)} remaining pool`}
    >
      <svg viewBox="0 0 120 120">
        <circle
          cx="60"
          cy="60"
          r="50"
          fill="none"
          stroke="var(--chart-track)"
          strokeWidth="9"
        />
        <circle
          cx="60"
          cy="60"
          r="50"
          fill="none"
          stroke="#7f00ff"
          strokeWidth="9"
          pathLength="100"
          strokeDasharray={`${bounded} ${100 - bounded}`}
          transform="rotate(-90 60 60)"
          strokeLinecap={bounded > 0 ? "round" : "butt"}
        />
      </svg>
      <div>
        <strong>{percentage(share)}</strong>
        <small>Your share</small>
      </div>
    </div>
  );
}
function Link({ url, children }: { url: string; children: ReactNode }) {
  return safeUrl(url) ? (
    <a
      className="document-link"
      href={url}
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
      <ArrowUpRight size={17} />
    </a>
  ) : null;
}

export default function App() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null),
    [view, setView] = useState("supplier"),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [email, setEmail] = useState(""),
    [code, setCode] = useState(""),
    [showEmail, setShowEmail] = useState(false),
    [sent, setSent] = useState(false),
    [selected, setSelected] = useState<string | null>(null),
    [preview, setPreview] = useState(false);
  const refresh = async () => {
    setSnapshot(await api());
  };
  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    let live = true;
    void api("snapshot")
      .then((s) => {
        if (live) setSnapshot(s);
      })
      .catch((e) => {
        if (sessionStorage.getItem("payment-session") && live)
          setError(e.message);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, []);
  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }
  async function mutate(action: string, data: Record<string, unknown> = {}) {
    if (preview) {
      setSnapshot((s) => (s ? demoMutation(s, action, data) : s));
      return;
    }
    await api(action, data);
    await refresh();
  }
  async function startDemo() {
    if (!demoMode) return;
    const { demo } = await import("./demo");
    setSnapshot(structuredClone(demo));
    setPreview(true);
    setError("");
  }
  if (loading)
    return (
      <div className="loading">
        <p>Loading…</p>
      </div>
    );
  if (!snapshot)
    return (
      <main className="login-page">
        <div className="login-layout">
          <h1>Flat Reality Workspace</h1>
          <section className="login-card">
            {!showEmail ? (
              <>
                <button
                  type="button"
                  className="entra-button"
                  disabled={busy}
                  onClick={() => void run(entraLogin)}
                >
                  <img className="signin-icon" src={entra} alt="" />
                  Sign in with Microsoft Entra ID
                </button>
                <button
                  className="text-btn"
                  onClick={() => {
                    setError("");
                    setShowEmail(true);
                  }}
                >
                  Sign in with email
                </button>
              </>
            ) : (
              <>
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void run(async () => {
                      if (sent) {
                        const result = await api<{ token: string }>(
                          "verify_code",
                          { email, code },
                        );
                        setPaymentToken(result.token);
                        await refresh();
                      } else {
                        await api("request_code", { email });
                        setSent(true);
                      }
                    });
                  }}
                >
                  {sent ? (
                    <label className="field">
                      <span>Six-digit code sent to {email}</span>
                      <input
                        autoFocus
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        pattern="[0-9]{6}"
                        maxLength={6}
                        required
                        value={code}
                        onChange={(event) =>
                          setCode(event.target.value.replace(/\D/g, ""))
                        }
                      />
                    </label>
                  ) : (
                    <Field
                      label="Invited email address"
                      type="email"
                      value={email}
                      onChange={setEmail}
                      required
                    />
                  )}
                  <Button type="submit" disabled={busy}>
                    {sent ? "Sign in" : "Send code"}
                  </Button>
                </form>
                {sent && (
                  <button
                    className="text-btn"
                    onClick={() => {
                      setSent(false);
                      setCode("");
                      setError("");
                    }}
                  >
                    Use another email or resend code
                  </button>
                )}
                <button
                  className="text-btn"
                  onClick={() => {
                    setShowEmail(false);
                    setSent(false);
                    setCode("");
                    setError("");
                  }}
                >
                  <ArrowLeft size={16} /> Back
                </button>
              </>
            )}
            {error && (
              <div role="alert" className="notice error">
                {error}
              </div>
            )}
            {demoMode && (
              <button className="text-btn" onClick={startDemo}>
                Open design preview
              </button>
            )}
          </section>
        </div>
        <footer className="content-footer">
          © Flat Reality Entertainment Group 2026
        </footer>
      </main>
    );
  const s = snapshot,
    m = s.member;
  const nav = [
    { id: "supplier", label: "Supplier", Icon: UserRound },
    { id: "royalties", label: "Royalties", Icon: ChartPie },
    ...(s.admin ? [{ id: "admin", label: "Admin", Icon: ShieldCheck }] : []),
  ];
  return (
    <>
      <div className="shell">
        <aside className="sidebar card">
          <div className="brand">
            <div className="brand-icon">
              <img src={icon} alt="" />
            </div>
            <div>
              <strong>Flat Reality</strong>
              <span>Payment Center</span>
            </div>
          </div>
          <nav className="section-nav" aria-label="Main navigation">
            {nav.map(({ id, label, Icon }) => (
              <button
                key={id}
                className={`nav-item ${view === id ? "active" : ""}`}
                aria-current={view === id ? "page" : undefined}
                onClick={() => {
                  if (view !== id || selected) window.scrollTo(0, 0);
                  setView(id);
                  setSelected(null);
                  setError("");
                }}
              >
                <Icon size={19} />
                <span>{label}</span>
                {view === id && <ChevronRight size={16} />}
              </button>
            ))}
          </nav>
          <div className="sidebar-bottom">
            <a
              className="workspace-link"
              href="https://workspace.flatreality.eu"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Layers3 size={17} />
              Open Workspace
              <ArrowUpRight size={14} />
            </a>
            <div className="identity">
              <div className="avatar">
                {(m.name || m.email).slice(0, 1).toUpperCase()}
              </div>
              <div>
                <strong>{m.name || "Contributor"}</strong>
                <small>{m.email}</small>
              </div>
              {m.entra_object_id && (
                <img
                  src={entra}
                  className="entra-mini"
                  alt="Linked to Entra ID"
                />
              )}
            </div>
            <button
              className="text-btn signout"
              aria-label="Sign out"
              onClick={() =>
                void run(async () => {
                  if (!preview) await logout().catch(() => undefined);
                  setSnapshot(null);
                  setPreview(false);
                  setShowEmail(false);
                  setSent(false);
                  setCode("");
                })
              }
            >
              <LogOut size={17} />
              Sign out
            </button>
          </div>
        </aside>
        <main className="content">
          {preview && (
            <div className="notice preview">
              Sample data · Changes stay in this preview and no emails are sent.
              <button
                className="text-btn"
                onClick={() =>
                  setSnapshot((x) => (x ? { ...x, admin: !x.admin } : x))
                }
              >
                Toggle admin access
              </button>
            </div>
          )}
          {error && (
            <div role="alert" className="notice error global-error">
              {error}
              <button
                className="icon-btn"
                onClick={() => setError("")}
                aria-label="Dismiss error"
              >
                <X size={16} />
              </button>
            </div>
          )}
          {view === "supplier" && (
            <Supplier
              s={s}
              busy={busy}
              submit={(data) => run(() => mutate("submit_supplier", { data }))}
            />
          )}
          {view === "royalties" && (
            <Royalties s={s} selected={selected} select={setSelected} />
          )}
          {view === "admin" && s.admin && (
            <Admin s={s} busy={busy} error={error} run={run} mutate={mutate} />
          )}
          <footer className="content-footer">
            © Flat Reality Entertainment Group 2026
          </footer>
        </main>
      </div>
    </>
  );
}

function Supplier({
  s,
  busy,
  submit,
}: {
  s: Snapshot;
  busy: boolean;
  submit: (data: SupplierData) => Promise<void>;
}) {
  const revisions = s.revisions.filter((r) => r.member_id === s.member.id),
    latest = revisions[0],
    pending = revisions.some((r) => r.status === "pending"),
    approved = s.member.approved_supplier,
    upwork = s.member.payment_method === "upwork";
  const [step, setStep] = useState(0),
    [data, setData] = useState<SupplierData>({
      ...empty,
      ...s.prefill,
      ...(latest?.data || approved || {}),
      country:
        (latest?.data || approved)?.country ||
        (upwork ? (latest?.data || approved)?.taxCountry : "") ||
        s.prefill.country ||
        "",
      supplierType: "individual",
      privacyAccepted: false,
      confirmed: false,
    }),
    [error, setError] = useState("");
  useEffect(() => {
    if (pending) setStep(0);
  }, [pending]);
  const update = (k: keyof SupplierData, v: string | boolean) =>
    setData((d) => ({ ...d, [k]: v, confirmed: false }));
  const method = upwork ? "upwork" : paymentMethodFor(data.country);
  async function send(e: FormEvent) {
    e.preventDefault();
    const clean: SupplierData = {
      ...data,
      method,
      taxCountry: data.country,
      iban: data.iban.replace(/\s/g, "").toUpperCase(),
      swift: data.swift.trim().toUpperCase(),
    };
    const problem =
      step === 1
        ? validatePaymentDetails(clean, upwork)
        : validateSupplier(clean, upwork);
    if (problem) {
      setError(problem);
      return;
    }
    setError("");
    if (step === 1) {
      setStep(2);
      return;
    }
    await submit(clean);
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Supplier</h1>
        </div>
        <div className="heading-icon">
          <UserRound size={27} />
        </div>
      </div>
      {latest?.status === "rejected" && (
        <div className="notice error">
          <strong>Your update needs a correction.</strong> {latest.reason}
        </div>
      )}
      <section className="card supplier-card">
        <div className="section-heading">
          <h2>{step === 2 ? "Tax information" : "Payment details"}</h2>
          <Badge tone={pending ? "amber" : approved ? "green" : "neutral"}>
            {pending ? "In review" : approved ? "Approved" : "Not set up"}
          </Badge>
        </div>
        {upwork && (
          <div className="upwork-notice">
            <img src="/resources/logos/upworklogo.webp" alt="Upwork" />
            <div>
              <strong>Your payments go through Upwork</strong>
              <p>
                Manage your payout bank account in Upwork. We only need your
                basic and tax information here.
              </p>
            </div>
            <a
              href="https://www.upwork.com/nx/payments/disbursement-methods/"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Open Upwork payment settings"
            >
              <ArrowUpRight size={20} />
            </a>
          </div>
        )}
        {!step ? (
          <>
            {approved ? (
              <div className="detail-grid">
                <Detail label="Legal name" value={approved.legalName} />
                <Detail
                  label="Payment method"
                  value={methodNames[approved.method]}
                />
                <Detail
                  label="Country of residence"
                  value={
                    countries.find((c) => c.code === approved.taxCountry)
                      ?.name || approved.taxCountry
                  }
                />
                <Detail
                  label="Bank account"
                  value={
                    approved.method === "upwork"
                      ? "Managed by Upwork"
                      : `•••• ${(approved.iban || approved.accountNumber).slice(-4)}`
                  }
                />
              </div>
            ) : (
              <p className="muted">
                {pending
                  ? "We’ll email you when your details have been reviewed."
                  : upwork
                    ? "Add your name and tax information."
                    : "Add your bank and tax details."}
              </p>
            )}
            <div className="card-actions">
              <Button disabled={pending || busy} onClick={() => setStep(1)}>
                {pending
                  ? "Awaiting review"
                  : approved
                    ? "Update details"
                    : "Start setup"}
                <ArrowRight size={17} />
              </Button>
            </div>
          </>
        ) : (
          <form onSubmit={send}>
            <div className="step-tabs">
              <span className={step === 1 ? "current" : ""}>
                <b>1</b>Payment details
              </span>
              <div />
              <span className={step === 2 ? "current" : ""}>
                <b>2</b>Tax information
              </span>
            </div>
            {step === 1 ? (
              <>
                <fieldset className="supplier-type">
                  <legend>Supplier type</legend>
                  <label>
                    <input
                      type="radio"
                      name="supplier-type"
                      value="individual"
                      checked
                      readOnly
                    />{" "}
                    Individual
                  </label>
                  <label>
                    <input
                      type="radio"
                      name="supplier-type"
                      value="company"
                      disabled
                    />{" "}
                    Company
                  </label>
                </fieldset>
                <div className="form-grid">
                  <Field
                    label="Full legal name"
                    value={data.legalName}
                    onChange={(v) => update("legalName", v)}
                    required
                  />
                  <Country
                    label="Country of residence"
                    value={data.country}
                    payout={!upwork}
                    onChange={(country) =>
                      setData((draft) => ({
                        ...draft,
                        country,
                        iban: "",
                        swift: "",
                        bankName: "",
                        accountNumber: "",
                        routingNumber: "",
                        confirmed: false,
                      }))
                    }
                  />
                </div>
                {!upwork && data.country && (
                  <>
                    <p className="muted">{methodNames[method]}</p>
                    <div className="form-grid">
                      <Field
                        label="Account holder name"
                        value={data.accountHolder}
                        onChange={(v) => update("accountHolder", v)}
                        required
                      />
                      {method === "iban" ? (
                        <Field
                          label="IBAN"
                          value={data.iban}
                          onChange={(v) => update("iban", v)}
                          required
                        />
                      ) : (
                        <>
                          <Field
                            label="Bank name"
                            value={data.bankName}
                            onChange={(v) => update("bankName", v)}
                            required
                          />
                          <Field
                            label="Account number"
                            value={data.accountNumber}
                            onChange={(v) => update("accountNumber", v)}
                            required
                          />
                          <Field
                            label="SWIFT / BIC"
                            value={data.swift}
                            onChange={(v) => update("swift", v)}
                            required
                          />
                        </>
                      )}
                    </div>
                  </>
                )}
                <div className="card-actions">
                  <Button secondary onClick={() => setStep(0)}>
                    Cancel
                  </Button>
                  <Button type="submit">
                    Continue
                    <ArrowRight size={16} />
                  </Button>
                </div>
              </>
            ) : (
              <>
                <div className="form-grid">
                  <label className="field">
                    <span>Country of residence</span>
                    <input
                      readOnly
                      value={
                        countries.find(
                          (country) => country.code === data.country,
                        )?.name || data.country
                      }
                    />
                  </label>
                  <Country
                    label="Citizenship"
                    value={data.citizenship}
                    onChange={(value) => update("citizenship", value)}
                  />
                  <label className="field">
                    <span>National ID type</span>
                    <select
                      required
                      value={data.nationalIdType || ""}
                      onChange={(event) =>
                        update("nationalIdType", event.target.value)
                      }
                    >
                      <option value="">Select type</option>
                      {Object.entries(nationalIdTypes).map(([type, label]) => (
                        <option key={type} value={type}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Field
                    label="National ID number"
                    value={data.nationalIdNumber || ""}
                    onChange={(value) => update("nationalIdNumber", value)}
                    required
                  />
                  <Field
                    label="Tax identification number (TIN)"
                    value={data.taxId}
                    onChange={(value) => update("taxId", value)}
                    required
                  />
                  <Field
                    label="Contact phone number"
                    type="tel"
                    value={data.contactPhone || ""}
                    onChange={(value) => update("contactPhone", value)}
                    required
                  />
                </div>
                <label className="field">
                  <span>Residential address</span>
                  <textarea
                    rows={2}
                    maxLength={500}
                    required
                    autoComplete="street-address"
                    value={data.residentialAddress || ""}
                    onChange={(event) =>
                      update("residentialAddress", event.target.value)
                    }
                  />
                </label>
                <label className="checkbox">
                  <input
                    type="checkbox"
                    required
                    checked={data.confirmed}
                    onChange={(e) =>
                      setData((d) => ({ ...d, confirmed: e.target.checked }))
                    }
                  />
                  <span>
                    I have reviewed my payment details and tax information,
                    including any suggested information from Workspace, and
                    confirm they are accurate.
                  </span>
                </label>
                <label className="checkbox">
                  <input
                    type="checkbox"
                    required
                    checked={data.privacyAccepted === true}
                    onChange={(event) =>
                      setData((draft) => ({
                        ...draft,
                        privacyAccepted: event.target.checked,
                      }))
                    }
                  />
                  <span>
                    I agree to the{" "}
                    <a
                      className="privacy-link"
                      href={privacyPolicyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Privacy Policy
                    </a>
                    .
                  </span>
                </label>
                <div className="card-actions">
                  <Button secondary onClick={() => setStep(1)}>
                    <ArrowLeft size={16} />
                    Back
                  </Button>
                  <Button type="submit" disabled={busy}>
                    {busy ? "Submitting…" : "Submit for review"}
                    <Check size={17} />
                  </Button>
                </div>
              </>
            )}
            {error && (
              <div className="notice error" role="alert">
                {error}
              </div>
            )}
          </form>
        )}
      </section>
    </>
  );
}
function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="detail">
      <small>{label}</small>
      <strong>{value || "Not provided"}</strong>
    </div>
  );
}
function Royalties({
  s,
  selected,
  select,
}: {
  s: Snapshot;
  selected: string | null;
  select: (id: string | null) => void;
}) {
  const mine = s.allocations.filter((a) => a.member_id === s.member.id),
    allocation = mine.find((a) => a.group_id === selected),
    group = s.groups.find((g) => g.id === selected);
  if (group && allocation)
    return (
      <>
        <button className="text-btn back" onClick={() => select(null)}>
          <ArrowLeft size={16} />
          All royalties
        </button>
        <div className="page-heading">
          <div>
            <h1>{group.name}</h1>
            <p className="muted">{group.description}</p>
          </div>
          {group.icon_url && (
            <img className="group-icon" src={group.icon_url} alt="" />
          )}
        </div>
        <div className="card royalty-hero">
          <Donut share={allocation.share} />
          <div>
            <h2>Group royalty share</h2>
            <p className="muted">{group.basis}</p>
            <div className="legend">
              <span />
              <small>Your share</small>
              <span className="remaining" />
              <small>Remaining pool</small>
            </div>
          </div>
        </div>
        <div className="two-columns">
          <section className="card padded">
            <h2>Participation details</h2>
            <div className="detail-grid">
              <Detail label="Beneficial group" value={group.name} />
              <Detail
                label="Project"
                value={group.project || "Not project-specific"}
              />
              {Object.entries(allocation.values).map(([k, v]) => (
                <Detail key={k} label={k} value={v} />
              ))}
            </div>
            <h3>Your agreement</h3>
            {allocation.contract_url ? (
              <Link url={allocation.contract_url}>
                <FileText size={18} />
                Open your contract
              </Link>
            ) : (
              <p className="muted">No agreement has been added yet.</p>
            )}
          </section>
          <section className="card padded">
            <h2>Transparency reports</h2>
            {group.reports.length ? (
              group.reports.map((r, i) => (
                <Link key={i} url={r.url}>
                  <FileText size={18} />
                  {r.title}
                </Link>
              ))
            ) : (
              <div className="small-empty">
                <FileText size={26} />
                <p>No reports published yet.</p>
              </div>
            )}
          </section>
        </div>
      </>
    );
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Royalties</h1>
        </div>
        <div className="heading-icon">
          <ChartPie size={27} />
        </div>
      </div>
      <section className="card royalty-hero">
        {s.royaltyPortfolio?.share != null && (
          <Donut share={s.royaltyPortfolio.share} />
        )}
        <div>
          <h2>Royalties across all projects</h2>
          {s.royaltyPortfolio?.share != null ? (
            <p className="muted">
              {s.royaltyPortfolio.projectCount}{" "}
              {s.royaltyPortfolio.projectCount === 1 ? "project" : "projects"},
              weighted equally.
            </p>
          ) : (
            <p className="muted">No project royalty total available yet.</p>
          )}
        </div>
      </section>
      <div className="section-heading project-heading">
        <div>
          <h2>Your groups</h2>
        </div>
      </div>
      {!mine.length ? (
        <section className="card setup-empty">
          <ChartPie size={32} />
          <h3>No royalty groups yet</h3>
          <p className="muted">
            Your participation will appear here when an administrator assigns
            it.
          </p>
        </section>
      ) : (
        <div className="project-grid">
          {mine.map((a, i) => {
            const g = s.groups.find((g) => g.id === a.group_id);
            if (!g) return null;
            return (
              <button
                key={a.id}
                className="card project-card"
                onClick={() => select(g.id)}
              >
                <div className={`project-art art-${i % 2}`}>
                  {g.icon_url && (
                    <img className="group-icon" src={g.icon_url} alt="" />
                  )}
                  <span>{g.project}</span>
                  <ArrowUpRight size={23} />
                </div>
                <div className="project-body">
                  <h3>{g.name}</h3>
                  <div className="project-bottom">
                    <div>
                      <strong>{percentage(a.share)}</strong>
                      <small>Your share</small>
                    </div>
                    <div className="round-arrow">
                      <ArrowRight size={19} />
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
      <p className="royalty-note">
        Percentages describe contractual revenue participation, not equity
        ownership. Each group has its own calculation basis.
      </p>
    </>
  );
}

type Mutate = (action: string, data?: Record<string, unknown>) => Promise<void>;
function Admin({
  s,
  busy,
  error,
  run,
  mutate,
}: {
  s: Snapshot;
  busy: boolean;
  run: (f: () => Promise<void>) => Promise<void>;
  mutate: Mutate;
  error: string;
}) {
  const [tab, setTab] = useState("members"),
    [query, setQuery] = useState(""),
    [modal, setModal] = useState(""),
    [person, setPerson] = useState<Member | null>(null),
    [group, setGroup] = useState<Group | null>(null);
  const pending = s.revisions.filter((r) => r.status === "pending");
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Admin</h1>
        </div>
      </div>
      <div className="tabs" role="tablist" aria-label="Admin sections">
        {[
          ["members", "Members"],
          ["groups", "Beneficial groups"],
          ["approvals", `Supplier approvals (${pending.length})`],
        ].map(([id, label]) => (
          <button
            role="tab"
            aria-selected={tab === id}
            key={id}
            className={tab === id ? "active" : ""}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "members" && (
        <section className="card padded">
          <div className="section-heading">
            <h2>Contributors</h2>
            <Button onClick={() => setModal("add")}>
              <Plus size={16} />
              Add contributor
            </Button>
          </div>
          <label className="search">
            <Search size={17} />
            <input
              aria-label="Search contributors"
              placeholder="Search name or email"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div className="member-list">
            {s.members
              .filter((m) =>
                `${m.name} ${m.email}`
                  .toLowerCase()
                  .includes(query.toLowerCase()),
              )
              .map((m) => (
                <button
                  className="member-row"
                  key={m.id}
                  onClick={() => setPerson(m)}
                >
                  <div className="avatar">
                    {(m.name || m.email)[0].toUpperCase()}
                  </div>
                  <div className="member-label">
                    <strong>
                      {m.name || "Invited contributor"}
                      {m.entra_object_id && (
                        <img
                          className="entra-mini"
                          src={entra}
                          alt="Entra ID connected"
                        />
                      )}
                    </strong>
                    <small>{m.email}</small>
                  </div>
                  <Badge>{m.workspace_id ? "Workspace" : "External"}</Badge>
                  <Badge tone={m.active ? "green" : "neutral"}>
                    {m.active ? "Active" : "Deactivated"}
                  </Badge>
                  <ChevronRight size={17} />
                </button>
              ))}
            {!s.members.length && (
              <p className="muted">Add your first contributor.</p>
            )}
          </div>
        </section>
      )}
      {tab === "groups" && (
        <section className="card padded">
          <div className="section-heading">
            <h2>Beneficial groups</h2>
            <Button
              onClick={() => {
                setGroup({
                  id: "",
                  name: "",
                  project: "",
                  description: "",
                  basis: "",
                  fields: [],
                  reports: [],
                });
              }}
            >
              <Plus size={16} />
              Create group
            </Button>
          </div>
          {s.groups.map((g) => (
            <button
              key={g.id}
              className="group-row"
              onClick={() => setGroup(g)}
            >
              <div className="empty-icon small">
                {g.icon_url ? (
                  <img className="group-icon" src={g.icon_url} alt="" />
                ) : (
                  <ChartPie size={20} />
                )}
              </div>
              <div>
                <strong>{g.name}</strong>
                <small>
                  {g.project || "Not project-specific"} ·{" "}
                  {s.allocations.filter((a) => a.group_id === g.id).length}{" "}
                  contributors
                </small>
              </div>
              <ChevronRight size={18} />
            </button>
          ))}
          {!s.groups.length && (
            <p className="muted">
              Create a group to assign royalty participation.
            </p>
          )}
        </section>
      )}
      {tab === "approvals" && (
        <section className="card padded">
          <div className="section-heading">
            <h2>Supplier approvals</h2>
            <Badge tone="amber">{pending.length} pending</Badge>
          </div>
          {!pending.length ? (
            <div className="setup-empty">
              <CircleCheck size={34} />
              <h3>All caught up</h3>
              <p className="muted">New supplier updates will appear here.</p>
            </div>
          ) : (
            pending.map((r) => (
              <Approval
                key={r.id}
                revision={r}
                member={s.members.find((m) => m.id === r.member_id)}
                busy={busy}
                decide={(decision, reason) =>
                  run(() =>
                    mutate("review_supplier", { id: r.id, decision, reason }),
                  )
                }
              />
            ))
          )}
        </section>
      )}
      {modal === "add" && (
        <AddMember
          s={s}
          busy={busy}
          close={() => setModal("")}
          save={(action, data) =>
            run(async () => {
              await mutate(action, data);
              setModal("");
            })
          }
        />
      )}
      {person && (
        <MemberEditor
          key={person.id}
          member={person}
          s={s}
          busy={busy}
          close={() => setPerson(null)}
          error={error}
          save={(action, data, onSaved) =>
            run(async () => {
              if (action === "save_allocations") {
                for (const row of data.rows as Record<string, unknown>[]) {
                  try {
                    await mutate("save_allocation", row);
                  } catch (error) {
                    const name = s.groups.find((group) => group.id === row.groupId)?.name;
                    const message = error instanceof Error ? error.message : "Request failed.";
                    throw new Error(`${name ?? "Group"}: ${message}`);
                  }
                }
                onSaved?.();
                return;
              }
              await mutate(action, data);
              setPerson(null);
            })
          }
        />
      )}
      {group && (
        <GroupEditor
          initial={group}
          busy={busy}
          close={() => setGroup(null)}
          save={(g) =>
            run(async () => {
              await mutate("save_group", { group: g });
              setGroup(null);
            })
          }
        />
      )}
    </>
  );
}
function AddMember({
  s,
  busy,
  close,
  save,
}: {
  s: Snapshot;
  busy: boolean;
  close: () => void;
  save: (a: string, d: Record<string, unknown>) => Promise<void>;
}) {
  const [mode, setMode] = useState("external"),
    [email, setEmail] = useState(""),
    [search, setSearch] = useState("");
  return (
    <Modal title="Add contributor" onClose={close}>
      <div className="tabs">
        <button
          className={mode === "external" ? "active" : ""}
          onClick={() => setMode("external")}
        >
          Invite external
        </button>
        <button
          className={mode === "import" ? "active" : ""}
          onClick={() => setMode("import")}
        >
          Import from Workspace
        </button>
      </div>
      {mode === "external" ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save("invite", { email });
          }}
        >
          <p className="muted">
            Enter an email address. We’ll send an invitation through Workspace.
            No employment profile is created.
          </p>
          <Field
            label="Email address"
            value={email}
            onChange={setEmail}
            type="email"
            required
          />
          <Button type="submit" disabled={busy}>
            <Mail size={17} />
            Send invitation
          </Button>
        </form>
      ) : (
        <>
          <p className="muted">
            All Workspace accounts are available, including disabled accounts.
            Their work access stays unchanged.
          </p>
          <Field label="Search Workspace" value={search} onChange={setSearch} />
          <div className="import-list">
            {s.workspace
              .filter((w) =>
                `${w.name} ${w.email}`
                  .toLowerCase()
                  .includes(search.toLowerCase()),
              )
              .map((w) => {
                const exists = s.members.some((m) => m.workspace_id === w.id);
                return (
                  <div key={w.id} className="member-row">
                    <div className="member-label">
                      <strong>
                        {w.name}
                        {w.entra_object_id && (
                          <img
                            src={entra}
                            className="entra-mini"
                            alt="Entra linked"
                          />
                        )}
                      </strong>
                      <small>
                        {w.email} · {w.status}
                      </small>
                    </div>
                    <Button
                      secondary
                      disabled={busy || exists || !w.email}
                      onClick={() =>
                        void save("import_member", { workspaceId: w.id })
                      }
                    >
                      {exists ? "Imported" : "Import"}
                    </Button>
                  </div>
                );
              })}
          </div>
        </>
      )}
    </Modal>
  );
}
function GroupEditor({
  initial,
  busy,
  close,
  save,
}: {
  initial: Group;
  busy: boolean;
  close: () => void;
  save: (g: Group) => Promise<void>;
}) {
  const [g, setG] = useState(initial),
    [uploading, setUploading] = useState(false),
    [reports, setReports] = useState(
      initial.reports.map((r) => `${r.title} | ${r.url}`).join("\n"),
    ),
    [error, setError] = useState("");
  return (
    <Modal
      title={g.id ? "Edit beneficial group" : "Create beneficial group"}
      onClose={close}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const rows = reports
            .split("\n")
            .filter(Boolean)
            .map((line) => {
              const i = line.indexOf("|");
              return {
                title: line.slice(0, i).trim(),
                url: line.slice(i + 1).trim(),
              };
            });
          if (rows.some((r) => !r.title || !safeUrl(r.url))) {
            setError("Use Report title | https://… for each report.");
            return;
          }
          void save({ ...g, reports: rows });
        }}
      >
        {g.icon_url && (
          <img className="group-icon" src={g.icon_url} alt="Group icon" />
        )}
        <label className="field">
          <span>Group icon · PNG, JPEG or WebP, up to 2 MB</span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            disabled={!g.id || uploading}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              if (file.size > 2 * 1024 * 1024) {
                setError("Choose an image up to 2 MB.");
                return;
              }
              setUploading(true);
              setError("");
              try {
                const image = await new Promise<string>((resolve, reject) => {
                  const reader = new FileReader();
                  reader.onload = () => resolve(String(reader.result));
                  reader.onerror = reject;
                  reader.readAsDataURL(file);
                });
                const r = await api<{ icon_url: string }>("upload_group_icon", {
                  id: g.id,
                  image,
                });
                setG({ ...g, icon_url: r.icon_url });
              } catch (e) {
                setError(e instanceof Error ? e.message : "Upload failed.");
              } finally {
                setUploading(false);
              }
            }}
          />
        </label>
        {!g.id && (
          <p className="tiny muted">
            Save the group first, then open it again to add an icon.
          </p>
        )}
        <Field
          label="Group name"
          value={g.name}
          onChange={(v) => setG({ ...g, name: v })}
          required
        />
        <Field
          label="Project (optional)"
          value={g.project}
          onChange={(v) => setG({ ...g, project: v })}
        />
        <Field
          label="Description"
          value={g.description}
          onChange={(v) => setG({ ...g, description: v })}
        />
        <Field
          label="Share calculation basis"
          value={g.basis}
          onChange={(v) => setG({ ...g, basis: v })}
          required
        />
        <Field
          label="Additional field labels (comma-separated)"
          value={g.fields.join(", ")}
          onChange={(v) =>
            setG({ ...g, fields: v.split(",").map((x) => x.trim()) })
          }
        />
        <label className="field">
          <span>Transparency reports · one per line: Title | https://…</span>
          <textarea
            rows={4}
            value={reports}
            onChange={(e) => setReports(e.target.value)}
          />
        </label>
        {error && <p className="notice error">{error}</p>}
        <Button type="submit" disabled={busy || uploading}>
          Save group
          <Check size={16} />
        </Button>
      </form>
    </Modal>
  );
}
function MemberEditor({
  member,
  s,
  busy,
  close,
  save,
  error,
}: {
  member: Member;
  s: Snapshot;
  busy: boolean;
  close: () => void;
  save: (a: string, d: Record<string, unknown>, onSaved?: () => void) => Promise<void>;
  error: string;
}) {
  const [drafts, setDrafts] = useState<Record<string, {
    portion: string;
    contract: string;
    values: Record<string, string>;
  }>>({});
  const [groupId, setGroupId] = useState("");
  const allocations = s.allocations.filter((row) => row.member_id === member.id);
  const added = new Set([...allocations.map((row) => row.group_id), ...Object.keys(drafts)]);
  const available = s.groups.filter((group) => !added.has(group.id));
  const nextGroup = available.find((group) => group.id === groupId) ?? available[0];
  return (
    <Modal title={member.name || member.email} onClose={close}>
      <p className="muted">{member.email}</p>
      <div className="section-heading">
        <Badge tone={member.active ? "green" : "neutral"}>
          {member.active ? "Active" : "Deactivated"}
        </Badge>
        <Button
          secondary
          disabled={busy}
          onClick={() =>
            void save("set_active", { id: member.id, active: !member.active })
          }
        >
          {member.active ? "Deactivate account" : "Reactivate account"}
        </Button>
      </div>
      <p className="tiny muted">
        Payment Center access is independent of Workspace employment status.
      </p>
      <hr />
      <h3>Beneficial groups</h3>
      {s.groups.length ? (
        <form onSubmit={(event) => {
          event.preventDefault();
          void save("save_allocations", {
            rows: Object.entries(drafts).map(([groupId, row]) => ({
              memberId: member.id,
              groupId,
              share: Number(row.portion),
              contractUrl: row.contract,
              values: row.values,
            })),
          }, () => setDrafts({}));
        }}>
          {s.groups.filter((group) => added.has(group.id)).map((group) => {
            const saved = allocations.find((row) => row.group_id === group.id);
            const row = drafts[group.id] ?? {
              portion: String(saved?.share ?? ""),
              contract: saved?.contract_url || "",
              values: saved?.values || {},
            };
            const update = (patch: Partial<typeof row>) =>
              setDrafts((current) => ({ ...current, [group.id]: { ...row, ...patch } }));
            return (
              <fieldset key={group.id} className="participation-fields" disabled={busy}>
                <legend>{group.name}</legend>
                <Field label="Share of this group (%)" type="number" value={row.portion}
                  onChange={(portion) => update({ portion })} required />
                <Field label="Personal contract link (HTTPS)" type="url" value={row.contract}
                  onChange={(contract) => update({ contract })} />
                {group.fields.filter(Boolean).map((label) => (
                  <Field key={label} label={label} value={row.values[label] || ""}
                    onChange={(value) => update({ values: { ...row.values, [label]: value } })} />
                ))}
                {!saved && (
                  <button type="button" className="text-btn" onClick={() => setDrafts((current) =>
                    Object.fromEntries(Object.entries(current).filter(([id]) => id !== group.id)))}>
                    Remove draft
                  </button>
                )}
              </fieldset>
            );
          })}
          {nextGroup && (
            <>
              <label className="field">
                <span>Group to add</span>
                <select value={nextGroup.id} disabled={busy} onChange={(event) => setGroupId(event.target.value)}>
                  {available.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
                </select>
              </label>
              <Button secondary type="button" disabled={busy} onClick={() => {
                setDrafts((current) => ({
                  ...current, [nextGroup.id]: { portion: "", contract: "", values: {} },
                }));
                setGroupId("");
              }}>Add group</Button>
            </>
          )}
          {error && <p className="notice error" role="alert">{error}</p>}
          {added.size > 0 && (
            <Button type="submit" disabled={busy || !Object.keys(drafts).length}>
              Save group assignments <Check size={16} />
            </Button>
          )}
        </form>
      ) : (
        <p className="muted">Create a beneficial group first.</p>
      )}
      {member.workspace_id && (
        <Button
          secondary
          disabled={busy}
          onClick={() => void save("refresh_member", { id: member.id })}
        >
          <RefreshCw size={16} />
          Refresh Workspace details
        </Button>
      )}
    </Modal>
  );
}
function Approval({
  revision: r,
  member,
  busy,
  decide,
}: {
  revision: Snapshot["revisions"][number];
  member?: Member;
  busy: boolean;
  decide: (d: string, r: string) => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const old = member?.approved_supplier;
  return (
    <div className="approval">
      <div className="section-heading">
        <div>
          <h3>{member?.name || member?.email}</h3>
          <small className="muted">
            Submitted {new Date(r.created_at).toLocaleString()}
          </small>
        </div>
        <Badge tone="amber">Pending</Badge>
      </div>
      <div className="review-table">
        <div>
          <strong>Field</strong>
          <strong>Approved</strong>
          <strong>Submitted</strong>
        </div>
        {Object.entries(r.data)
          .filter(([k]) => k !== "confirmed")
          .map(([k, v]) => (
            <div key={k}>
              <span>{k.replace(/([A-Z])/g, " $1")}</span>
              <span>{String(old?.[k as keyof SupplierData] || "—")}</span>
              <strong>{String(v || "—")}</strong>
            </div>
          ))}
      </div>
      <Field
        label="Reason / note (required to reject)"
        value={reason}
        onChange={setReason}
      />
      <div className="card-actions">
        <Button
          secondary
          disabled={busy || !reason.trim()}
          onClick={() => void decide("rejected", reason)}
        >
          Reject update
        </Button>
        <Button disabled={busy} onClick={() => void decide("approved", reason)}>
          <Check size={17} />
          Approve update
        </Button>
      </div>
    </div>
  );
}

function demoMutation(
  s: Snapshot,
  action: string,
  p: Record<string, unknown>,
): Snapshot {
  const next = structuredClone(s);
  if (action === "submit_supplier")
    next.revisions.unshift({
      id: crypto.randomUUID(),
      member_id: s.member.id,
      data: p.data as SupplierData,
      status: "pending",
      reason: "",
      created_at: new Date().toISOString(),
    });
  if (action === "review_supplier") {
    const r = next.revisions.find((r) => r.id === p.id);
    if (r) {
      r.status = p.decision as "approved" | "rejected";
      r.reason = String(p.reason || "");
      if (r.status === "approved") {
        const m = next.members.find((m) => m.id === r.member_id);
        if (m) m.approved_supplier = r.data;
        if (next.member.id === r.member_id)
          next.member.approved_supplier = r.data;
      }
    }
  }
  if (action === "save_group") {
    const g = p.group as Group;
    const index = next.groups.findIndex((x) => x.id === g.id);
    if (index >= 0) next.groups[index] = g;
    else next.groups.push({ ...g, id: crypto.randomUUID() });
  }
  if (action === "set_active")
    next.members = next.members.map((m) =>
      m.id === p.id ? { ...m, active: Boolean(p.active) } : m,
    );
  if (action === "invite") {
    if (next.members.some((m) => m.email === p.email))
      throw new Error("This contributor already exists.");
    next.members.push({
      ...s.member,
      id: crypto.randomUUID(),
      email: String(p.email),
      name: "",
      workspace_id: null,
      entra_object_id: null,
      approved_supplier: null,
    });
  }
  if (action === "import_member") {
    const w = s.workspace.find((w) => w.id === p.workspaceId)!;
    next.members.push({
      ...s.member,
      id: crypto.randomUUID(),
      name: w.name,
      email: w.email,
      workspace_id: w.id,
      entra_object_id: w.entra_object_id,
      payment_method: w.payment_method,
      approved_supplier: null,
    });
  }
  if (action === "save_allocation") {
    const share = Number(p.share),
      other = next.allocations
        .filter((a) => a.group_id === p.groupId && a.member_id !== p.memberId)
        .reduce((sum, a) => sum + Number(a.share), 0);
    if (!Number.isFinite(share) || share < 0 || other + share > 100)
      throw new Error("Total group shares cannot exceed 100%.");
    if (p.contractUrl && !safeUrl(String(p.contractUrl)))
      throw new Error("Contract links must use HTTPS.");
    next.allocations = next.allocations.filter(
      (a) => !(a.group_id === p.groupId && a.member_id === p.memberId),
    );
    next.allocations.push({
      id: crypto.randomUUID(),
      member_id: String(p.memberId),
      group_id: String(p.groupId),
      share,
      contract_url: String(p.contractUrl || ""),
      values: p.values as Record<string, string>,
    });
  }
  next.royaltyPortfolio = royaltyPortfolio(
    next.groups,
    next.allocations.filter(
      (allocation) => allocation.member_id === next.member.id,
    ),
  );
  return next;
}
