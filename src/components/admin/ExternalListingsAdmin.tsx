"use client";
// src/components/admin/ExternalListingsAdmin.tsx
// Admin tab: import externally-sourced job listings from CSV, manage them, set expiry defaults, export click leads.

import { useCallback, useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { getCityFromPincode } from "@/lib/jobSlug";
import {
  CSV_COLUMNS, DEFAULT_EXTERNAL_SETTINGS, dupKeyForJob, dupKeyForSource,
  jobStatus, parseCsv, templateCsv, toMillis, validateRows,
  type ExternalSettings, type ParsedRow,
} from "@/lib/externalListings";

/** Calls the protected admin API (token comes from the admin login). */
async function api(action: string, payload: Record<string, any> = {}) {
  let token = "";
  try { token = sessionStorage.getItem("adminToken") || ""; } catch { /* ignore */ }
  const res = await fetch("/api/admin/external", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action, ...payload }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) throw new Error("Admin session expired. Please log out and log in again.");
  if (!res.ok || data.ok === false) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

const fmt = (ms: number | null) => (ms ? new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—");

export default function ExternalListingsAdmin() {
  const [settings, setSettings] = useState<ExternalSettings>(DEFAULT_EXTERNAL_SETTINGS);
  const [jobs, setJobs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [fileName, setFileName] = useState("");
  const [csvText, setCsvText] = useState("");
  const [parsed, setParsed] = useState<ParsedRow[] | null>(null);
  const [headerErrors, setHeaderErrors] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);
  const [filter, setFilter] = useState<"all" | "active" | "expired" | "verified">("all");

  const flash = (type: "ok" | "err", text: string) => setMsg({ type, text });

  // ── load settings + external jobs (server also applies auto-delete if configured) ──
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await api("list");
      setSettings({ ...DEFAULT_EXTERNAL_SETTINGS, ...d.settings });
      setJobs(d.jobs);
      if (d.cleaned) flash("ok", `Auto-clean: removed ${d.cleaned} listing(s) expired more than ${d.settings.autoDeleteAfterDays} days ago.`);
    } catch (e: any) {
      flash("err", "Could not load external listings: " + (e?.message || e));
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  // ── settings ──
  const saveSettings = async () => {
    try { const d = await api("saveSettings", { settings }); setSettings(d.settings); flash("ok", "Settings saved."); }
    catch (e: any) { flash("err", "Could not save settings: " + (e?.message || e)); }
  };

  // ── CSV ──
  const existingKeys = useMemo(() => {
    const k = new Set<string>();
    jobs.forEach((j) => {
      if (j.sourceUrl) k.add(dupKeyForSource(j.sourceUrl));
      if (j.hospitalName && j.title) k.add(dupKeyForJob(j.hospitalName, j.title, j.pincode || ""));
    });
    return k;
  }, [jobs]);

  const downloadTemplate = () => {
    const blob = new Blob([templateCsv(true)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "external-jobs-template.csv"; a.click();
    URL.revokeObjectURL(a.href);
  };

  const onFile = async (file: File | undefined) => {
    setMsg(null); setParsed(null); setHeaderErrors([]);
    if (!file) return;
    setFileName(file.name);
    const text = await file.text();
    setCsvText(text);
    const { rows, headerErrors } = validateRows(parseCsv(text), { defaultExpiryDays: settings.defaultExpiryDays, existingKeys });
    setHeaderErrors(headerErrors); setParsed(rows);
  };

  const validRows = parsed?.filter((r) => r.job) ?? [];
  const badRows = parsed?.filter((r) => !r.job) ?? [];

  const geocodePincodes = async (pins: string[]) => {
    const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
    const out: Record<string, { lat: number; lng: number }> = {};
    if (!key) return out;
    await Promise.all(pins.map(async (pin) => {
      try {
        const r = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?components=postal_code:${pin}|country:IN&key=${key}`);
        const j = await r.json();
        const loc = j?.results?.[0]?.geometry?.location;
        if (loc) out[pin] = { lat: loc.lat, lng: loc.lng };
      } catch { /* leave un-geocoded */ }
    }));
    return out;
  };

  const runImport = async () => {
    if (!validRows.length || !csvText) return;
    if (!confirm(`Import ${validRows.length} listing(s)? ${badRows.length} row(s) with errors will be skipped.`)) return;
    setImporting(true); setMsg(null);
    try {
      const needGeo = Array.from(new Set(validRows.filter((r) => r.job!.lat === undefined).map((r) => r.job!.pincode)));
      const geo = await geocodePincodes(needGeo);
      const d = await api("import", { csv: csvText, geo });
      flash("ok", `Imported ${d.imported} listing(s) as ${d.batchId}.` + (d.skipped ? ` ${d.skipped} skipped.` : "") + (d.noGeo ? ` ${d.noGeo} have no map pin.` : ""));
      setParsed(null); setFileName(""); setCsvText("");
      await load();
    } catch (e: any) { flash("err", "Import failed: " + (e?.message || e)); }
    finally { setImporting(false); }
  };

  // ── per-row actions ──
  const run = async (fn: () => Promise<any>, okText?: string) => {
    try { await fn(); if (okText) flash("ok", okText); await load(); } catch (e: any) { flash("err", e?.message || String(e)); }
  };
  const extend = async (j: any) => {
    const input = prompt("Extend expiry by how many days (from today if already expired, else from current expiry)?", String(settings.defaultExpiryDays));
    const n = Math.round(Number(input));
    if (!input || !(n > 0)) return;
    await run(() => api("extend", { id: j.id, days: n }));
  };
  const toggleVerified = async (j: any) => {
    const next = !j.verifiedByHospital;
    if (next && !confirm("Mark as verified only if the hospital has confirmed this opening. Verified listings become indexable by Google. Continue?")) return;
    await run(() => api("setVerified", { id: j.id, value: next }));
  };
  const removeOne = async (j: any) => { if (confirm(`Delete "${j.title}" at ${j.hospitalName}?`)) await run(() => api("delete", { ids: [j.id] })); };
  const removeExpired = async () => {
    const n = jobs.filter((j) => jobStatus(j) === "expired").length;
    if (!n) return flash("ok", "No expired listings.");
    if (confirm(`Delete ${n} expired listing(s)?`)) await run(() => api("deleteExpired"), `Deleted ${n} expired listing(s).`);
  };
  const batches = useMemo(() => {
    const m = new Map<string, number>();
    jobs.forEach((j) => j.importBatchId && m.set(j.importBatchId, (m.get(j.importBatchId) || 0) + 1));
    return Array.from(m.entries());
  }, [jobs]);
  const removeBatch = async (id: string) => {
    if (confirm(`Delete the whole batch ${id} (${batches.find(([b]) => b === id)?.[1]} listings)?`)) await run(() => api("deleteBatch", { batchId: id }), `Deleted batch ${id}.`);
  };

  // ── leads export ──
  const exportLeads = async () => {
    try {
      const { rows } = await api("exportLeads");
      if (!rows.length) return flash("ok", "No clicks recorded yet.");
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Clicks");
      XLSX.writeFile(wb, `external_clicks_${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch (e: any) { flash("err", "Could not export: " + (e?.message || e)); }
  };

  const shown = jobs.filter((j) => {
    const st = jobStatus(j);
    return filter === "all" ? true : filter === "active" ? st !== "expired" : filter === "expired" ? st === "expired" : st === "verified";
  });
  const totalClicks = jobs.reduce((n, j) => n + (j.externalClickCount || 0), 0);
  const th: React.CSSProperties = { padding: 10, textAlign: "left", fontSize: 13 };
  const td: React.CSSProperties = { padding: 10, fontSize: 13, verticalAlign: "top" };

  return (
    <div>
      {msg && (
        <div style={{ padding: 12, borderRadius: 8, marginBottom: 16, background: msg.type === "ok" ? "#e8f5e9" : "#fdecea", color: msg.type === "ok" ? "#2e7d32" : "#8a1f1f" }}>
          {msg.text}
        </div>
      )}

      {/* Settings */}
      <div className="card" style={{ marginBottom: 20 }}>
        <h3 style={{ marginTop: 0 }}>Expiry settings</h3>
        <div style={{ display: "flex", gap: 20, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div className="form-group" style={{ margin: 0 }}>
            <label className="form-label">Default expiry (days)</label>
            <input type="number" min={1} max={365} value={settings.defaultExpiryDays} style={{ width: 140 }}
              onChange={(e) => setSettings({ ...settings, defaultExpiryDays: Number(e.target.value) })} />
            <div className="text-small text-muted">Used when a CSV row has no expires_on.</div>
          </div>
          <div className="form-group" style={{ margin: 0 }}>
            <label className="form-label">Auto-delete after expiry (days)</label>
            <input type="number" min={0} max={365} value={settings.autoDeleteAfterDays} style={{ width: 140 }}
              onChange={(e) => setSettings({ ...settings, autoDeleteAfterDays: Number(e.target.value) })} />
            <div className="text-small text-muted">0 = keep forever. Runs when an admin opens this tab.</div>
          </div>
          <button className="btn btn-primary" onClick={saveSettings}>Save settings</button>
        </div>
        <p className="text-small text-muted" style={{ marginBottom: 0 }}>
          Expired listings disappear from lists, search and the sitemap. Their page stays reachable with an “expired” notice (noindex) and similar jobs.
        </p>
      </div>

      {/* Import */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="flex-between" style={{ flexWrap: "wrap", gap: 10 }}>
          <h3 style={{ margin: 0 }}>Import listings from CSV</h3>
          <button className="btn btn-secondary" onClick={downloadTemplate}>📄 Download CSV template</button>
        </div>
        <p className="text-small text-muted">
          Required: {CSV_COLUMNS.filter((c) => c.required === true).map((c) => c.key).join(", ")} + at least one of apply_url / apply_email / apply_phone.
          Rows are validated first; nothing is saved until you confirm.
        </p>
        <input type="file" accept=".csv,text/csv" onChange={(e) => onFile(e.target.files?.[0])} />

        {headerErrors.length > 0 && (
          <ul style={{ color: "#8a1f1f", marginTop: 12 }}>{headerErrors.map((h) => <li key={h}>{h}</li>)}</ul>
        )}

        {parsed && !headerErrors.length && (
          <div style={{ marginTop: 14 }}>
            <p style={{ margin: "0 0 8px" }}>
              <strong>{fileName}</strong>: <span style={{ color: "#2e7d32" }}>{validRows.length} valid</span>
              {" · "}<span style={{ color: badRows.length ? "#c62828" : "#666" }}>{badRows.length} with errors (skipped)</span>
            </p>
            {badRows.length > 0 && (
              <div style={{ maxHeight: 180, overflow: "auto", border: "1px solid var(--border)", borderRadius: 6, padding: 8, marginBottom: 10, fontSize: 13 }}>
                {badRows.map((r) => <div key={r.line}>Line {r.line}: {r.errors.join("; ")}</div>)}
              </div>
            )}
            {parsed.some((r) => r.warnings.length) && (
              <div style={{ maxHeight: 120, overflow: "auto", fontSize: 12, color: "#8a6d00", marginBottom: 10 }}>
                {parsed.filter((r) => r.warnings.length).map((r) => <div key={r.line}>Line {r.line} ⚠ {r.warnings.join("; ")}</div>)}
              </div>
            )}
            {validRows.length > 0 && (
              <div style={{ overflow: "auto", maxHeight: 260, border: "1px solid var(--border)", borderRadius: 6, marginBottom: 12 }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead><tr style={{ borderBottom: "2px solid var(--border)" }}>
                    <th style={th}>Title</th><th style={th}>Hospital</th><th style={th}>City</th><th style={th}>Type</th><th style={th}>Apply via</th><th style={th}>Expires</th></tr></thead>
                  <tbody>{validRows.map(({ job: j, line }) => (
                    <tr key={line} style={{ borderBottom: "1px solid var(--border)" }}>
                      <td style={td}>{j!.title}</td><td style={td}>{j!.hospitalName}</td>
                      <td style={td}>{getCityFromPincode(j!.pincode)?.name || j!.pincode}</td><td style={td}>{j!.workType}</td>
                      <td style={td}>{j!.applyUrl ? "Website" : j!.applyEmail ? "Email" : "Phone"}</td><td style={td}>{fmt(j!.expiresAtMs)}</td>
                    </tr>))}</tbody>
                </table>
              </div>
            )}
            <button className="btn btn-primary" disabled={!validRows.length || importing} onClick={runImport}>
              {importing ? "Importing…" : `Import ${validRows.length} listing(s)`}
            </button>
          </div>
        )}
      </div>

      {/* Manage */}
      <div className="card">
        <div className="flex-between" style={{ flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}>External listings ({jobs.length}) · {totalClicks} apply clicks</h3>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <select value={filter} onChange={(e) => setFilter(e.target.value as any)}>
              <option value="all">All</option><option value="active">Active</option>
              <option value="expired">Expired</option><option value="verified">Verified</option>
            </select>
            <button className="btn btn-secondary" onClick={removeExpired}>🗑 Delete expired</button>
            <button className="btn btn-secondary" onClick={exportLeads}>📥 Export clicks / leads</button>
            <button className="btn btn-secondary" onClick={load}>🔄</button>
          </div>
        </div>

        {batches.length > 0 && (
          <div className="text-small" style={{ marginBottom: 12 }}>
            Import batches:{" "}
            {batches.map(([id, n]) => (
              <span key={id} style={{ marginRight: 10 }}>
                {id} ({n}) <button onClick={() => removeBatch(id)} style={{ border: 0, background: "none", color: "#c62828", cursor: "pointer" }}>delete batch</button>
              </span>
            ))}
          </div>
        )}

        {loading ? <p className="text-muted">Loading…</p> : shown.length === 0 ? <p className="text-muted">Nothing here yet.</p> : (
          <div style={{ overflow: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr style={{ borderBottom: "2px solid var(--border)" }}>
                <th style={th}>Job</th><th style={th}>City</th><th style={th}>Source</th><th style={th}>Status</th><th style={th}>Expires</th><th style={th}>Clicks</th><th style={th}>Actions</th></tr></thead>
              <tbody>{shown.map((j) => {
                const st = jobStatus(j);
                return (
                  <tr key={j.id} style={{ borderBottom: "1px solid var(--border)" }}>
                    <td style={td}><strong>{j.title}</strong><br />{j.hospitalName}</td>
                    <td style={td}>{getCityFromPincode(j.pincode)?.name || j.pincode}</td>
                    <td style={td}>{j.sourceUrl ? <a href={j.sourceUrl} target="_blank" rel="noopener noreferrer">{j.sourceName || "source"}</a> : (j.sourceName || "—")}</td>
                    <td style={td}>
                      <span style={{ fontSize: 11, fontWeight: 600, padding: "2px 8px", borderRadius: 12,
                        background: st === "expired" ? "#fdecea" : st === "verified" ? "#e8f5e9" : "#fff4e5",
                        color: st === "expired" ? "#c62828" : st === "verified" ? "#2e7d32" : "#b45309" }}>
                        {st === "expired" ? "Expired" : st === "verified" ? "Verified" : "Unverified"}
                      </span>
                    </td>
                    <td style={td}>{fmt(toMillis(j.expiresAtMs))}</td>
                    <td style={td}>{j.externalClickCount || 0}</td>
                    <td style={{ ...td, whiteSpace: "nowrap" }}>
                      <button className="btn btn-secondary" style={{ fontSize: 12, padding: "4px 8px", marginRight: 4 }} onClick={() => extend(j)}>Extend</button>
                      <button className="btn btn-secondary" style={{ fontSize: 12, padding: "4px 8px", marginRight: 4 }} onClick={() => toggleVerified(j)}>{j.verifiedByHospital ? "Unverify" : "Verify"}</button>
                      <button className="btn btn-danger" style={{ fontSize: 12, padding: "4px 8px" }} onClick={() => removeOne(j)}>Delete</button>
                    </td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}