"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { H5_HEIGHT_MSG, buildSrcDoc, parseStorageUrl } from "@/lib/html5-interactivo";

// Sin allow-same-origin: la actividad corre en un origen propio y no puede leer
// la sesión, las cookies ni la página de la plataforma.
const SANDBOX = "allow-scripts allow-popups allow-forms";

/**
 * Actividad HTML5 interactiva. Si la URL es de Supabase Storage, el documento se
 * descarga como texto y se muestra con srcdoc (Storage lo entrega como
 * text/plain y con src se vería el código fuente). Otras URLs se cargan
 * directamente, como antes.
 */
export default function InteractiveHtml({
  url,
  activityId,
  height = 500,
}: {
  url: string;
  /** Id de la lección guardada: el servidor verifica el acceso del alumno con él. */
  activityId?: string;
  height?: number;
}) {
  const clean = (url || "").trim();
  const inStorage = !!parseStorageUrl(clean, process.env.NEXT_PUBLIC_SUPABASE_URL);
  const frame = useRef<HTMLIFrameElement>(null);
  const [doc, setDoc] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [autoHeight, setAutoHeight] = useState<number | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    setDoc(null);
    setAutoHeight(null);
    try {
      const res = await fetch("/api/contenido-html5", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // La URL manda en la vista previa del editor (puede no estar guardada aún)
        body: JSON.stringify(activityId ? { activity_id: activityId } : { url: clean }),
        signal,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) setError(json.error || "No se pudo cargar la actividad.");
      else setDoc(buildSrcDoc(json.html, json));
    } catch (e: any) {
      if (e?.name === "AbortError") return;
      setError("No se pudo cargar la actividad. Revisa tu conexión.");
    }
    setLoading(false);
  }, [activityId, clean]);

  useEffect(() => {
    if (!inStorage) return;
    const ctrl = new AbortController();
    // Espera breve: en el editor la URL cambia con cada tecla
    const t = setTimeout(() => load(ctrl.signal), 400);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [inStorage, load]);

  // La actividad informa su alto; solo se acepta el mensaje de este iframe.
  useEffect(() => {
    function onMessage(e: MessageEvent) {
      if (e.source !== frame.current?.contentWindow) return;
      const d = e.data;
      if (!d || d.type !== H5_HEIGHT_MSG || typeof d.height !== "number") return;
      setAutoHeight(Math.min(6000, Math.max(200, Math.ceil(d.height))));
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [height]);

  if (!/^https?:\/\//i.test(clean)) return null;

  if (!inStorage) {
    return (
      <iframe src={clean} title="Actividad interactiva" className="w-full border-0 block" style={{ height }} sandbox={SANDBOX} allowFullScreen />
    );
  }

  if (error) {
    return (
      <div className="p-5 text-center bg-red-50">
        <p className="text-sm text-red-700 mb-3">{error}</p>
        <button type="button" onClick={() => load()} className="text-sm px-4 py-2 rounded-lg bg-[#003366] text-white hover:bg-[#004B87]">Reintentar</button>
      </div>
    );
  }
  if (loading || doc === null) {
    return (
      <div className="flex items-center justify-center gap-3 text-sm text-gray-500 bg-gray-50" style={{ height: Math.min(height, 240) }} role="status">
        <span className="h-5 w-5 rounded-full border-2 border-gray-300 border-t-[#0072CE] animate-spin" />
        Cargando actividad…
      </div>
    );
  }
  return (
    <iframe
      ref={frame}
      srcDoc={doc}
      title="Actividad interactiva"
      className="w-full border-0 block"
      style={{ height: autoHeight ?? height }}
      sandbox={SANDBOX}
      allowFullScreen
    />
  );
}
