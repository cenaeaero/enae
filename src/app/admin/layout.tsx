"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import AdminSearch from "@/components/AdminSearch";
import { NAV_SECTIONS, locate } from "@/lib/admin-nav";

type PendingReg = {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  created_at: string;
  course_title?: string;
};

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [notifOpen, setNotifOpen] = useState(false);
  const [pending, setPending] = useState<PendingReg[]>([]);
  const notifRef = useRef<HTMLDivElement>(null);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const menuRef = useRef<HTMLElement>(null);

  // Cerrar el menú desplegable al navegar, al hacer clic fuera o con Escape
  useEffect(() => { setOpenMenu(null); }, [pathname]);
  useEffect(() => {
    if (!openMenu) return;
    function onDown(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpenMenu(null);
    }
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") setOpenMenu(null); }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [openMenu]);

  async function loadPending() {
    try {
      const res = await fetch("/api/admin/registros?status=pending&limit=20");
      if (!res.ok) return;
      const json = await res.json();
      const regs = (json.registrations || []) as any[];
      const items: PendingReg[] = regs
        .filter((r) => r.status === "pending")
        .slice(0, 20)
        .map((r) => ({
          id: r.id,
          first_name: r.first_name,
          last_name: r.last_name,
          email: r.email,
          created_at: r.created_at,
          course_title: r.courses?.title,
        }));
      setPending(items);
    } catch {}
  }

  useEffect(() => {
    if (pathname === "/admin/login") return;
    loadPending();
    // Consulta liviana (solo pendientes) y solo con la pestaña visible, para no
    // consumir Disk IO de la base con pestañas olvidadas abiertas.
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") loadPending();
    }, 120_000);
    return () => clearInterval(interval);
  }, [pathname]);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    }
    if (notifOpen) document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [notifOpen]);

  function formatRelative(d: string) {
    const diff = Date.now() - new Date(d).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "ahora";
    if (mins < 60) return `hace ${mins}m`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `hace ${hours}h`;
    const days = Math.floor(hours / 24);
    return `hace ${days}d`;
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    router.push("/admin/login");
    router.refresh();
  }

  // Login page renders without admin chrome
  if (pathname === "/admin/login") {
    return <>{children}</>;
  }

  const unread = pending.length;
  const isHome = pathname === "/admin";
  const here = locate(pathname);
  const tab = "relative shrink-0 px-3 py-2.5 text-[13px] whitespace-nowrap transition";
  const tabOn = "text-white font-semibold after:absolute after:left-3 after:right-3 after:bottom-0 after:h-[3px] after:bg-white after:rounded-t";
  const tabOff = "text-blue-100/85 hover:text-white";

  return (
    <div className="flex flex-col min-h-screen">
      {/* Barra superior */}
      <header className="bg-[#0b2a4a] text-white sticky top-0 z-40 shadow print:hidden">
        <div className="flex items-center gap-3 px-4 lg:px-6 py-2">
          <Link href="/admin" className="shrink-0 leading-tight">
            <span className="block font-bold text-sm">ENAE</span>
            <span className="block text-[10px] text-blue-200">Administración</span>
          </Link>
          <div className="flex-1 min-w-0 max-w-md mx-auto">
            <AdminSearch />
          </div>
          <div className="relative shrink-0" ref={notifRef}>
            <button
              onClick={() => setNotifOpen((v) => !v)}
              className="relative p-2 rounded-lg hover:bg-white/10 transition"
              aria-label="Registros pendientes"
            >
              <svg className="w-5 h-5 text-blue-100" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
              </svg>
              {unread > 0 && (
                <span className="absolute -top-0.5 -right-0.5 bg-red-500 text-white text-[10px] font-bold rounded-full min-w-[18px] h-[18px] flex items-center justify-center px-1">
                  {unread > 9 ? "9+" : unread}
                </span>
              )}
            </button>
            {notifOpen && (
              <div className="absolute right-0 top-full mt-2 w-80 max-w-[calc(100vw-2rem)] bg-white rounded-lg shadow-xl border border-gray-200 z-50 text-gray-800">
                <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
                  <h3 className="text-sm font-semibold">Registros pendientes</h3>
                  {unread > 0 && <span className="text-xs text-gray-400">{unread} por revisar</span>}
                </div>
                <div className="max-h-80 overflow-y-auto">
                  {pending.length === 0 ? (
                    <div className="px-4 py-8 text-center text-gray-400 text-sm">No hay registros pendientes</div>
                  ) : (
                    pending.map((p) => (
                      <Link
                        key={p.id}
                        href={`/admin/registros/inscripcion/${p.id}`}
                        onClick={() => setNotifOpen(false)}
                        className="block px-4 py-3 border-b border-gray-50 hover:bg-gray-50"
                      >
                        <div className="text-sm font-medium text-gray-800">{p.first_name} {p.last_name}</div>
                        <div className="text-xs text-gray-500 truncate">{p.course_title || p.email}</div>
                        <div className="text-[10px] text-gray-400 mt-0.5">{formatRelative(p.created_at)}</div>
                      </Link>
                    ))
                  )}
                </div>
                <Link
                  href="/admin/registros"
                  onClick={() => setNotifOpen(false)}
                  className="block text-center text-xs text-[#0072CE] hover:text-[#003366] py-2 border-t border-gray-100 font-medium"
                >
                  Ver todos los registros
                </Link>
              </div>
            )}
          </div>
          <Link href="/" className="hidden sm:block shrink-0 text-xs text-blue-200 hover:text-white">Volver al sitio</Link>
          <button onClick={handleLogout} className="shrink-0 text-xs text-red-200 hover:text-white">Cerrar sesión</button>
        </div>

        {/* Pestañas por área; cada una despliega sus páginas */}
        <nav ref={menuRef} aria-label="Secciones" className="relative border-t border-white/10">
          <div className="flex overflow-x-auto px-1 lg:px-3 [scrollbar-width:none]">
            <Link href="/admin" className={`${tab} ${isHome ? tabOn : tabOff}`}>Inicio</Link>
            {NAV_SECTIONS.map((section) => {
              const active = here?.section.id === section.id && here.item.href !== "/admin/bandeja";
              return (
                <button
                  key={section.id}
                  type="button"
                  aria-expanded={openMenu === section.id}
                  onClick={() => setOpenMenu((v) => (v === section.id ? null : section.id))}
                  className={`${tab} ${active ? tabOn : tabOff} ${openMenu === section.id ? "bg-white/10 text-white" : ""}`}
                >
                  {section.label}
                </button>
              );
            })}
          </div>
          {openMenu && (() => {
            const section = NAV_SECTIONS.find((x) => x.id === openMenu)!;
            return (
              <div className="absolute left-0 right-0 top-full bg-white text-gray-800 shadow-xl border-b border-gray-200">
                <div className="max-w-[1500px] mx-auto px-4 lg:px-6 py-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-1">
                  {section.items.map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setOpenMenu(null)}
                      className={`flex items-center gap-2 px-3 py-2 rounded text-sm hover:bg-blue-50 ${here?.item.href === item.href ? "bg-blue-50 text-[#0a4a8a] font-semibold" : ""}`}
                    >
                      <span className="grayscale opacity-70" aria-hidden="true">{item.icon}</span>
                      {item.label}
                    </Link>
                  ))}
                </div>
              </div>
            );
          })()}
        </nav>
      </header>

      {/* Contenido */}
      {isHome ? (
        <main className="flex-1 p-4 lg:p-6 bg-gradient-to-b from-[#12365c] via-[#3f6694] to-[#8fb0d6]">
          {children}
        </main>
      ) : (
        <main className="flex-1 bg-gray-50 p-4 sm:p-6 lg:p-8 overflow-auto print:bg-white print:p-0 print:overflow-visible">
          <nav aria-label="Ubicación" className="text-xs text-gray-500 mb-4 flex flex-wrap items-center gap-1.5 print:hidden">
            <Link href="/admin" className="text-[#0072CE] hover:underline">← Inicio</Link>
            {here && (
              <>
                <span>/</span>
                <Link href={`/admin#${here.section.id}`} className="hover:underline">{here.section.label}</Link>
                <span>/</span>
                <Link href={here.item.href} className="hover:underline text-gray-700">{here.item.label}</Link>
              </>
            )}
          </nav>
          {children}
        </main>
      )}
    </div>
  );
}
