"use client";

import { useEffect, useMemo, useState } from "react";

type Reg = {
  id: string;
  course_id: string;
  status: string;
  delivery_mode: string | null;
  folio_enae: string | null;
  final_score: number | null;
  grade_status: string | null;
  created_at: string;
  completed_at: string | null;
  first_name: string;
  last_name: string;
  email: string;
  last_access: string | null;
  courses?: { title: string; code: string | null } | null;
  sessions?: { dates: string; location: string } | null;
};

const STATUS_LABELS: Record<string, string> = {
  pending: "Pendiente",
  confirmed: "En curso",
  completed: "Completado",
  rejected: "Rechazado",
  cancelled: "Cancelado",
};
const STATUS_COLORS: Record<string, string> = {
  pending: "bg-yellow-100 text-yellow-700",
  confirmed: "bg-blue-100 text-blue-700",
  completed: "bg-green-100 text-green-700",
  rejected: "bg-red-100 text-red-700",
  cancelled: "bg-gray-100 text-gray-500",
};

function fmtDate(d: string | null | undefined) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("es-CL", { day: "2-digit", month: "short", year: "numeric" });
}

type SortKey = "fecha_desc" | "fecha_asc" | "nombre_asc" | "nombre_desc";

function byName(a: Reg, b: Reg) {
  return `${a.last_name} ${a.first_name}`.localeCompare(`${b.last_name} ${b.first_name}`, "es", { sensitivity: "base" });
}
function byDate(a: Reg, b: Reg) {
  return (Date.parse(a.created_at) || 0) - (Date.parse(b.created_at) || 0);
}

