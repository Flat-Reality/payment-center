import { createClient } from "@supabase/supabase-js";
import type { Snapshot } from "./types";
import { publicConfig } from "./public-config";
const url = import.meta.env.VITE_SUPABASE_URL || publicConfig.url,
  key = import.meta.env.VITE_SUPABASE_ANON_KEY || publicConfig.key;
export const supabase =
  url && key
    ? createClient(url, key, {
        auth: {
          storageKey: "flat-reality-payment-auth",
          flowType: "pkce",
          detectSessionInUrl: true,
        },
      })
    : null;
export const demoMode =
  import.meta.env.DEV && import.meta.env.VITE_PAYMENT_DEMO === "true";
let paymentToken = sessionStorage.getItem("payment-session") || "";
export function setPaymentToken(token: string) {
  paymentToken = token;
  token
    ? sessionStorage.setItem("payment-session", token)
    : sessionStorage.removeItem("payment-session");
}
export async function api<T = Snapshot>(
  action = "snapshot",
  data: Record<string, unknown> = {},
): Promise<T> {
  if (!supabase)
    throw new Error("Payment Center is awaiting its Supabase connection.");
  const { data: session } = await supabase.auth.getSession();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    apikey: key,
    Authorization: `Bearer ${session.session?.access_token || key}`,
  };
  const response = await fetch(`${url}/functions/v1/payment-center`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      action,
      ...data,
      paymentToken,
      entraAccessToken: session.session?.provider_token,
    }),
  });
  const result = await response.json();
  if (!response.ok || result.error)
    throw new Error(result.error || "The request could not be completed.");
  return result;
}
export async function entraLogin() {
  if (!supabase) throw new Error("Microsoft sign-in is not configured.");
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "azure",
    options: {
      redirectTo: new URL("/", window.location.origin).href,
      scopes: "email User.Read",
      queryParams: { prompt: "select_account" },
    },
  });
  if (error) throw error;
}
export async function logout() {
  try {
    await api("logout");
  } finally {
    setPaymentToken("");
    await supabase?.auth.signOut();
  }
}
