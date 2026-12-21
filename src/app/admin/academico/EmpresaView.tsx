"use client";

import { useEffect, useMemo, useState } from "react";
import type { DiplomaData } from "@/lib/diploma-pdf";
import { safeName } from "@/lib/zip";
import {
  ASISTENCIA, asistio, certificadoPdf, diplomaPdf, fmtDate, norm, nota, periodo, resultado, saveBlob, setQuery,
  zipDocumentos, type DocJob,
} from "./shared";

type Clase = { id: string; title: string; kind: string; date: string | null; status: string };
type Row = {
  id: string; profile_id: string | null; first_name: string; last_name: string; email: string;
  rut: string | null; folio: string | null; empresa: string | null; status: string;
  course_id: string; course: string; course_code: string | null; duration: string | null; modality: string | null;
  has_certificate: boolean; convocatoria: string | null; lugar: string | null;
  inicio: string | null; termino: string | null; anio: number | null;
  final_score: number | null; grade_status: string | null; is_alumni: boolean;
  diploma: (DiplomaData & { id: string }) | null; clases: Clase[];
};
type Empresa = { name: string; total: number; rut: string | null };

const persona = (r: Row) => `${r.last_name} ${r.first_name}`.trim() || r.email;
const puedeCertificado = (r: Row) => r.has_certificate && (r.grade_status === "approved" || r.is_alumni || r.status === "completed");
const MAX_COLS = 8;

