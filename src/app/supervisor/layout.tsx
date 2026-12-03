"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

const nav = [
  { href: "/supervisor", label: "Inicio", icon: "📊" },
  { href: "/supervisor/alumnos", label: "Mis Alumnos", icon: "🎓" },
  { href: "/supervisor/informes", label: "Informes", icon: "📊" },
  { href: "/supervisor/finanzas", label: "Finanzas", icon: "💰" },
];

export default function SupervisorLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user?.email) { router.push("/tpems/login?next=/supervisor"); return; }
      const { data: profile } = await supabase.from("profiles").select("id, role").eq("email", user.email).maybeSingle();
      if (!profile) { router.push("/tpems"); return; }
      // Admin entra siempre. Otros entran si tienen empresa asignada como supervisor.
      if (profile.role !== "admin") {
        const { count } = await supabase
          .from("company_supervisors").select("id", { count: "exact", head: true })
          .eq("profile_id", profile.id);
        if (!count) { router.push("/tpems"); return; }
      }
      setEmail(user.email);
      setAuthChecked(true);
    })();
  }, [router]);

  async function logout() {
    await supabase.auth.signOut();
    router.push("/tpems/login");
  }

  if (!authChecked) return <div className="text-center py-16 text-gray-400">Cargando…</div>;

  return (
    <div className="flex flex-col min-h-screen">
      <header className="bg-[#0b2a4a] text-white sticky top-0 z-40 shadow print:hidden">
        <div className="flex items-center gap-3 px-4 lg:px-6 py-2">
          <Link href="/supervisor" className="shrink-0 leading-tight">
            <span className="block font-bold text-sm">ENAE</span>
            <span className="block text-[10px] text-blue-200">Portal Supervisor</span>
          </Link>
          <span className="flex-1 min-w-0 text-xs text-blue-200 truncate text-right sm:text-left sm:ml-4">{email}</span>
          <Link href="/portal" className="hidden sm:block shrink-0 text-xs text-blue-200 hover:text-white">Cambiar portal</Link>
          <Link href="/" className="hidden sm:block shrink-0 text-xs text-blue-200 hover:text-white">Volver al sitio</Link>
          <button onClick={logout} className="shrink-0 text-xs text-red-200 hover:text-white">Cerrar sesión</button>
        </div>
        <nav aria-label="Secciones" className="flex overflow-x-auto px-1 lg:px-3 border-t border-white/10 [scrollbar-width:none]">
          {nav.map((n) => {
            const active = pathname === n.href || (n.href !== "/supervisor" && pathname.startsWith(n.href));
            return (
              <Link key={n.href} href={n.href}
                className={`relative shrink-0 px-3 py-2.5 text-[13px] whitespace-nowrap transition ${
                  active
                    ? "text-white font-semibold after:absolute after:left-3 after:right-3 after:bottom-0 after:h-[3px] after:bg-white after:rounded-t"
                    : "text-blue-100/85 hover:text-white"
                }`}>
                {n.label}
              </Link>
            );
          })}
        </nav>
      </header>
      <main className="flex-1 bg-gray-50 p-4 sm:p-6 lg:p-8 overflow-auto print:bg-white print:p-0">{children}</main>
    </div>
  );
}
