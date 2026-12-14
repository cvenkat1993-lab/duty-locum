// src/components/RelatedJobs.tsx  (server component)
import Link from "next/link";
import { jobPath } from "@/lib/jobSlug";

interface Props {
  cityName: string | null;
  citySlug: string | null;
  jobs: any[];
  nextJob: any | null;
}

export default function RelatedJobs({ cityName, citySlug, jobs, nextJob }: Props) {
  if (!jobs.length && !nextJob) return null;
  return (
    <section style={{ marginTop: 40 }}>
      {nextJob && (
        <div className="card" style={{ padding: 16, marginBottom: 24 }}>
          <div className="text-small text-muted" style={{ marginBottom: 4 }}>Next job</div>
          <Link href={jobPath(nextJob)} style={{ fontWeight: 600, fontSize: 17 }}>
            {nextJob.title} at {nextJob.hospitalName} →
          </Link>
        </div>
      )}
      {jobs.length > 0 && (
        <>
          <h2 style={{ fontSize: 20, marginBottom: 12 }}>
            {cityName ? `More doctor jobs in ${cityName}` : "More doctor jobs"}
          </h2>
          <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 10 }}>
            {jobs.map((j) => (
              <li key={j.id}>
                <Link href={jobPath(j)} style={{ textDecoration: "none", color: "inherit" }}>
                  <div className="card" style={{ padding: 14 }}>
                    <div style={{ fontWeight: 600 }}>{j.title}</div>
                    <div className="text-small text-muted">
                      {j.hospitalName}
                      {j.department ? ` · ${j.department}` : ""}
                      {j.workType ? ` · ${j.workType}` : ""}
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          {citySlug && (
            <p style={{ marginTop: 14 }}>
              <Link href={`/doctor-jobs-in/${citySlug}`}>View all doctor jobs in {cityName} →</Link>
            </p>
          )}
        </>
      )}
    </section>
  );
}
