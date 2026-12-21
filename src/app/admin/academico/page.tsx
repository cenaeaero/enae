"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import EmpresaView from "./EmpresaView";
import AlumnoView from "./AlumnoView";
import { setQuery } from "./shared";

// Área académica: historial y documentos por alumno, e informe de
// capacitaciones por empresa. La selección queda en la URL para poder
// compartir o volver al mismo informe.

type Tab = "empresa" | "alumno";

export default function AreaAcademicaPage() {
  // useSearchParams exige un límite de Suspense al prerenderizar
  return <Suspense fallback={null}><AreaAcademica /></Suspense>;
}

function AreaAcademica() {
  const params = useSearchParams();
  const [alumnoId, setAlumnoId] = useState<string | null>(() => params.get("alumno"));
  const [empresas] = useState<string[]>(() => params.getAll("empresa"));
  const [tab, setTab] = useState<Tab>(() => (params.get("alumno") || params.get("vista") === "alumno" ? "alumno" : "empresa"));

  function go(t: Tab) {
    setTab(t);
    setQuery({ vista: t });
  }
  function openAlumno(id: string | null) {
    setAlumnoId(id);
    setTab("alumno");
    setQuery({ vista: "alumno", alumno: id });
    window.scrollTo({ top: 0 });
  }

  const tabCls = (t: Tab) =>
    `px-4 py-2 text-sm font-semibold rounded-t-lg border-b-2 -mb-px ${tab === t ? "border-[#003366] text-[#003366] bg-white" : "border-transparent text-gray-500 hover:text-gray-800"}`;

  return (
    <div className="max-w-7xl mx-auto">
      <div className="print:hidden">
        <h1 className="text-2xl font-bold text-[#003366]">Área académica</h1>
        <p className="text-sm text-gray-600 mt-1">
          Historial de capacitaciones, fechas, sesiones y documentos. Consulta por empresa para armar un informe, o por alumno para ver su expediente.
        </p>
        <div className="mt-4 flex gap-1 border-b border-gray-200" role="tablist">
          <button role="tab" aria-selected={tab === "empresa"} onClick={() => go("empresa")} className={tabCls("empresa")}>Por empresa</button>
          <button role="tab" aria-selected={tab === "alumno"} onClick={() => go("alumno")} className={tabCls("alumno")}>Por alumno</button>
        </div>
      </div>
      <div className="mt-5 print:mt-0">
        {/* Ambas vistas quedan montadas para no perder la selección al cambiar de pestaña */}
        <div hidden={tab !== "empresa"}><EmpresaView initial={empresas} onOpenAlumno={openAlumno} /></div>
        <div hidden={tab !== "alumno"}><AlumnoView alumnoId={alumnoId} onSelect={openAlumno} /></div>
      </div>
    </div>
  );
}
