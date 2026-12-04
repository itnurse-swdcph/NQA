import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;

const sessionFetch: typeof fetch = async (input, init = {}) => {
  const headers = new Headers(init.headers);
  const token = sessionStorage.getItem("nqa-session");
  if (token) headers.set("x-client-info", `nqa-session=${token}`);
  return fetch(input, { ...init, headers });
};

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { fetch: sessionFetch },
});

export const AUTH_FUNCTION_URL = `${SUPABASE_URL}/functions/v1/department-auth`;

export async function authAction<T = any>(body: Record<string, unknown>): Promise<T> {
  const response = await fetch(AUTH_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "ไม่สามารถดำเนินการได้");
  return data as T;
}