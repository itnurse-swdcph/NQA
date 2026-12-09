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
      if (initialPassword.length < 8) return json({ error: "รหัสผ่านเริ่มต้นต้องมีอย่างน้อย 8 ตัวอักษร" }, 400);
      const { data, error } = await admin.rpc("nqa_initialize_credentials", { p_initial_password: initialPassword });
      if (error) return json({ error: error.message }, 400);
      return json({ initialized: true, departmentsProvisioned: data });
    }
    if (action === "save-indicator") {
      const token = String(body?.token ?? "");
      if (!token) return json({ error: "Session ไม่ถูกต้อง" }, 401);
      const tokenHash = await sha256(token);
      const { data: session, error: sessionError } = await admin.from("department_sessions")
        .select("department_id").eq("token_hash", tokenHash).gt("expires_at", new Date().toISOString()).maybeSingle();
      if (sessionError) throw sessionError;
      if (!session) return json({ error: "Session หมดอายุ กรุณาเข้าสู่ระบบใหม่" }, 401);
      const { data: department, error: departmentError } = await admin.from("departments")
        .select("department_type").eq("id", session.department_id).maybeSingle();
      if (departmentError) throw departmentError;
      if (department?.department_type !== "central") return json({ error: "ไม่มีสิทธิ์จัดการทะเบียนตัวชี้วัด" }, 403);

      const input = body?.indicator ?? {};
      const id = String(input.id ?? "");
      const scope = String(input.scope ?? "");
      const sourceCode = String(input.source_code ?? "").trim();
      const name = String(input.name ?? "").trim();
      const allowedKinds = ["count", "percentage", "rate", "latest", "manual", "unknown"];
      const kind = String(input.aggregation_kind ?? "manual");
      const months = Array.isArray(input.schedule_months) ? [...new Set(input.schedule_months.map(Number))] : [];
      if (!["central", "department"].includes(scope) || !sourceCode || !name) return json({ error: "กรุณาระบุขอบเขต รหัส และชื่อตัวชี้วัดให้ครบ" }, 400);
      if (!allowedKinds.includes(kind)) return json({ error: "ประเภทผลตัวชี้วัดไม่ถูกต้อง" }, 400);
      if (months.some((month: number) => !Number.isInteger(month) || month < 1 || month > 12)) return json({ error: "เดือนรายงานต้องอยู่ระหว่าง 1 ถึง 12" }, 400);
      const dimension = Number(input.dimension_no);
      if (!Number.isInteger(dimension) || dimension < 1 || dimension > 6) return json({ error: "มิติตัวชี้วัดไม่ถูกต้อง" }, 400);
      const departmentIds = scope === "department" && Array.isArray(body?.departmentIds)
        ? [...new Set(body.departmentIds.map(String))]
        : [];
      if (scope === "department" && departmentIds.length === 0) return json({ error: "กรุณาเลือกหน่วยงานที่ต้องตอบอย่างน้อยหนึ่งแห่ง" }, 400);
      if (departmentIds.length) {
        const { data: validDepartments, error: validateError } = await admin.from("departments").select("id")
          .in("id", departmentIds).eq("department_type", "unit").eq("is_active", true);
        if (validateError) throw validateError;
        if ((validDepartments || []).length !== departmentIds.length) return json({ error: "พบหน่วยงานที่เลือกไม่ถูกต้องหรือปิดใช้งานแล้ว" }, 400);
      }

      const payload = {
        scope, source_sheet: String(input.source_sheet ?? (scope === "central" ? "CENTRAL" : "CUSTOM")),
        source_code: sourceCode, name, target_text: input.target_text == null ? null : String(input.target_text),
        frequency_label: input.frequency_label == null ? null : String(input.frequency_label),
        schedule_type: String(input.schedule_type ?? "unspecified"), schedule_months: months,
        dimension_no: dimension, formula_numerator: input.formula_numerator == null ? null : String(input.formula_numerator),
        formula_denominator: input.formula_denominator == null ? null : String(input.formula_denominator),
        aggregation_kind: kind, rate_multiplier: Number(input.rate_multiplier) || 1,
        unit_label: input.unit_label == null ? null : String(input.unit_label), source_notes: input.source_notes == null ? null : String(input.source_notes),
        review_status: "approved", is_active: Boolean(input.is_active), sort_order: Number(input.sort_order) || 100,
        updated_at: new Date().toISOString(),
      };
      let savedIndicator: any = null;
      if (id) {
        const { data, error } = await admin.from("indicators").update(payload).eq("id", id).select("*").maybeSingle();
        if (error) throw error;
        if (!data) return json({ error: "ไม่พบตัวชี้วัดที่ต้องการแก้ไข" }, 404);
        savedIndicator = data;
      } else {
        const { data, error } = await admin.from("indicators").insert(payload).select("*").single();
        if (error) throw error;
        savedIndicator = data;
      }

      const { data: oldLinks, error: linkReadError } = await admin.from("department_indicators")
        .select("department_id,is_enabled").eq("indicator_id", savedIndicator.id);
      if (linkReadError) throw linkReadError;
      if (departmentIds.length) {
        const { error } = await admin.from("department_indicators").upsert(
          departmentIds.map((departmentId: string) => ({ department_id: departmentId, indicator_id: savedIndicator.id, is_enabled: true })),
          { onConflict: "department_id,indicator_id" },
        );
        if (error) throw error;
      }
      const disabledIds = (oldLinks || []).filter((link: any) => link.is_enabled && !departmentIds.includes(link.department_id)).map((link: any) => link.department_id);
      for (const departmentId of disabledIds) {
        const { error } = await admin.from("department_indicators").update({ is_enabled: false })
          .eq("department_id", departmentId).eq("indicator_id", savedIndicator.id);
        if (error) throw error;
      }
      return json({ indicator: savedIndicator, assignedDepartments: departmentIds.length });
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