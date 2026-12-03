"use client";

import SiteIndications from "@/components/SiteIndications";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import Link from "next/link";
import { isFreeFee } from "@/lib/fees";
import LaunchTile, { LAUNCH_BG, LAUNCH_GRID } from "@/components/LaunchTile";

type Registration = {
  id: string;
  course_id: string;
  status: string;
  created_at: string;
  course_title?: string;
  course_code?: string;
  moodle_url?: string;
  session_dates?: string;
  session_location?: string;
  session_modality?: string;
  session_fee?: string;
  session_price_usd?: number | null;
  institution?: string;
};

const statusColors: Record<string, string> = {
  pending: "bg-yellow-100 text-yellow-800 border-yellow-200",
  confirmed: "bg-green-100 text-green-800 border-green-200",
  completed: "bg-blue-100 text-blue-800 border-blue-200",
  rejected: "bg-red-100 text-red-800 border-red-200",
  cancelled: "bg-gray-100 text-gray-600 border-gray-200",
};

const statusLabels: Record<string, string> = {
  pending: "Pending",
  confirmed: "Confirmed",
  completed: "Completed",
  rejected: "Rejected",
  cancelled: "Cancelled",
};

export default function TpemsDashboard() {
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [loading, setLoading] = useState(true);
  const [payingId, setPayingId] = useState<string | null>(null);

  async function handlePay(reg: Registration) {
    if (!reg.session_fee) return;
    setPayingId(reg.id);

    // Parse fee string to number (e.g. "$350.000 CLP" → 350000)
    const amount = parseInt(reg.session_fee.replace(/[^0-9]/g, ""));
    if (!amount) {
      alert("No se pudo determinar el monto del pago.");
      setPayingId(null);
      return;
    }

    const res = await fetch("/api/pago/crear", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ registrationId: reg.id, amount }),
    });

    const data = await res.json();
    if (data.url && data.token) {
      // Redirect to Transbank with token via form POST
      const form = document.createElement("form");
      form.method = "POST";
      form.action = data.url;
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = "token_ws";
      input.value = data.token;
      form.appendChild(input);
      document.body.appendChild(form);
      form.submit();
    } else {
      alert("Error al iniciar el pago: " + (data.error || "Intenta nuevamente"));
      setPayingId(null);
    }
  }

  const [payingPaddleId, setPayingPaddleId] = useState<string | null>(null);

  // Carga Paddle.js una vez para el pago internacional (USD, Merchant of Record).
  useEffect(() => {
    const token = process.env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN;
    const env = process.env.NEXT_PUBLIC_PADDLE_ENV;
    if (!token || (window as any).Paddle) return;
    const script = document.createElement("script");
    script.src = "https://cdn.paddle.com/paddle/v2/paddle.js";
    script.async = true;
    script.onload = () => {
      const Paddle = (window as any).Paddle;
      if (!Paddle) return;
      if (env !== "production") Paddle.Environment.set("sandbox");
      Paddle.Initialize({
        token,
        eventCallback: (ev: any) => {
          if (ev?.name === "checkout.completed") {
            window.location.href = "/tpems/pago/exito?provider=paddle";
          }
        },
      });
    };
    document.body.appendChild(script);
  }, []);

  async function handlePayPaddle(reg: Registration) {
    setPayingPaddleId(reg.id);
    try {
      const res = await fetch("/api/pago/paddle/crear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ registrationId: reg.id }),
      });
      const data = await res.json();
      const Paddle = (window as any).Paddle;
      if (data.transactionId && Paddle) {
        Paddle.Checkout.open({ transactionId: data.transactionId });
      } else {
        alert("Error al iniciar el pago internacional: " + (data.error || "Intenta nuevamente"));
      }
    } catch (e: any) {
      alert("Error: " + (e?.message || "Intenta nuevamente"));
    } finally {
      setPayingPaddleId(null);
    }
  }

  const [isSupervisor, setIsSupervisor] = useState(false);
  const [isInstructor, setIsInstructor] = useState(false);
  const [practicas, setPracticas] = useState<any[]>([]);

  useEffect(() => {
    async function loadRegistrations() {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user?.email) {
        setLoading(false);
        return;
      }

      // Detectar si también es supervisor / instructor para mostrar accesos rápidos
      const { data: prof } = await supabase
        .from("profiles").select("id, role").eq("email", user.email).maybeSingle();
      if (prof) {
        if (prof.role === "instructor" || prof.role === "admin") setIsInstructor(true);
        const { count: supCount } = await supabase
          .from("company_supervisors").select("id", { count: "exact", head: true })
          .eq("profile_id", prof.id);
        if (supCount && supCount > 0) setIsSupervisor(true);
      }

      const { data, error } = await supabase
        .from("registrations")
        .select(
          `
          id,
          course_id,
          status,
          created_at,
          courses (title, code, moodle_url),
          sessions (dates, location, modality, fee, price_usd)
        `
        )
        .eq("email", user.email)
        .order("created_at", { ascending: false });

      if (!error && data) {
        setRegistrations(
          data.map((r: any) => ({
            id: r.id,
            course_id: r.course_id,
            status: r.status,
            created_at: r.created_at,
            course_title: r.courses?.title,
            course_code: r.courses?.code,
            moodle_url: r.courses?.moodle_url || undefined,
            session_dates: r.sessions?.dates,
            session_location: r.sessions?.location,
            session_modality: r.sessions?.modality,
            session_fee: r.sessions?.fee,
            session_price_usd: r.sessions?.price_usd ?? null,
            institution: "Escuela de Navegación Aérea (ENAE)",
          }))
        );

      }
      setLoading(false);

      // Clases prácticas asignadas (instructor, fecha, hora, lugar, evaluación)
      try {
        const res = await fetch("/api/practica-alumno").then((r) => r.json());
        setPracticas(res.practicas || []);
      } catch { /* sin prácticas */ }
    }

    loadRegistrations();
  }, []);

  return (
    <div className="max-w-5xl mx-auto px-4 py-6">
      {/* Accesos */}
      <div className={`rounded-lg p-3 sm:p-4 mb-6 ${LAUNCH_BG}`}>
        <h1 className="text-white/95 text-sm font-semibold mb-3">Inicio</h1>
        <div className={LAUNCH_GRID}>
          <LaunchTile item={{ href: "#mis-cursos", label: "Mis cursos", icon: "📚", value: loading ? null : registrations.length, foot: "inscripciones" }} />
          {registrations
            .filter((r) => r.status === "confirmed" || r.status === "completed")
            .slice(0, 4)
            .map((r) => (
              <LaunchTile key={r.id} item={{ href: `/tpems/curso/${r.id}`, label: r.course_title || "Curso", icon: "▶️", foot: r.status === "completed" ? "Completado · ver" : "Continuar curso" }} />
            ))}
          <LaunchTile item={{ href: "/tpems/cursos-disponibles", label: "Cursos disponibles", icon: "🧭", foot: "Inscribirme" }} />
          <LaunchTile item={{ href: "/tpems/mensajes", label: "Mensajes", icon: "💬" }} />
          <LaunchTile item={{ href: "/tpems/perfil", label: "Mi perfil", icon: "👤", foot: "Mis datos" }} />
          <LaunchTile item={{ href: "/tpems/transacciones", label: "Transacciones", icon: "💳", foot: "Mis pagos" }} />
          <LaunchTile item={{ href: "/tpems/cambiar-clave", label: "Cambiar contraseña", icon: "🔒" }} />
        </div>
      </div>

      <h2 id="mis-cursos" className="text-2xl font-light text-gray-800 mb-6 scroll-mt-28">
        Mis cursos
      </h2>

      {(isSupervisor || isInstructor) && (
        <div className="mb-6 flex flex-wrap gap-2 bg-blue-50 border border-blue-200 rounded-lg p-3">
          <p className="text-sm text-blue-800 font-medium mr-2">También tienes acceso a:</p>
          {isSupervisor && (
            <Link href="/supervisor" className="text-sm bg-[#1a3a52] hover:bg-[#0072CE] text-white px-3 py-1 rounded">
              🏢 Portal Supervisor
            </Link>
          )}
          {isInstructor && (
            <Link href="/instructor" className="text-sm bg-[#0072CE] hover:bg-[#005fa3] text-white px-3 py-1 rounded">
              🧑‍🏫 Portal Instructor
            </Link>
          )}
        </div>
      )}

      {practicas.length > 0 && (
        <div className="mb-6">
          <h2 className="text-lg font-semibold text-[#003366] mb-3">🛩️ Tu Clase Práctica de Vuelo</h2>
          <div className="space-y-3">
            {practicas.map((p) => (
              <div key={p.id} className="bg-white rounded-lg border border-gray-200 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-[#003366]">{p.course || "Clase práctica"}</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-1 mt-2 text-sm text-gray-700">
                      <p>📅 <strong>{p.scheduled_date ? new Date(p.scheduled_date + "T12:00:00").toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "Fecha por confirmar"}</strong>{p.start_time ? ` · ${p.start_time} hrs` : ""}</p>
                      <p>🧑‍🏫 Instructor: <strong>{p.instructor?.name}</strong></p>
                      <p>📍 {p.location_name || p.city || "Lugar por confirmar"}{" "}
                        {p.location_url && (
                          <a href={p.location_url} target="_blank" rel="noopener noreferrer" className="text-[#0072CE] hover:underline">Ver mapa</a>
                        )}
                      </p>
                      <p className="text-gray-500">
                        {p.instructor?.phone && <span>📞 {p.instructor.phone} · </span>}
                        <span className="break-all">{p.instructor?.email}</span>
                      </p>
                    </div>
                    <SiteIndications site={p.site} className="mt-3" />
                  </div>
                  <div className="text-right shrink-0 space-y-1.5">
                    {p.evaluation ? (
                      <>
                        <Link href={`/tpems/practica/${p.id}`} className="block text-sm bg-[#0072CE] hover:bg-[#005fa3] text-white px-4 py-1.5 rounded">
                          Ver evaluación
                        </Link>
                        {p.evaluation.status === "completed" && !p.evaluation.student_signed_at && (
                          <span className="block text-[11px] text-amber-600 font-medium">✍️ Pendiente tu firma</span>
                        )}
                        {p.evaluation.student_signed_at && (
                          <span className="block text-[11px] text-green-600">✓ Firmada</span>
                        )}
                      </>
                    ) : (
                      <span className="text-xs text-gray-400">Evaluación aún no registrada</span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {loading ? (
        <div className="text-center py-16 text-gray-400">Cargando...</div>
      ) : registrations.length === 0 ? (
        <div className="bg-white rounded-lg border border-gray-200 p-8 text-center">
          <svg
            className="w-16 h-16 text-gray-200 mx-auto mb-4"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1}
              d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
            />
          </svg>
          <h3 className="text-lg font-medium text-gray-500 mb-2">
            No tienes cursos registrados
          </h3>
          <p className="text-sm text-gray-400 mb-4">
            Inscríbete en un curso para verlo aquí.
          </p>
          <Link
            href="/cursos"
            className="text-[#0072CE] hover:underline text-sm font-medium"
          >
            Ver catálogo de cursos
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {registrations.map((reg) => {
            // Allow access if confirmed/completed, OR if pending but the course is free
            const isFree = isFreeFee(reg.session_fee);
            const hasAccess = reg.status === "confirmed" || reg.status === "completed" || (reg.status === "pending" && isFree);
            const CardWrapper = hasAccess ? Link : "div";
            const cardProps = hasAccess
              ? { href: `/tpems/curso/${reg.id}`, className: "block bg-white rounded-lg border border-gray-200 hover:shadow-md transition overflow-hidden cursor-pointer" }
              : { className: "block bg-white rounded-lg border border-gray-200 overflow-hidden" };

            return (
            <CardWrapper
              key={reg.id}
              {...(cardProps as any)}
            >
              <div className="flex">
                {/* Thumbnail */}
                <div className="w-28 sm:w-36 bg-gradient-to-br from-[#003366] to-[#004B87] flex items-center justify-center shrink-0">
                  <div className="text-center text-white p-3">
                    <svg
                      className="w-8 h-8 mx-auto mb-1 opacity-60"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={1}
                        d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
                      />
                    </svg>
                  </div>
                </div>

                {/* Content */}
                <div className="flex-1 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-base font-semibold text-gray-800 mb-0.5">
                        {reg.course_title || "Curso"}
                      </h2>
                      {reg.course_code && (
                        <p className="text-xs text-gray-400 mb-3">
                          {reg.course_code}
                        </p>
                      )}
                    </div>
                    <span
                      className={`text-xs font-medium px-2.5 py-1 rounded border shrink-0 ${statusColors[reg.status] || statusColors.pending}`}
                    >
                      {statusLabels[reg.status] || reg.status}
                    </span>
                  </div>

                  {/* Pay buttons */}
                  {reg.status === "pending" && reg.session_fee && !isFreeFee(reg.session_fee) && (
                    <div className="mt-2 mb-3 flex flex-wrap gap-2">
                      <button
                        onClick={(e) => {
                          e.preventDefault();
                          handlePay(reg);
                        }}
                        disabled={payingId === reg.id}
                        className="inline-flex items-center gap-2 bg-[#E91E63] hover:bg-[#C2185B] disabled:bg-pink-300 text-white text-sm font-medium px-5 py-2 rounded-lg transition"
                      >
                        {payingId === reg.id ? (
                          "Procesando..."
                        ) : (
                          <>
                            Pagar {reg.session_fee}
                            <svg
                              className="w-4 h-4"
                              fill="none"
                              stroke="currentColor"
                              viewBox="0 0 24 24"
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M17 8l4 4m0 0l-4 4m4-4H3"
                              />
                            </svg>
                          </>
                        )}
                      </button>

                      {/* Pago internacional (USD) vía Paddle — solo si la sesión tiene precio USD */}
                      {reg.session_price_usd && reg.session_price_usd > 0 && (
                        <button
                          onClick={(e) => {
                            e.preventDefault();
                            handlePayPaddle(reg);
                          }}
                          disabled={payingPaddleId === reg.id}
                          className="inline-flex items-center gap-2 bg-[#0072CE] hover:bg-[#005fa3] disabled:bg-blue-300 text-white text-sm font-medium px-5 py-2 rounded-lg transition"
                          title="Pago con tarjeta internacional en dólares"
                        >
                          {payingPaddleId === reg.id ? (
                            "Procesando..."
                          ) : (
                            <>🌎 Pagar USD ${reg.session_price_usd}</>
                          )}
                        </button>
                      )}
                    </div>
                  )}


                  <div className="flex flex-wrap gap-4 text-xs text-gray-500">
                    {reg.session_dates && (
                      <span className="flex items-center gap-1">
                        <svg
                          className="w-3.5 h-3.5"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
                          />
                        </svg>
                        {reg.session_dates}
                      </span>
                    )}
                    {reg.session_location && (
                      <span className="flex items-center gap-1">
                        <svg
                          className="w-3.5 h-3.5"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"
                          />
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"
                          />
                        </svg>
                        {reg.session_location}
                      </span>
                    )}
                    {reg.institution && (
                      <span className="flex items-center gap-1">
                        <svg
                          className="w-3.5 h-3.5"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9"
                          />
                        </svg>
                        {reg.institution}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </CardWrapper>
            );
          })}
        </div>
      )}

    </div>
  );
}
