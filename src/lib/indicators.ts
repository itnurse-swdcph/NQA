export type IndicatorRow = {
  scope: "central" | "department";
  source_sheet: string;
  source_code: string;
  name: string;
  target_text: string | null;
  frequency_label: string | null;
  schedule_type: "monthly" | "january_july" | "annual" | "custom" | "unspecified";
  schedule_months: number[];
  dimension_no: number | null;
  formula_numerator: string | null;
  formula_denominator: string | null;
  aggregation_kind: "count" | "percentage" | "rate" | "latest" | "manual" | "unknown";
  rate_multiplier: number;
  unit_label?: string | null;
  source_row: number;
  source_notes: string | null;
  review_status: "pending_review" | "approved" | "needs_revision" | "inactive";
  is_active: boolean;
  sort_order: number;
};

const text = (value: unknown) => value === null || value === undefined ? "" : (value instanceof Date ? value.toISOString() : String(value)).replace(/\s+/g, " ").trim();
const normalize = (value: unknown) => text(value).replace(/\s+/g, "").toLowerCase();
const monthNames = ["ต.ค.","พ.ย.","ธ.ค.","ม.ค.","ก.พ.","มี.ค.","เม.ย.","พ.ค.","มิ.ย.","ก.ค.","ส.ค.","ก.ย."];

function scheduleFrom(label: string, hasMonthColumns: boolean): IndicatorRow["schedule_type"] {
  const v = normalize(label);
  if (!v) return hasMonthColumns ? "monthly" : "unspecified";
  if (v.includes("รายเดือน")) return "monthly";
  if (v.includes("ม.ค.") && v.includes("ก.ค.")) return "january_july";
  if (v.includes("1ปี") || v.includes("ปีละ") || /^\d{4}-\d{2}-\d{2}/.test(v)) return "annual";
  return "custom";
}

function scheduleMonthsFor(type: IndicatorRow["schedule_type"], label: string): number[] {
  if (type === "monthly") return [1,2,3,4,5,6,7,8,9,10,11,12];
  if (type === "january_july") return [4,10];
  if (type === "annual") return [12];
  const v = normalize(label);
  const tokens: [number, string[]][] = [
    [1, ["ต.ค.", "ต.ค"]], [2, ["พ.ย.", "พ.ย"]], [3, ["ธ.ค.", "ธ.ค"]],
    [4, ["ม.ค.", "ม.ค"]], [5, ["ก.พ.", "ก.พ"]], [6, ["มี.ค.", "มี.ค"]],
    [7, ["เม.ย.", "เม.ย"]], [8, ["พ.ค.", "พ.ค"]], [9, ["มิ.ย.", "มิ.ย"]],
    [10, ["ก.ค.", "ก.ค"]], [11, ["ส.ค.", "ส.ค"]], [12, ["ก.ย.", "ก.ย"]],
  ];
  return tokens.filter(([, aliases]) => aliases.some(alias => v.includes(normalize(alias)))).map(([month]) => month);
}

function classify(name: string, target: string | null, schedule: IndicatorRow["schedule_type"]): IndicatorRow["aggregation_kind"] {
  if (name.includes("ร้อยละ") || name.includes("เปอร์เซ็นต์") || (target || "").includes("%")) return "percentage";
  if (["อัตรา","อุบัติการณ์","ความชุก","ต่อผู้ป่วย","ต่อ 1,000"].some(x => name.includes(x))) return "rate";
  if (name.startsWith("จำนวน")) return "count";
  if (schedule === "annual" || schedule === "custom") return "latest";
  return "unknown";
}

