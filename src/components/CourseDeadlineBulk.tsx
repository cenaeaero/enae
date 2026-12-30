"use client";

import { useCallback, useEffect, useState } from "react";
import { formatAccessDeadline } from "@/lib/access-deadline";

/**
 * Fija el mismo cierre a todos los alumnos que siguen cursando un curso.
 * Sirve cuando el curso se aplaza: cambiar las fechas de la sesión no mueve
 * el cierre individual de cada inscripción.
 */
export default function CourseDeadlineBulk({ courseId }: { courseId: string }) {
  const [counts, setCounts] = useState<{ in_progress: number; expired: number } | null>(null);
  const [date, setDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const refresh = useCallback(() => {
    fetch(`/api/admin/plazo-curso?course_id=${courseId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setCounts(d))
      .catch(() => {});
  }, [courseId]);

  useEffect(() => { refresh(); }, [refresh]);

  async function apply() {
    if (!date || !counts) return;
    const [y, m, d] = date.split("-");
    if (!confirm(
      `¿Fijar el cierre del curso al ${d}/${m}/${y}, 23:59 (hora de Chile), para los ${counts.in_progress} alumno(s) en curso? ` +
      `Reemplaza el cierre que tenga cada uno, incluidas las extensiones individuales.`
    )) return;
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/plazo-curso", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ course_id: courseId, deadline_date: date }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "No se pudo guardar");
      setMsg({ ok: true, text: `Cierre fijado para ${data.updated} alumno(s): ${formatAccessDeadline(data.deadline)}.` });
      refresh();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "No se pudo guardar" });
    }
    setSaving(false);
  }

  if (!counts) return null;

  return (
    <div className="mt-3 pt-3 border-t border-blue-200">
      <p className="text-sm font-medium text-gray-700">Aplazar el cierre para todos los alumnos en curso</p>
      <p className="text-xs text-gray-500 mt-0.5 mb-2">
        {counts.in_progress === 0
          ? "No hay alumnos en curso."
          : `${counts.in_progress} alumno(s) en curso` +
            (counts.expired > 0 ? `, ${counts.expired} con el plazo vencido (no pueden ingresar).` : ", ninguno con el plazo vencido.")}{" "}
        Cambiar las fechas de la sesión no mueve el cierre de cada alumno: hazlo aquí. No afecta a quienes ya
        completaron el curso.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="py-1.5 px-3 border border-gray-300 rounded-lg text-sm bg-white"
        />
        <button
          type="button"
          disabled={saving || !date || counts.in_progress === 0}
          onClick={apply}
          className="px-3 py-1.5 text-sm bg-[#0072CE] text-white rounded-lg hover:bg-[#005BA1] disabled:opacity-50"
        >
          {saving ? "Guardando..." : "Fijar cierre para todos"}
        </button>
      </div>
      {msg && <p className={`text-sm mt-2 ${msg.ok ? "text-green-700" : "text-red-700"}`}>{msg.text}</p>}
    </div>
  );
}
