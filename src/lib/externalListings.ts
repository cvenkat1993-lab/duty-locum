// src/lib/externalListings.ts
// Shared helpers for "external" (sourced) job listings: expiry rules,
// indexability, CSV template / parsing / validation. Pure TS — safe on server and client.

import { getCityFromPincode } from "@/lib/jobSlug";

export const EXTERNAL_LABEL = "External"; // stored in job.postedByLabel

export interface ExternalSettings {
  /** Used when a CSV row has no expires_on */
  defaultExpiryDays: number;
  /** Delete expired external jobs this many days after expiry. 0 = never auto-delete */
  autoDeleteAfterDays: number;
}
export const DEFAULT_EXTERNAL_SETTINGS: ExternalSettings = { defaultExpiryDays: 30, autoDeleteAfterDays: 0 };
export const SETTINGS_PATH = { collection: "settings", doc: "externalListings" };

export const DAY_MS = 86_400_000;

// ───────────────────────── status helpers ─────────────────────────
export function toMillis(v: any): number | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return v;
  if (typeof v === "string") { const t = Date.parse(v); return isNaN(t) ? null : t; }
  if (v instanceof Date) return v.getTime();
  if (typeof v.toMillis === "function") return v.toMillis();
  const s = v._seconds ?? v.seconds;
  return typeof s === "number" ? s * 1000 : null;
}

export const isExternalJob = (job: any): boolean => job?.listingType === "external";

/** Only jobs carrying expiresAtMs can expire (all legacy/direct jobs never do). */
export function isExpiredJob(job: any, now: number = Date.now()): boolean {
  const ms = toMillis(job?.expiresAtMs);
  return ms !== null && ms < now;
}

/** Search engines may index: not expired, and (direct job OR hospital-verified external). */
export function isIndexableJob(job: any, now: number = Date.now()): boolean {
  if (isExpiredJob(job, now)) return false;
  return !isExternalJob(job) || job.verifiedByHospital === true;
}

export function jobStatus(job: any, now: number = Date.now()): "expired" | "verified" | "unverified" {
  if (isExpiredJob(job, now)) return "expired";
  return job.verifiedByHospital === true ? "verified" : "unverified";
}

// ───────────────────────── CSV template ─────────────────────────
export const WORK_TYPES = ["Full-time", "Part-time", "Contract", "Locum"] as const;
export const HOSPITAL_TYPES = ["Hospital", "Clinic", "Nursing Home", "Medical Center", "Diagnostic Center"] as const;

export interface CsvColumn {
  key: string;
  required: boolean | "one-of-apply";
  example: string;
  allowed: string;
  notes: string;
}