export default function EmpresaView({ initial, onOpenAlumno }: { initial: string[]; onOpenAlumno: (id: string) => void }) {
  const [index, setIndex] = useState<Empresa[]>([]);
  const [indexError, setIndexError] = useState("");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<string[]>(initial);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [year, setYear] = useState<string>("");
  const [courseId, setCourseId] = useState("");
  const [todas, setTodas] = useState(false);
  const [busy, setBusy] = useState("");
  const [aviso, setAviso] = useState("");

  useEffect(() => {
    fetch("/api/admin/academico")
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok) setIndexError(json.error || "No se pudo cargar el listado de empresas");
        else setIndex(json.empresas || []);
      })
      .catch(() => setIndexError("Error de conexión"));
  }, []);

  const key = selected.join("|");
  useEffect(() => {
    setQuery({ empresa: selected });
    setAviso("");
    if (selected.length === 0) { setRows([]); return; }
    let cancelled = false;
    setLoading(true);
    setError("");
    fetch(`/api/admin/academico?${selected.map((e) => `empresa=${encodeURIComponent(e)}`).join("&")}`)
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) { setError(json.error || "No se pudo cargar la información"); setRows([]); return; }
        const list: Row[] = json.rows || [];
        setRows(list);
        setCourseId("");
        // Por defecto, el año en curso si la empresa tuvo capacitaciones este año
        const now = new Date().getFullYear();
        setYear(list.some((r) => r.anio === now) ? String(now) : "");
      })
      .catch(() => { if (!cancelled) setError("Error de conexión"); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const matches = useMemo(() => {
    const tokens = norm(q).split(/\s+/).filter(Boolean);
    return index.filter((e) => !selected.includes(e.name) && tokens.every((t) => norm(`${e.name} ${e.rut || ""}`).includes(t))).slice(0, 12);
  }, [index, q, selected]);

  const vigentes = useMemo(() => rows.filter((r) => todas || r.status === "confirmed" || r.status === "completed"), [rows, todas]);
  const years = useMemo(() => Array.from(new Set(vigentes.map((r) => r.anio).filter(Boolean) as number[])).sort((a, b) => b - a), [vigentes]);
  const inYear = useMemo(() => vigentes.filter((r) => !year || String(r.anio) === year), [vigentes, year]);
  const courses = useMemo(() => {
    const m = new Map<string, { id: string; title: string; n: number }>();
    for (const r of inYear) { const c = m.get(r.course_id) || { id: r.course_id, title: r.course, n: 0 }; c.n++; m.set(r.course_id, c); }
    return Array.from(m.values()).sort((a, b) => a.title.localeCompare(b.title, "es"));
  }, [inYear]);
  const shown = useMemo(() => inYear.filter((r) => !courseId || r.course_id === courseId), [inYear, courseId]);

  const groups = useMemo(() => {
    const m = new Map<string, Row[]>();
    for (const r of shown) m.set(r.course_id, [...(m.get(r.course_id) || []), r]);
    return Array.from(m.values())
      .map((list) => {
        list.sort((a, b) => String(a.inicio || "").slice(0, 10).localeCompare(String(b.inicio || "").slice(0, 10)) || persona(a).localeCompare(persona(b), "es"));
        const cm = new Map<string, Clase>();
        for (const r of list) for (const c of r.clases) if (!cm.has(c.id)) cm.set(c.id, c);
        const clases = Array.from(cm.values()).sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
        return { first: list[0], list, clases };
      })
      .sort((a, b) => a.first.course.localeCompare(b.first.course, "es"));
  }, [shown]);

  const stats = useMemo(() => ({
    personas: new Set(shown.map((r) => norm(r.email))).size,
    inscripciones: shown.length,
    aprobados: shown.filter((r) => r.grade_status === "approved").length,
    asistieron: shown.filter((r) => r.clases.some((c) => asistio(c.status))).length,
    ausentes: shown.filter((r) => resultado(r).label === "No asistió").length,
    diplomas: shown.filter((r) => r.diploma).length,
    cursos: groups.length,
  }), [shown, groups]);

  const titulo = selected.join(" · ");
  const archivo = safeName(`${selected[0] || "Empresa"}${selected.length > 1 ? " y otras" : ""}${year ? ` ${year}` : ""}`);

  function csv(): string {
    const head = ["Empresa", "Curso", "Código", "Alumno", "RUT", "Email", "Inicio", "Término", "Convocatoria", "Lugar", "Modalidad", "Sesiones asistidas", "Detalle de sesiones", "Nota final", "Resultado", "Diploma", "Fecha diploma"];
    const lines = groups.flatMap((g) => g.list.map((r) => [
      r.empresa, r.course, r.course_code, `${r.last_name}, ${r.first_name}`, r.rut, r.email, fmtDate(r.inicio), fmtDate(r.termino),
      r.convocatoria, r.lugar, r.modality,
      r.clases.length ? `${r.clases.filter((c) => asistio(c.status)).length} de ${r.clases.length}` : "",
      r.clases.map((c, i) => `Sesión ${i + 1} (${fmtDate(c.date)}): ${ASISTENCIA[c.status]?.label || c.status}`).join(" | "),
      r.final_score != null ? nota(r.final_score) : "", resultado(r).label, r.diploma?.verification_code, r.diploma ? fmtDate(r.diploma.issued_date) : "",
    ]));
    const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    // BOM y punto y coma: así Excel en español lo abre directo, con acentos
    return "\ufeff" + [head, ...lines].map((l) => l.map(cell).join(";")).join("\r\n");
  }

  async function descargarZip() {
    const jobs: DocJob[] = shown
      .filter((r) => r.diploma || puedeCertificado(r))
      .map((r) => ({ folder: r.course, person: persona(r), registrationId: r.id, diploma: r.diploma, certificate: puedeCertificado(r) }));
    if (jobs.length === 0) { setAviso("Ninguno de los alumnos del listado tiene diploma o certificado emitido todavía."); return; }
    setAviso("");
    setBusy(`Preparando documentos… 0/${jobs.length}`);
    try {
      const { blob, count, skipped } = await zipDocumentos(jobs, [{ name: `Listado ${archivo}.csv`, data: csv() }], (d, t) => setBusy(`Preparando documentos… ${d}/${t}`));
      saveBlob(blob, `Certificados ${archivo}.zip`);
      setAviso(`${count} documento(s) descargados.${skipped.length ? ` ${skipped.length} no se pudieron generar; el detalle va dentro del ZIP en «Documentos no incluidos.txt».` : ""}`);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (e: any) {
      setAviso(`No se pudo armar el ZIP: ${e?.message || "error desconocido"}`);
    } finally {
      setBusy("");
    }
  }

  async function descargarUno(r: Row, tipo: "diploma" | "certificado") {
    setBusy(`${tipo}-${r.id}`);
    try {
      const data = tipo === "diploma" ? await diplomaPdf(r.diploma!) : await certificadoPdf(r.id);
      saveBlob(new Blob([data], { type: "application/pdf" }), `${tipo === "diploma" ? "Diploma" : "Certificado"} - ${safeName(persona(r))} - ${safeName(r.course_code || r.course)}.pdf`);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (e: any) {
      setAviso(`${persona(r)}: ${e?.message || "no se pudo generar el documento"}`);
    } finally {
      setBusy("");
    }
  }

  const selectCls = "border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white";
  const btn = "px-3 py-2 text-sm rounded-lg font-medium disabled:opacity-50";

  return (
    <div>
      {/* Selección de empresa */}
      <section className="print:hidden bg-white rounded-xl border border-gray-200 p-4">
        <label className="block text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1.5" htmlFor="buscar-empresa">Empresa</label>
        {selected.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-2">
            {selected.map((e) => (
              <span key={e} className="inline-flex items-center gap-1.5 bg-[#003366] text-white text-sm rounded-full pl-3 pr-1.5 py-1">
                {e}
                <button onClick={() => setSelected(selected.filter((x) => x !== e))} aria-label={`Quitar ${e}`} className="w-5 h-5 rounded-full hover:bg-white/20 leading-none">×</button>
              </span>
            ))}
          </div>
        )}
        <input
          id="buscar-empresa" type="search" value={q} onChange={(e) => setQ(e.target.value)}
          placeholder={selected.length ? "Agregar otra empresa o razón social…" : "Escribe el nombre de la empresa, por ejemplo: Prosegur"}
          className="w-full sm:max-w-lg border border-gray-300 rounded-lg px-3 py-2 text-sm"
        />
        {indexError && <p className="text-sm text-red-600 mt-2">{indexError}</p>}
        {(q || selected.length === 0) && matches.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-2">
            {matches.map((e) => (
              <li key={e.name}>
                <button onClick={() => { setSelected([...selected, e.name]); setQ(""); }} className="text-sm border border-gray-300 rounded-full px-3 py-1 hover:border-[#003366] hover:bg-blue-50">
                  {e.name} <span className="text-gray-400">· {e.total}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {q && matches.length === 0 && index.length > 0 && <p className="text-sm text-gray-500 mt-2">Ninguna empresa coincide con «{q}».</p>}
        {selected.length === 0 && !q && <p className="text-xs text-gray-500 mt-2">Se muestran las empresas con más alumnos. Si una empresa figura con más de un nombre, puedes sumarlas en el mismo informe.</p>}
      </section>

      {loading && <p className="text-sm text-gray-500 mt-4">Cargando capacitaciones…</p>}
      {error && <p className="text-sm text-red-600 mt-4">{error}</p>}

      {selected.length > 0 && !loading && !error && (
        <>
          <div className="print:hidden mt-4 flex flex-wrap items-end gap-3">
            <label className="text-sm">
              <span className="block text-xs text-gray-500 mb-1">Año</span>
              <select value={year} onChange={(e) => { setYear(e.target.value); setCourseId(""); }} className={selectCls}>
                <option value="">Todos los años</option>
                {years.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
            <label className="text-sm flex-1 min-w-[240px] max-w-md">
              <span className="block text-xs text-gray-500 mb-1">Curso</span>
              <select value={courseId} onChange={(e) => setCourseId(e.target.value)} className={`${selectCls} w-full`}>
                <option value="">Todos los cursos ({inYear.length})</option>
                {courses.map((c) => <option key={c.id} value={c.id}>{c.title} ({c.n})</option>)}
              </select>
            </label>
            <label className="text-sm flex items-center gap-2 py-2">
              <input type="checkbox" checked={todas} onChange={(e) => setTodas(e.target.checked)} />
              Incluir pendientes y anuladas
            </label>
            <div className="flex flex-wrap gap-2 ml-auto">
              <button onClick={descargarZip} disabled={!!busy || shown.length === 0} className={`${btn} bg-[#003366] text-white hover:bg-[#004B87]`}>
                {busy.startsWith("Preparando") ? busy : "Descargar certificados (ZIP)"}
              </button>
              <button onClick={() => window.print()} disabled={shown.length === 0} className={`${btn} border border-[#003366] text-[#003366] hover:bg-blue-50`}>Informe (PDF)</button>
              <button onClick={() => saveBlob(new Blob([csv()], { type: "text/csv;charset=utf-8" }), `Listado ${archivo}.csv`)} disabled={shown.length === 0} className={`${btn} border border-gray-300 text-gray-700 hover:bg-gray-50`}>Excel</button>
            </div>
          </div>
          {aviso && <p role="status" className="print:hidden mt-3 text-sm bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2">{aviso}</p>}

          <article className="mt-4 bg-white rounded-xl border border-gray-200 p-5 sm:p-7 print:border-0 print:rounded-none print:p-0 text-gray-900">
            <header className="flex items-start justify-between gap-4 border-b-2 border-[#003366] pb-3">
              <div>
                <p className="text-xs uppercase tracking-widest text-gray-500">ENAE · Escuela de Navegación Aérea</p>
                <h2 className="text-xl font-bold text-[#003366]">Informe de capacitaciones{year ? ` ${year}` : ""}</h2>
                <p className="text-base font-semibold mt-0.5">{titulo}</p>
                {courseId && groups[0] && <p className="text-sm text-gray-600">{groups[0].first.course}</p>}
              </div>
              <p className="text-right text-xs text-gray-500 shrink-0">Emitido el {fmtDate(new Date().toISOString())}</p>
            </header>

            <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 print:grid-cols-7 gap-2 text-center">
              {[["Inscritos", stats.inscripciones], ["Asistieron", stats.asistieron], ["No asistieron", stats.ausentes], ["Aprobados", stats.aprobados], ["Diplomas emitidos", stats.diplomas], ["Personas distintas", stats.personas], ["Cursos", stats.cursos]].map(([label, value]) => (
                <div key={label} className="border border-gray-200 rounded-lg px-2 py-2.5">
                  <p className="text-xl font-bold text-[#003366]">{value}</p>
                  <p className="text-[11px] text-gray-500">{label}</p>
                </div>
              ))}
            </div>

            {shown.length === 0 && (
              <p className="text-sm text-gray-500 mt-6">
                No hay capacitaciones{year ? ` en ${year}` : ""} para esta selección.
                {rows.length > 0 && !todas ? " Prueba con otro año o incluye las inscripciones pendientes." : ""}
              </p>
            )}

            {groups.map((g) => {
              const cols = g.clases.length > 0 && g.clases.length <= MAX_COLS;
              const fechas = g.list.flatMap((r) => [r.inicio, r.termino]).filter(Boolean).map((d) => String(d).slice(0, 10)).sort();
              return (
                <section key={g.first.course_id} className="mt-7 break-inside-avoid-page">
                  <h3 className="text-sm font-bold text-[#003366]">
                    {g.first.course}{g.first.course_code ? ` (${g.first.course_code})` : ""}
                  </h3>
                  <p className="text-xs text-gray-600 mb-2">
                    {[`${g.list.length} participante(s)`, g.first.duration, fechas.length ? periodo(fechas[0], fechas[fechas.length - 1]) : null].filter(Boolean).join(" · ")}
                  </p>
                  {cols && (
                    <p className="text-[11px] text-gray-600 mb-2">
                      {g.clases.map((c, i) => <span key={c.id} className="mr-3"><strong>Sesión {i + 1}:</strong> {fmtDate(c.date)} · {c.title}</span>)}
                    </p>
                  )}
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-[#003366] text-white text-left">
                          <th className="px-2 py-1.5">N°</th>
                          <th className="px-2 py-1.5">Alumno</th>
                          <th className="px-2 py-1.5">RUT</th>
                          {selected.length > 1 && <th className="px-2 py-1.5">Empresa</th>}
                          <th className="px-2 py-1.5">Fechas</th>
                          {cols
                            ? g.clases.map((c, i) => <th key={c.id} className="px-2 py-1.5 text-center whitespace-nowrap" title={`${c.title} · ${fmtDate(c.date)}`}>Sesión {i + 1}</th>)
                            : g.clases.length > 0 && <th className="px-2 py-1.5">Sesiones</th>}
                          <th className="px-2 py-1.5">Nota</th>
                          <th className="px-2 py-1.5">Resultado</th>
                          <th className="px-2 py-1.5">Diploma</th>
                          <th className="px-2 py-1.5 print:hidden">Descargar</th>
                        </tr>
                      </thead>
                      <tbody>
                        {g.list.map((r, i) => {
                          const res = resultado(r);
                          const byClass = new Map(r.clases.map((c) => [c.id, c]));
                          return (
                            <tr key={r.id} className="border-b border-gray-200 break-inside-avoid align-top">
                              <td className="px-2 py-1.5">{i + 1}</td>
                              <td className="px-2 py-1.5 font-medium">
                                {r.profile_id
                                  ? <button onClick={() => onOpenAlumno(r.profile_id!)} className="text-left text-[#0072CE] hover:underline print:text-gray-900" title="Ver historial del alumno">{r.last_name}, {r.first_name}</button>
                                  : <>{r.last_name}, {r.first_name}</>}
                              </td>
                              <td className="px-2 py-1.5 whitespace-nowrap">{r.rut || "—"}</td>
                              {selected.length > 1 && <td className="px-2 py-1.5">{r.empresa}</td>}
                              <td className="px-2 py-1.5">
                                <span className="whitespace-nowrap">{periodo(r.inicio, r.termino)}</span>
                                {r.convocatoria && <span className="block text-[10px] text-gray-500">{r.convocatoria}</span>}
                              </td>
                              {cols
                                ? g.clases.map((c) => {
                                    const a = byClass.get(c.id);
                                    const m = a ? ASISTENCIA[a.status] : null;
                                    return <td key={c.id} className={`px-2 py-1.5 text-center font-semibold ${m?.cls || "text-gray-300"}`} title={m?.label || "No convocado"}>{m?.mark || "·"}</td>;
                                  })
                                : g.clases.length > 0 && (
                                  <td className="px-2 py-1.5 whitespace-nowrap" title={r.clases.map((c) => `${fmtDate(c.date)} ${c.title}: ${ASISTENCIA[c.status]?.label || c.status}`).join("\n")}>
                                    {r.clases.length ? `${r.clases.filter((c) => asistio(c.status)).length} de ${r.clases.length}` : "—"}
                                  </td>
                                )}
                              <td className="px-2 py-1.5 whitespace-nowrap font-semibold">{nota(r.final_score)}</td>
                              <td className="px-2 py-1.5"><span className={`inline-block rounded px-1.5 py-0.5 print:p-0 print:bg-transparent ${res.cls}`}>{res.label}</span></td>
                              <td className="px-2 py-1.5 whitespace-nowrap">
                                {r.diploma ? <>{r.diploma.verification_code}<span className="block text-[10px] text-gray-500">{fmtDate(r.diploma.issued_date)}</span></> : "—"}
                              </td>
                              <td className="px-2 py-1.5 whitespace-nowrap print:hidden">
                                {r.diploma && <button onClick={() => descargarUno(r, "diploma")} disabled={!!busy} className="text-[#0072CE] hover:underline disabled:opacity-50 mr-2">{busy === `diploma-${r.id}` ? "…" : "Diploma"}</button>}
                                {puedeCertificado(r) && <button onClick={() => descargarUno(r, "certificado")} disabled={!!busy} className="text-[#0072CE] hover:underline disabled:opacity-50">{busy === `certificado-${r.id}` ? "…" : "Certificado"}</button>}
                                {!r.diploma && !puedeCertificado(r) && <span className="text-gray-400">—</span>}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              );
            })}

            {groups.some((g) => g.clases.length > 0) && (
              <p className="text-[11px] text-gray-500 mt-4">
                Asistencia a sesiones: ✓ presente · ✓* atrasado · J justificado · ✗ ausente · s/r no se pasó lista · «·» no convocado.
              </p>
            )}
          </article>
        </>
      )}
    </div>
  );
}