export async function parseIndicatorWorkbook(file: File): Promise<IndicatorRow[]> {
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await file.arrayBuffer());
  const result: IndicatorRow[] = [];
  const ipdSheets = new Set([
    "IPD", "IPDรวมทุกตึก", "กุมารฯ", "อญ", "อช.", "ปาริฉัตร", "สงฆ์อาพาธ",
    "สูติ-นรีเวช", "ศัลยกรรม", "Ortho", "รักษ์ใจ", "พวงชมพู", "เคมีบำบัด", "Stroke",
  ]);

  workbook.eachSheet((sheet) => {
    const sheetName = sheet.name.trim();
    if (sheetName === "สรุปตัวชี้วัดรวม") return;
    const sheetTitle = text(sheet.getCell("A1").value);
    const isCentral = sheetName === "กลุ่มการ" || /ภาพรวม.*องค์กรพยาบาล|กลุ่มการพยาบาล/.test(sheetTitle);
    const headerText = [1,2,3,4,5].flatMap(r => {
      const row = sheet.getRow(r);
      return Array.from({length: Math.max(sheet.columnCount, 1)}, (_, i) => text(row.getCell(i + 1).value));
    }).join(" ");
    const hasMonthColumns = monthNames.some(m => headerText.includes(m));
    let dimension: number | null = null;
    const candidates: { row: number; code: string; name: string; target: string | null; frequency: string | null; dimension: number | null }[] = [];

    for (let r = 1; r <= sheet.rowCount; r++) {
      const row = sheet.getRow(r);
      const values = Array.from({length: Math.max(sheet.columnCount, 8)}, (_, i) => row.getCell(i + 1).value);
      const joined = values.slice(0, 8).map(text).join(" ");
      const dim = joined.match(/มิติที่\s*([1-6])/);
      if (dim) dimension = Number(dim[1]);
      const first = text(values[0]);
      const isNewDefinition = first.startsWith("ตัวชี้วัดที่") && normalize(text(values[2])).includes("นิยาม") && text(values[3]);

      if (isCentral) {
        if (first.startsWith("ตัวชี้วัดที่") && text(values[3])) {
          candidates.push({ row: r, code: text(values[1]), name: text(values[3]), target: text(values[4]) || null, frequency: text(values[5]) || null, dimension });
        }
      } else if (isNewDefinition) {
        candidates.push({ row: r, code: text(values[1]), name: text(values[3]), target: text(values[4]) || null, frequency: text(values[5]) || null, dimension });
      } else if (typeof values[0] === "number" && text(values[1])) {
        candidates.push({ row: r, code: text(values[0]), name: text(values[1]), target: text(values[2]) || null, frequency: text(values[3]) || null, dimension });
      }
    }

    candidates.forEach((item, index) => {
      const nextRow = candidates[index + 1]?.row ?? Math.min(sheet.rowCount, item.row + 8);
      let numerator: string | null = null;
      let denominator: string | null = null;
      const notes: string[] = [];
      const rawFrequency = item.frequency || "";
      const methodStart = rawFrequency.search(/(?:ดึง|กลุ่มการพยาบาล(?:บันทึก|กรอก)เอง)/);
      const frequencyLabel = methodStart >= 0 ? rawFrequency.slice(0, methodStart).trim() : rawFrequency.trim();
      const frequencyMethod = methodStart >= 0 ? rawFrequency.slice(methodStart).trim() : "";
      if (isCentral && frequencyMethod) notes.push(`วิธีบันทึก: ${frequencyMethod}`);

      for (let r = item.row; r < Math.min(nextRow, item.row + 8); r++) {
        const row = sheet.getRow(r);
        const vals = Array.from({length: Math.max(sheet.columnCount, 8)}, (_, i) => row.getCell(i + 1).value);
        const cells = vals.map(text);
        const joined = cells.filter(Boolean).join(" ");
        if (r === item.row - 1 || /มิติที่\s*[1-6]/.test(joined)) continue;
        if (isCentral && vals[6]) notes.push(text(vals[6]));
        const numeratorIndex = cells.findIndex(v => v.includes("ตัวตั้ง") || /^A\s*=/.test(v));
        const denominatorIndex = cells.findIndex(v => v.includes("ตัวหาร") || /^B\s*=/.test(v));
        if (numeratorIndex >= 0) {
          const marker = cells[numeratorIndex];
          numerator = cells.slice(numeratorIndex + 1).find(Boolean) || marker.replace(/^A\s*=\s*/i, "") || null;
          if (isCentral && text(vals[5])) notes.push(`วิธีดึงตัวตั้ง: ${text(vals[5])}`);
        } else if (denominatorIndex >= 0) {
          const marker = cells[denominatorIndex];
          denominator = cells.slice(denominatorIndex + 1).find(Boolean) || marker.replace(/^B\s*=\s*/i, "") || null;
          if (isCentral && text(vals[5])) notes.push(`วิธีดึงตัวหาร: ${text(vals[5])}`);
        }
      }

      const schedule = scheduleFrom(frequencyLabel, hasMonthColumns);
      result.push({
        scope: isCentral ? "central" : "department",
        source_sheet: isCentral ? "กลุ่มการ" : sheetName,
        source_code: item.code,
        name: item.name,
        target_text: item.target,
        frequency_label: frequencyLabel || null,
        schedule_type: schedule,
        schedule_months: scheduleMonthsFor(schedule, frequencyLabel),
        dimension_no: item.dimension,
        formula_numerator: numerator,
        formula_denominator: denominator,
        aggregation_kind: classify(item.name, item.target, schedule),
        rate_multiplier: /ต่อ\s*100\s*,\s*000|ต่อ\s*100000/i.test(item.name) ? 100000 : /ต่อ\s*1\s*,\s*000|ต่อ\s*1000/i.test(item.name) ? 1000 : /ต่อ\s*100/i.test(item.name) ? 100 : 1,
        source_row: item.row,
        source_notes: [...new Set(notes.map(note => note.replace(/\s+/g, " ").trim()).filter(Boolean))].join("\n") || null,
        review_status: "pending_review",
        is_active: true,
        sort_order: item.row,
      });
    });
  });

  const ipdRows = result.filter(row => ipdSheets.has(row.source_sheet));
  const canonicalIpd = ipdRows.filter(row => row.source_sheet === "IPD" || row.source_sheet === "IPDรวมทุกตึก");
  const sharedIpd = canonicalIpd.length ? canonicalIpd : ipdRows.filter(row => row.source_sheet !== "สูติ-นรีเวช");
  const sharedByKey = new Map<string, IndicatorRow>();
  for (const row of sharedIpd) {
    const key = `${normalize(row.source_code)}|${normalize(row.name)}`;
    if (!sharedByKey.has(key)) sharedByKey.set(key, { ...row, source_sheet: "IPD" });
  }
  const sharedKeys = new Set(sharedByKey.keys());
  const obstetricExtras = ipdRows
    .filter(row => row.source_sheet === "สูติ-นรีเวช")
    .filter(row => !sharedKeys.has(`${normalize(row.source_code)}|${normalize(row.name)}`))
    .map(row => ({ ...row, source_sheet: "IPD_OBGYN" }));
  const otherRows = result.filter(row => !ipdSheets.has(row.source_sheet));
  return [...otherRows, ...sharedByKey.values(), ...obstetricExtras];
}

