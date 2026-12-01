"use client";

import { useCallback, useEffect, useState } from "react";
import { formatAccessDeadline, daysUntilDeadline } from "@/lib/access-deadline";

type Info = {
  available: boolean;
  deadline: string | null;
  accessDays: number | null;
  status: string;
  expired: boolean;
};

/** ISO → valor de <input type="datetime-local"> en la hora local del navegador */
function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Cierre del curso de un alumno: ver, extender o fijar una fecha exacta. */
export default function AccessDeadlineCard({ registrationId }: { registrationId: string }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [custom, setCustom] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  const apply = useCallback((data: Info) => {
    setInfo(data);
    setCustom(toLocalInput(data.deadline));
  }, []);

  useEffect(() => {
    fetch(`/api/admin/plazo-curso?registration_id=${registrationId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && apply(d))
      .catch(() => {});
  }, [registrationId, apply]);

  async function save(body: Record<string, unknown>, okMsg: string) {
    setSaving(true);
    setMsg("");
    try {
      const res = await fetch("/api/admin/plazo-curso", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ registration_id: registrationId, ...body }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "No se pudo guardar");
      apply(data);
      setMsg(okMsg);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "No se pudo guardar");
    }
    setSaving(false);
  }

  if (!info) return null;

  const done = info.status === "completed";

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-6 mb-6">
      <h2 className="font-semibold text-gray-800 mb-1">Plazo del curso</h2>
      <p className="text-xs text-gray-500 mb-4">
        {info.accessDays
          ? `El curso da ${info.accessDays} días corridos para completarlo.`
          : "El curso no tiene plazo definido (Admin › Cursos › Editar)."}{" "}
        Aquí puedes extender o fijar el cierre solo para este alumno.
      </p>

      {!info.available ? (
        <p className="text-sm text-amber-800">
          No disponible: falta ejecutar supabase/migration_plazo_curso.sql en Supabase.
        </p>
      ) : (
        <>
          <div
            className={`rounded-lg px-4 py-3 mb-4 text-sm ${
              info.expired
                ? "bg-red-50 text-red-700 border border-red-200"
                : info.deadline
                  ? "bg-blue-50 text-[#003366] border border-blue-100"
                  : "bg-gray-50 text-gray-600 border border-gray-100"
            }`}
          >
            {info.deadline ? (
              <>
                <strong>Cierre: {formatAccessDeadline(info.deadline)}</strong>
                <span className="block text-xs mt-0.5">
                  {info.expired
                    ? "Plazo vencido: el alumno no puede abrir los módulos ni rendir exámenes."
                    : done
                      ? "El alumno ya completó el curso; el cierre no le afecta."
                      : `Quedan ${daysUntilDeadline(info.deadline)} día(s).`}
                </span>
              </>
            ) : (
              <>
                Sin fecha de cierre.
                {info.accessDays && !done && (
                  <span className="block text-xs mt-0.5">
                    Se fijará sola cuando el alumno ingrese al curso con el acceso habilitado, o al enviarle el
                    correo de bienvenida.
                  </span>
                )}
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 mb-3">
            <span className="text-sm text-gray-700 mr-1">Extender:</span>
            {[7, 15, 30].map((n) => (
              <button
                key={n}
                type="button"
                disabled={saving}
                onClick={() => save({ extend_days: n }, `Plazo extendido ${n} días.`)}
                className="px-3 py-1.5 text-sm border border-[#0072CE] text-[#0072CE] rounded-lg hover:bg-blue-50 disabled:opacity-50"
              >
                +{n} días
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-gray-700 mr-1">Fecha exacta:</span>
            <input
              type="datetime-local"
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              className="py-1.5 px-3 border border-gray-300 rounded-lg text-sm"
            />
            <button
              type="button"
              disabled={saving || !custom}
              onClick={() => save({ deadline: new Date(custom).toISOString() }, "Cierre actualizado.")}
              className="px-3 py-1.5 text-sm bg-[#0072CE] text-white rounded-lg hover:bg-[#005BA1] disabled:opacity-50"
            >
              Guardar
            </button>
          </div>
          <p className="text-xs text-gray-500 mt-2">
            «Extender» suma días al cierre vigente (o a hoy, si ya venció) y cierra a las 23:59 hora de Chile.
            La fecha exacta se interpreta en la hora de este computador.
          </p>
          {msg && <p className="text-sm text-gray-700 mt-2">{msg}</p>}
        </>
      )}
    </div>
  );
}
