import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  Activity, AlertCircle, ArrowDownToLine, ArrowRight, BarChart3, BookOpenCheck,
  Building2, CalendarDays, Check, CheckCircle2, ChevronDown, ClipboardList,
  CloudUpload, FileSpreadsheet, Filter, Gauge, LayoutDashboard, Loader2,
  LockKeyhole, LogOut, Menu, PencilLine, Plus, RefreshCw, Save, Search,
  Settings2, ShieldCheck, Stethoscope, Users, X, XCircle
} from "lucide-react";
import { supabase, authAction } from "./lib/supabase";
import { evaluateTarget, monthLabels, parseIndicatorWorkbook, type IndicatorRow } from "./lib/indicators";

type Department = { id: string; code: string; name: string; department_type: "unit" | "central"; source_sheet: string | null; is_ipd: boolean; display_order: number };
type Indicator = IndicatorRow & { id: string };
type Entry = { id: string; department_id: string; indicator_id: string; fiscal_year_id: string; month_index: number | null; value_numeric: number | null; numerator: number | null; denominator: number | null; value_text: string | null; entry_status: string; note: string | null; updated_at: string };
type Profile = { id: string; name: string; type: "unit" | "central" };
type Page = "dashboard" | "entry" | "reports" | "catalog" | "settings";
type Toast = { type: "success" | "error" | "info"; text: string };

const currentMonthIndex = () => {
  const m = new Date().getMonth();
  return m >= 9 ? m - 8 : m + 4;
};
const currentFiscalYearBE = () => {
  const d = new Date();
  return d.getFullYear() + (d.getMonth() >= 9 ? 544 : 543);
};
const fmt = (v: number | null | undefined) => v === null || v === undefined || Number.isNaN(v) ? "–" : Number(v).toLocaleString("th-TH", { maximumFractionDigits: 2 });
const valueOf = (e?: Entry, kind?: string, multiplier = 1) => {
  if (!e || e.entry_status !== "entered") return null;
  if (e.numerator !== null && e.denominator !== null && e.denominator > 0) return e.numerator / e.denominator * (kind === "percentage" ? 100 : multiplier);
  return e.value_numeric;
};
const badgeClass = (status: string) => status === "pass" ? "bg-emerald-50 text-emerald-700" : status === "fail" ? "bg-rose-50 text-rose-700" : status === "entered" ? "bg-sky-50 text-sky-700" : "bg-slate-100 text-slate-500";
const statusLabel = (status: string) => status === "pass" ? "บรรลุเป้าหมาย" : status === "fail" ? "ไม่บรรลุเป้าหมาย" : status === "entered" ? "บันทึกแล้ว" : "ยังไม่บันทึก";
const normalize = (s: string) => s.replace(/\s+/g, "").toLowerCase();
const isDueInMonth = (indicator: Indicator, month: number) => Array.isArray(indicator.schedule_months) && indicator.schedule_months.includes(month);

function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`panel ${className}`}>{children}</section>;
}
function MetricCard({ title, value, caption, icon: Icon, tone = "teal" }: { title: string; value: string | number; caption: string; icon: any; tone?: string }) {
  const tones: Record<string,string> = { teal:"bg-teal-50 text-teal-700", blue:"bg-blue-50 text-blue-700", rose:"bg-rose-50 text-rose-700", amber:"bg-amber-50 text-amber-700", violet:"bg-violet-50 text-violet-700" };
  return <Card className="p-5"><div className="flex items-start justify-between"><div><p className="text-sm text-slate-500">{title}</p><div className="mt-2 text-3xl font-bold tracking-tight text-slate-900">{value}</div><p className="mt-1 text-xs text-slate-400">{caption}</p></div><div className={`rounded-xl p-3 ${tones[tone] || tones.teal}`}><Icon size={21}/></div></div></Card>;
}

