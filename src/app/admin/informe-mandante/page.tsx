"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { RICH_CLASS, descriptionToDisplayHtml } from "@/lib/rich-text";

// Informe al mandante: curso (descripción, objetivos, materias), nómina con
// asistencia y notas, y evaluación general. Se descarga como PDF al imprimir.

type Student = {
  id: string; name: string; rut: string | null; email: string; organization: string | null; status: string;
  attendance: { present: number; late: number; absent: number; total: number };
  grades: Record<string, number>; exam_score: number | null; final_score: number | null;
  grade_status: string | null; diploma: string | null;
};
type Report = {
  course: { id: string; title: string; code: string | null; description: string | null; goal: string | null; objectives: string[] | string | null; topics: string[] | string | null; duration: string | null; modality: string | null; area: string | null; min_attendance_pct: number | null };
  modules: { id: string; title: string; description: string | null }[];
  grade_items: { id: string; name: string; weight: number }[];
  classes: { id: string; title: string; date: string | null }[];
  exam: { title: string; passing: number; questions: number } | null;
  students: Student[];
};
type Draft = { mandante: string; evaluacion: string; observaciones: string };

const TZ = "America/Santiago";
const fmtDate = (d?: string | null) => (d ? new Date(d).toLocaleDateString("es-CL", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" }) : "—");
const pct = (n: number) => `${Math.round(n * 10) / 10}%`.replace(".", ",");
const asList = (v: string[] | string | null): string[] => (Array.isArray(v) ? v : v ? String(v).split(/\r?\n/) : []).map((x) => x.trim()).filter(Boolean);
const RESULT: Record<string, string> = { approved: "Aprobado", failed: "Reprobado", pending: "Pendiente" };

export default function InformeMandante() {
  const [courses, setCourses] = useState<{ id: string; title: string; code: string | null }[]>([]);
  const [courseId, setCourseId] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [org, setOrg] = useState("");
  const [draft, setDraft] = useState<Draft>({ mandante: "", evaluacion: "", observaciones: "" });

  useEffect(() => {
    supabase.from("courses").select("id, title, code").order("title").then(({ data }) => setCourses((data as any) || []));
  }, []);

  useEffect(() => {
    if (!courseId) { setReport(null); return; }
    setLoading(true);
    setError("");
    setOrg("");
    fetch(`/api/admin/informe-curso?course_id=${courseId}`)
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok) { setError(json.error || "No se pudo cargar el informe"); setReport(null); } else setReport(json);
      })
      .catch(() => setError("Error de conexión"))
      .finally(() => setLoading(false));
  }, [courseId]);

  // El texto que escribes se guarda en este navegador, por curso y mandante
  const draftKey = courseId ? `enae:informe-mandante:${courseId}:${org || "todos"}` : "";
  useEffect(() => {
    if (!draftKey) return;
    let saved: Draft | null = null;
    try { saved = JSON.parse(localStorage.getItem(draftKey) || "null"); } catch {}
    setDraft(saved || { mandante: org, evaluacion: "", observaciones: "" });
  }, [draftKey, org]);
  function update(patch: Partial<Draft>) {
    const next = { ...draft, ...patch };
    setDraft(next);
    try { if (draftKey) localStorage.setItem(draftKey, JSON.stringify(next)); } catch {}
  }

  const orgs = useMemo(() => Array.from(new Set((report?.students || []).map((s) => s.organization).filter(Boolean) as string[])).sort((a, b) => a.localeCompare(b, "es")), [report]);
  const students = useMemo(() => (report?.students || []).filter((s) => !org || s.organization === org), [report, org]);

  const stats = useMemo(() => {
    const n = students.length;
    const approved = students.filter((s) => s.grade_status === "approved").length;
    const failed = students.filter((s) => s.grade_status === "failed").length;
    const finals = students.map((s) => s.final_score).filter((x): x is number => x != null);
    const withAtt = students.filter((s) => s.attendance.total > 0);
    const attPct = withAtt.length
      ? (withAtt.reduce((sum, s) => sum + (s.attendance.present + s.attendance.late) / s.attendance.total, 0) / withAtt.length) * 100
      : null;
    return { n, approved, failed, pending: n - approved - failed, avg: finals.length ? finals.reduce((a, b) => a + b, 0) / finals.length : null, attPct };
  }, [students]);

  function suggest() {
    if (!report) return;
    const parts = [
      `El curso «${report.course.title}» contó con ${stats.n} participante(s)${org ? ` de ${org}` : ""}.`,
      stats.attPct != null ? `La asistencia promedio a las clases sincrónicas fue de ${pct(stats.attPct)}.` : "",
      `${stats.approved} participante(s) aprobaron${stats.failed ? `, ${stats.failed} reprobaron` : ""}${stats.pending ? ` y ${stats.pending} se encuentran con evaluación pendiente` : ""}.`,
      stats.avg != null ? `La nota final promedio fue de ${pct(stats.avg)}.` : "",
    ].filter(Boolean);
    update({ evaluacion: parts.join(" ") });
  }

  const attCell = (s: Student) => {
    if (!s.attendance.total) return "—";
    const ok = s.attendance.present + s.attendance.late;
    return `${ok}/${s.attendance.total} (${Math.round((ok / s.attendance.total) * 100)}%)`;
  };
  const objectives = asList(report?.course.objectives ?? null);
  const topics = report?.modules.length ? report.modules.map((m) => m.title) : asList(report?.course.topics ?? null);
  const inputCls = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm print:border-0 print:p-0 print:resize-none";
  const H2 = ({ children }: { children: React.ReactNode }) => <h2 className="text-sm font-bold uppercase tracking-wide text-[#003366] mb-2 mt-6">{children}</h2>;

  return (
    <div className="max-w-6xl mx-auto">
      <div className="print:hidden mb-5">
        <h1 className="text-2xl font-bold text-[#003366]">Informe al mandante</h1>
        <p className="text-sm text-gray-600 mt-1">Elige el curso y, si corresponde, la empresa. Completa la evaluación general y descarga el informe en PDF.</p>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="text-sm flex-1 min-w-[260px]">
            <span className="block text-xs text-gray-500 mb-1">Curso</span>
            <select value={courseId} onChange={(e) => setCourseId(e.target.value)} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white">
              <option value="">Selecciona un curso…</option>
              {courses.map((c) => <option key={c.id} value={c.id}>{c.title}{c.code ? ` (${c.code})` : ""}</option>)}
            </select>
          </label>
          {orgs.length > 0 && (
            <label className="text-sm min-w-[220px]">
              <span className="block text-xs text-gray-500 mb-1">Empresa / mandante</span>
              <select value={org} onChange={(e) => setOrg(e.target.value)} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white">
                <option value="">Todos los alumnos</option>
                {orgs.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            </label>
          )}
          {report && <button onClick={() => window.print()} className="px-4 py-2 text-sm rounded-lg bg-[#003366] text-white hover:bg-[#004B87]">Descargar informe (PDF)</button>}
        </div>
        {loading && <p className="text-sm text-gray-500 mt-3">Cargando datos del curso…</p>}
        {error && <p className="text-sm text-red-600 mt-3">{error}</p>}
      </div>

      {report && (
        <article className="bg-white rounded-xl border border-gray-200 p-6 sm:p-8 print:border-0 print:rounded-none print:p-0 text-gray-900">
          <header className="flex items-start justify-between gap-4 border-b-2 border-[#003366] pb-4">
            <div>
              <p className="text-xs uppercase tracking-widest text-gray-500">ENAE · Escuela de Navegación Aérea</p>
              <h1 className="text-2xl font-bold text-[#003366]">Informe de curso</h1>
              <p className="text-lg font-semibold mt-1">{report.course.title}</p>
              <p className="text-sm text-gray-600">{[report.course.code, report.course.modality, report.course.duration].filter(Boolean).join(" · ")}</p>
            </div>
            <div className="text-right text-xs text-gray-500 shrink-0">
              <p>Emitido el {fmtDate(new Date().toISOString())}</p>
            </div>
          </header>

          <div className="mt-4 flex items-center gap-2 text-sm">
            <span className="text-gray-500 shrink-0">Mandante:</span>
            <input value={draft.mandante} onChange={(e) => update({ mandante: e.target.value })} placeholder="Nombre de la empresa o institución" className={`${inputCls} font-semibold`} />
          </div>

          <H2>1. Descripción del curso</H2>
          {report.course.description
            ? <div className={`text-sm ${RICH_CLASS}`} dangerouslySetInnerHTML={{ __html: descriptionToDisplayHtml(report.course.description) }} />
            : <p className="text-sm text-gray-500 print:hidden">El curso no tiene descripción cargada. Agrégala en la edición del curso.</p>}

          {(report.course.goal || objectives.length > 0) && (
            <>
              <H2>2. Objetivos</H2>
              {report.course.goal && <p className="text-sm mb-2">{report.course.goal}</p>}
              {objectives.length > 0 && <ul className="list-disc pl-5 text-sm space-y-0.5">{objectives.map((o, i) => <li key={i}>{o}</li>)}</ul>}
            </>
          )}

          <H2>3. Materias tratadas</H2>
          {topics.length === 0 ? <p className="text-sm text-gray-500">Sin módulos cargados.</p> : (
            <ol className="list-decimal pl-5 text-sm space-y-0.5">
              {topics.map((t, i) => <li key={i}>{t}</li>)}
            </ol>
          )}
          {report.classes.length > 0 && (
            <p className="text-sm mt-3">
              <strong>Clases sincrónicas realizadas:</strong> {report.classes.map((c) => `${c.title} (${fmtDate(c.date)})`).join("; ")}.
            </p>
          )}
          {report.exam && <p className="text-sm mt-1"><strong>Evaluación final:</strong> {report.exam.title}, {report.exam.questions} preguntas, aprobación con {report.exam.passing}%.</p>}

          <H2>4. Resumen</H2>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
            {[
              ["Participantes", String(stats.n)],
              ["Aprobados", String(stats.approved)],
              ["Reprobados", String(stats.failed)],
              ["Nota final promedio", stats.avg != null ? pct(stats.avg) : "—"],
              ["Asistencia promedio", stats.attPct != null ? pct(stats.attPct) : "—"],
            ].map(([label, value]) => (
              <div key={label} className="border border-gray-200 rounded-lg px-2 py-3">
                <p className="text-xl font-bold text-[#003366]">{value}</p>
                <p className="text-[11px] text-gray-500">{label}</p>
              </div>
            ))}
          </div>

          <H2>5. Nómina de alumnos: asistencia y notas</H2>
          {students.length === 0 ? <p className="text-sm text-gray-500">No hay alumnos confirmados{org ? " de esta empresa" : ""} en el curso.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[#003366] text-white text-left">
                    <th className="px-2 py-1.5">N°</th>
                    <th className="px-2 py-1.5">Alumno</th>
                    <th className="px-2 py-1.5">RUT</th>
                    {!org && <th className="px-2 py-1.5">Empresa</th>}
                    <th className="px-2 py-1.5">Asistencia</th>
                    {report.grade_items.map((g) => <th key={g.id} className="px-2 py-1.5">{g.name}</th>)}
                    <th className="px-2 py-1.5">Nota final</th>
                    <th className="px-2 py-1.5">Resultado</th>
                  </tr>
                </thead>
                <tbody>
                  {students.map((s, i) => (
                    <tr key={s.id} className="border-b border-gray-200 break-inside-avoid">
                      <td className="px-2 py-1.5">{i + 1}</td>
                      <td className="px-2 py-1.5 font-medium">{s.name}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{s.rut || "—"}</td>
                      {!org && <td className="px-2 py-1.5">{s.organization || "—"}</td>}
                      <td className="px-2 py-1.5 whitespace-nowrap">{attCell(s)}</td>
                      {report.grade_items.map((g) => <td key={g.id} className="px-2 py-1.5 whitespace-nowrap">{s.grades[g.id] != null ? `${s.grades[g.id]}%` : "—"}</td>)}
                      <td className="px-2 py-1.5 whitespace-nowrap font-semibold">{s.final_score != null ? `${s.final_score}%` : "—"}</td>
                      <td className="px-2 py-1.5">{RESULT[s.grade_status || ""] || "Pendiente"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-[11px] text-gray-500 mt-2">
            Asistencia: clases con presencia (presente o atrasado) sobre clases a las que el alumno fue convocado.
            {report.course.min_attendance_pct != null ? ` Asistencia mínima exigida: ${report.course.min_attendance_pct}%.` : ""}
          </p>

          <H2>6. Evaluación general del curso</H2>
          <button onClick={suggest} className="print:hidden mb-2 text-xs px-3 py-1 rounded border border-[#003366] text-[#003366] hover:bg-blue-50">Proponer texto con los datos del curso</button>
          <textarea value={draft.evaluacion} onChange={(e) => update({ evaluacion: e.target.value })} rows={5} placeholder="Apreciación general: desarrollo del curso, participación, logro de objetivos…" className={`${inputCls} print:hidden`} />
          <p className="hidden print:block text-sm whitespace-pre-wrap">{draft.evaluacion || "—"}</p>

          <H2>7. Observaciones y recomendaciones</H2>
          <textarea value={draft.observaciones} onChange={(e) => update({ observaciones: e.target.value })} rows={4} placeholder="Observaciones por alumno, recomendaciones de continuidad, próximos cursos…" className={`${inputCls} print:hidden`} />
          <p className="hidden print:block text-sm whitespace-pre-wrap">{draft.observaciones || "—"}</p>

          <footer className="mt-10 pt-8 grid grid-cols-2 gap-10 text-center text-xs text-gray-600 break-inside-avoid">
            <div><div className="border-t border-gray-400 pt-1">Responsable ENAE</div></div>
            <div><div className="border-t border-gray-400 pt-1">Recibido por el mandante</div></div>
          </footer>
        </article>
      )}
    </div>
  );
}
