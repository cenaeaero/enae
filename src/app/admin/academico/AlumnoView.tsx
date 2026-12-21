"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { DiplomaData } from "@/lib/diploma-pdf";
import { safeName } from "@/lib/zip";
import {
  ASISTENCIA, asistio, certificadoPdf, diplomaPdf, fmtDate, norm, nota, openPdf, periodo, resultado, saveBlob,
  zipDocumentos, type DocJob,
} from "./shared";

type Listado = {
  id: string; first_name: string; last_name: string; email: string; rut: string | null;
  organization: string | null; role: string; total_courses: number; completed_courses: number;
};
/* eslint-disable @typescript-eslint/no-explicit-any */
type Dossier = {
  profile: any; registrations: any[]; diplomas: (DiplomaData & { id: string; registration_id: string })[];
  attendance: any[]; dgacByReg: Record<string, any>; practicesByReg: Record<string, any[]>;
  accessSummary: { lastAccess: string | null; totalAccess: number };
};

const puedeCertificado = (r: any) => r.courses?.has_dgac_certificate === true && (r.grade_status === "approved" || r.is_alumni || r.status === "completed");

export default function AlumnoView({ alumnoId, onSelect }: { alumnoId: string | null; onSelect: (id: string | null) => void }) {
  const [alumnos, setAlumnos] = useState<Listado[] | null>(null);
  const [listError, setListError] = useState("");
  const [q, setQ] = useState("");
  const [dossier, setDossier] = useState<Dossier | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [aviso, setAviso] = useState("");

  useEffect(() => {
    fetch("/api/admin/alumnos-listado")
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok) setListError(json.error || "No se pudo cargar el listado de alumnos");
        else setAlumnos(json.alumnos || []);
      })
      .catch(() => setListError("Error de conexión"));
  }, []);

  useEffect(() => {
    setAviso("");
    setError("");
    if (!alumnoId) { setDossier(null); return; }
    let cancelled = false;
    setLoading(true);
    fetch(`/api/admin/alumno/${alumnoId}`)
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) { setError(json.error || "No se pudo cargar el alumno"); setDossier(null); } else setDossier(json);
      })
      .catch(() => { if (!cancelled) setError("Error de conexión"); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [alumnoId]);

  const matches = useMemo(() => {
    const tokens = norm(q).split(/\s+/).filter(Boolean);
    if (!alumnos || tokens.length === 0) return [];
    return alumnos
      .filter((a) => { const hay = norm(`${a.first_name} ${a.last_name} ${a.rut || ""} ${(a.rut || "").replace(/[.\-]/g, "")} ${a.email} ${a.organization || ""}`); return tokens.every((t) => hay.includes(t)); })
      .slice(0, 30);
  }, [alumnos, q]);

  // Historial: cada inscripción con sus fechas, sesiones y documentos
  const historial = useMemo(() => {
    if (!dossier) return [];
    return dossier.registrations.map((r) => {
      const clases = (dossier.attendance || [])
        .filter((a) => a.registration_id === r.id)
        .map((a) => { const c = Array.isArray(a.synchronous_classes) ? a.synchronous_classes[0] : a.synchronous_classes; return { title: c?.title || "Clase", date: c?.starts_at || c?.scheduled_at || null, status: (a.status === "absent" && !a.marked_at ? "unmarked" : a.status) as string }; })
        .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
      const diploma = dossier.diplomas.find((d) => d.registration_id === r.id) || null;
      const fechas = clases.map((c) => c.date).filter(Boolean);
      const inicio = r.theoretical_start || fechas[0] || r.created_at;
      const termino = r.practical_end || r.completed_at || diploma?.issued_date || fechas[fechas.length - 1] || null;
      return { r, clases, diploma, inicio, termino, dgac: dossier.dgacByReg?.[r.id] || null, practicas: dossier.practicesByReg?.[r.id] || [] };
    }).sort((a, b) => String(b.inicio || "").slice(0, 10).localeCompare(String(a.inicio || "").slice(0, 10)));
  }, [dossier]);

  const p = dossier?.profile;
  const persona = p ? `${p.last_name || ""} ${p.first_name || ""}`.trim() || p.email : "";

  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key);
    setAviso("");
    try { await fn(); } catch (e: any) { setAviso(e?.message || "No se pudo generar el documento"); } finally { setBusy(""); }
  }
  const pdfName = (tipo: string, r: any) => `${tipo} - ${safeName(persona)} - ${safeName(r.courses?.code || r.courses?.title || "curso")}.pdf`;
  const guardar = (data: ArrayBuffer, name: string) => saveBlob(new Blob([data], { type: "application/pdf" }), name);

  async function informe(detalle: boolean) {
    const { descargarInformeAcademico } = await import("@/lib/informe-academico-pdf");
    await descargarInformeAcademico(dossier, { detalle });
  }
  async function apendice(regId: string) {
    const res = await fetch(`/api/apendice-c/download?registration_id=${regId}`);
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.url) throw new Error("El alumno aún no ha subido el Apéndice C firmado.");
    window.open(json.url, "_blank");
  }
  async function todo() {
    const jobs: DocJob[] = historial
      .filter((h) => h.diploma || puedeCertificado(h.r))
      .map((h) => ({ folder: h.r.courses?.title || "Curso", person: persona, registrationId: h.r.id, diploma: h.diploma, certificate: puedeCertificado(h.r) }));
    if (jobs.length === 0) throw new Error("Este alumno todavía no tiene diplomas ni certificados emitidos.");
    const { blob, count, skipped } = await zipDocumentos(jobs, [], (d, t) => setBusy(`zip ${d}/${t}`));
    saveBlob(blob, `Documentos ${safeName(persona)}.zip`);
    setAviso(`${count} documento(s) descargados.${skipped.length ? ` ${skipped.length} no se pudieron generar; el detalle va dentro del ZIP.` : ""}`);
  }

  const btn = "px-3 py-2 text-sm rounded-lg font-medium disabled:opacity-50";
  const link = "text-[#0072CE] hover:underline disabled:opacity-50";

  return (
    <div>
      <section className="print:hidden bg-white rounded-xl border border-gray-200 p-4">
        <label className="block text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1.5" htmlFor="buscar-alumno">Alumno</label>
        <input
          id="buscar-alumno" type="search" value={q} onChange={(e) => setQ(e.target.value)}
          placeholder="Busca por nombre, RUT, correo o empresa"
          className="w-full sm:max-w-lg border border-gray-300 rounded-lg px-3 py-2 text-sm"
        />
        {listError && <p className="text-sm text-red-600 mt-2">{listError}</p>}
        {!alumnos && !listError && <p className="text-xs text-gray-500 mt-2">Cargando listado de alumnos…</p>}
        {q && alumnos && matches.length === 0 && <p className="text-sm text-gray-500 mt-2">Ningún alumno coincide con «{q}».</p>}
        {matches.length > 0 && (
          <ul className="mt-2 divide-y divide-gray-100 border border-gray-200 rounded-lg max-h-80 overflow-auto">
            {matches.map((a) => (
              <li key={a.id}>
                <button onClick={() => { onSelect(a.id); setQ(""); }} className="w-full text-left px-3 py-2 hover:bg-blue-50 flex flex-wrap items-baseline gap-x-3">
                  <span className="text-sm font-medium text-gray-900">{a.last_name}, {a.first_name}</span>
                  <span className="text-xs text-gray-500">{[a.rut, a.organization, a.email].filter(Boolean).join(" · ")}</span>
                  <span className="text-xs text-gray-400 ml-auto">{a.total_courses} curso(s)</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {loading && <p className="text-sm text-gray-500 mt-4">Cargando expediente…</p>}
      {error && <p className="text-sm text-red-600 mt-4">{error}</p>}
      {!alumnoId && !q && <p className="text-sm text-gray-500 mt-4">Busca un alumno para ver su historial y descargar sus documentos.</p>}

      {dossier && p && !loading && (
        <article className="mt-4 bg-white rounded-xl border border-gray-200 p-5 sm:p-7 print:border-0 print:p-0 text-gray-900">
          <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#003366] pb-4">
            <div>
              <p className="text-xs uppercase tracking-widest text-gray-500">Expediente académico</p>
              <h2 className="text-xl font-bold text-[#003366]">{p.first_name} {p.last_name}</h2>
              <p className="text-sm text-gray-700 mt-0.5">
                {[p.rut && `RUT ${p.rut}`, p.folio_enae && `Folio ${p.folio_enae}`, p.companies?.name || p.organization].filter(Boolean).join(" · ") || "Sin RUT ni empresa registrados"}
              </p>
              <p className="text-xs text-gray-500">{[p.email, p.phone].filter(Boolean).join(" · ")}</p>
            </div>
            <div className="print:hidden flex flex-wrap gap-2">
              <button onClick={() => run("informe", () => informe(false))} disabled={!!busy} className={`${btn} bg-[#003366] text-white hover:bg-[#004B87]`}>{busy === "informe" ? "Generando…" : "Informe académico (PDF)"}</button>
              <button onClick={() => run("zip", todo)} disabled={!!busy} className={`${btn} border border-[#003366] text-[#003366] hover:bg-blue-50`}>{busy.startsWith("zip") ? `Preparando… ${busy.slice(4)}` : "Todos sus documentos (ZIP)"}</button>
              <Link href={`/admin/registros/${p.id}`} className={`${btn} border border-gray-300 text-gray-700 hover:bg-gray-50`}>Ficha completa</Link>
            </div>
          </header>
          {aviso && <p role="status" className="print:hidden mt-3 text-sm bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2">{aviso}</p>}

          <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
            {[
              ["Cursos", historial.length],
              ["Aprobados", historial.filter((h) => h.r.grade_status === "approved").length],
              ["Diplomas", dossier.diplomas.length],
              ["Último acceso", fmtDate(dossier.accessSummary?.lastAccess)],
            ].map(([label, value]) => (
              <div key={label} className="border border-gray-200 rounded-lg px-2 py-2.5">
                <p className="text-xl font-bold text-[#003366]">{value}</p>
                <p className="text-[11px] text-gray-500">{label}</p>
              </div>
            ))}
          </div>

          <h3 className="text-sm font-bold uppercase tracking-wide text-[#003366] mt-6 mb-2">Historial de capacitaciones</h3>
          {historial.length === 0 && <p className="text-sm text-gray-500">Este alumno no tiene inscripciones.</p>}
          <ol className="space-y-3">
            {historial.map(({ r, clases, diploma, inicio, termino, dgac, practicas }) => {
              const res = resultado({ ...r, clases });
              const evaluadas = practicas.filter((a) => a.evaluation?.status === "completed");
              return (
                <li key={r.id} className="border border-gray-200 rounded-lg p-4 break-inside-avoid">
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                    <div>
                      <p className="font-semibold text-gray-900">{r.courses?.title || "Curso"}{r.courses?.code ? ` (${r.courses.code})` : ""}</p>
                      <p className="text-xs text-gray-600">
                        {[periodo(inicio, termino), r.sessions?.dates, r.delivery_mode || r.courses?.modality, r.courses?.duration, r.organization].filter((x) => x && x !== "—").join(" · ")}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 text-sm">
                      {r.final_score != null && <span className="font-semibold">{nota(r.final_score)}</span>}
                      <span className={`text-xs rounded px-2 py-0.5 ${res.cls}`}>{res.label}</span>
                    </div>
                  </div>

                  {clases.length > 0 && (
                    <div className="mt-2 text-xs">
                      <span className="text-gray-500">Sesiones ({clases.filter((c) => asistio(c.status)).length} de {clases.length}): </span>
                      {clases.map((c, i) => {
                        const m = ASISTENCIA[c.status];
                        return <span key={i} className="inline-block mr-3" title={c.title}><span className={`font-semibold ${m?.cls || ""}`}>{m?.mark || "·"}</span> {fmtDate(c.date)} <span className="text-gray-500">{m?.label || c.status}</span></span>;
                      })}
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm print:hidden">
                    <span className="text-xs text-gray-500">Documentos:</span>
                    {diploma && (
                      <>
                        <button className={link} disabled={!!busy} onClick={() => run(`d-${r.id}`, async () => guardar(await diplomaPdf(diploma), pdfName("Diploma", r)))}>{busy === `d-${r.id}` ? "Generando…" : "Descargar diploma"}</button>
                        <button className={link} disabled={!!busy} onClick={() => run(`v-${r.id}`, async () => openPdf(await diplomaPdf(diploma)))}>Ver</button>
                      </>
                    )}
                    {puedeCertificado(r) && <button className={link} disabled={!!busy} onClick={() => run(`c-${r.id}`, async () => guardar(await certificadoPdf(r.id), pdfName("Certificado", r)))}>{busy === `c-${r.id}` ? "Generando…" : "Descargar certificado"}</button>}
                    {dgac?.apendice_c && <button className={link} disabled={!!busy} onClick={() => run(`a-${r.id}`, () => apendice(r.id))}>Apéndice C</button>}
                    {evaluadas.map((a, i) => <a key={a.id} className={link} href={`/api/practica-evaluacion-pdf?assignment_id=${a.id}`} target="_blank" rel="noopener">Evaluación práctica{evaluadas.length > 1 ? ` ${i + 1}` : ""}</a>)}
                    {!diploma && !puedeCertificado(r) && !dgac?.apendice_c && evaluadas.length === 0 && <span className="text-xs text-gray-400">Sin documentos emitidos todavía</span>}
                  </div>
                  {diploma && <p className="mt-1 text-[11px] text-gray-500">Diploma {diploma.verification_code}, emitido el {fmtDate(diploma.issued_date)}</p>}
                </li>
              );
            })}
          </ol>
        </article>
      )}
    </div>
  );
}