export default function App() {
  const [initialized, setInitialized] = useState<boolean | null>(null);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [profile, setProfile] = useState<Profile | null>(() => {
    try { return JSON.parse(sessionStorage.getItem("nqa-profile") || "null"); } catch { return null; }
  });
  const [token, setToken] = useState<string | null>(() => sessionStorage.getItem("nqa-session"));
  const [forcePasswordChange, setForcePasswordChange] = useState(() => sessionStorage.getItem("nqa-force-password-change") === "true");
  const [bootLoading, setBootLoading] = useState(true);
  const [page, setPage] = useState<Page>("dashboard");
  const [mobileMenu, setMobileMenu] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [fy, setFy] = useState<any>(null);
  const [indicators, setIndicators] = useState<Indicator[]>([]);
  const [deptIndicators, setDeptIndicators] = useState<Indicator[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [allEntries, setAllEntries] = useState<Entry[]>([]);
  const [aggregates, setAggregates] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedMonth, setSelectedMonth] = useState(currentMonthIndex());
  const [dimFilter, setDimFilter] = useState<number | null>(null);
  const [selectedIndicator, setSelectedIndicator] = useState("");
  const [entryValue, setEntryValue] = useState("");
  const [entryNumerator, setEntryNumerator] = useState("");
  const [entryDenominator, setEntryDenominator] = useState("");
  const [entryNote, setEntryNote] = useState("");
  const [entryDrafts, setEntryDrafts] = useState<Record<string, { numerator: string; denominator: string; value: string; note: string }>>({});
  const [search, setSearch] = useState("");
  const [entrySearch, setEntrySearch] = useState("");
  const [reportDepartment, setReportDepartment] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem("nqa-profile") || "null")?.type === "central" ? "all" : "self"; } catch { return "self"; }
  });
  const [catalogFilter, setCatalogFilter] = useState("all");
  const [mappings, setMappings] = useState<any[]>([]);
  const [scheduleMonthDrafts, setScheduleMonthDrafts] = useState<Record<string, string>>({});
  const [importBusy, setImportBusy] = useState(false);
  const [loginDepartment, setLoginDepartment] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [setupPassword, setSetupPassword] = useState("");
  const [bootstrapSecret, setBootstrapSecret] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const notify = useCallback((type: Toast["type"], text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast(null), 4500);
  }, []);

  const refreshBase = useCallback(async () => {
    const [statusResult, deptResult] = await Promise.all([
      authAction<{ initialized: boolean }>({ action: "status" }),
      supabase.from("departments").select("id,code,name,department_type,source_sheet,is_ipd,display_order").eq("is_active", true).order("display_order")
    ]);
    if (deptResult.error) throw deptResult.error;
    setInitialized(statusResult.initialized);
    setDepartments(deptResult.data || []);
    if (!loginDepartment && deptResult.data?.length) setLoginDepartment(deptResult.data[0].id);
  }, [loginDepartment]);

  useEffect(() => {
    refreshBase().catch(e => notify("error", e.message || "โหลดข้อมูลเริ่มต้นไม่สำเร็จ")).finally(() => setBootLoading(false));
  }, []);

  const loadWorkspace = useCallback(async (activeProfile: Profile) => {
    setLoading(true);
    try {
      const fiscalYear = currentFiscalYearBE();
      const { data: fyData, error: fyError } = await supabase.from("fiscal_years").select("*").eq("year_be", fiscalYear).maybeSingle();
      if (fyError) throw fyError;
      setFy(fyData);
      const { data: indicatorData, error: indicatorError } = await supabase.from("indicators").select("*").eq("is_active", true).order("dimension_no").order("sort_order");
      if (indicatorError) throw indicatorError;
      const all = (indicatorData || []) as Indicator[];
      setIndicators(all);

      if (activeProfile.type === "central") {
        setDeptIndicators(all.filter(i => i.scope === "central"));
        const allEntryRows: Entry[] = [];
        for (let offset = 0; ; offset += 1000) {
          const { data: entryPage, error: entryError } = await supabase.from("indicator_entries")
            .select("*").eq("fiscal_year_id", fyData?.id || "")
            .order("updated_at", { ascending: false }).order("id")
            .range(offset, offset + 999);
          if (entryError) throw entryError;
          allEntryRows.push(...((entryPage || []) as Entry[]));
          if (!entryPage || entryPage.length < 1000) break;
        }
        setAllEntries(allEntryRows);
        const { data: aggregateData, error: aggregateError } = await supabase.from("indicator_aggregates").select("*").eq("fiscal_year_id", fyData?.id || "");
        if (aggregateError) throw aggregateError;
        setAggregates(aggregateData || []);
        const { data: mapData, error: mapError } = await supabase.from("indicator_mappings").select("*,source_indicator:indicators!indicator_mappings_source_indicator_id_fkey(name,source_sheet,aggregation_kind,review_status,formula_numerator,formula_denominator,rate_multiplier,target_text),central_indicator:indicators!indicator_mappings_central_indicator_id_fkey(name,aggregation_kind,review_status,formula_numerator,formula_denominator,rate_multiplier,target_text)");
        if (!mapError) setMappings(mapData || []);
      } else {
        const { data: links, error: linkError } = await supabase.from("department_indicators").select("indicator:indicators(*)").eq("department_id", activeProfile.id).eq("is_enabled", true);
        if (linkError) throw linkError;
        const linked = (links || []).map((x: any) => x.indicator).filter(Boolean) as Indicator[];
        setDeptIndicators(linked);
        const { data: entryData, error: entryError } = await supabase.from("indicator_entries").select("*").eq("department_id", activeProfile.id).eq("fiscal_year_id", fyData?.id || "").order("updated_at", { ascending: false });
        if (entryError) throw entryError;
        setEntries((entryData || []) as Entry[]);
        setAggregates([]);
      }
    } catch (e: any) {
      notify("error", e.message || "ไม่สามารถโหลดข้อมูลระบบได้");
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    if (profile && token && !forcePasswordChange) loadWorkspace(profile);
  }, [profile, token, forcePasswordChange, loadWorkspace]);

  const doLogin = async () => {
    if (!loginDepartment || !loginPassword) return notify("error", "กรุณาเลือกหน่วยงานและกรอกรหัสผ่าน");
    setLoading(true);
    try {
      const result = await authAction<any>({ action: "login", departmentId: loginDepartment, password: loginPassword });
      sessionStorage.setItem("nqa-session", result.token);
      sessionStorage.setItem("nqa-profile", JSON.stringify(result.department));
      setToken(result.token); setProfile(result.department); setForcePasswordChange(result.forcePasswordChange); sessionStorage.setItem("nqa-force-password-change", String(result.forcePasswordChange)); setReportDepartment(result.department.type === "central" ? "all" : "self");
      setLoginPassword("");
      notify("success", "เข้าสู่ระบบสำเร็จ");
    } catch (e: any) { notify("error", e.message || "เข้าสู่ระบบไม่สำเร็จ"); }
    finally { setLoading(false); }
  };

  const doBootstrap = async () => {
    if (!bootstrapSecret) return notify("error", "กรุณากรอกรหัส Bootstrap");
    if (setupPassword.length < 8) return notify("error", "รหัสผ่านเริ่มต้นต้องมีอย่างน้อย 8 ตัวอักษร");
    setLoading(true);
    try {
      const result = await authAction<any>({ action: "bootstrap", initialPassword: setupPassword, bootstrapSecret });
      setInitialized(true); setSetupPassword(""); setBootstrapSecret("");
      notify("success", `ตั้งค่าระบบสำเร็จ เริ่มต้นรหัสผ่านให้ ${result.departmentsProvisioned} หน่วยงาน กรุณาเข้าสู่ระบบและเปลี่ยนรหัสผ่าน`);
    } catch (e: any) { notify("error", e.message || "ตั้งค่าระบบไม่สำเร็จ"); }
    finally { setLoading(false); }
  };

  const doChangePassword = async () => {
    if (!token) return;
    if (newPassword.length < 8) return notify("error", "รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร");
    if (newPassword !== confirmPassword) return notify("error", "รหัสผ่านใหม่และยืนยันรหัสผ่านไม่ตรงกัน");
    setLoading(true);
    try {
      await authAction({ action: "change-password", token, newPassword });
      setForcePasswordChange(false); sessionStorage.removeItem("nqa-force-password-change"); setNewPassword(""); setConfirmPassword("");
      notify("success", "เปลี่ยนรหัสผ่านเรียบร้อย");
    } catch (e: any) { notify("error", e.message || "เปลี่ยนรหัสผ่านไม่สำเร็จ"); }
    finally { setLoading(false); }
  };

  const logout = async () => {
    if (Object.keys(entryDrafts).length && !window.confirm("มีรายการที่ยังไม่ได้บันทึก ต้องการออกจากระบบและทิ้งการแก้ไขหรือไม่?")) return;
    try { if (token) await authAction({ action: "logout", token }); } catch { /* local session is still cleared */ }
    sessionStorage.removeItem("nqa-session"); sessionStorage.removeItem("nqa-profile");
    setToken(null); setProfile(null); setForcePasswordChange(false); sessionStorage.removeItem("nqa-force-password-change"); setEntries([]); setAllEntries([]); setAggregates([]); setEntryDrafts({}); setEntrySearch("");
    setPage("dashboard"); notify("info", "ออกจากระบบแล้ว");
  };

  const central = profile?.type === "central";
  const visibleEntries = central ? allEntries : entries;
  const due = useMemo(() => deptIndicators.filter(i => isDueInMonth(i, selectedMonth)), [deptIndicators, selectedMonth]);
  // Keep indicators with an unspecified schedule visible and editable; only explicitly scheduled indicators for other months are hidden.
  const entryRows = useMemo(() => deptIndicators.filter(i => isDueInMonth(i, selectedMonth) || !Array.isArray(i.schedule_months) || i.schedule_months.length === 0), [deptIndicators, selectedMonth]);
  const visibleEntryRows = useMemo(() => entryRows.filter(i =>
    (dimFilter === null || i.dimension_no === dimFilter) &&
    (!entrySearch.trim() || `${i.source_code} ${i.name}`.toLocaleLowerCase().includes(entrySearch.trim().toLocaleLowerCase()))
  ), [entryRows, dimFilter, entrySearch]);
  const dirtyEntryIndicators = useMemo(() => entryRows.filter(i => Boolean(entryDrafts[i.id])), [entryRows, entryDrafts]);
  const centralDueRows = useMemo(() => central
    ? departments.filter(d => d.department_type === "unit").flatMap(d =>
        indicators.filter(i => i.scope === "department" && i.is_active && indicatorAppliesToDepartment(i, d) &&
          isDueInMonth(i, selectedMonth))
          .map(indicator => ({ departmentId: d.id, indicator }))
      )
    : [], [central, departments, indicators, selectedMonth]);
  const currentEntries = useMemo(() => visibleEntries.filter(e => e.month_index === selectedMonth), [visibleEntries, selectedMonth]);
  const entryMap = useMemo(() => new Map<string, Entry>(currentEntries.map(e => [e.indicator_id, e] as const)), [currentEntries]);
  const centralEntryMap = useMemo(() => new Map<string, Entry>(allEntries.filter(e => e.month_index === selectedMonth).map(e => [`${e.department_id}:${e.indicator_id}`, e] as const)), [allEntries, selectedMonth]);
  const isSafeAutoMapping = (m: any) => {
    const source = m.source_indicator;
    const centralIndicator = m.central_indicator;
    const formulasMatch = normalize(source?.formula_numerator || "") === normalize(centralIndicator?.formula_numerator || "") &&
      normalize(source?.formula_denominator || "") === normalize(centralIndicator?.formula_denominator || "");
    const formulasPresent = Boolean(source?.formula_numerator && centralIndicator?.formula_numerator) &&
      (m.aggregation_method !== "sum_components" || Boolean(source?.formula_denominator && centralIndicator?.formula_denominator));
    const expectedMethod = ["percentage", "rate"].includes(centralIndicator?.aggregation_kind) ? "sum_components" :
      centralIndicator?.aggregation_kind === "count" ? "sum_values" : null;
    return Boolean(m.approved && expectedMethod && m.aggregation_method === expectedMethod && formulasPresent && formulasMatch &&
      normalize(source?.name || "") === normalize(centralIndicator?.name || "") &&
      Number(source?.rate_multiplier || 1) === Number(centralIndicator?.rate_multiplier || 1));
  };
  const autoIds = useMemo(() => {
    const grouped = new Map<string, any[]>();
    for (const mapping of mappings) grouped.set(mapping.central_indicator_id, [...(grouped.get(mapping.central_indicator_id) || []), mapping]);
    return new Set([...grouped.entries()].filter(([, rows]) => rows.length > 0 && rows.every(isSafeAutoMapping)).map(([id]) => id));
  }, [mappings]);
  const aggregateMap = useMemo(() => new Map<string, any>(aggregates.map(a => [`${a.central_indicator_id}:${a.month_index}`, a] as const)), [aggregates]);
  const dueStats = useMemo(() => {
    if (central) {
      const recorded = centralDueRows.filter(x => centralEntryMap.get(`${x.departmentId}:${x.indicator.id}`)?.entry_status === "entered");
      const passed = recorded.filter(x => evaluateTarget(valueOf(centralEntryMap.get(`${x.departmentId}:${x.indicator.id}`), x.indicator.aggregation_kind, x.indicator.rate_multiplier), x.indicator.target_text) === "pass");
      const failed = recorded.filter(x => evaluateTarget(valueOf(centralEntryMap.get(`${x.departmentId}:${x.indicator.id}`), x.indicator.aggregation_kind, x.indicator.rate_multiplier), x.indicator.target_text) === "fail");
      return { total: centralDueRows.length, recorded: recorded.length, passed: passed.length, failed: failed.length, missing: Math.max(0, centralDueRows.length-recorded.length), rate: centralDueRows.length ? Math.round(recorded.length/centralDueRows.length*100) : null };
    }
    const recorded = due.filter(i => entryMap.has(i.id) && entryMap.get(i.id)?.entry_status === "entered");
    const passed = recorded.filter(i => evaluateTarget(valueOf(entryMap.get(i.id), i.aggregation_kind, i.rate_multiplier), i.target_text) === "pass");
    const failed = recorded.filter(i => evaluateTarget(valueOf(entryMap.get(i.id), i.aggregation_kind, i.rate_multiplier), i.target_text) === "fail");
    return { total: due.length, recorded: recorded.length, passed: passed.length, failed: failed.length, missing: Math.max(0, due.length - recorded.length), rate: due.length ? Math.round(recorded.length / due.length * 100) : null };
  }, [central, centralDueRows, centralEntryMap, due, entryMap]);

  const dashboardTrend = useMemo(() => {
    const rows = central ? allEntries : entries;
    const recorded = new Set(rows.filter(e => e.entry_status === "entered").map(e => `${e.department_id}:${e.indicator_id}:${e.month_index}`));
    return monthLabels.map((label, index) => {
      const month = index + 1;
      let total = 0;
      let complete = 0;
      if (central) {
        for (const department of departments.filter(d => d.department_type === "unit")) {
          for (const indicator of indicators) {
            if (indicator.scope !== "department" || !indicator.is_active || !indicatorAppliesToDepartment(indicator, department) || !isDueInMonth(indicator, month)) continue;
            total += 1;
            if (recorded.has(`${department.id}:${indicator.id}:${month}`)) complete += 1;
          }
        }
      } else {
        for (const indicator of deptIndicators) {
          if (!isDueInMonth(indicator, month)) continue;
          total += 1;
          if (recorded.has(`${profile?.id}:${indicator.id}:${month}`)) complete += 1;
        }
      }
      return { label, total, complete, rate: total ? Math.round(complete / total * 100) : null };
    });
  }, [central, allEntries, entries, departments, indicators, deptIndicators, profile?.id]);

  const dashboardDimensions = useMemo(() => {
    const labels: Record<number, string> = {
      1: "ผลลัพธ์ด้านการนำองค์กร",
      2: "ผลลัพธ์ด้านประสิทธิภาพ",
      3: "ผลลัพธ์ด้านผู้ใช้บริการ",
      4: "ผลลัพธ์ด้านบุคลากร",
      5: "ผลลัพธ์ด้านระบบงานและกระบวนการสำคัญ",
      6: "ผลลัพธ์ด้านการบริการพยาบาล"
    };
    return [1,2,3,4,5,6].map(dimension => {
      const rows = central
        ? departments.filter(d => d.department_type === "unit").flatMap(d => indicators
            .filter(i => i.scope === "department" && i.is_active && indicatorAppliesToDepartment(i, d) && i.dimension_no === dimension && isDueInMonth(i, selectedMonth))
            .map(indicator => ({ departmentId: d.id, indicator })))
        : due.filter(indicator => indicator.dimension_no === dimension).map(indicator => ({ departmentId: profile?.id || "", indicator }));
      const recordedRows = rows.filter(x => {
        const entry = central ? centralEntryMap.get(`${x.departmentId}:${x.indicator.id}`) : entryMap.get(x.indicator.id);
        return entry?.entry_status === "entered";
      });
      const failed = recordedRows.filter(x => {
        const entry = central ? centralEntryMap.get(`${x.departmentId}:${x.indicator.id}`) : entryMap.get(x.indicator.id);
        return evaluateTarget(valueOf(entry, x.indicator.aggregation_kind, x.indicator.rate_multiplier), x.indicator.target_text) === "fail";
      }).length;
      return { dimension, label: labels[dimension], total: rows.length, recorded: recordedRows.length, failed, rate: rows.length ? Math.round(recordedRows.length / rows.length * 100) : null };
    });
  }, [central, departments, indicators, due, selectedMonth, profile?.id, centralEntryMap, entryMap]);

  const catalogIndicators = central ? indicators : deptIndicators;
  const filteredDeptIndicators = useMemo(() => catalogIndicators.filter(i =>
    (catalogFilter === "all" || i.dimension_no === Number(catalogFilter)) &&
    (!search || i.name.toLowerCase().includes(search.toLowerCase()) || i.source_code.includes(search))
  ), [catalogIndicators, catalogFilter, search]);

  const buildEntryPayload = (indicator: Indicator): { payload: Record<string, any> | null; error?: string } => {
    if (!profile || !fy) return { payload: null, error: "ไม่พบข้อมูลหน่วยงานหรือปีงบประมาณ" };
    const old = entries.find(e => e.indicator_id === indicator.id && e.month_index === selectedMonth);
    const draft = entryDrafts[indicator.id] || {
      numerator: old?.numerator == null ? (indicator.aggregation_kind === "count" && old?.value_numeric != null ? String(old.value_numeric) : "") : String(old.numerator),
      denominator: old?.denominator == null ? "" : String(old.denominator),
      value: old?.value_numeric == null ? "" : String(old.value_numeric),
      note: old?.note || ""
    };
    const numerator = draft.numerator.trim() === "" ? null : Number(draft.numerator);
    const denominator = draft.denominator.trim() === "" ? null : Number(draft.denominator);
    const manualValue = draft.value.trim() === "" ? null : Number(draft.value);
    if (draft.numerator.trim() && !Number.isFinite(numerator)) return { payload: null, error: "ตัวตั้งต้องเป็นตัวเลข" };
    if (draft.denominator.trim() && !Number.isFinite(denominator)) return { payload: null, error: "ตัวหารต้องเป็นตัวเลข" };
    if (draft.value.trim() && !Number.isFinite(manualValue)) return { payload: null, error: "ผลลัพธ์ต้องเป็นตัวเลข" };
    if (denominator === 0) return { payload: null, error: "ตัวหารต้องไม่เป็นศูนย์" };
    let calculated: number | null = null;
    if (indicator.aggregation_kind === "count") calculated = numerator ?? manualValue;
    else if (numerator !== null && denominator !== null && denominator > 0) {
      calculated = numerator / denominator * (indicator.aggregation_kind === "percentage" ? 100 : (indicator.rate_multiplier || 1));
    } else calculated = manualValue;
    if (calculated === null || !Number.isFinite(calculated)) return { payload: null, error: "กรุณากรอกตัวตั้งและตัวหารให้ครบ หรือกรอกผลลัพธ์" };
    return { payload: {
      department_id: profile.id, indicator_id: indicator.id, fiscal_year_id: fy.id, month_index: selectedMonth,
      value_numeric: calculated, numerator, denominator, entry_status: "entered",
      note: draft.note.trim() || null, updated_at: new Date().toISOString()
    } };
  };

  const saveInlineEntry = async (indicator: Indicator) => {
    const result = buildEntryPayload(indicator);
    if (!result.payload) return notify("error", result.error || "ข้อมูลไม่ครบ");
    setLoading(true);
    try {
      const { error } = await supabase.from("indicator_entries").upsert(result.payload, { onConflict: "department_id,indicator_id,fiscal_year_id,month_index" });
      if (error) throw error;
      notify("success", `บันทึก “${indicator.source_code}” เรียบร้อย`);
      setEntryDrafts(prev => { const next = { ...prev }; delete next[indicator.id]; return next; });
      if (profile) await loadWorkspace(profile);
    } catch (e: any) { notify("error", e.message || "บันทึกข้อมูลไม่สำเร็จ"); }
    finally { setLoading(false); }
  };

  const saveChangedEntries = async () => {
    if (!profile || !fy) return notify("error", "ไม่พบข้อมูลหน่วยงานหรือปีงบประมาณ");
    if (!dirtyEntryIndicators.length) return notify("info", "ไม่มีรายการที่แก้ไข");
    const prepared = dirtyEntryIndicators.map(indicator => ({ indicator, result: buildEntryPayload(indicator) }));
    const invalid = prepared.filter(item => !item.result.payload);
    if (invalid.length) {
      const first = invalid[0];
      return notify("error", `${first.indicator.source_code}: ${first.result.error || "ข้อมูลไม่ครบ"} · ตรวจสอบ ${invalid.length} รายการ`);
    }
    const payloads = prepared.map(item => item.result.payload!);
    setLoading(true);
    try {
      const { error } = await supabase.from("indicator_entries").upsert(payloads, { onConflict: "department_id,indicator_id,fiscal_year_id,month_index" });
      if (error) throw error;
      const savedIds = new Set(dirtyEntryIndicators.map(indicator => indicator.id));
      setEntryDrafts(prev => Object.fromEntries(Object.entries(prev).filter(([id]) => !savedIds.has(id))));
      notify("success", `บันทึก ${payloads.length} รายการเรียบร้อย`);
      await loadWorkspace(profile);
    } catch (e: any) { notify("error", e.message || "บันทึกข้อมูลไม่สำเร็จ"); }
    finally { setLoading(false); }
  };

  const importWorkbook = async (file?: File) => {
    if (!file || profile?.type !== "central") return;
    setImportBusy(true);
    try {
      const parsed = await parseIndicatorWorkbook(file);
      if (!parsed.length) throw new Error("ไม่พบรายการตัวชี้วัดในไฟล์");
      const importRows = parsed.map(row => ({ ...row, review_status: "approved" as const, is_active: true }));
      const { data: inserted, error } = await supabase.from("indicators").upsert(importRows, { onConflict: "scope,source_sheet,source_row" }).select("id,scope,source_sheet,source_code,name,aggregation_kind,formula_numerator,formula_denominator,rate_multiplier");
      if (error) throw error;
      const { data: deptData, error: deptError } = await supabase.from("departments").select("id,code,source_sheet,is_ipd,department_type");
      if (deptError) throw deptError;
      const links: any[] = [];
      for (const ind of inserted || []) {
        if (ind.scope !== "department") continue;
        const targets = ind.source_sheet === "IPD"
          ? (deptData || []).filter((d: any) => d.is_ipd)
          : (deptData || []).filter((d: any) => d.department_type === "unit" && d.source_sheet === ind.source_sheet);
        for (const d of targets) links.push({ department_id: d.id, indicator_id: ind.id, is_enabled: true });
      }
      for (let i=0;i<links.length;i+=500) {
        const { error: linkErr } = await supabase.from("department_indicators").upsert(links.slice(i,i+500), { onConflict: "department_id,indicator_id" });
        if (linkErr) throw linkErr;
      }
      const central = (inserted || []).filter((x: any) => x.scope === "central");
      const deptMetrics = (inserted || []).filter((x: any) => x.scope === "department");
      const candidateMap = new Map<string, any>();
      for (const c of central) {
        const key = normalize(c.name);
        for (const d of deptMetrics) {
          if (normalize(d.name) !== key) continue;
          const targetDepartments = indDepartments(d.source_sheet, deptData || []);
          const formulasMatch = normalize(c.formula_numerator || "") === normalize(d.formula_numerator || "") &&
            normalize(c.formula_denominator || "") === normalize(d.formula_denominator || "");
          const canSumComponents = (c.aggregation_kind === "percentage" || c.aggregation_kind === "rate") &&
            c.formula_numerator && c.formula_denominator && d.formula_numerator && d.formula_denominator &&
            c.rate_multiplier === d.rate_multiplier && formulasMatch;
          const canSumValues = c.aggregation_kind === "count" && d.aggregation_kind === "count" && formulasMatch;
          if (!canSumComponents && !canSumValues) continue;
          const method = canSumComponents ? "sum_components" : "sum_values";
          for (const dep of targetDepartments) {
            const row = { source_department_id: dep.id, source_indicator_id: d.id, central_indicator_id: c.id, aggregation_method: method, approved: true, review_status: "approved", review_note: "รวมอัตโนมัติเฉพาะชื่อและสูตรที่ตรงกัน" };
            candidateMap.set(`${dep.id}:${d.id}:${c.id}`, row);
          }
        }
      }
      const candidates = [...candidateMap.values()];
      for (let i=0;i<candidates.length;i+=300) {
        const { error: mapErr } = await supabase.from("indicator_mappings").upsert(candidates.slice(i,i+300), { onConflict: "source_department_id,source_indicator_id,central_indicator_id", ignoreDuplicates: true });
        if (mapErr) throw mapErr;
      }
      notify("success", `นำเข้า ${inserted?.length || parsed.length} ตัวชี้วัดและพร้อมบันทึกแล้ว · เชื่อมผลอัตโนมัติเฉพาะรายการที่ชื่อและสูตรตรงกัน`);
      await loadWorkspace(profile);
    } catch (e: any) { notify("error", e.message || "นำเข้า Excel ไม่สำเร็จ"); }
    finally { setImportBusy(false); }
  };

  function indDepartments(sheet: string, all: any[]) {
    if (sheet === "IPD") return all.filter(d => d.is_ipd);
    if (sheet === "IPD_OBGYN") return all.filter(d => d.code === "IPD_OBGYN");
    return all.filter(d => d.department_type === "unit" && d.source_sheet === sheet);
  }

  function indicatorAppliesToDepartment(indicator: Indicator, department: Department) {
    if (indicator.source_sheet === "IPD") return department.is_ipd;
    if (indicator.source_sheet === "IPD_OBGYN") return department.code === "IPD_OBGYN";
    return indicator.source_sheet === department.source_sheet;
  }

  const saveScheduleMonths = async (indicator: Indicator) => {
    const raw = scheduleMonthDrafts[indicator.id] ?? (indicator.schedule_months || []).join(",");
    const tokens = raw.split(/[,,\s]+/).map(v => v.trim()).filter(Boolean);
    const months = [...new Set(tokens.map(Number))].sort((a,b)=>a-b);
    if (tokens.some(v => !/^\d{1,2}$/.test(v)) || months.some(v => !Number.isInteger(v) || v < 1 || v > 12)) {
      return notify("error", "กรุณาระบุเดือนปีงบประมาณเป็นตัวเลข 1–12 คั่นด้วยจุลภาค");
    }
    try {
      const { error } = await supabase.from("indicators").update({ schedule_months: months }).eq("id", indicator.id);
      if (error) throw error;
      setIndicators(prev => prev.map(i => i.id === indicator.id ? { ...i, schedule_months: months } : i));
      setDeptIndicators(prev => prev.map(i => i.id === indicator.id ? { ...i, schedule_months: months } : i));
      notify("success", months.length ? "บันทึกรอบรายงานแล้ว" : "ล้างเดือนที่กำหนดแล้ว");
    } catch (e: any) { notify("error", e.message || "บันทึกรอบรายงานไม่สำเร็จ"); }
  };

  const exportReport = async () => {
    const ExcelJS = (await import("exceljs")).default;
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("รายงานตัวชี้วัด");
    sheet.addRow(["รายงานผลตัวชี้วัดคุณภาพการพยาบาล", `ปีงบประมาณ ${fy?.year_be || currentFiscalYearBE()}`]);
    sheet.addRow(["หน่วยงาน", reportDepartment === "central" ? "กลุ่มการพยาบาล (รวมอัตโนมัติ)" : reportDepartment === "ipd" ? "IPD รวม 12 หอ" : reportDepartment === "all" ? "ทุกหน่วยงาน" : departments.find(d=>d.id===reportDepartment)?.name || profile?.name]);
    sheet.addRow(["รหัส","ตัวชี้วัด","เป้าหมาย",...monthLabels,"สรุป"]);
    const reportIndicators = reportDepartment === "central" || reportDepartment === "self" || reportDepartment === profile?.id ? deptIndicators : indicators.filter(i => i.scope === "department");
    if (reportDepartment === "central") {
      for (const ind of reportIndicators) {
        const directRows = allEntries.filter(e => e.department_id === profile?.id && e.indicator_id === ind.id && e.entry_status === "entered");
        const vals = monthLabels.map((_,idx) => {
          const aggregate = aggregateMap.get(`${ind.id}:${idx+1}`);
          if (autoIds.has(ind.id) && aggregate?.calculation_status === "auto") return aggregate.value_numeric;
          const entry = directRows.find(e => e.month_index === idx + 1);
          return entry ? valueOf(entry, ind.aggregation_kind, ind.rate_multiplier) ?? "–" : "–";
        });
        const scheduledMonths = ind.schedule_months || [];
        const monthly = scheduledMonths.map(month => {
          const aggregate = aggregateMap.get(`${ind.id}:${month}`);
          if (autoIds.has(ind.id) && aggregate?.calculation_status === "auto") return aggregate;
          return directRows.find(e => e.month_index === month) || null;
        });
        let total: any = "–";
        if (monthly.length && monthly.every(row => row !== null && row.value_numeric !== null)) {
          if (ind.aggregation_kind === "count") total = monthly.reduce((sum, row) => sum + (row?.value_numeric || 0), 0);
          else if (["percentage","rate"].includes(ind.aggregation_kind)) {
            if (monthly.every(row => row?.numerator !== null && row?.denominator !== null)) {
              const numerator = monthly.reduce((sum, row) => sum + (row?.numerator || 0), 0);
              const denominator = monthly.reduce((sum, row) => sum + (row?.denominator || 0), 0);
              total = denominator ? numerator / denominator * (ind.aggregation_kind === "percentage" ? 100 : (ind.rate_multiplier || 1)) : "–";
            }
          } else total = monthly[monthly.length - 1]?.value_numeric;
        }
        sheet.addRow([ind.source_code,ind.name,ind.target_text||"",...vals,total]);
      }
    } else {
    for (const ind of reportIndicators) {
      const rows = (profile?.type === "central" ? allEntries : entries).filter(e => e.indicator_id === ind.id &&
        (reportDepartment === "ipd" ? departments.find(d=>d.id===e.department_id)?.is_ipd : reportDepartment === "all" ? true : reportDepartment === "self" || reportDepartment === profile?.id ? e.department_id === profile?.id : e.department_id === reportDepartment));
      const vals = monthLabels.map((_,idx) => {
        const es = rows.filter(e=>e.month_index===idx+1);
        if (!es.length) return "–";
        if (ind.aggregation_kind === "count") return es.reduce((s,e)=>s+(e.value_numeric||0),0);
        if (["percentage","rate"].includes(ind.aggregation_kind)) {
          const n=es.reduce((s,e)=>s+(e.numerator||0),0), d=es.reduce((s,e)=>s+(e.denominator||0),0);
          return d ? Number((n/d*(ind.aggregation_kind==="percentage"?100:(ind.rate_multiplier||1))).toFixed(2)) : "–";
        }
        return fmt(valueOf(es.sort((a,b)=>(a.updated_at||"").localeCompare(b.updated_at||""))[es.length-1], ind.aggregation_kind, ind.rate_multiplier));
      });
      let total: any = "–";
      if (ind.aggregation_kind === "count") total = rows.reduce((s,e)=>s+(e.value_numeric||0),0);
      else if (["percentage","rate"].includes(ind.aggregation_kind)) {
        const n=rows.reduce((s,e)=>s+(e.numerator||0),0), d=rows.reduce((s,e)=>s+(e.denominator||0),0);
        total = d ? Number((n/d*(ind.aggregation_kind==="percentage"?100:(ind.rate_multiplier||1))).toFixed(2)) : "–";
      } else if (rows.length) total = valueOf(rows.sort((a,b)=>(a.updated_at||"").localeCompare(b.updated_at||""))[rows.length-1], ind.aggregation_kind, ind.rate_multiplier);
      sheet.addRow([ind.source_code,ind.name,ind.target_text||"",...vals,total]);
    }
    }
    sheet.columns = [{width:12},{width:65},{width:18},...monthLabels.map(()=>({width:12})),{width:14}];
    sheet.getRow(3).font = { bold:true, color:{argb:"FFFFFFFF"} };
    sheet.getRow(3).fill = { type:"pattern",pattern:"solid",fgColor:{argb:"FF0F766E"} };
    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
    const url=URL.createObjectURL(blob); const a=document.createElement("a"); a.href=url; a.download=`NQA_FY${fy?.year_be||currentFiscalYearBE()}_report.xlsx`; a.click(); URL.revokeObjectURL(url);
  };

  const navItems: {id:Page;label:string;icon:any;centralOnly?:boolean}[] = [
    {id:"dashboard",label:"ภาพรวมคุณภาพ",icon:LayoutDashboard},
    {id:"entry",label:"บันทึกตัวชี้วัด",icon:ClipboardList},
    {id:"reports",label:"รายงานและส่งออก",icon:BarChart3},
    {id:"catalog",label:"ทะเบียนตัวชี้วัด",icon:BookOpenCheck,centralOnly:true},
    {id:"settings",label:"ตั้งค่าระบบ",icon:Settings2,centralOnly:true},
  ];

  if (bootLoading) return <div className="min-h-screen grid place-items-center text-slate-500"><Loader2 className="animate-spin mr-2" /> กำลังเตรียมระบบ NQA...</div>;

  if (!initialized) return <AuthShell>
    <div className="mb-7 text-center"><div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-teal-700 text-white"><ShieldCheck size={28}/></div><h1 className="text-2xl font-bold text-slate-900">เริ่มต้นระบบ NQA</h1><p className="mt-2 text-sm text-slate-500">กำหนดรหัสผ่านเริ่มต้นสำหรับหน่วยงานทั้งหมด</p></div>
    <label className="mb-2 block text-sm font-medium text-slate-700">รหัส Bootstrap จากผู้ดูแลระบบ</label><input className="field mb-4" type="password" value={bootstrapSecret} onChange={e=>setBootstrapSecret(e.target.value)} placeholder="NQA_BOOTSTRAP_SECRET"/>
    <label className="mb-2 block text-sm font-medium text-slate-700">รหัสผ่านเริ่มต้น (ใช้ร่วมกันทุกหน่วยงาน)</label>
    <input className="field" type="password" value={setupPassword} onChange={e=>setSetupPassword(e.target.value)} placeholder="อย่างน้อย 4 ตัวอักษร" />
    <p className="mt-2 text-xs leading-5 text-slate-500">ระบบจะจัดเก็บเฉพาะรหัสผ่านที่ผ่านการเข้ารหัส และสามารถเปลี่ยนรหัสผ่านแยกเป็นรายหน่วยงานได้ภายหลัง</p>
    <button className="btn-primary mt-5 w-full" disabled={loading} onClick={doBootstrap}>{loading?<Loader2 className="animate-spin" size={17}/>:<ShieldCheck size={17}/>} ตั้งค่าระบบ</button>
  </AuthShell>;

  if (!profile || !token) return <AuthShell>
    <div className="mb-7 text-center"><div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-teal-700 text-white"><Stethoscope size={28}/></div><div className="text-xs font-semibold uppercase tracking-[.22em] text-teal-700">Nursing Quality Assurance</div><h1 className="mt-2 text-2xl font-bold text-slate-900">ระบบประกันคุณภาพทางการพยาบาล</h1><p className="mt-2 text-sm text-slate-500">โรงพยาบาลสมเด็จพระยุพราชสว่างแดนดิน</p></div>
    <label className="mb-2 block text-sm font-medium text-slate-700">หน่วยงาน</label>
    <select className="field" value={loginDepartment} onChange={e=>setLoginDepartment(e.target.value)}><option value="">เลือกหน่วยงาน</option>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select>
    <label className="mb-2 mt-4 block text-sm font-medium text-slate-700">รหัสผ่านหน่วยงาน</label>
    <input className="field" type="password" value={loginPassword} onChange={e=>setLoginPassword(e.target.value)} onKeyDown={e=>e.key==="Enter"&&doLogin()} placeholder="กรอกรหัสผ่าน" />
    <button className="btn-primary mt-5 w-full" disabled={loading} onClick={doLogin}>{loading?<Loader2 className="animate-spin" size={17}/>:<LockKeyhole size={17}/>} เข้าสู่ระบบ</button>
    <p className="mt-5 text-center text-xs leading-5 text-slate-400">ใช้รหัสผ่านเฉพาะหน่วยงาน · ข้อมูลบันทึกย้อนหลังได้ · ทุกการแก้ไขมีประวัติ</p>
  </AuthShell>;

  if (forcePasswordChange) return <AuthShell>
    <div className="mb-6 text-center"><div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-amber-100 text-amber-700"><LockKeyhole size={26}/></div><h1 className="text-xl font-bold">เปลี่ยนรหัสผ่านก่อนใช้งาน</h1><p className="mt-2 text-sm text-slate-500">{profile.name} · เพื่อความปลอดภัย กรุณากำหนดรหัสผ่านใหม่อย่างน้อย 8 ตัวอักษร</p></div>
    <label className="mb-2 block text-sm font-medium">รหัสผ่านใหม่</label><input className="field" type="password" value={newPassword} onChange={e=>setNewPassword(e.target.value)} />
    <label className="mb-2 mt-4 block text-sm font-medium">ยืนยันรหัสผ่านใหม่</label><input className="field" type="password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} />
    <button className="btn-primary mt-5 w-full" onClick={doChangePassword} disabled={loading}>{loading?<Loader2 className="animate-spin" size={17}/>:<Check size={17}/>} บันทึกรหัสผ่านใหม่</button>
    <button className="btn-secondary mt-3 w-full" onClick={logout}>ออกจากระบบ</button>
  </AuthShell>;

  const pageTitle = navItems.find(n=>n.id===page)?.label || "ภาพรวมคุณภาพ";

  return <div className="min-h-screen bg-[#f5f8fa] text-slate-800">
    {toast && <div className={`fixed right-4 top-4 z-[100] flex max-w-md items-center gap-3 rounded-xl border bg-white px-4 py-3 shadow-lg ${toast.type==="error"?"border-rose-200":toast.type==="success"?"border-emerald-200":"border-sky-200"}`}>
      {toast.type==="error"?<AlertCircle className="text-rose-600" size={19}/>:toast.type==="success"?<CheckCircle2 className="text-emerald-600" size={19}/>:<Activity className="text-sky-600" size={19}/>}
      <span className="text-sm">{toast.text}</span><button onClick={()=>setToast(null)} className="ml-2 text-slate-400"><X size={16}/></button>
    </div>}
    <div className="flex min-h-screen">
      {mobileMenu && <div className="fixed inset-0 z-40 bg-slate-950/40 lg:hidden" onClick={()=>setMobileMenu(false)}/>}
      <aside className={`fixed inset-y-0 left-0 z-50 flex w-[270px] flex-col border-r border-slate-200 bg-white transition-transform lg:static lg:translate-x-0 ${mobileMenu?"translate-x-0":"-translate-x-full"}`}>
        <div className="flex items-center gap-3 border-b border-slate-100 px-6 py-5"><div className="grid h-10 w-10 place-items-center rounded-xl bg-teal-700 text-white"><Stethoscope size={21}/></div><div><div className="font-bold tracking-tight text-slate-900">NQA <span className="text-teal-700">SWD</span></div><div className="text-[10px] font-semibold uppercase tracking-[.16em] text-slate-400">Nursing Quality Assurance</div></div></div>
        <div className="px-4 pt-5"><div className="rounded-xl bg-teal-50 p-3"><div className="flex items-center gap-2 text-xs font-semibold text-teal-800"><Building2 size={14}/>{central?"กลุ่มการพยาบาล":"หน่วยงานที่เข้าสู่ระบบ"}</div><div className="mt-1 text-sm font-semibold text-slate-800">{profile.name}</div><div className="mt-1 text-[11px] text-teal-700">{fy?.year_be ? `ปีงบประมาณ ${fy.year_be}` : `ปีงบประมาณ ${currentFiscalYearBE()}`}</div></div></div>
        <nav className="flex-1 space-y-1 px-3 py-5">{navItems.filter(n=>!n.centralOnly||central).map(item=>{const Icon=item.icon;return <button key={item.id} onClick={()=>{setPage(item.id);setMobileMenu(false);}} className={`flex w-full items-center gap-3 rounded-full px-4 py-2.5 text-left text-sm font-medium transition ${page===item.id?"bg-teal-50 text-teal-700 ring-1 ring-teal-100":"text-slate-600 hover:bg-slate-100"}`}><Icon size={18}/>{item.label}{page===item.id&&<ArrowRight className="ml-auto" size={15}/>}</button>;})}</nav>
        <div className="border-t border-slate-100 p-4"><div className="px-3 text-[10px] text-slate-400">NQA · SWDCPH · FY2570</div></div>
      </aside>

      <main className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex h-[72px] items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur md:px-8">
          <div className="flex items-center gap-3"><button className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden" onClick={()=>setMobileMenu(true)}><Menu size={20}/></button><div><h1 className="text-lg font-bold text-slate-900">{pageTitle}</h1><p className="hidden text-xs text-slate-400 sm:block">ระบบติดตามและประเมินผลคุณภาพการพยาบาล</p></div></div>
          <div className="flex items-center gap-3"><div className="hidden items-center gap-2 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 sm:flex"><span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500"/><span>Live</span></div><LiveClock/><div className="hidden h-8 w-px bg-slate-200 sm:block"/><div className="text-right"><div className="text-xs font-semibold text-slate-800">{profile.name}</div><div className="text-[10px] text-slate-400">{central?"ผู้ดูแลกลุ่มการพยาบาล":"ผู้บันทึกข้อมูลหน่วยงาน"}</div></div><div className="grid h-9 w-9 place-items-center rounded-full bg-teal-100 text-sm font-bold text-teal-800">{profile.name.slice(0,1)}</div><button onClick={logout} className="btn-secondary !px-3 !py-2 text-xs hover:!bg-rose-50 hover:!text-rose-700"><LogOut size={15}/><span className="hidden sm:inline">ออกจากระบบ</span></button></div>
        </header>

        <div className="mx-auto max-w-[1500px] space-y-6 p-4 md:p-8">
          {page==="dashboard" && <>
            <div className="flex flex-wrap items-end justify-between gap-3"><div><div className="text-sm font-semibold text-slate-500">สรุปผลการดำเนินงาน</div><div className="mt-1 text-xl font-bold text-slate-900">{central?"ภาพรวมตัวชี้วัดกลุ่มการพยาบาล":profile.name}</div><div className="mt-1 text-xs text-slate-400">รอบรายงาน {monthLabels[selectedMonth-1]} · ปีงบประมาณ {fy?.year_be || currentFiscalYearBE()}</div></div><div className="flex items-center gap-2"><select className="field !w-auto !py-2" value={selectedMonth} onChange={e=>setSelectedMonth(Number(e.target.value))}>{monthLabels.map((m,i)=><option key={m} value={i+1}>{m}</option>)}</select><button className="btn-secondary !py-2" onClick={()=>profile&&loadWorkspace(profile)}><RefreshCw size={15}/>รีเฟรช</button></div></div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
              <MetricCard title="ตัวชี้วัดที่ต้องรายงาน" value={dueStats.total} caption="ตามรอบการรายงานในเดือนนี้" icon={Gauge}/>
              <MetricCard title="บรรลุเป้าหมาย" value={dueStats.passed} caption="จากรายการที่บันทึกแล้ว" icon={CheckCircle2} tone="teal"/>
              <MetricCard title="ไม่บรรลุเป้าหมาย" value={dueStats.failed} caption="ต้องติดตามและวิเคราะห์" icon={XCircle} tone="rose"/>
              <MetricCard title="ยังไม่บันทึก" value={dueStats.missing} caption="รายการที่ถึงกำหนดรายงาน" icon={AlertCircle} tone="amber"/>
              <MetricCard title="ความครบถ้วน" value={dueStats.total ? `${dueStats.rate}%` : "–"} caption={dueStats.total ? `${dueStats.recorded} / ${dueStats.total} รายการ` : "ยังไม่มีตัวชี้วัดที่ถึงกำหนด"} icon={Activity} tone="blue"/>
            </div>
            <div className="grid gap-5 xl:grid-cols-[1.5fr_1fr]">
              <Card className="p-5"><div className="flex items-center justify-between"><div><h2 className="font-bold text-slate-900">ความครบถ้วนการรายงาน</h2><p className="mt-1 text-xs text-slate-400">แสดงเฉพาะตัวชี้วัดที่มีรอบรายงานตรงกับเดือนที่เลือก</p></div><span className="pill bg-teal-50 text-teal-700">{dueStats.total ? `${dueStats.rate}%` : "–"}</span></div><div className="mt-6 h-3 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-teal-600 transition-all" style={{width:`${dueStats.rate ?? 0}%`}}/></div><div className="mt-4 grid grid-cols-3 gap-3 text-center"><div><div className="text-xl font-bold text-emerald-700">{dueStats.recorded}</div><div className="text-xs text-slate-400">บันทึกแล้ว</div></div><div><div className="text-xl font-bold text-rose-600">{dueStats.failed}</div><div className="text-xs text-slate-400">ไม่ผ่านเกณฑ์</div></div><div><div className="text-xl font-bold text-amber-600">{dueStats.missing}</div><div className="text-xs text-slate-400">ยังไม่บันทึก</div></div></div></Card>
              <Card className="p-5"><div className="flex items-center gap-2"><CalendarDays className="text-teal-700" size={18}/><h2 className="font-bold text-slate-900">สถานะรอบการรายงาน</h2></div><div className="mt-4 space-y-3">{[{label:"รายเดือน",count:deptIndicators.filter(i=>i.schedule_type==="monthly").length},{label:"มกราคม / กรกฎาคม",count:deptIndicators.filter(i=>i.schedule_type==="january_july").length},{label:"รายปี / ตามรอบเฉพาะ",count:deptIndicators.filter(i=>["annual","custom"].includes(i.schedule_type)).length},{label:"รอระบุความถี่จากต้นฉบับ",count:deptIndicators.filter(i=>i.schedule_type==="unspecified").length}].map(x=><div key={x.label} className="flex items-center justify-between text-sm"><span className="text-slate-600">{x.label}</span><span className="font-semibold text-slate-800">{x.count}</span></div>)}</div><p className="mt-4 rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-800">รายการที่ยังไม่กำหนดรอบจะแสดงเป็น “–” และไม่นำไปคิดเป็นข้อมูลศูนย์หรือความครบถ้วนจนกว่าจะกำหนดรอบรายงาน</p></Card>
            </div>
            <div className="grid gap-5 xl:grid-cols-[1.2fr_1fr]">
              <Card className="p-5">
                <div className="flex items-center justify-between gap-3"><div><h2 className="font-bold text-slate-900">แนวโน้มความครบถ้วนรายเดือน</h2><p className="mt-1 text-xs text-slate-400">ปีงบประมาณ ต.ค. – ก.ย. · คำนวณจากตัวชี้วัดที่เปิดใช้งานและถึงรอบรายงาน</p></div><span className="pill bg-slate-100 text-slate-600">12 เดือน</span></div>
                <div className="mt-5 flex h-36 items-end gap-1.5 sm:gap-2">
                  {dashboardTrend.map((item,index)=><div key={item.label} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1">
                    <span className="text-[9px] font-semibold tabular-nums text-slate-500">{item.rate===null?"–":`${item.rate}%`}</span>
                    <div className="flex h-24 w-full items-end overflow-hidden rounded-t-md bg-slate-100"><div className="w-full rounded-t-md bg-teal-600 transition-all" style={{height:`${item.rate??0}%`}}/></div>
                    <span className="text-[9px] text-slate-500">{item.label}</span>
                  </div>)}
                </div>
                {!dashboardTrend.some(x=>x.total>0)&&<p className="mt-3 text-center text-xs text-slate-400">ยังไม่มีตัวชี้วัดที่เปิดใช้งานและกำหนดรอบรายงาน จึงยังไม่มีข้อมูลแนวโน้ม</p>}
              </Card>
              <Card className="p-5">
                <div><h2 className="font-bold text-slate-900">ผลการรายงานตาม 6 มิติ</h2><p className="mt-1 text-xs text-slate-400">เดือน {monthLabels[selectedMonth-1]} · แสดงจำนวนที่บันทึกและไม่ผ่านเป้าหมาย</p></div>
                <div className="mt-4 space-y-3">
                  {dashboardDimensions.map(item=><div key={item.dimension}>
                    <div className="mb-1 flex items-center justify-between gap-2 text-xs"><span className="min-w-0 truncate text-slate-600">มิติ {item.dimension} · {item.label}</span><span className="shrink-0 font-semibold tabular-nums text-slate-700">{item.total? `${item.rate}% · ${item.recorded}/${item.total}` : "–"}</span></div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-teal-600" style={{width:`${item.rate??0}%`}}/></div>
                    {item.failed>0&&<div className="mt-1 text-[10px] text-rose-600">ไม่ผ่านเกณฑ์ {item.failed} รายการ</div>}
                  </div>)}
                </div>
                {!dashboardDimensions.some(x=>x.total>0)&&<p className="mt-3 text-xs text-slate-400">ยังไม่มีข้อมูลตัวชี้วัดที่เปิดใช้งานในรอบนี้</p>}
              </Card>
            </div>
            {central ? <Card className="overflow-hidden"><div className="flex items-center justify-between border-b border-slate-100 p-5"><div><h2 className="font-bold">ติดตามการรายงานรายหน่วยงาน</h2><p className="mt-1 text-xs text-slate-400">แสดง 12 หอผู้ป่วยในและหน่วยงานตามไฟล์ต้นฉบับ</p></div><button className="text-sm font-semibold text-teal-700" onClick={()=>setPage("reports")}>เปิดรายงาน <ArrowRight className="ml-1 inline" size={14}/></button></div><div className="overflow-x-auto"><table className="w-full min-w-[650px] text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-5 py-3 text-left">หน่วยงาน</th><th className="px-3 py-3 text-center">ตัวชี้วัดที่บันทึก</th><th className="px-3 py-3 text-center">ไม่ผ่านเกณฑ์</th><th className="px-5 py-3 text-right">สถานะ</th></tr></thead><tbody>{departments.filter(d=>d.department_type==="unit").map(d=>{const unitEntries=allEntries.filter(e=>e.department_id===d.id&&e.month_index===selectedMonth);const expected=indicators.filter(i=>i.scope==="department"&&i.is_active&&indicatorAppliesToDepartment(i,d)&&(isDueInMonth(i, selectedMonth))).length;const pct=expected?Math.round(unitEntries.filter(e=>e.entry_status==="entered").length/expected*100):null;return <tr key={d.id} className="border-t border-slate-100"><td className="px-5 py-3 font-medium">{d.name}</td><td className="px-3 py-3 text-center tabular-nums">{unitEntries.filter(e=>e.entry_status==="entered").length} / {expected||"–"}</td><td className="px-3 py-3 text-center">{unitEntries.filter(e=>{const ind=indicators.find(i=>i.id===e.indicator_id);return ind&&evaluateTarget(valueOf(e,ind.aggregation_kind,ind.rate_multiplier),ind.target_text)==="fail"}).length}</td><td className="px-5 py-3 text-right"><span className={`pill ${pct===100?"bg-emerald-50 text-emerald-700":pct!==null&&pct>0?"bg-amber-50 text-amber-700":"bg-slate-100 text-slate-500"}`}>{pct===null?"–":`${pct}%`}</span></td></tr>;})}</tbody></table></div></Card> : <Card className="overflow-hidden"><div className="border-b border-slate-100 p-5"><h2 className="font-bold">ตัวชี้วัดที่ต้องติดตาม</h2><p className="mt-1 text-xs text-slate-400">รายการที่ยังไม่บันทึกหรือไม่ผ่านเป้าหมายในรอบเดือนนี้</p></div><div className="divide-y divide-slate-100">{due.filter(i=>{const e=entryMap.get(i.id);return !e||e.entry_status!=="entered"||evaluateTarget(valueOf(e,i.aggregation_kind,i.rate_multiplier),i.target_text)==="fail";}).slice(0,8).map(i=>{const e=entryMap.get(i.id);const s=e?evaluateTarget(valueOf(e,i.aggregation_kind),i.target_text):"missing";return <div key={i.id} className="flex items-center justify-between gap-3 px-5 py-3"><div className="min-w-0"><div className="truncate text-sm font-medium">{i.name}</div><div className="mt-1 text-xs text-slate-400">{i.source_code} · เป้าหมาย {i.target_text||"ยังไม่ระบุเป้าหมาย"}</div></div><span className={`pill shrink-0 ${badgeClass(s)}`}>{s==="missing"?"ยังไม่บันทึก":statusLabel(s)}</span></div>;})}{dueStats.missing===0&&dueStats.failed===0&&<div className="p-8 text-center text-sm text-slate-400">ไม่มีรายการที่ต้องติดตามในรอบนี้</div>}</div></Card>}
          </>}

          {page==="entry" && <div className="space-y-5">
            <>
              <Card className="p-4 md:p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <div><h2 className="font-bold text-slate-900">แดชบอร์ดการบันทึกรายเดือน <span className="ml-2 inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 align-middle text-[10px] font-semibold text-emerald-700"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500"/>Live</span></h2><p className="mt-1 text-xs text-slate-400">{profile.name} · ปีงบประมาณ {fy?.year_be || currentFiscalYearBE()}</p></div>
                  <div className="flex flex-wrap items-center gap-1.5">{monthLabels.map((m,i)=><button key={m} onClick={()=>{if(i+1!==selectedMonth&&Object.keys(entryDrafts).length&&!window.confirm("มีรายการที่ยังไม่ได้บันทึก ต้องการทิ้งการแก้ไขแล้วเปลี่ยนเดือนหรือไม่?"))return;setSelectedMonth(i+1);setEntryDrafts({});}} className={`rounded-full border px-3 py-1 text-xs font-medium transition ${selectedMonth===i+1?"border-teal-700 bg-teal-700 text-white":"border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>{m}</button>)}<button className="btn-secondary !py-2" onClick={()=>profile&&loadWorkspace(profile)}><RefreshCw size={15}/>รีเฟรช</button></div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <div className="flex items-center justify-between rounded-xl border border-slate-200 p-3"><div><div className="text-xs text-slate-500">บันทึกแล้ว</div><div className="mt-1 text-2xl font-bold tabular-nums">{dueStats.recorded}<span className="text-sm font-medium text-slate-400">/{dueStats.total}</span></div><div className="text-[11px] text-slate-400">ตัวชี้วัดถึงกำหนด</div></div><div className="rounded-full bg-teal-50 p-3 text-teal-700"><ClipboardList size={19}/></div></div>
                  <div className="flex items-center justify-between rounded-xl border border-slate-200 p-3"><div><div className="text-xs text-slate-500">ผ่านเกณฑ์</div><div className="mt-1 text-2xl font-bold tabular-nums">{dueStats.passed}</div><div className="text-[11px] text-slate-400">บรรลุเป้าหมาย</div></div><div className="rounded-full bg-emerald-50 p-3 text-emerald-700"><CheckCircle2 size={19}/></div></div>
                  <div className="flex items-center justify-between rounded-xl border border-slate-200 p-3"><div><div className="text-xs text-slate-500">ไม่ผ่านเกณฑ์</div><div className="mt-1 text-2xl font-bold tabular-nums">{dueStats.failed}</div><div className="text-[11px] text-slate-400">ต้องติดตาม</div></div><div className="rounded-full bg-rose-50 p-3 text-rose-700"><XCircle size={19}/></div></div>
                  <div className="flex items-center justify-between rounded-xl border border-slate-200 p-3"><div><div className="text-xs text-slate-500">รอกำหนดรอบ</div><div className="mt-1 text-2xl font-bold tabular-nums">{deptIndicators.filter(i=>!Array.isArray(i.schedule_months)||i.schedule_months.length===0).length}</div><div className="text-[11px] text-slate-400">ยังไม่ระบุเดือนรายงาน</div></div><div className="rounded-full bg-sky-50 p-3 text-sky-700"><CalendarDays size={19}/></div></div>
                </div>
                <div className="mt-5 flex items-center justify-between"><div className="text-xs font-semibold uppercase tracking-wider text-slate-400">Process Flow · มิติตัวชี้วัด</div>{dimFilter!==null&&<button className="text-xs font-semibold text-teal-700" onClick={()=>setDimFilter(null)}>ล้างตัวกรอง · แสดงทุกมิติ</button>}</div>
                <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                  {dashboardDimensions.map((item,idx)=>{const en=["LEADERSHIP","EFFICIENCY","CUSTOMER","WORKFORCE","PROCESS","CLINICAL"][item.dimension-1]||"";const active=dimFilter===item.dimension;const missing=Math.max(item.total-item.recorded,0);
                    return <button key={item.dimension} onClick={()=>setDimFilter(active?null:item.dimension)} className={`relative rounded-xl border bg-white p-3 text-left transition hover:border-teal-300 ${active?"border-teal-600 ring-2 ring-teal-600":"border-slate-200"}`}>
                      <div className="flex items-center gap-2"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-teal-50 text-xs font-bold text-teal-700">{item.dimension}</span><span className="text-[10px] font-semibold uppercase tracking-[.12em] text-slate-400">{en}</span></div>
                      <div className="mt-2 line-clamp-2 min-h-[2rem] text-xs font-semibold text-slate-700">{item.label}</div>
                      <div className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{item.recorded}<span className="text-sm font-medium text-slate-400">/{item.total}</span></div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-teal-600" style={{width:`${item.total?Math.round(item.recorded/item.total*100):0}%`}}/></div>
                      {item.failed>0&&<div className="mt-2 flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700"><X size={11}/>ไม่ผ่าน {item.failed} รายการ</div>}
                      {item.failed===0&&missing>0&&<div className="mt-2 flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-700"><AlertCircle size={11}/>ค้างบันทึก {missing}</div>}
                      {idx<dashboardDimensions.length-1&&<ArrowRight size={14} className="absolute -right-2.5 top-1/2 z-10 hidden -translate-y-1/2 rounded-full bg-white text-slate-300 xl:block"/>}
                    </button>;})}
                </div>
              </Card>

              <Card className="overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 p-4 md:p-5"><div><h2 className="font-bold">รายการตัวชี้วัดของหน่วยงาน · {monthLabels[selectedMonth-1]}</h2><p className="mt-1 text-xs text-slate-400">แสดงตัวชี้วัดที่ถึงกำหนดในเดือนนี้และรายการที่ยังไม่ระบุรอบรายงาน · กรอกตัวตั้งและตัวหารเพื่อคำนวณผลและประเมินผ่าน/ไม่ผ่าน</p></div><div className="flex items-center gap-2"><span className="pill bg-teal-50 text-teal-700">{visibleEntryRows.length} รายการ{dimFilter!==null?` · มิติ ${dimFilter}`:""}</span><button className="btn-primary !px-3 !py-2 text-xs" disabled={loading||dirtyEntryIndicators.length===0} onClick={saveChangedEntries}><Save size={14}/>บันทึกที่แก้ไข ({dirtyEntryIndicators.length})</button></div></div>
                <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-3 md:px-5"><div className="relative min-w-[220px] flex-1"><Search className="absolute left-3 top-3 text-slate-400" size={16}/><input className="field pl-9" value={entrySearch} onChange={e=>setEntrySearch(e.target.value)} placeholder="ค้นหาตัวชี้วัดด้วยชื่อหรือรหัส"/></div>{entrySearch&&<button className="text-sm font-medium text-teal-700" onClick={()=>setEntrySearch("")}>ล้างคำค้น</button>}</div>
                <div className="overflow-x-auto"><table className="w-full min-w-[1120px] text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-4 py-3 text-left">รหัส / ตัวชี้วัด</th><th className="px-3 py-3 text-left">เป้าหมาย</th><th className="px-3 py-3 text-left">ตัวตั้ง (A)</th><th className="px-3 py-3 text-left">ตัวหาร (B)</th><th className="px-3 py-3 text-right">ผลคำนวณ</th><th className="px-3 py-3 text-center">ผลประเมิน</th><th className="px-4 py-3 text-right">บันทึก</th></tr></thead>
                  <tbody>{visibleEntryRows.map(ind=>{
                    const old=entries.find(e=>e.indicator_id===ind.id&&e.month_index===selectedMonth);
                    const draft=entryDrafts[ind.id]||{numerator:old?.numerator==null?(ind.aggregation_kind==="count"&&old?.value_numeric!=null?String(old.value_numeric):""):String(old.numerator),denominator:old?.denominator==null?"":String(old.denominator),value:old?.value_numeric==null?"":String(old.value_numeric),note:old?.note||""};
                    const a=draft.numerator.trim()===""?null:Number(draft.numerator), b=draft.denominator.trim()===""?null:Number(draft.denominator);
                    const manual=draft.value.trim()===""?null:Number(draft.value);
                    const auto=central&&autoIds.has(ind.id);const aggR=auto?aggregateMap.get(`${ind.id}:${selectedMonth}`):null;const aggVal=aggR&&aggR.calculation_status==="auto"&&aggR.value_numeric!=null?Number(aggR.value_numeric):null;const result0=ind.aggregation_kind==="count"?(a??manual):(a!==null&&b!==null&&b>0?a/b*(ind.aggregation_kind==="percentage"?100:(ind.rate_multiplier||1)):manual);
                    const result=auto?aggVal:result0;
                    const status=result!==null&&Number.isFinite(result)?evaluateTarget(result,ind.target_text):"review";
                    const update=(field:"numerator"|"denominator"|"value"|"note",value:string)=>setEntryDrafts(prev=>({...prev,[ind.id]:{...draft,[field]:value}}));
                    const saved=old?.entry_status==="entered";
                    return <tr key={ind.id} className="border-t border-slate-100 align-top hover:bg-slate-50/60">
                      <td className="max-w-[340px] px-4 py-3"><div className="font-semibold text-slate-800">{ind.source_code}</div><div className="mt-1 whitespace-normal text-slate-700">{ind.name}</div><div className="mt-1 text-[11px] text-slate-400">มิติ {ind.dimension_no||"–"} · {ind.schedule_type==="monthly"?"รายเดือน":ind.schedule_type==="january_july"?"ม.ค., ก.ค.":ind.schedule_type==="annual"?"ปีละครั้ง (ก.ย.)":(ind.frequency_label||"รายเดือน")} · {isDueInMonth(ind,selectedMonth)?"ถึงกำหนดเดือนนี้":(!Array.isArray(ind.schedule_months)||ind.schedule_months.length===0?"รายเดือน":"ไม่ถึงรอบเดือนนี้")}</div></td>
                      <td className="px-3 py-3 font-medium">{ind.target_text||"ยังไม่ระบุเป้าหมาย"}</td>
                      <td className="w-44 px-3 py-3"><div className="mb-1 max-w-[190px] whitespace-normal text-[11px] leading-snug text-slate-500"><b className="text-slate-700">ตัวตั้ง (A):</b> {ind.formula_numerator||"—"}</div>{auto?<span className="pill bg-sky-50 text-sky-700">รอข้อมูลจากหน่วยงาน</span>:<input className="field min-w-[105px] !py-2 text-right" type="number" step="any" value={draft.numerator} onChange={e=>update("numerator",e.target.value)} placeholder="ตัวตั้ง"/>}</td>
                      <td className="w-44 px-3 py-3">{ind.aggregation_kind!=="count"&&<div className="mb-1 max-w-[190px] whitespace-normal text-[11px] leading-snug text-slate-500"><b className="text-slate-700">ตัวหาร (B):</b> {ind.formula_denominator||"—"}</div>}{auto?<span className="text-xs text-slate-400">–</span>:ind.aggregation_kind==="count"?<span className="text-xs text-slate-400">ไม่นับตัวหาร</span>:<input className="field min-w-[105px] !py-2 text-right" type="number" step="any" value={draft.denominator} onChange={e=>update("denominator",e.target.value)} placeholder="ตัวหาร"/>}</td>
                      <td className="px-3 py-3 text-right"><div className="font-bold tabular-nums">{result!==null&&Number.isFinite(result)?fmt(result):"–"}</div>{ind.aggregation_kind==="percentage"&&<div className="text-[10px] text-slate-400">ร้อยละ</div>}{ind.aggregation_kind==="rate"&&<div className="text-[10px] text-slate-400">ต่อ {ind.rate_multiplier||1}</div>}{(ind.aggregation_kind==="latest"||ind.aggregation_kind==="manual"||ind.aggregation_kind==="unknown")&&<input className="field mt-2 !w-28 !py-1.5 text-right" type="number" step="any" value={draft.value} onChange={e=>update("value",e.target.value)} placeholder="กรอกผล"/>}</td>
                      <td className="px-3 py-3 text-center"><span className={`pill ${status==="pass"?"bg-emerald-50 text-emerald-700":status==="fail"?"bg-rose-50 text-rose-700":"bg-slate-100 text-slate-500"}`}>{status==="pass"?"ผ่านเกณฑ์":status==="fail"?"ไม่ผ่าน":(auto&&aggVal===null?"รอข้อมูลจากหน่วยงาน":"รอข้อมูล/เกณฑ์")}</span>{saved&&<div className="mt-1 text-[10px] text-slate-400">บันทึกเดิมแล้ว</div>}</td>
                      <td className="px-4 py-3 text-right">{auto?<span className="pill bg-sky-50 text-sky-700">ดึงอัตโนมัติ</span>:<><button className="btn-primary !px-3 !py-2 text-xs" disabled={loading||result===null||!Number.isFinite(result)} onClick={()=>saveInlineEntry(ind)}><Save size={14}/>{saved?"บันทึกแก้ไข":"บันทึก"}</button><input className="field mt-2 min-w-[120px] !py-1.5 text-xs" value={draft.note} onChange={e=>update("note",e.target.value)} placeholder="หมายเหตุ"/></>}</td>
                    </tr>;
                  })}{!visibleEntryRows.length&&<tr><td colSpan={7} className="p-10 text-center text-sm text-slate-400">{entrySearch?"ไม่พบตัวชี้วัดที่ตรงกับคำค้น":"ไม่มีตัวชี้วัดที่เปิดใช้งานสำหรับหน่วยงานนี้"}</td></tr>}</tbody>
                </table></div>
              </Card>

              {deptIndicators.some(i=>!Array.isArray(i.schedule_months)||i.schedule_months.length===0)&&<Card className="overflow-hidden"><div className="border-b border-slate-100 p-4"><h3 className="font-semibold">ตัวชี้วัดที่ยังไม่กำหนดรอบรายงาน</h3><p className="mt-1 text-xs text-slate-400">รายการเหล่านี้ไม่มีเดือนรายงานที่กำหนด จึงแสดงแยกจากรายการที่ถึงกำหนด</p></div><div className="max-h-72 overflow-auto"><table className="w-full min-w-[650px] text-sm"><thead className="sticky top-0 bg-slate-50 text-xs text-slate-500"><tr><th className="px-4 py-2 text-left">รหัส / ตัวชี้วัด</th><th className="px-3 py-2 text-left">ความถี่จากต้นฉบับ</th><th className="px-3 py-2 text-left">สถานะ</th></tr></thead><tbody>{deptIndicators.filter(i=>!Array.isArray(i.schedule_months)||i.schedule_months.length===0).map(i=><tr key={i.id} className="border-t border-slate-100"><td className="px-4 py-2"><span className="font-semibold">{i.source_code}</span><div className="text-xs text-slate-500">{i.name}</div></td><td className="px-3 py-2">{i.frequency_label||"ไม่พบข้อมูลความถี่"}</td><td className="px-3 py-2"><span className="pill bg-slate-100 text-slate-600">ยังไม่กำหนดรอบ</span></td></tr>)}</tbody></table></div></Card>}
            </>
          </div>}

          {page==="reports" && <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5"><div><h2 className="font-bold">รายงานผลตัวชี้วัด ปีงบประมาณ {fy?.year_be||currentFiscalYearBE()}</h2><p className="mt-1 text-xs text-slate-400">แสดงข้อมูล ตุลาคม–กันยายน · ไม่บันทึกแสดงเป็น “–” ไม่ตีความเป็นศูนย์</p></div><div className="flex flex-wrap gap-2"><select className="field !w-auto" value={reportDepartment} onChange={e=>setReportDepartment(e.target.value)}>{central?<><option value="all">ทุกหน่วยงาน</option><option value="ipd">IPD รวม 12 หอ</option><option value="central">กลุ่มการพยาบาล (รวมอัตโนมัติ)</option>{departments.filter(d=>d.department_type==="unit").map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</>:<option value="self">{profile.name}</option>}</select><button className="btn-primary" onClick={exportReport}><ArrowDownToLine size={16}/>Excel</button></div></div>
            {central && reportDepartment==="central" ? <div className="overflow-x-auto"><table className="w-full min-w-[1250px] text-xs"><thead className="bg-slate-50 text-slate-500"><tr><th className="sticky left-0 bg-slate-50 px-4 py-3 text-left">ตัวชี้วัดกลุ่มการพยาบาล</th><th className="px-3 py-3 text-left">เป้าหมาย</th>{monthLabels.map(m=><th key={m} className="px-2 py-3 text-right">{m}</th>)}<th className="px-3 py-3 text-right">สรุป</th></tr></thead><tbody>{deptIndicators.map(ind=>{const directRows=allEntries.filter(e=>e.department_id===profile?.id&&e.indicator_id===ind.id&&e.entry_status==="entered");const vals=monthLabels.map((_,idx)=>{const a=aggregateMap.get(`${ind.id}:${idx+1}`);if(autoIds.has(ind.id)&&a?.calculation_status==="auto")return fmt(a.value_numeric);const e=directRows.find(x=>x.month_index===idx+1);return e?fmt(valueOf(e,ind.aggregation_kind,ind.rate_multiplier)):"–";});const scheduledMonths=ind.schedule_months||[];const monthly=scheduledMonths.map(month=>{const a=aggregateMap.get(`${ind.id}:${month}`);if(autoIds.has(ind.id)&&a?.calculation_status==="auto")return a;return directRows.find(e=>e.month_index===month)||null;});let total="–";if(monthly.length&&monthly.every(row=>row!==null&&row.value_numeric!==null)){if(ind.aggregation_kind==="count")total=fmt(monthly.reduce((s,row)=>s+(row?.value_numeric||0),0));else if(["percentage","rate"].includes(ind.aggregation_kind)){const hasComponents=monthly.every(row=>row?.numerator!==null&&row?.denominator!==null);if(hasComponents){const n=monthly.reduce((s,row)=>s+(row?.numerator||0),0),d=monthly.reduce((s,row)=>s+(row?.denominator||0),0);total=d?fmt(n/d*(ind.aggregation_kind==="percentage"?100:(ind.rate_multiplier||1))):"–";}}else total=fmt(monthly[monthly.length-1]?.value_numeric);}return <tr key={ind.id} className="border-t border-slate-100"><td className="sticky left-0 bg-white px-4 py-3"><div className="font-semibold">{ind.source_code}</div><div className="mt-1 whitespace-normal text-slate-600">{ind.name}</div></td><td className="px-3 py-3">{ind.target_text||"–"}</td>{vals.map((v,i)=><td key={i} className="px-2 py-3 text-right tabular-nums">{v}</td>)}<td className="px-3 py-3 text-right font-bold">{total}</td></tr>;})}</tbody></table><p className="px-4 py-3 text-xs text-slate-400">คำนวณผลอัตโนมัติเมื่อข้อมูลต้นทางครบทุกหน่วยงานที่กำหนด · สถานะไม่ครบแสดงเป็น “–”</p></div> : <div className="overflow-x-auto"><table className="w-full min-w-[1250px] text-xs"><thead className="bg-slate-50 text-slate-500"><tr><th className="sticky left-0 bg-slate-50 px-4 py-3 text-left">รหัส / ตัวชี้วัด</th><th className="px-3 py-3 text-left">เป้าหมาย</th>{monthLabels.map(m=><th key={m} className="px-2 py-3 text-right">{m}</th>)}<th className="px-3 py-3 text-right">สรุป</th></tr></thead><tbody>{(reportDepartment==="self"||reportDepartment===profile.id?deptIndicators:indicators.filter(i=>i.scope==="department")).map(ind=>{const rows=(central?allEntries:entries).filter(e=>e.indicator_id===ind.id&&(reportDepartment==="self"||reportDepartment===profile.id?e.department_id===profile.id:reportDepartment==="ipd"?departments.find(d=>d.id===e.department_id)?.is_ipd:reportDepartment==="all"?true:e.department_id===reportDepartment));const monthValues=monthLabels.map((_,idx)=>{const es=rows.filter(e=>e.month_index===idx+1);if(!es.length)return "–";if(ind.aggregation_kind==="count")return fmt(es.reduce((s,e)=>s+(e.value_numeric||0),0));if(["percentage","rate"].includes(ind.aggregation_kind)){const n=es.reduce((s,e)=>s+(e.numerator||0),0),d=es.reduce((s,e)=>s+(e.denominator||0),0);return d?fmt(n/d*(ind.aggregation_kind==="percentage"?100:(ind.rate_multiplier||1))):"–";}return fmt(valueOf(es.sort((a,b)=>a.month_index!-b.month_index!)[es.length-1],ind.aggregation_kind,ind.rate_multiplier));});let total="–";if(ind.aggregation_kind==="count")total=fmt(rows.reduce((s,e)=>s+(e.value_numeric||0),0));else if(["percentage","rate"].includes(ind.aggregation_kind)){const n=rows.reduce((s,e)=>s+(e.numerator||0),0),d=rows.reduce((s,e)=>s+(e.denominator||0),0);total=d?fmt(n/d*(ind.aggregation_kind==="percentage"?100:(ind.rate_multiplier||1))):"–";}else if(rows.length)total=fmt(valueOf(rows.sort((a,b)=>a.month_index!-b.month_index!)[rows.length-1],ind.aggregation_kind,ind.rate_multiplier));return <tr key={ind.id} className="border-t border-slate-100 hover:bg-slate-50/70"><td className="sticky left-0 max-w-[360px] bg-white px-4 py-3"><div className="font-semibold text-slate-800">{ind.source_code}</div><div className="mt-1 whitespace-normal text-slate-600">{ind.name}</div></td><td className="px-3 py-3">{ind.target_text||"–"}</td>{monthValues.map((v,i)=><td key={i} className="px-2 py-3 text-right tabular-nums">{v}</td>)}<td className="px-3 py-3 text-right font-bold tabular-nums">{total}</td></tr>;})}</tbody></table></div> }
          </Card>}

          {page==="catalog" && <div className="space-y-5">
            <Card className="p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-bold">ทะเบียนตัวชี้วัดจากไฟล์ต้นฉบับ</h2><p className="mt-1 text-xs text-slate-400">นำเข้าแล้วเปิดใช้ให้หน่วยงานบันทึกได้ทันที</p></div><label className="btn-primary cursor-pointer"><CloudUpload size={16}/>{importBusy?"กำลังนำเข้า...":"นำเข้า Excel"}<input type="file" accept=".xlsx,.xls" className="hidden" disabled={importBusy} onChange={e=>{const f=e.target.files?.[0];if(f)importWorkbook(f);e.currentTarget.value="";}}/></label></div><div className="mt-4 grid gap-3 sm:grid-cols-3"><div className="rounded-xl bg-slate-50 p-3"><div className="text-xs text-slate-500">ตัวชี้วัดทั้งหมด</div><div className="mt-1 text-2xl font-bold">{indicators.length}</div></div><div className="rounded-xl bg-emerald-50 p-3"><div className="text-xs text-emerald-700">เปิดใช้งาน</div><div className="mt-1 text-2xl font-bold text-emerald-800">{indicators.filter(i=>i.is_active).length}</div></div><div className="rounded-xl bg-slate-100 p-3"><div className="text-xs text-slate-500">ปิดใช้งาน</div><div className="mt-1 text-2xl font-bold text-slate-700">{indicators.filter(i=>!i.is_active).length}</div></div></div></Card>
            <Card className="overflow-hidden"><div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4"><div className="relative min-w-[220px] flex-1"><Search className="absolute left-3 top-3 text-slate-400" size={16}/><input className="field pl-9" value={search} onChange={e=>setSearch(e.target.value)} placeholder="ค้นหาชื่อตัวชี้วัดหรือรหัส"/></div><select className="field !w-auto" value={catalogFilter} onChange={e=>setCatalogFilter(e.target.value)}><option value="all">ทุกมิติ</option>{[1,2,3,4,5,6].map(n=><option key={n} value={n}>มิติที่ {n}</option>)}</select></div><div className="overflow-x-auto"><table className="w-full min-w-[900px] text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-5 py-3 text-left">รหัส / ชื่อ</th><th className="px-3 py-3 text-left">แหล่งข้อมูล</th><th className="px-3 py-3 text-left">เป้าหมาย / ความถี่</th><th className="px-5 py-3 text-right">สถานะ</th></tr></thead><tbody>{filteredDeptIndicators.length?filteredDeptIndicators.map(i=><tr key={i.id} className="border-t border-slate-100"><td className="px-5 py-3"><div className="font-semibold">{i.source_code} · {i.name}</div><div className="mt-1 text-xs text-slate-400">มิติที่ {i.dimension_no||"–"}</div></td><td className="px-3 py-3 text-xs text-slate-500">{i.source_sheet} · แถว {i.source_row}</td><td className="px-3 py-3 text-xs">{i.target_text||"–"}<div className="mt-1 text-slate-400">{i.frequency_label||"ไม่ระบุรอบ"}</div><div className="mt-1 text-[10px] text-slate-500">เดือนปีงบฯ: {(i.schedule_months||[]).join(", ")||"ยังไม่กำหนด"}</div><input className="field mt-2 !py-1.5 text-xs" value={scheduleMonthDrafts[i.id] ?? (i.schedule_months||[]).join(",")} onChange={e=>setScheduleMonthDrafts(prev=>({...prev,[i.id]:e.target.value}))} placeholder="กำหนดเดือน 1–12 เช่น 1,4,10" aria-label="กำหนดเดือนที่ต้องรายงาน"/></td><td className="px-5 py-3 text-right"><div className="flex flex-col items-end gap-2"><button className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-600" onClick={()=>saveScheduleMonths(i)}>บันทึกรอบ</button>{i.is_active?<span className="pill bg-emerald-50 text-emerald-700">พร้อมใช้งาน</span>:<span className="pill bg-slate-100 text-slate-600">ปิดใช้งาน</span>}</div></td></tr>):<tr><td colSpan={4} className="p-10 text-center text-slate-400">ยังไม่มีข้อมูลตัวชี้วัด กรุณานำเข้าไฟล์ Excel ต้นฉบับ</td></tr>}</tbody></table></div></Card>
            <Card className="p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-bold">สรุปการเชื่อมโยงผลระดับองค์กร</h2><p className="mt-1 text-xs text-slate-400">รวมอัตโนมัติเฉพาะรายการที่ชื่อ สูตร ตัวตั้ง ตัวหาร และหน่วยตรงกัน รายการอื่นบันทึกผลที่ระดับกลุ่มการพยาบาลได้โดยตรง</p></div><span className="pill bg-teal-50 text-teal-700">เชื่อมอัตโนมัติ {mappings.filter(m=>autoIds.has(m.central_indicator_id)&&isSafeAutoMapping(m)).length} รายการ</span></div></Card>
          </div>}

          {page==="settings" && <div className="grid gap-5 xl:grid-cols-2">
            <Card className="p-5"><div className="flex items-center gap-2"><ShieldCheck className="text-teal-700"/><h2 className="font-bold">ความปลอดภัยและสิทธิ์</h2></div><div className="mt-4 space-y-3 text-sm"><div className="flex justify-between border-b border-slate-100 pb-3"><span className="text-slate-500">รูปแบบการเข้าสู่ระบบ</span><span className="font-semibold">เลือกหน่วยงาน + รหัสผ่าน</span></div><div className="flex justify-between border-b border-slate-100 pb-3"><span className="text-slate-500">ระยะเวลา Session</span><span className="font-semibold">12 ชั่วโมง</span></div><div className="flex justify-between border-b border-slate-100 pb-3"><span className="text-slate-500">การจัดเก็บรหัสผ่าน</span><span className="font-semibold text-emerald-700">Hash (bcrypt)</span></div><div className="flex justify-between"><span className="text-slate-500">ประวัติการแก้ไข</span><span className="font-semibold text-emerald-700">บันทึกก่อน–หลังอัตโนมัติ</span></div></div></Card>
            <Card className="p-5"><div className="flex items-center gap-2"><Users className="text-teal-700"/><h2 className="font-bold">หน่วยงานในระบบ</h2></div><div className="mt-4 grid grid-cols-2 gap-3"><div className="rounded-xl bg-slate-50 p-4"><div className="text-xs text-slate-500">หน่วยงานทั้งหมด</div><div className="mt-1 text-2xl font-bold">{departments.filter(d=>d.department_type==="unit").length}</div></div><div className="rounded-xl bg-slate-50 p-4"><div className="text-xs text-slate-500">หอผู้ป่วยใน (IPD)</div><div className="mt-1 text-2xl font-bold">{departments.filter(d=>d.is_ipd).length}</div></div></div><div className="mt-4 max-h-64 space-y-2 overflow-auto scrollbar-thin">{departments.map(d=><div key={d.id} className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-sm"><span>{d.name}</span>{d.is_ipd&&<span className="pill bg-blue-50 text-blue-700">IPD</span>}</div>)}</div></Card>
            <Card className="p-5 xl:col-span-2"><div className="flex items-center gap-2"><LockKeyhole className="text-teal-700"/><h2 className="font-bold">เปลี่ยนรหัสผ่านหน่วยงานที่เข้าสู่ระบบ</h2></div><p className="mt-2 text-sm text-slate-500">เปลี่ยนรหัสผ่านของหน่วยงานปัจจุบันได้จากส่วนนี้ ส่วนการรีเซ็ตรหัสผ่านหน่วยงานอื่นจะเปิดให้ผู้ดูแลดำเนินการในขั้นตอนจัดการผู้ใช้</p><button className="btn-secondary mt-4" onClick={()=>setForcePasswordChange(true)}><PencilLine size={16}/>เปลี่ยนรหัสผ่านของหน่วยงานนี้</button></Card>
          </div>}
        </div>
      </main>
    </div>
  </div>;
}

function LiveClock() {
  const [t, setT] = useState(() => new Date());
  useEffect(() => { const id = setInterval(() => setT(new Date()), 1000); return () => clearInterval(id); }, []);
  return <span className="hidden text-xs tabular-nums text-slate-500 md:inline">{t.toLocaleTimeString("th-TH")}</span>;
}

function AuthShell({ children }: { children: ReactNode }) {
  return <div className="grid min-h-screen place-items-center bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-teal-50 via-slate-50 to-slate-100 p-4"><div className="w-full max-w-[460px] rounded-3xl border border-slate-200 bg-white p-7 shadow-xl shadow-slate-200/70 sm:p-9">{children}<div className="mt-8 border-t border-slate-100 pt-4 text-center text-[11px] text-slate-400">NQA · Nursing Quality Assurance · SWDCPH</div></div></div>;
}
