"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";

type Student = { registration_id: string; name: string; email: string; status: string };
type SendState = { state: "sending" | "ok" | "error"; error?: string };

const STATUS_LABEL: Record<string, string> = {
  confirmed: "Confirmado",
  completed: "Completado",
  pending: "Pago pendiente",
};

export default function AdminBienvenidaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: courseId } = use(params);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [courseTitle, setCourseTitle] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [students, setStudents] = useState<Student[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);
  const [sendStates, setSendStates] = useState<Record<string, SendState>>({});
  const [sending, setSending] = useState(false);
  const [testMsg, setTestMsg] = useState("");
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    fetch(`/api/admin/bienvenida-curso?course_id=${courseId}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "No se pudo cargar");
        setCourseTitle(data.course_title || "");
        setAdminEmail(data.admin_email || "");
        setStudents(data.students || []);
        setSelected(new Set((data.students || []).map((s: Student) => s.registration_id)));
        setPreview(data.preview || null);
      })
      .catch((e) => setLoadError(e.message))
      .finally(() => setLoading(false));
  }, [courseId]);

  async function post(body: Record<string, unknown>) {
    const res = await fetch("/api/admin/bienvenida-curso", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ course_id: courseId, ...body }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) throw new Error(data.error || "Error al enviar");
    return data;
  }

  async function sendTest() {
    setTesting(true);
    setTestMsg("");
    try {
      const data = await post({ action: "prueba" });
      setTestMsg(`Prueba enviada a ${data.to}. Revisa tu bandeja (y spam).`);
    } catch (e: any) {
      setTestMsg(`No se pudo enviar la prueba: ${e.message}`);
    }
    setTesting(false);
  }

  async function sendOne(id: string) {
    setSendStates((p) => ({ ...p, [id]: { state: "sending" } }));
    try {
      await post({ action: "enviar", registration_id: id });
      setSendStates((p) => ({ ...p, [id]: { state: "ok" } }));
    } catch (e: any) {
      setSendStates((p) => ({ ...p, [id]: { state: "error", error: e.message } }));
    }
  }

  async function sendSelected() {
    const targets = students.filter(
      (s) => selected.has(s.registration_id) && sendStates[s.registration_id]?.state !== "ok"
    );
    if (targets.length === 0) return;
    if (!window.confirm(`Se enviará el correo de bienvenida a ${targets.length} alumno(s). ¿Continuar?`)) return;
    setSending(true);
    for (const s of targets) {
      await sendOne(s.registration_id);
    }
    setSending(false);
  }

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const okCount = Object.values(sendStates).filter((s) => s.state === "ok").length;
  const errCount = Object.values(sendStates).filter((s) => s.state === "error").length;
  const pendingToSend = students.filter(
    (s) => selected.has(s.registration_id) && sendStates[s.registration_id]?.state !== "ok"
  ).length;

  return (
    <div className="max-w-6xl mx-auto">
      <div className="flex items-center gap-3 mb-1">
        <Link href={`/admin/cursos/${courseId}`} className="text-sm text-[#0072CE] hover:underline">
          ← Volver al curso
        </Link>
      </div>
      <h1 className="text-2xl font-bold text-[#003366]">Correo de bienvenida</h1>
      <p className="text-sm text-gray-600 mb-6">{courseTitle}</p>

      {loading ? (
        <p className="text-sm text-gray-500">Cargando…</p>
      ) : loadError ? (
        <p className="text-sm text-red-600">{loadError}</p>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Alumnos */}
          <div className="bg-white rounded-lg border border-gray-200 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <h2 className="text-sm font-semibold text-gray-800">
                Alumnos del curso ({students.length})
              </h2>
              <div className="flex gap-3 text-xs">
                <button
                  type="button"
                  className="text-[#0072CE] hover:underline"
                  onClick={() => setSelected(new Set(students.map((s) => s.registration_id)))}
                >
                  Marcar todos
                </button>
                <button type="button" className="text-[#0072CE] hover:underline" onClick={() => setSelected(new Set())}>
                  Desmarcar todos
                </button>
              </div>
            </div>

            {students.length === 0 ? (
              <p className="text-sm text-gray-500">Este curso no tiene alumnos inscritos.</p>
            ) : (
              <div className="divide-y divide-gray-100 border border-gray-100 rounded-lg max-h-[28rem] overflow-y-auto">
                {students.map((s) => {
                  const st = sendStates[s.registration_id];
                  return (
                    <label key={s.registration_id} className="flex items-start gap-3 px-3 py-2 cursor-pointer hover:bg-gray-50">
                      <input
                        type="checkbox"
                        className="mt-1 rounded border-gray-300 text-[#0072CE]"
                        checked={selected.has(s.registration_id)}
                        disabled={sending}
                        onChange={() => toggle(s.registration_id)}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm text-gray-800 truncate">{s.name || "(sin nombre)"}</span>
                        <span className="block text-xs text-gray-500 truncate">
                          {s.email} · {STATUS_LABEL[s.status] || s.status}
                        </span>
                        {st?.state === "error" && (
                          <span className="block text-xs text-red-600">No enviado: {st.error}</span>
                        )}
                      </span>
                      <span className="text-xs shrink-0 mt-1">
                        {st?.state === "sending" && <span className="text-gray-500">Enviando…</span>}
                        {st?.state === "ok" && <span className="text-green-700">Enviado</span>}
                        {st?.state === "error" && <span className="text-red-600">Falló</span>}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={sendTest}
                disabled={testing || sending}
                className="px-4 py-2 text-sm border border-[#0072CE] text-[#0072CE] rounded-lg hover:bg-blue-50 disabled:opacity-50"
              >
                {testing ? "Enviando prueba…" : "Enviarme una prueba"}
              </button>
              <button
                type="button"
                onClick={sendSelected}
                disabled={sending || pendingToSend === 0}
                className="px-4 py-2 text-sm bg-[#0072CE] text-white rounded-lg hover:bg-[#005BA1] disabled:opacity-50"
              >
                {sending ? "Enviando…" : `Enviar a ${pendingToSend} alumno(s)`}
              </button>
            </div>
            {adminEmail && (
              <p className="text-xs text-gray-500 mt-2">La prueba llega a {adminEmail}, con el asunto marcado [PRUEBA].</p>
            )}
            {testMsg && <p className="text-sm text-gray-700 mt-2">{testMsg}</p>}
            {(okCount > 0 || errCount > 0) && (
              <p className="text-sm mt-2">
                <span className="text-green-700">{okCount} enviado(s)</span>
                {errCount > 0 && <span className="text-red-600"> · {errCount} con error (puedes reintentar)</span>}
              </p>
            )}
            <p className="text-xs text-gray-500 mt-3">
              Los alumnos ya marcados como «Enviado» no se repiten si vuelves a pulsar el botón. Si recargas
              la página, esa marca se pierde.
            </p>
          </div>

          {/* Vista previa */}
          <div className="bg-white rounded-lg border border-gray-200 p-5">
            <h2 className="text-sm font-semibold text-gray-800 mb-1">Vista previa</h2>
            {preview && (
              <>
                <p className="text-xs text-gray-500 mb-3">Asunto: {preview.subject}</p>
                <iframe
                  title="Vista previa del correo"
                  srcDoc={preview.html}
                  sandbox=""
                  className="w-full h-[40rem] border border-gray-100 rounded-lg"
                />
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
