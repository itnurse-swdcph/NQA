import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  throw new Error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the shell before running this script.");
}
const supabase = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const seed = JSON.parse(readFileSync(new URL("../supabase/seed/indicators-fy2570.json", import.meta.url), "utf8"));
const indicators = seed.indicators.map(indicator => ({ ...indicator, review_status: "approved", is_active: true }));

for (let i = 0; i < indicators.length; i += 100) {
  const { error } = await supabase.from("indicators").upsert(indicators.slice(i, i + 100), {
    onConflict: "scope,source_sheet,source_row",
    ignoreDuplicates: true,
  });
  if (error) throw error;
}

const [{ data: departments, error: departmentError }, { data: storedIndicators, error: indicatorError }] = await Promise.all([
  supabase.from("departments").select("id,code,source_sheet,is_ipd,department_type").eq("is_active", true),
  supabase.from("indicators").select("id,scope,source_sheet,name,aggregation_kind,formula_numerator,formula_denominator,rate_multiplier").range(0, 999),
]);
if (departmentError) throw departmentError;
if (indicatorError) throw indicatorError;

const links = [];
for (const indicator of storedIndicators ?? []) {
  if (indicator.scope !== "department") continue;
  const targets = indicator.source_sheet === "IPD"
    ? (departments ?? []).filter(d => d.is_ipd)
    : indicator.source_sheet === "IPD_OBGYN"
      ? (departments ?? []).filter(d => d.code === "IPD_OBGYN")
      : (departments ?? []).filter(d => d.department_type === "unit" && d.source_sheet === indicator.source_sheet);
  for (const department of targets) {
    links.push({ department_id: department.id, indicator_id: indicator.id, is_enabled: true });
  }
}
for (let i = 0; i < links.length; i += 500) {
  const { error } = await supabase.from("department_indicators").upsert(links.slice(i, i + 500), {
    onConflict: "department_id,indicator_id",
  });
  if (error) throw error;
}

const central = (storedIndicators ?? []).filter(i => i.scope === "central");
const departmental = (storedIndicators ?? []).filter(i => i.scope === "department");
const candidates = new Map();
const normalize = value => String(value ?? "").replace(/\s+/g, "").toLowerCase();
for (const centralIndicator of central) {
  for (const sourceIndicator of departmental) {
    if (normalize(centralIndicator.name) !== normalize(sourceIndicator.name)) continue;
    const targets = sourceIndicator.source_sheet === "IPD"
      ? (departments ?? []).filter(d => d.is_ipd)
      : sourceIndicator.source_sheet === "IPD_OBGYN"
        ? (departments ?? []).filter(d => d.code === "IPD_OBGYN")
        : (departments ?? []).filter(d => d.department_type === "unit" && d.source_sheet === sourceIndicator.source_sheet);
    const formulasMatch =
      normalize(centralIndicator.formula_numerator) === normalize(sourceIndicator.formula_numerator) &&
      normalize(centralIndicator.formula_denominator) === normalize(sourceIndicator.formula_denominator);
    const canSumComponents =
      ["percentage", "rate"].includes(centralIndicator.aggregation_kind) &&
      centralIndicator.formula_numerator && centralIndicator.formula_denominator &&
      sourceIndicator.formula_numerator && sourceIndicator.formula_denominator &&
      Number(centralIndicator.rate_multiplier || 1) === Number(sourceIndicator.rate_multiplier || 1) &&
      formulasMatch;
    const canSumValues =
      centralIndicator.aggregation_kind === "count" &&
      sourceIndicator.aggregation_kind === "count" &&
      formulasMatch;
    if (!canSumComponents && !canSumValues) continue;
    const method = canSumComponents ? "sum_components" : "sum_values";
    for (const department of targets) {
      const row = {
        source_department_id: department.id,
        source_indicator_id: sourceIndicator.id,
        central_indicator_id: centralIndicator.id,
        aggregation_method: method,
        approved: true,
        review_status: "approved",
        review_note: "จับคู่อัตโนมัติเฉพาะรายการที่ชื่อและสูตรตรงกัน",
      };
      candidates.set([department.id, sourceIndicator.id, centralIndicator.id].join(":"), row);
    }
  }
}
const candidateRows = [...candidates.values()];
for (let i = 0; i < candidateRows.length; i += 300) {
  const { error } = await supabase.from("indicator_mappings").upsert(candidateRows.slice(i, i + 300), {
    onConflict: "source_department_id,source_indicator_id,central_indicator_id",
  });
  if (error) throw error;
}

console.log(JSON.stringify({
  sourceRows: indicators.length,
  storedIndicators: storedIndicators?.length ?? 0,
  departmentIndicatorLinks: links.length,
  mappingCandidates: candidateRows.length,
  status: "ready",
}, null, 2));