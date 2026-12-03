"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { HOME_ITEMS, NAV_SECTIONS, type CounterKey, type NavItem } from "@/lib/admin-nav";

type Summary = { counts: Record<CounterKey, number | null>; at: string };

const CACHE_KEY = "enae:admin:resumen";
const MAX_AGE_MS = 5 * 60 * 1000;

function ago(iso: string, now: number) {
  const mins = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
  if (mins < 1) return "recién";
  if (mins < 60) return `hace ${mins} min`;
  return `hace ${Math.floor(mins / 60)} h`;
}

function Tile({ item, summary, now }: { item: NavItem; summary: Summary | null; now: number }) {
  const value = item.counter && summary ? summary.counts[item.counter] : undefined;
  const hasNumber = typeof value === "number";
  return (
    <Link
      href={item.href}
      className="group flex flex-col justify-between bg-white rounded-sm shadow-sm hover:shadow-lg hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white transition h-[136px] sm:h-[150px] p-3.5"
    >
      <span className="text-[13px] leading-snug text-gray-700 group-hover:text-[#0a4a8a]">{item.label}</span>
      <span className="flex items-end justify-end gap-2 text-gray-500">
        <span className="text-xl grayscale opacity-60 mb-1" aria-hidden="true">{item.icon}</span>
        {hasNumber && <span className="text-[34px] leading-none font-light tabular-nums text-gray-600">{value!.toLocaleString("es-CL")}</span>}
        {item.counter && !hasNumber && <span className="text-[34px] leading-none font-light text-gray-300">{summary ? "—" : "·"}</span>}
      </span>
      <span className="flex items-center justify-between text-[10px] min-h-[14px]">
        {item.counter ? (
          <>
            <span className="text-[#0a6ed1] whitespace-nowrap">{summary ? `⟳ ${ago(summary.at, now)}` : "cargando…"}</span>
            <span className="text-gray-500 truncate ml-2">{item.unit}</span>
          </>
        ) : (
          <span className="text-gray-400">Abrir</span>
        )}
      </span>
    </Link>
  );
}

export default function AdminLaunchpad() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const res = await fetch("/api/admin/resumen");
      if (!res.ok) throw new Error();
      const json: Summary = await res.json();
      setSummary(json);
      setNow(Date.now());
      try { sessionStorage.setItem(CACHE_KEY, JSON.stringify(json)); } catch {}
    } catch {
      setFailed(true);
    }
    setLoading(false);
  }, []);

  // Los contadores se guardan 5 minutos: volver a la portada no consulta la base cada vez.
  useEffect(() => {
    let cached: Summary | null = null;
    try { cached = JSON.parse(sessionStorage.getItem(CACHE_KEY) || "null"); } catch {}
    if (cached?.at && Date.now() - new Date(cached.at).getTime() < MAX_AGE_MS) setSummary(cached);
    else load();
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, [load]);

  // Llegar con /admin#seccion desde la barra superior
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) document.getElementById(id)?.scrollIntoView({ block: "start" });
  }, []);

  const grid = "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8 gap-2";

  return (
    <div className="max-w-[1500px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h1 className="text-white/95 text-sm font-semibold">Inicio</h1>
        <div className="flex items-center gap-3 text-xs text-white/80">
          {failed && <span className="text-amber-200">No se pudieron cargar los contadores.</span>}
          <button onClick={load} disabled={loading} className="px-2.5 py-1 rounded border border-white/30 hover:bg-white/10 disabled:opacity-50">
            {loading ? "Actualizando…" : "⟳ Actualizar contadores"}
          </button>
        </div>
      </div>
      <div className={grid}>
        {HOME_ITEMS.map((item) => <Tile key={item.href} item={item} summary={summary} now={now} />)}
      </div>

      {NAV_SECTIONS.map((section) => (
        <section key={section.id} id={section.id} className="mt-7 scroll-mt-28">
          <h2 className="text-white/95 text-sm font-semibold mb-3">{section.label}</h2>
          <div className={grid}>
            {section.items.map((item) => <Tile key={item.href} item={item} summary={summary} now={now} />)}
          </div>
        </section>
      ))}
    </div>
  );
}
