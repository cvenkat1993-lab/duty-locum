// src/app/jobs/[slug]/page.tsx
// IMPORTANT: this REPLACES src/app/jobs/[id]/page.tsx.
// Rename the folder  jobs/[id]  ->  jobs/[slug]  and paste this file in.
// Next.js does not allow two different dynamic names at the same level.

import { adminDb } from "@/lib/firebase-admin";
import { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import Link from "next/link";
import Header from "@/components/Header";
import MapPinButton from "@/components/MapPinButton";
import PostedByBadge from "@/components/PostedByBadge";
import JobDetailClient from "@/components/JobDetailClient";
import RelatedJobs from "@/components/RelatedJobs";
import ExternalApplyButton from "@/components/ExternalApplyButton";
import { isExpiredJob, isExternalJob, isIndexableJob } from "@/lib/externalListings";
import { extractJobId, getCityFromPincode, jobPath } from "@/lib/jobSlug";

export const dynamic = "force-dynamic";

const SITE = "https://dutylocum.in";
const BRAND = "Duty Locum";
const EMPLOYMENT_TYPES: Record<string, string> = {
  "Full-time": "FULL_TIME", "Part-time": "PART_TIME", Contract: "CONTRACTOR", Locum: "TEMPORARY",
};

interface Props {
  params: Promise<{ slug: string }>;
}

function tsToDate(v: any): Date | null {
  if (!v) return null;
  if (typeof v === "string") { const d = new Date(v); return isNaN(+d) ? null : d; }
  if (typeof v.toDate === "function") return v.toDate();
  const s = v._seconds ?? v.seconds;
  return s ? new Date(s * 1000) : null;
}

function serialiseJob(id: string, data: any): any {
  const created = tsToDate(data.createdAt);
  const req = tsToDate(data.requiredDate);
  return {
    id,
    ...data,
    createdAt: data.createdAt ? { _seconds: data.createdAt._seconds, _nanoseconds: data.createdAt._nanoseconds } : null,
    createdAtISO: created ? created.toISOString() : null,
    requiredDate:
      data.requiredDate && typeof data.requiredDate !== "string"
        ? { _seconds: data.requiredDate._seconds, _nanoseconds: data.requiredDate._nanoseconds }
        : data.requiredDate ?? null,
    requiredDateISO: req ? req.toISOString() : null,
    hospGeo: data.hospGeo
      ? {
          lat: data.hospGeo._latitude ?? data.hospGeo.latitude ?? data.hospGeo.lat ?? 0,
          lng: data.hospGeo._longitude ?? data.hospGeo.longitude ?? data.hospGeo.lng ?? 0,
        }
      : null,
  };
}

async function getJob(slug: string) {
  const id = extractJobId(slug);
  if (!id) return null;
  const snap = await adminDb.collection("jobs").doc(id).get();
  if (!snap.exists) return null;
  return serialiseJob(snap.id, snap.data()!);
}

function buildDescription(job: any, cityName: string | null): string {
  const role = job.title;
  const where = [job.hospitalName, cityName].filter(Boolean).join(", ");
  const bits = [
    `${role} at ${where}.`,
    job.workType ? `${job.workType} position` + (job.department ? ` in ${job.department}` : "") + "." : "",
    job.payscale ? `Pay: ${job.payscale}.` : "",
    job.listingType === "external" && job.sourceName ? `Via ${job.sourceName}.` : `Apply online on ${BRAND}.`,
  ].filter(Boolean);
  let d = bits.join(" ");
  if (d.length > 158) d = d.slice(0, 155).replace(/\s+\S*$/, "") + "...";
  return d;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const job = await getJob(slug);
  if (!job) return { title: `Job Not Found | ${BRAND}`, robots: { index: false } };

  const city = getCityFromPincode(job.pincode);
  const canonical = `${SITE}${jobPath(job)}`;
  const title = `${job.title} at ${job.hospitalName}${city ? `, ${city.name}` : ""} | ${BRAND}`;
  const description = buildDescription(job, city?.name ?? null);

  return {
    title,
    description,
    alternates: { canonical },
    robots: isIndexableJob(job) ? { index: true, follow: true } : { index: false, follow: true },
    keywords: [
      `${job.title}`, `${job.department || "doctor"} jobs`,
      city ? `doctor jobs in ${city.name}` : "doctor jobs India",
      `${job.workType || "locum"} doctor`, job.hospitalName,
    ].filter(Boolean) as string[],
    openGraph: { title, description, url: canonical, type: "article", siteName: BRAND, locale: "en_IN" },
    twitter: { card: "summary", title, description },
  };
}

export default async function JobDetailPage({ params }: Props) {
  const { slug } = await params;
  const job = await getJob(slug);
  if (!job) notFound();

  // 301 to canonical slug (also handles legacy /jobs/{id} links)
  const canonicalPath = jobPath(job);
  if (decodeURIComponent(slug) !== canonicalPath.replace("/jobs/", "")) {
    permanentRedirect(canonicalPath);
  }

  const city = getCityFromPincode(job.pincode);
  const canonical = `${SITE}${canonicalPath}`;
  const external = isExternalJob(job);
  const expired = isExpiredJob(job);
  const showSchema = isIndexableJob(job);

  // ── Related jobs: same city (by pincode prefix), excluding this one ──
  let related: any[] = [];
  let nextJob: any = null;
  try {
    const snap = await adminDb.collection("jobs").orderBy("createdAt", "desc").limit(60).get();
    const all = snap.docs.map((d) => ({ ...(d.data() as any), id: d.id })).filter((j) => j.id !== job.id && !isExpiredJob(j));
    const prefix = String(job.pincode || "").slice(0, 3);
    const sameCity = prefix ? all.filter((j) => String(j.pincode || "").startsWith(prefix)) : [];
    const sameDept = all.filter((j) => job.department && j.department === job.department);
    const pool = sameCity.length ? sameCity : sameDept.length ? sameDept : all;
    related = pool.slice(0, 5);
    // "next job": the most recent other posting from the same pool
    nextJob = pool[0] || null;
  } catch {
    /* related jobs are non-critical */
  }

  // ── JSON-LD ──
  const posted = job.createdAtISO || new Date().toISOString();
  const jobSchema: any = {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: job.title,
    description:
      job.remarks ||
      `${job.title} position at ${job.hospitalName}${city ? ", " + city.name : ""}. ${job.department ? "Department: " + job.department + ". " : ""}${job.workType || ""} role.`,
    datePosted: posted,
    ...(job.requiredDateISO && { validThrough: job.requiredDateISO }),
    employmentType: EMPLOYMENT_TYPES[job.workType as string] || "OTHER",
    hiringOrganization: { "@type": "Organization", name: job.hospitalName },
    jobLocation: {
      "@type": "Place",
      address: {
        "@type": "PostalAddress",
        ...(city && { addressLocality: city.name, addressRegion: city.state }),
        postalCode: job.pincode,
        addressCountry: "IN",
      },
      ...(job.hospGeo && { geo: { "@type": "GeoCoordinates", latitude: job.hospGeo.lat, longitude: job.hospGeo.lng } }),
    },
    ...(job.payscale && {
      baseSalary: { "@type": "MonetaryAmount", currency: "INR", value: { "@type": "QuantitativeValue", description: job.payscale, unitText: "MONTH" } },
    }),
    identifier: { "@type": "PropertyValue", name: BRAND, value: job.id },
    url: external ? (job.applyUrl || job.sourceUrl || canonical) : canonical,
    directApply: !external,
  };
  const crumbs = [
    { name: "Home", url: SITE },
    { name: "Doctor Jobs", url: `${SITE}/browse-jobs` },
    ...(city ? [{ name: `Jobs in ${city.name}`, url: `${SITE}/doctor-jobs-in/${city.slug}` }] : []),
    { name: job.title, url: canonical },
  ];
  const breadcrumbSchema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: c.url })),
  };

  const postedStr = job.createdAtISO ? new Date(job.createdAtISO).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }) : null;
  const requiredStr = job.requiredDateISO ? new Date(job.requiredDateISO).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }) : null;
  const dept = job.department || "general medicine";

  return (
    <div style={{ minHeight: "100vh", background: "#f9f9f9" }}>
      {showSchema && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jobSchema) }} />}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }} />

      <Header />

      <div className="container" style={{ paddingTop: 20, paddingBottom: 40, maxWidth: 800 }}>
        <nav aria-label="Breadcrumb" className="text-small text-muted" style={{ marginBottom: 12 }}>
          <Link href="/">Home</Link> › <Link href="/browse-jobs">Doctor Jobs</Link>
          {city && <> › <Link href={`/doctor-jobs-in/${city.slug}`}>{city.name}</Link></>}
        </nav>

        {expired && (
          <div style={{ padding: 14, background: "#fdecea", border: "1px solid #f5c6cb", borderRadius: 10, marginBottom: 16, color: "#8a1f1f" }}>
            <strong>This opening has expired.</strong> It is no longer accepting applications. See similar open jobs below.
          </div>
        )}
        {external && !expired && (
          <div style={{ padding: 14, background: "#fff8e1", border: "1px solid #ffe082", borderRadius: 10, marginBottom: 16, color: "#6b4e00", fontSize: 14, lineHeight: 1.6 }}>
            This opening was listed by {BRAND} from a public source{job.sourceName ? <> (<strong>{job.sourceName}</strong>)</> : null}.
            {job.verifiedByHospital ? " The hospital has confirmed this listing." : ` ${job.hospitalName} has not verified it on ${BRAND} yet.`}
            {" "}You apply directly with the hospital.
            {job.sourceUrl && (<> <a href={job.sourceUrl} target="_blank" rel="nofollow noopener noreferrer">View original listing ↗</a></>)}
          </div>
        )}
        <h1 style={{ marginBottom: 4 }}>
          {job.title}{city ? ` in ${city.name}` : ""}
        </h1>
        <h2 style={{ fontWeight: 500, fontSize: 20, color: "#555", marginBottom: 16, display: "flex", alignItems: "center", gap: 8 }}>
          {job.hospitalName}
          <MapPinButton job={job} style={{ width: 26, height: 26 }} />
        </h2>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 20px", fontSize: 14, color: "#666", marginBottom: 16 }}>
          {job.hospitalType && <span>🏥 {job.hospitalType}</span>}
          {job.workType && <span>💼 {job.workType}</span>}
          {job.department && <span>🔬 {job.department}</span>}
          {job.pincode && <span>📍 {city ? `${city.name} – ` : "Pincode: "}{job.pincode}</span>}
          {job.payscale && <span style={{ fontWeight: 600, color: "#333" }}>💰 {job.payscale}</span>}
        </div>

        <div style={{ marginBottom: 16 }}>
          <PostedByBadge label={job.postedByLabel || "Doctor"} size="md" />
        </div>

        {job.remarks && (
          <section style={{ marginBottom: 24 }}>
            <h2 style={{ fontSize: 18, marginBottom: 8 }}>Job description</h2>
            <p style={{ fontSize: 15, lineHeight: 1.7, color: "#444", whiteSpace: "pre-line" }}>{job.remarks}</p>
          </section>
        )}

        {/* Auto-generated, crawlable summary built from the posting's own fields */}
        <section style={{ marginBottom: 24 }}>
          <h2 style={{ fontSize: 18, marginBottom: 8 }}>About this opening</h2>
          <p style={{ fontSize: 15, lineHeight: 1.7, color: "#444" }}>
            {job.hospitalName}
            {job.hospitalType ? `, a ${String(job.hospitalType).toLowerCase()}` : ""}
            {city ? ` in ${city.name}, ${city.state}` : ""}, is looking for a {job.title}
            {job.department ? ` in the ${job.department} department` : ""} on a {String(job.workType || "locum").toLowerCase()} basis.
            {job.payscale ? ` The offered compensation is ${job.payscale}.` : ""}
            {requiredStr ? ` The doctor is required from ${requiredStr}.` : ""}
            {postedStr ? ` Posted on ${postedStr}.` : ""}
          </p>
          <p style={{ fontSize: 15, lineHeight: 1.7, color: "#444" }}>
            {BRAND} connects verified doctors with hospitals and clinics across India for {dept} locum, part-time and full-time duties.
            {external ? "Browse more " : "Create a free profile to apply directly"}{city && !external ? ", or browse more " : ""}
            {city ? <Link href={`/doctor-jobs-in/${city.slug}`}>doctor jobs in {city.name}</Link> : external ? <Link href="/browse-jobs">doctor jobs across India</Link> : null}
            .
          </p>

          <h3 style={{ fontSize: 16, margin: "16px 0 8px" }}>Quick facts</h3>
          <dl style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "6px 16px", fontSize: 14, margin: 0 }}>
            <dt className="text-muted">Role</dt><dd style={{ margin: 0 }}>{job.title}</dd>
            {job.department && (<><dt className="text-muted">Specialty</dt><dd style={{ margin: 0 }}>{job.department}</dd></>)}
            {job.workType && (<><dt className="text-muted">Job type</dt><dd style={{ margin: 0 }}>{job.workType}</dd></>)}
            <dt className="text-muted">Employer</dt><dd style={{ margin: 0 }}>{job.hospitalName}</dd>
            {city && (<><dt className="text-muted">Location</dt><dd style={{ margin: 0 }}>{city.name}, {city.state} ({job.pincode})</dd></>)}
            {job.payscale && (<><dt className="text-muted">Pay</dt><dd style={{ margin: 0 }}>{job.payscale}</dd></>)}
            {requiredStr && (<><dt className="text-muted">Required from</dt><dd style={{ margin: 0 }}>{requiredStr}</dd></>)}
          </dl>
        </section>

        {expired ? null : external ? (
          <div style={{ marginTop: 24 }}>
            <ExternalApplyButton job={job} showNotice />
          </div>
        ) : (
          <JobDetailClient job={job} />
        )}

        <RelatedJobs cityName={city?.name ?? null} citySlug={city?.slug ?? null} jobs={related} nextJob={nextJob} />
      </div>
    </div>
  );
}
