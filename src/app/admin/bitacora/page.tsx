"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type Row = { key: string; name: string; email: string; role: string | null; href: string; courses: string[]; organization: string | null };

// Bitácora del alumno: buscar y abrir la ficha con su historial.
export default function BitacoraSearch() {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setRows([]); return; }
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/admin/buscar?q=${encodeURIComponent(term)}`);
        const json = await res.json();
        setRows(json.results || []);
      } catch { setRows([]); }
      setLoading(false);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  // Solo perfiles de alumno tienen ficha (/admin/registros/<id de perfil>)
  const students = rows.filter((r) => /^\/admin\/registros\/[^/]+$/.test(r.href));

  return (
    <div className="max-w-3xl mx-auto">
      <h1 className="text-2xl font-bold text-[#003366]">Bitácora del alumno</h1>
      <p className="text-sm text-gray-600 mt-1 mb-5">Busca un alumno para ver su ficha personal y todo su historial en la escuela, y descargarlo en PDF.</p>
      <input
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Nombre, correo, RUT o empresa…"
        className="w-full border border-gray-300 rounded-lg px-4 py-3 text-sm focus:outline-none focus:border-[#0072CE]"
      />
      <div className="mt-4 bg-white rounded-xl border border-gray-200 overflow-hidden">
        {q.trim().length < 2 ? (
          <p className="px-5 py-6 text-sm text-gray-500">Escribe al menos 2 letras.</p>
        ) : loading ? (
          <p className="px-5 py-6 text-sm text-gray-500">Buscando…</p>
        ) : students.length === 0 ? (
          <p className="px-5 py-6 text-sm text-gray-500">No se encontraron alumnos con ese dato.</p>
        ) : (
          students.map((r) => (
            <Link key={r.key} href={`/admin/bitacora/${r.href.split("/").pop()}`} className="block px-5 py-3 border-b border-gray-100 last:border-0 hover:bg-blue-50">
              <p className="text-sm font-semibold text-[#003366]">{r.name}</p>
              <p className="text-xs text-gray-500">{r.email}{r.organization ? ` · ${r.organization}` : ""}</p>
              {r.courses?.length > 0 && <p className="text-xs text-gray-400 mt-0.5 truncate">{r.courses.join(" · ")}</p>}
            </Link>
          ))
        )}
      </div>
    </div>
  );
}
