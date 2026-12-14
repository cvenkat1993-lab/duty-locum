// src/lib/jobSlug.ts
// SEO-friendly job URLs:  /jobs/{title}-{department}-{hospital}-{city}-{firestoreId}
// The Firestore ID is always the LAST segment, so lookups stay exact.

export const CITY_BY_PINCODE: Record<string, { slug: string; name: string; state: string }> = {
  "600": { slug: "chennai", name: "Chennai", state: "Tamil Nadu" },
  "400": { slug: "mumbai", name: "Mumbai", state: "Maharashtra" },
  "560": { slug: "bangalore", name: "Bangalore", state: "Karnataka" },
  "500": { slug: "hyderabad", name: "Hyderabad", state: "Telangana" },
  "110": { slug: "delhi", name: "Delhi", state: "Delhi" },
  "411": { slug: "pune", name: "Pune", state: "Maharashtra" },
  "700": { slug: "kolkata", name: "Kolkata", state: "West Bengal" },
  "380": { slug: "ahmedabad", name: "Ahmedabad", state: "Gujarat" },
  "641": { slug: "coimbatore", name: "Coimbatore", state: "Tamil Nadu" },
  "682": { slug: "kochi", name: "Kochi", state: "Kerala" },
};

export function getCityFromPincode(pincode?: string) {
  if (!pincode) return null;
  return CITY_BY_PINCODE[String(pincode).trim().slice(0, 3)] || null;
}

export function pincodePrefixesFor(slug: string): string[] {
  return Object.entries(CITY_BY_PINCODE).filter(([, c]) => c.slug === slug).map(([p]) => p);
}

export function slugify(text: string): string {
  return (text || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Slug text without the ID, capped for sane URL length. */
export function jobSlugText(job: { title?: string; department?: string; hospitalName?: string; pincode?: string }): string {
  const city = getCityFromPincode(job.pincode);
  const parts = [job.title, job.department, job.hospitalName, city?.name]
    .filter(Boolean)
    .map((p) => slugify(String(p)));
  // drop duplicate words across parts (e.g. title already contains department)
  const seen = new Set<string>();
  const words = parts.join("-").split("-").filter((w) => w && !seen.has(w) && seen.add(w));
  return words.join("-").slice(0, 80).replace(/-+$/g, "");
}

/** Canonical path for a job, e.g. /jobs/locum-cardiologist-cardiology-apollo-hospitals-chennai-WInmbo... */
export function jobPath(job: { id: string; title?: string; department?: string; hospitalName?: string; pincode?: string }): string {
  const text = jobSlugText(job);
  return text ? `/jobs/${text}-${job.id}` : `/jobs/${job.id}`;
}

/** Firestore auto-IDs are 20 chars [A-Za-z0-9]. Slug's last dash-segment is the ID. */
export function extractJobId(slugOrId: string): string {
  const decoded = decodeURIComponent(slugOrId);
  const last = decoded.split("-").pop() || decoded;
  return last;
}