export const CSV_COLUMNS: CsvColumn[] = [
  { key: "title", required: true, example: "Consultant Cardiologist", allowed: "Free text, 3–120 chars", notes: "Job title as advertised." },
  { key: "hospital_name", required: true, example: "ABC Multispeciality Hospital", allowed: "Free text", notes: "Employer's real name, exactly as on the source." },
  { key: "pincode", required: true, example: "600006", allowed: "6 digits", notes: "Decides the city (Chennai=600…, Mumbai=400…) and the map pin." },
  { key: "work_type", required: true, example: "Full-time", allowed: "Full-time | Part-time | Contract | Locum", notes: "'Full Time', 'fulltime', 'locum' are also accepted." },
  { key: "source_name", required: true, example: "ABC Hospital careers page", allowed: "Free text", notes: "Shown to users as 'Via …'." },
  { key: "source_url", required: true, example: "https://www.abchospital.in/careers/12345", allowed: "http(s) URL", notes: "Public page where the opening was found. Also used to skip duplicates." },
  { key: "apply_url", required: "one-of-apply", example: "https://www.abchospital.in/careers/12345/apply", allowed: "http(s) URL", notes: "Where the doctor is sent. Provide at least one of apply_url / apply_email / apply_phone." },
  { key: "apply_email", required: "one-of-apply", example: "hr@hospital.com", allowed: "Valid email", notes: "Opens a pre-filled email if no apply_url." },
  { key: "apply_phone", required: "one-of-apply", example: "9876543210", allowed: "10-digit Indian mobile (+91 / 0 prefix ok)", notes: "Opens the dialler if no URL/email." },
  { key: "department", required: false, example: "Cardiology", allowed: "Free text; ideally from the platform's department list", notes: "Blank → shown without a specialty." },
  { key: "hospital_type", required: false, example: "Hospital", allowed: "Hospital | Clinic | Nursing Home | Medical Center | Diagnostic Center", notes: "Blank → Hospital." },
  { key: "payscale", required: false, example: "₹1.5–2 L / month", allowed: "Free text", notes: "Blank → 'Not disclosed'; no salary in search data." },
  { key: "required_date", required: false, example: "2027-01-15", allowed: "YYYY-MM-DD or DD/MM/YYYY", notes: "Date the doctor is needed from." },
  { key: "expires_on", required: false, example: "2027-01-31", allowed: "YYYY-MM-DD or DD/MM/YYYY (future date)", notes: "Blank → today + default expiry days set in admin." },
  { key: "remarks", required: false, example: "MD/DNB with 3+ years. Night duty rotation.", allowed: "Free text, up to ~1000 chars", notes: "Short description. Put hospital address here if you have it." },
  { key: "latitude", required: false, example: "13.0604", allowed: "Number", notes: "Optional exact pin. Both latitude and longitude, or neither." },
  { key: "longitude", required: false, example: "80.2496", allowed: "Number", notes: "If blank, the pincode's centre is used (approximate pin)." },
];

const csvEscape = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export const SAMPLE_ROWS: Record<string, string>[] = [
  { title: "Consultant Cardiologist", hospital_name: "Sample City Hospital", pincode: "600006", work_type: "Full-time", source_name: "Hospital careers page", source_url: "https://example.com/careers/101", apply_url: "https://example.com/careers/101/apply", apply_email: "", apply_phone: "", department: "Cardiology", hospital_type: "Hospital", payscale: "As per norms", required_date: "2027-01-15", expires_on: "2027-01-31", remarks: "DM/DNB Cardiology preferred.", latitude: "", longitude: "" },
  { title: "Locum General Physician", hospital_name: "Sample Care Clinic", pincode: "400050", work_type: "Locum", source_name: "Clinic website", source_url: "https://example.com/jobs/locum-gp", apply_url: "", apply_email: "hr@example.com", apply_phone: "", department: "General Medicine (Internal Medicine)", hospital_type: "Clinic", payscale: "", required_date: "", expires_on: "", remarks: "Weekend OPD cover.", latitude: "19.0596", longitude: "72.8295" },
  { title: "Paediatrician (Part-time)", hospital_name: "Sample Nursing Home", pincode: "560034", work_type: "Part time", source_name: "Newspaper ad", source_url: "https://example.com/ads/paeds", apply_url: "", apply_email: "", apply_phone: "+91 98765 43210", department: "Pediatrics", hospital_type: "Nursing Home", payscale: "₹80,000 / month", required_date: "01/02/2027", expires_on: "", remarks: "", latitude: "", longitude: "" },
];

export function templateCsv(withSamples = true): string {
  const head = CSV_COLUMNS.map((c) => c.key).join(",");
  if (!withSamples) return head + "\n";
  const rows = SAMPLE_ROWS.map((r) => CSV_COLUMNS.map((c) => csvEscape(r[c.key] ?? "")).join(","));
  return "\uFEFF" + [head, ...rows].join("\n") + "\n";
}

