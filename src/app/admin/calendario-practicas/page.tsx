"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  type PracticeClass, type Shift, SHIFTS, SHIFT_LABEL, LEVEL_STYLE, checkAvailability,
  isActivity, activityHours,
} from "@/lib/practice-calendar";

type Opt = { email: string; name: string };
type SiteOpt = { id: string; name: string; city: string | null; capacity: number | null; status: string };

const MONTHS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

function iso(y: number, m: number, d: number) {
  return `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
function isoOf(dt: Date) { return iso(dt.getFullYear(), dt.getMonth(), dt.getDate()); }
function longDate(s: string) {
  const [y, m, d] = s.split("-").map(Number);
  const wd = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"][new Date(y, m - 1, d).getDay()];
  return `${wd} ${d} de ${MONTHS[m - 1].toLowerCase()} de ${y}`;
}

// Semanas completas (lunes a domingo) que cubren el mes
function monthGrid(year: number, month: number): string[] {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7;
  const start = new Date(year, month, 1 - offset);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = Math.ceil((offset + daysInMonth) / 7) * 7;
  return Array.from({ length: cells }, (_, i) => isoOf(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)));
}

const shiftChip: Record<Shift, string> = {
  manana: "bg-sky-100 text-sky-900 border-sky-200",
  tarde: "bg-indigo-100 text-indigo-900 border-indigo-200",
};

const activityChip = "bg-emerald-100 text-emerald-900 border-emerald-300";

function shortDate(s: string) {
  const [, m, d] = s.split("-");
  return `${d}/${m}`;
}

const OTHER_PLACE = "__otro__";

export default function CalendarioPracticasPage() {
  const today = isoOf(new Date());
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [month, setMonth] = useState(() => new Date().getMonth());
  const [classes, setClasses] = useState<PracticeClass[]>([]);
  const [instructors, setInstructors] = useState<Opt[]>([]);
  const [sites, setSites] = useState<SiteOpt[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(today);
  const [fInstructor, setFInstructor] = useState("");
  const [fSite, setFSite] = useState("");

  // Verificador de disponibilidad
  const [vDate, setVDate] = useState(today);
  const [vShift, setVShift] = useState<Shift>("manana");
  const [vInstructor, setVInstructor] = useState("");
  const [vSite, setVSite] = useState("");

  // Registro de una clase teórica (u otra actividad que ocupa el calendario)
  const [reload, setReload] = useState(0);
  const [showForm, setShowForm] = useState(false);
  const [aTitle, setATitle] = useState("");
  const [aFrom, setAFrom] = useState(today);
  const [aTo, setATo] = useState(today);
  const [aStart, setAStart] = useState("08:30");
  const [aEnd, setAEnd] = useState("17:30");
  const [aWeekends, setAWeekends] = useState(false);
  const [aInstructor, setAInstructor] = useState("");
  const [aSite, setASite] = useState("");
  const [aPlace, setAPlace] = useState("");
  const [aNotes, setANotes] = useState("");
  const [aSaving, setASaving] = useState(false);
  const [aError, setAError] = useState("");

  function openForm() {
    setAFrom(selected); setATo(selected); setAError(""); setShowForm(true);
  }

  async function saveActivity() {
    if (!aTitle.trim()) { setAError("Indica el nombre del curso o actividad."); return; }
    setASaving(true); setAError("");
    try {
      const res = await fetch("/api/admin/calendario-actividades", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: aTitle, date_from: aFrom, date_to: aTo || aFrom,
          start_time: aStart || null, end_time: aEnd || null, include_weekends: aWeekends,
          instructor_email: aInstructor || null,
          practice_site_id: aSite && aSite !== OTHER_PLACE ? aSite : null,
          location_name: aSite === OTHER_PLACE ? aPlace : null,
          notes: aNotes,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) throw new Error(d.error || "No se pudo guardar");
      const [y, m] = aFrom.split("-").map(Number);
      setYear(y); setMonth(m - 1); setSelected(aFrom); setVDate(aFrom);
      setShowForm(false); setATitle(""); setANotes("");
      setReload((n) => n + 1);
    } catch (e) {
      setAError(e instanceof Error ? e.message : "No se pudo guardar");
    }
    setASaving(false);
  }

  async function deleteActivity(c: PracticeClass) {
    const rango = c.date_from && c.date_to && c.date_from !== c.date_to
      ? ` Se quita de todos sus días (${shortDate(c.date_from)} al ${shortDate(c.date_to)}).` : "";
    if (!confirm(`¿Eliminar «${c.title}» del calendario?${rango}`)) return;
    const res = await fetch(`/api/admin/calendario-actividades?id=${c.activity_id}`, { method: "DELETE" });
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !d.success) { alert("Error: " + (d.error || res.statusText)); return; }
    setReload((n) => n + 1);
  }

  // ?fecha=YYYY-MM-DD abre el calendario en ese día (enlace desde "Programar clase")
  useEffect(() => {
    const f = new URLSearchParams(window.location.search).get("fecha");
    if (f && /^\d{4}-\d{2}-\d{2}$/.test(f)) {
      const [y, m] = f.split("-").map(Number);
      setYear(y); setMonth(m - 1); setSelected(f); setVDate(f);
    }
  }, []);

  const grid = useMemo(() => monthGrid(year, month), [year, month]);
  const from = grid[0];
  const to = grid[grid.length - 1];

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetch(`/api/practicas/calendario?from=${from}&to=${to}`)
      .then(async (r) => ({ ok: r.ok, d: await r.json().catch(() => ({})) }))
      .then(({ ok, d }) => {
        if (!alive) return;
        if (!ok) { setError(d.error || "No se pudo cargar el calendario"); setClasses([]); }
        else {
          setError("");
          setClasses(d.classes || []);
          setInstructors(d.instructors || []);
          setSites(d.sites || []);
        }
        setLoading(false);
      })
      .catch(() => { if (alive) { setError("No se pudo cargar el calendario"); setLoading(false); } });
    return () => { alive = false; };
  }, [from, to, reload]);

  const visible = useMemo(() => classes.filter((c) =>
    (!fInstructor || c.instructor_email === fInstructor) && (!fSite || c.site_id === fSite)), [classes, fInstructor, fSite]);

  const byDate = useMemo(() => {
    const m: Record<string, PracticeClass[]> = {};
    for (const c of visible) (m[c.date] ||= []).push(c);
    return m;
  }, [visible]);

  // El verificador puede consultar un día fuera del mes visible
  const [vClasses, setVClasses] = useState<PracticeClass[]>([]);
  useEffect(() => {
    if (!vDate) return;
    if (vDate >= from && vDate <= to) { setVClasses(classes.filter((c) => c.date === vDate)); return; }
    let alive = true;
    fetch(`/api/practicas/calendario?from=${vDate}&to=${vDate}`)
      .then((r) => (r.ok ? r.json() : { classes: [] }))
      .then((d) => { if (alive) setVClasses(d.classes || []); })
      .catch(() => { if (alive) setVClasses([]); });
    return () => { alive = false; };
  }, [vDate, from, to, classes]);

  const verdict = useMemo(() => {
    if (!vDate || (!vInstructor && !vSite)) return null;
    return checkAvailability(vClasses, { date: vDate, shift: vShift, instructor_email: vInstructor || null, site_id: vSite || null });
  }, [vClasses, vDate, vShift, vInstructor, vSite]);

  function move(delta: number) {
    const d = new Date(year, month + delta, 1);
    setYear(d.getFullYear()); setMonth(d.getMonth());
  }
  function goToday() {
    const d = new Date();
    setYear(d.getFullYear()); setMonth(d.getMonth()); setSelected(today);
  }
  function pick(date: string) { setSelected(date); setVDate(date); }

  const monthPrefix = iso(year, month, 1).slice(0, 7);
  const monthClasses = visible.filter((c) => c.date.startsWith(monthPrefix));
  const monthStudents = monthClasses.reduce((n, c) => n + c.count, 0);
  const monthPractices = monthClasses.filter((c) => !isActivity(c)).length;
  const monthTheory = new Set(monthClasses.filter(isActivity).map((c) => c.activity_id)).size;
  const busyDays = new Set(monthClasses.map((c) => c.date)).size;
  const dayList = byDate[selected] || [];
  const agendaDays = Object.keys(byDate).filter((d) => d.startsWith(monthPrefix)).sort();

  const inputCls = "border border-gray-200 rounded px-3 py-2 text-sm bg-white";

  return (
    <div className="max-w-[1600px] mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
        <div>
          <h1 className="text-2xl font-bold text-[#003366]">Calendario de actividades</h1>
          <p className="text-sm text-gray-500 mt-1">
            Clases prácticas y clases teóricas por día y turno. Mañana: inicio antes de las 13:00 · Tarde: desde las 13:00.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => (showForm ? setShowForm(false) : openForm())}
            className="text-sm border border-emerald-600 text-emerald-700 hover:bg-emerald-50 font-semibold px-4 py-2 rounded">
            {showForm ? "Cerrar" : "＋ Registrar clase teórica"}
          </button>
          <Link href="/admin/instructores" className="text-sm bg-[#0072CE] hover:bg-[#005fa3] text-white font-semibold px-4 py-2 rounded">
            Programar clases prácticas →
          </Link>
        </div>
      </div>

      {/* Registrar clase teórica */}
      {showForm && (
        <div className="bg-white border border-emerald-200 rounded-lg p-4 mb-5">
          <h2 className="font-semibold text-emerald-800 text-sm">Registrar clase teórica</h2>
          <p className="text-xs text-gray-500 mt-0.5 mb-3">
            Deja en el calendario un curso teórico (u otra actividad) sin asignar alumno por alumno. Ocupa al instructor
            y al lugar en los turnos que cubre el horario, así que se avisa el choque al programar prácticas.
          </p>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="col-span-2">
              <label className="block text-xs text-gray-500 mb-1">Curso o actividad *</label>
              <input value={aTitle} onChange={(e) => setATitle(e.target.value)} placeholder="Ej. Operador RPAS — teórico"
                className={`${inputCls} w-full`} />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">Desde *</label>
              <input type="date" value={aFrom}
                onChange={(e) => { setAFrom(e.target.value); if (!aTo || aTo < e.target.value) setATo(e.target.value); }}
                className={`${inputCls} w-full`} />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">Hasta</label>
              <input type="date" value={aTo} min={aFrom} onChange={(e) => setATo(e.target.value)} className={`${inputCls} w-full`} />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">Hora de inicio</label>
              <input type="time" value={aStart} onChange={(e) => setAStart(e.target.value)} className={`${inputCls} w-full`} />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">Hora de término</label>
              <input type="time" value={aEnd} onChange={(e) => setAEnd(e.target.value)} className={`${inputCls} w-full`} />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">Instructor</label>
              <select value={aInstructor} onChange={(e) => setAInstructor(e.target.value)} className={`${inputCls} w-full`}>
                <option value="">— Sin definir —</option>
                {instructors.map((i) => <option key={i.email} value={i.email}>{i.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">Lugar</label>
              <select value={aSite} onChange={(e) => setASite(e.target.value)} className={`${inputCls} w-full`}>
                <option value="">— Sin definir —</option>
                {sites.map((s) => <option key={s.id} value={s.id}>{s.name}{s.city ? ` · ${s.city}` : ""}</option>)}
                <option value={OTHER_PLACE}>Otro (escribir)…</option>
              </select>
            </div>
            {aSite === OTHER_PLACE && (
              <div className="col-span-2">
                <label className="block text-xs text-gray-500 mb-1">Nombre del lugar</label>
                <input value={aPlace} onChange={(e) => setAPlace(e.target.value)} placeholder="Ej. Sala de clases ENAE"
                  className={`${inputCls} w-full`} />
              </div>
            )}
            <div className="col-span-2">
              <label className="block text-xs text-gray-500 mb-1">Notas</label>
              <input value={aNotes} onChange={(e) => setANotes(e.target.value)} placeholder="Opcional" className={`${inputCls} w-full`} />
            </div>
          </div>
          {aTo > aFrom && (
            <label className="flex items-center gap-2 text-xs text-gray-600 mt-3">
              <input type="checkbox" checked={aWeekends} onChange={(e) => setAWeekends(e.target.checked)} />
              Incluir sábados y domingos del rango
            </label>
          )}
          <p className="text-xs text-gray-400 mt-2">Sin horas, la actividad ocupa el día completo.</p>
          {aError && <p className="text-sm text-red-600 mt-2">{aError}</p>}
          <div className="flex gap-2 mt-3">
            <button type="button" disabled={aSaving} onClick={saveActivity}
              className="text-sm bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-4 py-2 rounded disabled:opacity-50">
              {aSaving ? "Guardando…" : "Guardar en el calendario"}
            </button>
            <button type="button" onClick={() => setShowForm(false)} className="text-sm text-gray-500 hover:underline px-2">Cancelar</button>
          </div>
        </div>
      )}

      {/* Verificador */}
      <div className="bg-white border border-gray-200 rounded-lg p-4 mb-5">
        <h2 className="font-semibold text-[#003366] text-sm mb-3">¿Puedo programar una clase ese día?</h2>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs text-gray-500 mb-1">Fecha</label>
            <input type="date" value={vDate} onChange={(e) => setVDate(e.target.value)} className={`${inputCls} w-full`} />
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Turno</label>
            <select value={vShift} onChange={(e) => setVShift(e.target.value as Shift)} className={`${inputCls} w-full`}>
              {SHIFTS.map((s) => <option key={s} value={s}>{SHIFT_LABEL[s]}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Instructor</label>
            <select value={vInstructor} onChange={(e) => setVInstructor(e.target.value)} className={`${inputCls} w-full`}>
              <option value="">— Elegir —</option>
              {instructors.map((i) => <option key={i.email} value={i.email}>{i.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Lugar de práctica</label>
            <select value={vSite} onChange={(e) => setVSite(e.target.value)} className={`${inputCls} w-full`}>
              <option value="">— Elegir —</option>
              {sites.map((s) => <option key={s.id} value={s.id}>{s.name}{s.city ? ` · ${s.city}` : ""}{s.status === "suspendido" ? " (suspendido)" : ""}</option>)}
            </select>
          </div>
        </div>
        {!verdict ? (
          <p className="text-xs text-gray-400 mt-3">Elige un instructor, un lugar o ambos para saber si el turno está libre.</p>
        ) : (
          <div className={`mt-3 border rounded p-3 text-sm ${LEVEL_STYLE[verdict.level].box}`}>
            <p className="font-semibold">{LEVEL_STYLE[verdict.level].icon} {longDate(vDate)}, turno {SHIFT_LABEL[vShift].toLowerCase()}: {verdict.title}</p>
            {verdict.lines.length > 0 && (
              <ul className="list-disc pl-5 mt-1 text-xs space-y-0.5">
                {verdict.lines.map((l) => <li key={l}>{l}</li>)}
              </ul>
            )}
            {verdict.othersCount > 0 && (
              <p className="text-xs mt-1 opacity-75">Ese día hay {verdict.othersCount} clase{verdict.othersCount !== 1 ? "s" : ""} más de otros instructores en otros lugares (no chocan).</p>
            )}
          </div>
        )}
      </div>

      {error && <p className="text-sm text-red-600 mb-3">{error}</p>}

      <div className="grid xl:grid-cols-[1fr_360px] gap-5 items-start">
        <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
          {/* Barra del mes */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-gray-100">
            <div className="flex items-center gap-2">
              <button onClick={() => move(-1)} aria-label="Mes anterior" className="w-8 h-8 rounded border border-gray-200 hover:bg-gray-50">‹</button>
              <button onClick={() => move(1)} aria-label="Mes siguiente" className="w-8 h-8 rounded border border-gray-200 hover:bg-gray-50">›</button>
              <h2 className="font-semibold text-[#003366] text-lg ml-1">{MONTHS[month]} {year}</h2>
              <button onClick={goToday} className="text-xs text-[#0072CE] hover:underline ml-2">Hoy</button>
              {loading && <span className="text-xs text-gray-400 ml-2">Cargando…</span>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select value={fInstructor} onChange={(e) => setFInstructor(e.target.value)} className={`${inputCls} py-1.5 text-xs`}>
                <option value="">Todos los instructores</option>
                {instructors.map((i) => <option key={i.email} value={i.email}>{i.name}</option>)}
              </select>
              <select value={fSite} onChange={(e) => setFSite(e.target.value)} className={`${inputCls} py-1.5 text-xs`}>
                <option value="">Todos los lugares</option>
                {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
          </div>
          <div className="px-4 py-2 border-b border-gray-100 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500">
            <span><b className="text-gray-800">{monthPractices}</b> clase{monthPractices !== 1 ? "s" : ""} práctica{monthPractices !== 1 ? "s" : ""}</span>
            {monthTheory > 0 && <span><b className="text-gray-800">{monthTheory}</b> clase{monthTheory !== 1 ? "s" : ""} teórica{monthTheory !== 1 ? "s" : ""}</span>}
            <span><b className="text-gray-800">{monthStudents}</b> alumno{monthStudents !== 1 ? "s" : ""}</span>
            <span><b className="text-gray-800">{busyDays}</b> día{busyDays !== 1 ? "s" : ""} con actividad</span>
            <span className="flex items-center gap-1 ml-auto"><i className={`inline-block w-3 h-3 rounded border ${shiftChip.manana}`} /> Mañana</span>
            <span className="flex items-center gap-1"><i className={`inline-block w-3 h-3 rounded border ${shiftChip.tarde}`} /> Tarde</span>
            <span className="flex items-center gap-1"><i className="inline-block w-3 h-3 rounded border bg-gray-200 border-gray-300" /> Día completo (sin hora)</span>
            <span className="flex items-center gap-1"><i className={`inline-block w-3 h-3 rounded border ${activityChip}`} /> Clase teórica</span>
          </div>

          {/* Grilla mensual (pantallas medianas y grandes) */}
          <div className="hidden md:block">
            <div className="grid grid-cols-7 border-b border-gray-100 bg-gray-50 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
              {WEEKDAYS.map((w) => <div key={w} className="px-2 py-1.5">{w}</div>)}
            </div>
            <div className="grid grid-cols-7">
              {grid.map((date) => {
                const list = byDate[date] || [];
                const inMonth = date.startsWith(monthPrefix);
                const isSel = date === selected;
                const occupied = SHIFTS.filter((s) => list.some((c) => c.shifts.includes(s)));
                return (
                  <button
                    key={date}
                    onClick={() => pick(date)}
                    className={`text-left align-top min-h-[112px] p-1.5 border-b border-r border-gray-100 transition ${inMonth ? "bg-white" : "bg-gray-50/70"} ${isSel ? "ring-2 ring-inset ring-[#0072CE]" : "hover:bg-blue-50/40"}`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className={`text-xs font-semibold w-6 h-6 flex items-center justify-center rounded-full ${date === today ? "bg-[#0072CE] text-white" : inMonth ? "text-gray-700" : "text-gray-300"}`}>
                        {Number(date.slice(8))}
                      </span>
                      {list.length > 0 && (
                        <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${occupied.length === 2 ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800"}`}>
                          {occupied.length === 2 ? "2 turnos" : `Solo ${SHIFT_LABEL[occupied[0]].toLowerCase()}`}
                        </span>
                      )}
                    </div>
                    <div className="space-y-1">
                      {list.slice(0, 3).map((c) => isActivity(c) ? (
                        <div key={c.key} className={`text-[10px] leading-tight border rounded px-1 py-0.5 ${activityChip}`}>
                          <span className="font-semibold">{activityHours(c)}</span>
                          <span className="block truncate">📘 {c.title}</span>
                        </div>
                      ) : (
                        <div key={c.key} className={`text-[10px] leading-tight border rounded px-1 py-0.5 ${c.start_time ? shiftChip[c.shifts[0]] : "bg-gray-200 text-gray-800 border-gray-300"} ${c.completed ? "opacity-60" : ""}`}>
                          <span className="font-semibold">{c.start_time || "Día"}</span> · {c.courses[0] || "Curso"} · {c.count} al.
                          <span className="block truncate">{c.instructor_name.split(" ")[0]}{c.location ? ` · ${c.location}` : ""}</span>
                        </div>
                      ))}
                      {list.length > 3 && <p className="text-[10px] text-gray-500">+{list.length - 3} más</p>}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Agenda (móvil) */}
          <div className="md:hidden divide-y divide-gray-100">
            {agendaDays.length === 0 && <p className="px-4 py-6 text-sm text-gray-400 text-center">Sin actividades este mes.</p>}
            {agendaDays.map((date) => (
              <button key={date} onClick={() => pick(date)} className={`w-full text-left px-4 py-3 ${date === selected ? "bg-blue-50" : ""}`}>
                <p className="text-sm font-semibold text-[#003366] first-letter:uppercase">{longDate(date)}</p>
                {byDate[date].map((c) => isActivity(c) ? (
                  <p key={c.key} className="text-xs text-emerald-800 mt-0.5">
                    📘 {activityHours(c)} · {c.title}{c.instructor_name ? ` · ${c.instructor_name}` : ""}
                  </p>
                ) : (
                  <p key={c.key} className="text-xs text-gray-600 mt-0.5">
                    {c.start_time || "Día completo"} · {c.courses.join(", ") || "Curso"} · {c.instructor_name} · {c.count} al.
                  </p>
                ))}
              </button>
            ))}
          </div>
        </div>

        {/* Detalle del día */}
        <aside className="bg-white border border-gray-200 rounded-lg xl:sticky xl:top-4">
          <div className="px-4 py-3 border-b border-gray-100">
            <h2 className="font-semibold text-[#003366] text-sm first-letter:uppercase">{longDate(selected)}</h2>
            <p className="text-xs text-gray-500 mt-0.5">
              {dayList.length === 0 ? "Día libre: sin actividades." : `${dayList.length} actividad${dayList.length !== 1 ? "es" : ""} · ${dayList.reduce((n, c) => n + c.count, 0)} alumnos en práctica`}
            </p>
          </div>
          <div className="p-4 space-y-4">
            {SHIFTS.map((s) => {
              const list = dayList.filter((c) => c.shifts.includes(s));
              return (
                <div key={s}>
                  <p className="text-[11px] font-bold uppercase tracking-wide text-gray-500 mb-1.5 flex items-center justify-between">
                    {SHIFT_LABEL[s]}
                    <span className={`normal-case font-medium px-1.5 py-0.5 rounded ${list.length ? "bg-amber-100 text-amber-800" : "bg-green-100 text-green-800"}`}>
                      {list.length ? `${list.length} actividad${list.length !== 1 ? "es" : ""}` : "Libre"}
                    </span>
                  </p>
                  {list.length === 0 ? (
                    <p className="text-xs text-gray-400">Sin clases en este turno.</p>
                  ) : (
                    <div className="space-y-2">
                      {list.map((c) => isActivity(c) ? (
                        <div key={c.key} className={`border rounded p-2.5 text-xs ${activityChip}`}>
                          <p className="font-semibold text-sm">📘 {c.title}</p>
                          <p className="mt-0.5">
                            🕘 {activityHours(c)}{c.start_time ? " hrs" : ""} · {c.activity_kind === "otro" ? "Actividad" : "Clase teórica"}
                          </p>
                          {c.date_from && c.date_to && c.date_from !== c.date_to && (
                            <p>🗓️ Del {shortDate(c.date_from)} al {shortDate(c.date_to)}</p>
                          )}
                          <p>🧑‍🏫 {c.instructor_name || "Instructor sin definir"}</p>
                          <p>📍 {c.location || "Lugar sin definir"}{c.city ? ` · ${c.city}` : ""}</p>
                          {c.notes && <p className="mt-1 opacity-80">{c.notes}</p>}
                          <button type="button" onClick={() => deleteActivity(c)} className="mt-1.5 text-[11px] text-red-700 hover:underline">
                            Eliminar del calendario
                          </button>
                        </div>
                      ) : (
                        <div key={c.key} className={`border rounded p-2.5 text-xs ${c.start_time ? shiftChip[s] : "bg-gray-100 border-gray-300 text-gray-800"}`}>
                          <p className="font-semibold text-sm">
                            {c.start_time ? `${c.start_time} hrs` : "Sin hora (ocupa el día completo)"} · {c.courses.join(", ") || "Curso"}
                          </p>
                          <p className="mt-0.5">🧑‍🏫 {c.instructor_name}</p>
                          <p>📍 {c.location || "Lugar sin definir"}{c.city ? ` · ${c.city}` : ""}</p>
                          <p>
                            👥 {c.count} alumno{c.count !== 1 ? "s" : ""}
                            {c.capacity != null && ` de ${c.capacity} cupos`}
                            {c.capacity != null && c.count > c.capacity && <b className="text-red-700"> · sobre la capacidad</b>}
                            {c.completed && " · completada"}
                          </p>
                          {c.students.length > 0 && <p className="mt-1 opacity-80">{c.students.join(", ")}</p>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </aside>
      </div>
    </div>
  );
}
