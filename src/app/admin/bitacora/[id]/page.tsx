"use client";

import { use, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";

// Bitácora del alumno: ficha personal + historial cronológico, imprimible a PDF.
// Usa la ficha consolidada que ya entrega /api/admin/alumno/[id].

type Any = Record<string, any>;
type Event = { date: string; kind: string; text: string; detail?: string; internal?: boolean };

const TZ = "America/Santiago";
const fmtDate = (d?: string | null) => {
  if (!d) return "—";
  // Fechas sin hora (YYYY-MM-DD) no se desplazan por zona horaria
  const date = /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00`) : new Date(d);
  return isNaN(date.getTime()) ? "—" : date.toLocaleDateString("es-CL", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" });
};
const STATUS: Record<string, string> = { pending: "Pendiente", confirmed: "En curso", completed: "Completado", cancelled: "Anulada", rejected: "Rechazada" };
const RESULT: Record<string, string> = { approved: "Aprobado", failed: "Reprobado", pending: "Pendiente" };
const ATT: Record<string, string> = { present: "Presente", late: "Atrasado", absent: "Ausente", excused: "Justificado" };
const KIND_COLOR: Record<string, string> = {
  Inscripción: "bg-blue-100 text-blue-800", Asistencia: "bg-emerald-100 text-emerald-800", Nota: "bg-amber-100 text-amber-800",
  Examen: "bg-purple-100 text-purple-800", Pago: "bg-teal-100 text-teal-800", Diploma: "bg-yellow-100 text-yellow-800",
  Práctica: "bg-orange-100 text-orange-800", DGAC: "bg-sky-100 text-sky-800", Encuesta: "bg-gray-100 text-gray-700",
  Anotación: "bg-rose-100 text-rose-800", Egreso: "bg-indigo-100 text-indigo-800",
};

export default function BitacoraAlumno({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [data, setData] = useState<Any | null>(null);
  const [error, setError] = useState("");
  const [withNotes, setWithNotes] = useState(false);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/alumno/${id}`);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) setError(json.error || "No se pudo cargar la ficha");
    else setData(json);
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const regs: Any[] = useMemo(() => data?.registrations || [], [data]);
  const courseOf = useCallback((regId: string) => regs.find((r) => r.id === regId)?.courses?.title || "curso", [regs]);

  const events = useMemo<Event[]>(() => {
    if (!data) return [];
    const ev: Event[] = [];
    const add = (date: string | null | undefined, kind: string, text: string, detail?: string, internal?: boolean) => {
      if (date) ev.push({ date, kind, text, detail, internal });
    };
    for (const r of regs) {
      const c = r.courses?.title || "curso";
      add(r.created_at, "Inscripción", `Inscripción en ${c}`, [r.courses?.code, r.delivery_mode, r.organization].filter(Boolean).join(" · "));
      add(r.completed_at, "Inscripción", `Curso completado: ${c}`, r.final_score != null ? `Nota final ${r.final_score}% · ${RESULT[r.grade_status] || "sin resultado"}` : undefined);
      add(r.alumni_at, "Egreso", `Egresado de ${c}`);
    }
    for (const [regId, list] of Object.entries<Any[]>(data.gradesByReg || {})) {
      for (const g of list) add(g.graded_at, "Nota", `${g.grade_items?.name || "Evaluación"}: ${g.score ?? "—"}%`, [courseOf(regId), g.comments].filter(Boolean).join(" · "));
    }
    for (const a of data.attendance || []) {
      const cls = a.synchronous_classes || {};
      add(cls.starts_at || cls.scheduled_at, "Asistencia", `${ATT[a.status] || a.status} en clase: ${cls.title || "clase sincrónica"}`, [courseOf(a.registration_id), a.notes].filter(Boolean).join(" · "));
    }
    for (const t of data.examAttempts || []) {
      if (t.status === "completed") add(t.completed_at, "Examen", `Examen rendido (intento ${t.attempt_number ?? 1}): ${t.score ?? "—"}%`, courseOf(t.registration_id));
    }
    for (const p of data.payments || []) {
      add(p.created_at, "Pago", `Pago ${p.status === "approved" ? "aprobado" : p.status === "pending" ? "pendiente" : p.status}: $${Number(p.amount || 0).toLocaleString("es-CL")} ${p.currency || ""}`.trim(), courseOf(p.registration_id));
    }
    for (const d of data.diplomas || []) add(d.issued_date, "Diploma", `Diploma emitido: ${d.course_title}`, `Código ${d.verification_code} · ${d.final_score}%`);
    for (const [regId, list] of Object.entries<Any[]>(data.practicesByReg || {})) {
      for (const a of list) add(a.scheduled_date, "Práctica", `Práctica ${a.status === "completed" ? "realizada" : "programada"}${a.city ? ` en ${a.city}` : ""}`, [courseOf(regId), a.location_name, a.evaluation?.pre_solo_result].filter(Boolean).join(" · "));
    }
    for (const [regId, p] of Object.entries<Any>(data.dgacByReg || {})) {
      add(p.exam_datetime, "DGAC", "Examen DGAC programado", [courseOf(regId), p.exam_unit_city].filter(Boolean).join(" · "));
      if (p.dgac_credential_number) add(p.updated_at || p.created_at, "DGAC", `Credencial DGAC N° ${p.dgac_credential_number}`, courseOf(regId));
    }
    for (const s of data.surveys || []) add(s.created_at, "Encuesta", "Encuesta respondida", [courseOf(s.registration_id), s.module_name].filter(Boolean).join(" · "));
    for (const n of data.notes || []) add(n.created_at, "Anotación", n.body, n.author_email, true);
    return ev.sort((a, b) => b.date.localeCompare(a.date));
  }, [data, regs, courseOf]);

  async function addNote() {
    if (!note.trim()) return;
    setSaving(true);
    const res = await fetch("/api/admin/student-notes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profile_id: id, body: note.trim() }),
    });
    setSaving(false);
    if (res.ok) { setNote(""); load(); } else alert("No se pudo guardar la anotación");
  }

  if (error) return <div className="p-8 text-red-600">{error}</div>;
  if (!data) return <div className="p-8 text-gray-500">Cargando ficha…</div>;

  const p: Any = data.profile;
  const fullName = `${p.first_name || ""} ${p.last_name || ""}`.trim();
  const company = p.companies?.name || p.organization || regs.find((r) => r.organization)?.organization || "—";
  const address = [p.address, p.city, p.state, p.country].filter(Boolean).join(", ") || "—";
  const attByReg = (regId: string) => {
    const mine = (data.attendance || []).filter((a: Any) => a.registration_id === regId);
    if (!mine.length) return "—";
    const ok = mine.filter((a: Any) => a.status === "present" || a.status === "late").length;
    return `${ok}/${mine.length} (${Math.round((ok / mine.length) * 100)}%)`;
  };
  const shown = events.filter((e) => withNotes || !e.internal);
  const Field = ({ label, value }: { label: string; value: React.ReactNode }) => (
    <div className="py-1.5 border-b border-gray-100">
      <dt className="text-[11px] uppercase tracking-wide text-gray-500">{label}</dt>
      <dd className="text-sm text-gray-900 break-words">{value || "—"}</dd>
    </div>
  );

  return (
    <div className="max-w-5xl mx-auto">
      {/* Barra de acciones (no se imprime) */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4 print:hidden">
        <Link href="/admin/bitacora" className="text-sm text-[#0072CE] hover:underline">← Buscar otro alumno</Link>
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-1.5 text-sm text-gray-700">
            <input type="checkbox" checked={withNotes} onChange={(e) => setWithNotes(e.target.checked)} />
            Incluir anotaciones internas
          </label>
          <Link href={`/admin/registros/${id}`} className="text-sm text-[#0072CE] hover:underline">Editar datos del alumno</Link>
          <button onClick={() => window.print()} className="px-4 py-2 text-sm rounded-lg bg-[#003366] text-white hover:bg-[#004B87]">
            Descargar ficha (PDF)
          </button>
        </div>
      </div>

      <article className="bg-white rounded-xl border border-gray-200 p-6 sm:p-8 print:border-0 print:rounded-none print:p-0 text-gray-900">
        <header className="flex items-start justify-between gap-4 border-b-2 border-[#003366] pb-4 mb-5">
          <div>
            <p className="text-xs uppercase tracking-widest text-gray-500">ENAE · Escuela de Navegación Aérea</p>
            <h1 className="text-2xl font-bold text-[#003366]">Ficha personal del alumno</h1>
            <p className="text-lg font-semibold mt-1">{fullName}</p>
          </div>
          <div className="text-right text-xs text-gray-500 shrink-0">
            <p>Emitida el {fmtDate(new Date().toISOString())}</p>
            {p.folio_enae && <p className="text-sm font-semibold text-gray-800">Folio ENAE {p.folio_enae}</p>}
          </div>
        </header>

        <section className="mb-6">
          <h2 className="text-sm font-bold uppercase tracking-wide text-[#003366] mb-2">Datos personales</h2>
          <dl className="grid grid-cols-2 md:grid-cols-3 gap-x-6">
            <Field label="Nombre completo" value={fullName} />
            <Field label="RUT / documento" value={p.rut} />
            <Field label="Correo" value={p.email} />
            <Field label="Teléfono" value={[p.phone, p.secondary_phone].filter(Boolean).join(" · ")} />
            <Field label="Cargo" value={p.job_title} />
            <Field label="Empresa / organización" value={company} />
            <Field label="Dirección" value={address} />
            <Field label="Alumno desde" value={fmtDate(p.created_at)} />
            <Field label="Último acceso a la plataforma" value={data.accessSummary?.lastAccess ? `${fmtDate(data.accessSummary.lastAccess)} (${data.accessSummary.totalAccess} accesos)` : "—"} />
          </dl>
        </section>

        <section className="mb-6">
          <h2 className="text-sm font-bold uppercase tracking-wide text-[#003366] mb-2">Historial académico</h2>
          {regs.length === 0 ? <p className="text-sm text-gray-500">Sin inscripciones.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-[#003366] text-white text-left text-xs">
                    {["Curso", "Código", "Estado", "Inscripción", "Término", "Asistencia", "Nota final", "Resultado", "Diploma"].map((h) => <th key={h} className="px-2 py-1.5 font-semibold">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {regs.map((r) => (
                    <tr key={r.id} className="border-b border-gray-200 align-top">
                      <td className="px-2 py-1.5">{r.courses?.title || "—"}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{r.courses?.code || "—"}</td>
                      <td className="px-2 py-1.5">{STATUS[r.status] || r.status}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{fmtDate(r.created_at)}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{fmtDate(r.completed_at)}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{attByReg(r.id)}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{r.final_score != null ? `${r.final_score}%` : "—"}</td>
                      <td className="px-2 py-1.5">{RESULT[r.grade_status] || "—"}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap font-mono text-xs">{(data.diplomas || []).find((d: Any) => d.registration_id === r.id)?.verification_code || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section>
          <h2 className="text-sm font-bold uppercase tracking-wide text-[#003366] mb-2">Bitácora ({shown.length} registros)</h2>
          {shown.length === 0 ? <p className="text-sm text-gray-500">Sin registros todavía.</p> : (
            <ol className="text-sm">
              {shown.map((e, i) => (
                <li key={i} className="flex gap-3 py-1.5 border-b border-gray-100 break-inside-avoid">
                  <span className="w-20 shrink-0 text-gray-500 tabular-nums">{fmtDate(e.date)}</span>
                  <span className={`shrink-0 self-start text-[10px] font-semibold px-1.5 py-0.5 rounded ${KIND_COLOR[e.kind] || "bg-gray-100 text-gray-700"}`}>{e.kind}</span>
                  <span className="min-w-0">
                    <span className="text-gray-900 whitespace-pre-wrap">{e.text}</span>
                    {e.detail && <span className="block text-xs text-gray-500">{e.detail}</span>}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </article>

      {/* Nueva anotación (no se imprime) */}
      <div className="bg-white rounded-xl border border-gray-200 p-5 mt-5 print:hidden">
        <h2 className="font-semibold text-gray-800 mb-1">Agregar anotación a la bitácora</h2>
        <p className="text-xs text-gray-500 mb-2">Las anotaciones son internas: solo aparecen en la ficha descargada si marcas «Incluir anotaciones internas».</p>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="Ej.: Se reprograma práctica por condiciones meteorológicas." className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
        <button onClick={addNote} disabled={saving || !note.trim()} className="mt-2 px-4 py-2 text-sm rounded-lg bg-[#0072CE] text-white hover:bg-[#005fa8] disabled:opacity-50">
          {saving ? "Guardando…" : "Guardar anotación"}
        </button>
      </div>
    </div>
  );
}