export default function SupervisorAlumnosPage() {
  const [regs, setRegs] = useState<Reg[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [fStatus, setFStatus] = useState("all");
  const [sort, setSort] = useState<SortKey>("fecha_desc");
  const [exporting, setExporting] = useState<string | null>(null);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("as_company");
    const suffix = q ? `?as_company=${q}` : "";
    (async () => {
      const data = await fetch(`/api/supervisor/dashboard${suffix}`).then((r) => r.json());
      setRegs(data.registrations || []);
      setLoading(false);
    })();
  }, []);

  const filtered = useMemo(() => {
    const term = q.toLowerCase();
    const list = regs.filter((r) => {
      if (fStatus !== "all" && r.status !== fStatus) return false;
      if (!term) return true;
      return (
        r.first_name.toLowerCase().includes(term) ||
        r.last_name.toLowerCase().includes(term) ||
        (r.email || "").toLowerCase().includes(term) ||
        (r.courses?.title || "").toLowerCase().includes(term)
      );
    });
    // Orden elegido; a igualdad, desempata por el otro criterio.
    return list.sort((a, b) => {
      switch (sort) {
        case "fecha_asc": return byDate(a, b) || byName(a, b);
        case "nombre_asc": return byName(a, b) || byDate(b, a);
        case "nombre_desc": return byName(b, a) || byDate(b, a);
        default: return byDate(b, a) || byName(a, b);
      }
    });
  }, [regs, q, fStatus, sort]);

  // Resolver profile.id desde email (necesario para /api/supervisor/alumno/[id])
  async function exportPdfFor(email: string) {
    setExporting(email);
    try {
      // El dossier se pide por profile.id; se resuelve primero desde el email.
      const lookup = await fetch(`/api/supervisor/alumno/by-email?email=${encodeURIComponent(email)}`).then(r => r.json()).catch(() => null);
      if (!lookup?.profile?.id) { alert("No se encontró el perfil"); return; }
      const dossier = await fetch(`/api/supervisor/alumno/${lookup.profile.id}`).then(r => r.json());
      const { descargarInformeAcademico } = await import("@/lib/informe-academico-pdf");
      await descargarInformeAcademico(dossier);
    } finally {
      setExporting(null);
    }
  }

  return (
    <div className="w-full">
      <h1 className="text-2xl font-bold text-[#003366] mb-4">Mis Alumnos</h1>
      <div className="flex flex-wrap gap-2 mb-4">
        <input type="text" placeholder="Buscar por nombre, curso, email…"
          value={q} onChange={(e) => setQ(e.target.value)}
          className="flex-1 min-w-[260px] py-2 px-3 border border-gray-300 rounded text-sm" />
        <select value={fStatus} onChange={(e) => setFStatus(e.target.value)} className="py-2 px-3 border border-gray-300 rounded text-sm">
          <option value="all">Todos</option>
          <option value="pending">Pendientes</option>
          <option value="confirmed">En curso</option>
          <option value="completed">Completados</option>
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Ordenar por"
          className="py-2 px-3 border border-gray-300 rounded text-sm">
          <option value="fecha_desc">Inscripción: más recientes primero</option>
          <option value="fecha_asc">Inscripción: más antiguas primero</option>
          <option value="nombre_asc">Alumno: A → Z</option>
          <option value="nombre_desc">Alumno: Z → A</option>
        </select>
      </div>

      {loading ? <p className="text-gray-400">Cargando…</p> : (
        <div className="bg-white border border-gray-200 rounded-lg overflow-x-auto">
          <table className="w-full text-sm min-w-[860px]">
            <thead className="bg-gray-50 text-xs text-gray-500 uppercase">
              <tr>
                <th className="text-left px-4 py-3" aria-sort={sort === "nombre_asc" ? "ascending" : sort === "nombre_desc" ? "descending" : "none"}>
                  <button type="button" onClick={() => setSort(sort === "nombre_asc" ? "nombre_desc" : "nombre_asc")}
                    className="uppercase hover:text-[#003366]" title="Ordenar por alumno">
                    Alumno {sort === "nombre_asc" ? "▲" : sort === "nombre_desc" ? "▼" : "↕"}
                  </button>
                </th>
                <th className="text-left px-4 py-3">Curso</th>
                <th className="text-left px-4 py-3 whitespace-nowrap" aria-sort={sort === "fecha_asc" ? "ascending" : sort === "fecha_desc" ? "descending" : "none"}>
                  <button type="button" onClick={() => setSort(sort === "fecha_desc" ? "fecha_asc" : "fecha_desc")}
                    className="uppercase hover:text-[#003366]" title="Ordenar por fecha de inscripción">
                    Inscripción {sort === "fecha_asc" ? "▲" : sort === "fecha_desc" ? "▼" : "↕"}
                  </button>
                </th>
                <th className="text-left px-4 py-3">Sesión</th>
                <th className="text-left px-4 py-3">Estado</th>
                <th className="text-right px-4 py-3">Nota</th>
                <th className="text-left px-4 py-3">Últ. acceso</th>
                <th className="text-right px-4 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filtered.map((r) => (
                <tr key={r.id} className="hover:bg-blue-50">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-[#003366]">{r.last_name}, {r.first_name}</p>
                    <p className="text-xs text-gray-500">{r.email}</p>
                  </td>
                  <td className="px-4 py-3 text-gray-600 text-xs">{r.courses?.title}</td>
                  <td className="px-4 py-3 text-gray-600 text-xs whitespace-nowrap">{fmtDate(r.created_at)}</td>
                  <td className="px-4 py-3 text-gray-600 text-xs">{r.sessions?.dates || "—"}</td>
                  <td className="px-4 py-3">
                    <span className={`text-xs font-medium px-2 py-0.5 rounded ${STATUS_COLORS[r.status]}`}>
                      {STATUS_LABELS[r.status]}
                    </span>
                  </td>
                  <td className={`px-4 py-3 text-right font-semibold ${(r.final_score || 0) >= 80 ? "text-green-700" : "text-gray-700"}`}>
                    {r.final_score != null ? `${r.final_score}%` : "—"}
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-500">{fmtDate(r.last_access)}</td>
                  <td className="px-4 py-3 text-right space-x-2">
                    <a href={`/api/supervisor/alumno/by-email?email=${encodeURIComponent(r.email)}`}
                      onClick={async (e) => {
                        e.preventDefault();
                        const data = await fetch(`/api/supervisor/alumno/by-email?email=${encodeURIComponent(r.email)}`).then((r) => r.json());
                        if (data.profile?.id) window.location.href = `/supervisor/alumno/${data.profile.id}`;
                      }}
                      className="text-xs text-[#0072CE] hover:underline cursor-pointer">Ver ficha</a>
                    <button onClick={() => exportPdfFor(r.email)} disabled={exporting === r.email}
                      className="text-xs text-[#0072CE] hover:underline">
                      {exporting === r.email ? "Generando…" : "Informe PDF"}
                    </button>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan={8} className="px-4 py-8 text-center text-gray-400">Sin alumnos.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