export function evaluateTarget(value: number | null, target: string | null): "pass" | "fail" | "review" {
  if (value === null || !target) return "review";
  const t = target.replace(/,/g, "").replace(/ร้อยละ|%/g, "").trim();
  const range = t.match(/(-?\d+(?:\.\d+)?)\s*(?:-|–|ถึง)\s*(-?\d+(?:\.\d+)?)/);
  if (range) return value >= Number(range[1]) && value <= Number(range[2]) ? "pass" : "fail";
  const ge = t.match(/(?:≥|>=|มากกว่าหรือเท่ากับ)\s*(-?\d+(?:\.\d+)?)/);
  if (ge) return value >= Number(ge[1]) ? "pass" : "fail";
  const le = t.match(/(?:≤|<=|น้อยกว่าหรือเท่ากับ)\s*(-?\d+(?:\.\d+)?)/);
  if (le) return value <= Number(le[1]) ? "pass" : "fail";
  const gt = t.match(/(?:>|มากกว่า)\s*(-?\d+(?:\.\d+)?)/);
  if (gt) return value > Number(gt[1]) ? "pass" : "fail";
  const lt = t.match(/(?:<|น้อยกว่า)\s*(-?\d+(?:\.\d+)?)/);
  if (lt) return value < Number(lt[1]) ? "pass" : "fail";
  const trailingGe = t.match(/(-?\d+(?:\.\d+)?)≥/);
  if (trailingGe) return value >= Number(trailingGe[1]) ? "pass" : "fail";
  const eq = t.match(/(?:=|เท่ากับ)\s*(-?\d+(?:\.\d+)?)/);
  if (eq) return value === Number(eq[1]) ? "pass" : "fail";
  if (/^-?\d+(?:\.\d+)?$/.test(t)) return Number(t) === 0 ? (value === 0 ? "pass" : "fail") : (value >= Number(t) ? "pass" : "fail");
  return "review";
}

export const monthLabels = ["ต.ค.","พ.ย.","ธ.ค.","ม.ค.","ก.พ.","มี.ค.","เม.ย.","พ.ค.","มิ.ย.","ก.ค.","ส.ค.","ก.ย."];
