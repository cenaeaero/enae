// Utilidades compartidas del Área académica (formato y descarga de documentos).

import { makeZip, safeName, type ZipFile } from "@/lib/zip";
import type { DiplomaData } from "@/lib/diploma-pdf";

const TZ = "America/Santiago";

export function fmtDate(d?: string | null): string {
  if (!d) return "—";
  // Una fecha sin hora ("2026-03-12") es ese día, no la medianoche UTC
  const dt = new Date(/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d}T12:00:00-04:00` : d);
  if (isNaN(dt.getTime())) return "—";
  return dt.toLocaleDateString("es-CL", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" });
}

export function periodo(inicio?: string | null, termino?: string | null): string {
  const a = fmtDate(inicio);
  const b = fmtDate(termino);
  if (a === "—" && b === "—") return "—";
  if (b === "—" || a === b) return a;
  if (a === "—") return b;
  return `${a} – ${b}`;
}

/** Texto en minúsculas y sin acentos, para buscar. */
export const norm = (s: unknown) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export const nota = (n: number | null | undefined) => (n == null ? "—" : `${Math.round(Number(n) * 10) / 10}%`.replace(".", ","));

type ClaseAsistencia = { date: string | null; status: string };

export function resultado(r: { grade_status?: string | null; status: string; clases?: ClaseAsistencia[] }): { label: string; cls: string } {
  if (r.grade_status === "approved") return { label: "Aprobado", cls: "bg-green-100 text-green-800" };
  if (r.grade_status === "failed") return { label: "Reprobado", cls: "bg-red-100 text-red-700" };
  if (r.status === "completed") return { label: "Completado", cls: "bg-green-100 text-green-800" };
  // Inscripción aún "confirmada" pero todas sus sesiones ya pasaron: el curso
  // terminó para este alumno, así que no corresponde mostrarlo "en curso".
  const clases = r.clases || [];
  if (r.status === "confirmed" && clases.length > 0 && clases.every((c) => c.date && new Date(c.date).getTime() < Date.now())) {
    const conLista = clases.filter((c) => c.status !== "unmarked");
    if (conLista.length > 0 && !conLista.some((c) => asistio(c.status))) return { label: "No asistió", cls: "bg-red-100 text-red-700" };
    return { label: "No finalizó", cls: "bg-amber-100 text-amber-800" };
  }
  if (r.status === "confirmed") return { label: "En curso", cls: "bg-blue-100 text-blue-800" };
  if (r.status === "pending") return { label: "Pendiente", cls: "bg-yellow-100 text-yellow-800" };
  if (r.status === "rejected") return { label: "Rechazado", cls: "bg-gray-100 text-gray-600" };
  if (r.status === "cancelled") return { label: "Anulado", cls: "bg-gray-100 text-gray-600" };
  return { label: r.status, cls: "bg-gray-100 text-gray-600" };
}

export const ASISTENCIA: Record<string, { mark: string; label: string; cls: string }> = {
  present: { mark: "✓", label: "Presente", cls: "text-green-700" },
  late: { mark: "✓*", label: "Atrasado", cls: "text-amber-700" },
  excused: { mark: "J", label: "Justificado", cls: "text-gray-600" },
  absent: { mark: "✗", label: "Ausente", cls: "text-red-600" },
  unmarked: { mark: "s/r", label: "Sin registro de asistencia", cls: "text-gray-400 font-normal" },
};
export function asistio(status: string) {
  return status === "present" || status === "late";
}

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export async function diplomaPdf(d: DiplomaData): Promise<ArrayBuffer> {
  const { generateDiplomaPDF } = await import("@/lib/diploma-pdf");
  return (await generateDiplomaPDF(d)).output("arraybuffer");
}

export async function certificadoPdf(registrationId: string): Promise<ArrayBuffer> {
  const res = await fetch(`/api/certificado-dgac?registration_id=${registrationId}&skip_grade_check=true`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Error ${res.status}`);
  }
  return res.arrayBuffer();
}

export function openPdf(data: ArrayBuffer) {
  const url = URL.createObjectURL(new Blob([data], { type: "application/pdf" }));
  window.open(url, "_blank");
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export type DocJob = {
  /** Carpeta dentro del ZIP (por ejemplo, el curso) */
  folder: string;
  /** "Apellido Nombre", para el nombre del archivo */
  person: string;
  registrationId: string;
  diploma: DiplomaData | null;
  /** El curso entrega certificado y el alumno ya puede recibirlo */
  certificate: boolean;
};

/** Genera diplomas y certificados y los empaqueta. Lo que no se pudo generar queda anotado en el ZIP. */
export async function zipDocumentos(
  jobs: DocJob[],
  extra: ZipFile[],
  onProgress: (done: number, total: number) => void,
): Promise<{ blob: Blob; count: number; skipped: string[] }> {
  const files: ZipFile[] = [];
  const skipped: string[] = [];
  let done = 0;
  for (const j of jobs) {
    const base = `${safeName(j.folder)}/`;
    if (j.diploma) {
      try {
        files.push({ name: `${base}Diploma - ${safeName(j.person)}.pdf`, data: await diplomaPdf(j.diploma) });
      } catch {
        skipped.push(`Diploma · ${j.person} · ${j.folder}: no se pudo generar`);
      }
    }
    if (j.certificate) {
      try {
        files.push({ name: `${base}Certificado - ${safeName(j.person)}.pdf`, data: await certificadoPdf(j.registrationId) });
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } catch (e: any) {
        skipped.push(`Certificado · ${j.person} · ${j.folder}: ${e?.message || "no disponible"}`);
      }
    }
    onProgress(++done, jobs.length);
  }
  const count = files.length;
  if (skipped.length) files.push({ name: "Documentos no incluidos.txt", data: skipped.join("\r\n") });
  return { blob: makeZip([...files, ...extra]), count, skipped };
}

/** Deja la selección en la URL sin recargar la página. */
export function setQuery(params: Record<string, string | string[] | null>) {
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.delete(k);
    if (Array.isArray(v)) v.forEach((x) => url.searchParams.append(k, x));
    else if (v) url.searchParams.set(k, v);
  }
  window.history.replaceState(null, "", url);
}
