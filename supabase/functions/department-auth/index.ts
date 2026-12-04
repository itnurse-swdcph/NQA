import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});
async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, "0")).join("");
}
function makeToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes).map(b => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "Server configuration missing" }, 500);
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  try {
    const body = await req.json();
    const action = String(body?.action ?? "");
    if (action === "status") {
      const { data, error } = await admin.rpc("nqa_auth_status");
      if (error) throw error;
      return json({ initialized: Boolean(data) });
    }
    if (action === "bootstrap") {
      const configuredSecret = Deno.env.get("NQA_BOOTSTRAP_SECRET");
      const suppliedSecret = String(body?.bootstrapSecret ?? "");
      if (!configuredSecret) return json({ error: "ผู้ดูแลระบบต้องตั้งค่า NQA_BOOTSTRAP_SECRET ใน Supabase ก่อน" }, 503);
      if (suppliedSecret !== configuredSecret) return json({ error: "Bootstrap key ไม่ถูกต้อง" }, 401);
      const initialPassword = String(body?.initialPassword ?? "");
      if (initialPassword.length < 4) return json({ error: "รหัสผ่านเริ่มต้นต้องมีอย่างน้อย 4 ตัวอักษร" }, 400);
      const { data, error } = await admin.rpc("nqa_initialize_credentials", { p_initial_password: initialPassword });
      if (error) return json({ error: error.message }, 400);
      return json({ initialized: true, departmentsProvisioned: data });
    }
    if (action === "login") {
      const departmentId = String(body?.departmentId ?? "");
      const password = String(body?.password ?? "");
      if (!departmentId || !password) return json({ error: "กรุณาเลือกหน่วยงานและกรอกรหัสผ่าน" }, 400);
      const { data, error } = await admin.rpc("nqa_verify_department_password", {
        p_department_id: departmentId, p_password: password,
      });
      if (error) throw error;
      const department = Array.isArray(data) ? data[0] : data;
      if (!department) return json({ error: "ชื่อหน่วยงานหรือรหัสผ่านไม่ถูกต้อง หรือมีการลองเข้าสู่ระบบเกินกำหนด" }, 401);
      const token = makeToken();
      const tokenHash = await sha256(token);
      const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
      const { error: insertError } = await admin.from("department_sessions").insert({
        department_id: department.department_id, token_hash: tokenHash, expires_at: expiresAt,
      });
      if (insertError) throw insertError;
      return json({
        token, expiresAt,
        department: { id: department.department_id, name: department.department_name, type: department.department_type },
        forcePasswordChange: Boolean(department.force_password_change),
      });
    }
    if (action === "change-password") {
      const token = String(body?.token ?? "");
      const newPassword = String(body?.newPassword ?? "");
      if (!token) return json({ error: "Session ไม่ถูกต้อง" }, 401);
      if (newPassword.length < 8) return json({ error: "รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร" }, 400);
      const { data, error } = await admin.rpc("nqa_change_department_password", {
        p_token_hash: await sha256(token), p_new_password: newPassword,
      });
      if (error) return json({ error: error.message }, 400);
      return json({ success: Boolean(data) });
    }
    if (action === "logout") {
      const token = String(body?.token ?? "");
      if (token) {
        const { error } = await admin.from("department_sessions").delete().eq("token_hash", await sha256(token));
        if (error) throw error;
      }
      return json({ success: true });
    }
    return json({ error: "Unsupported action" }, 400);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Unexpected server error" }, 500);
  }
});