// ───────────────────────── CSV parsing ─────────────────────────
/** RFC-4180 style parser: quotes, escaped quotes, commas/newlines inside quotes, BOM. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [], cell = "", inQ = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQ) {
      if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else inQ = false; }
      else cell += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

// ───────────────────────── validation ─────────────────────────
export interface ExternalJobInput {
  title: string; hospitalName: string; pincode: string;
  workType: string; hospitalType: string; department?: string;
  payscale?: string; remarks?: string; requiredDate?: string;
  sourceName: string; sourceUrl: string;
  applyUrl?: string; applyEmail?: string; applyPhone?: string;
  lat?: number; lng?: number; expiresAtMs: number;
}
export interface ParsedRow {
  line: number;               // 1-based line in the CSV (header = 1)
  job?: ExternalJobInput;
  errors: string[];
  warnings: string[];
  dupKeys: string[];
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
const WORK_MAP: Record<string, string> = { fulltime: "Full-time", parttime: "Part-time", contract: "Contract", contractual: "Contract", locum: "Locum", locumtenens: "Locum" };
const HTYPE_MAP: Record<string, string> = { hospital: "Hospital", clinic: "Clinic", nursinghome: "Nursing Home", medicalcenter: "Medical Center", medicalcentre: "Medical Center", diagnosticcenter: "Diagnostic Center", diagnosticcentre: "Diagnostic Center" };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function isHttpUrl(u: string) { try { const p = new URL(u); return p.protocol === "http:" || p.protocol === "https:"; } catch { return false; } }

function parseDate(s: string): string | null {
  const t = s.trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  let y: number, mo: number, d: number;
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else if ((m = t.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/))) { d = +m[1]; mo = +m[2]; y = +m[3]; }
  else return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function normPhone(s: string): string | null {
  let d = s.replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

export const dupKeyForSource = (url: string) => "src:" + url.trim().toLowerCase().replace(/\/+$/, "");
export const dupKeyForJob = (hospital: string, title: string, pincode: string) =>
  "hot:" + [hospital, title, pincode].map((x) => x.trim().toLowerCase().replace(/\s+/g, " ")).join("|");

export function validateRows(
  table: string[][],
  opts: { defaultExpiryDays: number; existingKeys: Set<string>; now?: number }
): { rows: ParsedRow[]; headerErrors: string[] } {
  const now = opts.now ?? Date.now();
  const headerErrors: string[] = [];
  if (!table.length) return { rows: [], headerErrors: ["The file is empty."] };

  const header = table[0].map((h) => h.replace(/\*/g, "").trim().toLowerCase().replace(/[\s-]+/g, "_"));
  const idx: Record<string, number> = {};
  header.forEach((h, i) => { if (!(h in idx)) idx[h] = i; });
  const need = CSV_COLUMNS.filter((c) => c.required === true).map((c) => c.key);
  const missing = need.filter((k) => !(k in idx));
  if (missing.length) headerErrors.push(`Missing required column(s): ${missing.join(", ")}`);
  if (!("apply_url" in idx) && !("apply_email" in idx) && !("apply_phone" in idx))
    headerErrors.push("Need at least one of: apply_url, apply_email, apply_phone");
  const unknown = header.filter((h) => h && !CSV_COLUMNS.some((c) => c.key === h));
  // unknown columns are ignored (reported as a warning on the first row)
  if (headerErrors.length) return { rows: [], headerErrors };

  const get = (r: string[], k: string) => (k in idx ? (r[idx[k]] ?? "").trim() : "");
  const seen = new Set<string>();
  const out: ParsedRow[] = [];

  table.slice(1).forEach((r, i) => {
    const errors: string[] = [], warnings: string[] = [];
    if (i === 0 && unknown.length) warnings.push(`Ignored unknown column(s): ${unknown.join(", ")}`);

    const title = get(r, "title");
    const hospitalName = get(r, "hospital_name");
    const pincode = get(r, "pincode").replace(/\s/g, "");
    const workRaw = get(r, "work_type");
    const sourceName = get(r, "source_name");
    const sourceUrl = get(r, "source_url");
    const applyUrl = get(r, "apply_url");
    const applyEmail = get(r, "apply_email");
    const applyPhoneRaw = get(r, "apply_phone");

    if (title.length < 3) errors.push("title is missing/too short");
    if (title.length > 120) errors.push("title is longer than 120 characters");
    if (!hospitalName) errors.push("hospital_name is missing");
    if (!/^[1-9]\d{5}$/.test(pincode)) errors.push("pincode must be 6 digits");
    const workType = WORK_MAP[norm(workRaw)];
    if (!workType) errors.push(`work_type "${workRaw}" not recognised (use Full-time, Part-time, Contract or Locum)`);
    if (!sourceName) errors.push("source_name is missing");
    if (/(^|\.)example\.(com|org|net)(\/|$|:)/i.test(sourceUrl.replace(/^https?:\/\//i, "")) || /^sample\b/i.test(hospitalName))
      errors.push("looks like the template's sample data — replace it with a real listing");
    if (!sourceUrl) errors.push("source_url is missing");
    else if (!isHttpUrl(sourceUrl)) errors.push("source_url must start with http:// or https://");

    if (applyUrl && !isHttpUrl(applyUrl)) errors.push("apply_url must start with http:// or https://");
    if (applyEmail && !EMAIL_RE.test(applyEmail)) errors.push("apply_email is not a valid email");
    const applyPhone = applyPhoneRaw ? normPhone(applyPhoneRaw) : null;
    if (applyPhoneRaw && !applyPhone) errors.push("apply_phone must be a 10-digit Indian mobile number");
    if (!applyUrl && !applyEmail && !applyPhoneRaw) errors.push("need one of apply_url / apply_email / apply_phone");

    const htRaw = get(r, "hospital_type");
    let hospitalType = "Hospital";
    if (htRaw) { const h = HTYPE_MAP[norm(htRaw)]; if (h) hospitalType = h; else warnings.push(`hospital_type "${htRaw}" unknown → Hospital`); }

    let requiredDate: string | undefined;
    const reqRaw = get(r, "required_date");
    if (reqRaw) { const d = parseDate(reqRaw); if (d) requiredDate = d; else warnings.push("required_date not understood → ignored"); }

    let expiresAtMs = now + opts.defaultExpiryDays * DAY_MS;
    const expRaw = get(r, "expires_on");
    if (expRaw) {
      const d = parseDate(expRaw);
      if (!d) errors.push("expires_on must be YYYY-MM-DD or DD/MM/YYYY");
      else {
        expiresAtMs = Date.parse(`${d}T23:59:59+05:30`);
        if (expiresAtMs < now) errors.push("expires_on is in the past");
      }
    }

    const latRaw = get(r, "latitude"), lngRaw = get(r, "longitude");
    let lat: number | undefined, lng: number | undefined;
    if (latRaw || lngRaw) {
      const a = Number(latRaw), b = Number(lngRaw);
      if (latRaw && lngRaw && isFinite(a) && isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180) { lat = a; lng = b; }
      else warnings.push("latitude/longitude invalid or incomplete → pincode centre will be used");
    }

    if (!getCityFromPincode(pincode) && /^[1-9]\d{5}$/.test(pincode))
      warnings.push("pincode is outside the 10 city pages (job still works, just no city landing page)");

    const dupKeys: string[] = [];
    if (sourceUrl) dupKeys.push(dupKeyForSource(sourceUrl));
    if (hospitalName && title) dupKeys.push(dupKeyForJob(hospitalName, title, pincode));
    if (dupKeys.some((k) => opts.existingKeys.has(k))) errors.push("duplicate of an existing external listing");
    else if (dupKeys.some((k) => seen.has(k))) errors.push("duplicate of an earlier row in this file");

    let job: ExternalJobInput | undefined;
    if (!errors.length) {
      dupKeys.forEach((k) => seen.add(k));
      job = {
        title, hospitalName, pincode, workType: workType!, hospitalType, sourceName, sourceUrl,
        expiresAtMs,
        ...(get(r, "department") && { department: get(r, "department") }),
        ...(get(r, "payscale") && { payscale: get(r, "payscale") }),
        ...(get(r, "remarks") && { remarks: get(r, "remarks").slice(0, 1500) }),
        ...(requiredDate && { requiredDate }),
        ...(applyUrl && { applyUrl }),
        ...(applyEmail && { applyEmail }),
        ...(applyPhone && { applyPhone }),
        ...(lat !== undefined && { lat, lng }),
      };
    }
    out.push({ line: i + 2, job, errors, warnings, dupKeys });
  });
  return { rows: out, headerErrors };
}
