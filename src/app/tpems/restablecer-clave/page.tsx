"use client";

import { useState, useEffect, useRef, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import Image from "next/image";
import { supabase } from "@/lib/supabase";
import { authErrorMessage, markPasswordChanged } from "@/lib/auth-errors";

// El correo de recuperación llega con fragmentos en el hash
// (#access_token=...&type=recovery), que el cliente PKCE de @supabase/ssr no
// procesa. Este cliente "implicit" solo sirve para leer ese hash; NO guarda la
// sesión (persistSession: false). La sesión se traspasa de inmediato al
// cliente normal (cookies) para que el servidor y el portal la reconozcan.
const hashClient = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { auth: { flowType: "implicit", detectSessionInUrl: true, persistSession: false, autoRefreshToken: false } }
);

const LINK_EXPIRED = "El enlace expiró o ya fue utilizado. Solicita uno nuevo desde el login.";

export default function RestablecerClavePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#ECEFF1] flex items-center justify-center text-gray-400">Cargando...</div>}>
      <RestablecerClaveContent />
    </Suspense>
  );
}

function RestablecerClaveContent() {
  const searchParams = useSearchParams();
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const [linkError, setLinkError] = useState("");
  const [verifying, setVerifying] = useState(false);
  const handedOff = useRef(false);

  // Enlace nuevo (plantilla con {{ .TokenHash }}): el token de un solo uso NO se
  // canjea al abrir la página, solo cuando el usuario pulsa "Continuar". Así los
  // filtros de correo corporativos (Outlook Safe Links, Defender, etc.), que
  // abren los enlaces para analizarlos, ya no lo gastan antes que el alumno.
  const tokenHash = searchParams.get("token_hash");

  const isMinLength = newPassword.length >= 6;
  const passwordsMatch = confirmPassword.length > 0 && newPassword === confirmPassword;
  const canSubmit = isMinLength && passwordsMatch && !saving;

  useEffect(() => {
    let cancelled = false;

    // Con token_hash se espera el clic del usuario (ver continueWithToken).
    if (tokenHash) return;

    // Copia la sesión de recuperación al cliente con cookies.
    async function handOff(accessToken: string, refreshToken: string) {
      if (handedOff.current) return;
      handedOff.current = true;
      const { error: setErr } = await supabase.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });
      if (cancelled) return;
      if (setErr) {
        handedOff.current = false;
        setLinkError(LINK_EXPIRED);
      } else {
        setSessionReady(true);
      }
    }

    // El enlace puede llegar con un error en el hash (p. ej. otp_expired cuando
    // el enlace ya se usó o un filtro de correo lo abrió antes que el usuario).
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    if (hash.get("error") || hash.get("error_code")) {
      queueMicrotask(() => { if (!cancelled) setLinkError(LINK_EXPIRED); });
      return () => { cancelled = true; };
    }

    const { data: { subscription } } = hashClient.auth.onAuthStateChange((event, session) => {
      if (session && (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN")) {
        handOff(session.access_token, session.refresh_token);
      }
    });

    const code = searchParams.get("code");
    if (code) {
      // Flujo PKCE (correos antiguos o reenviados desde /auth/callback):
      // el verificador PKCE está en las cookies del cliente normal.
      supabase.auth.exchangeCodeForSession(code).then(async ({ error: codeError }) => {
        if (cancelled) return;
        if (!codeError) return setSessionReady(true);
        const { data: { session } } = await supabase.auth.getSession();
        if (cancelled) return;
        if (session) setSessionReady(true);
        else setLinkError(LINK_EXPIRED);
      });
    } else {
      // Sin código: esperamos a que hashClient procese el hash.
      hashClient.auth.getSession().then(async ({ data: { session } }) => {
        if (cancelled) return;
        if (session) return handOff(session.access_token, session.refresh_token);
        // Sin hash válido: sirve solo si ya hay una sesión activa en cookies.
        const { data: { session: cookieSession } } = await supabase.auth.getSession();
        if (cancelled || handedOff.current) return;
        if (cookieSession) setSessionReady(true);
        else setLinkError(LINK_EXPIRED);
      });
    }

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [searchParams, tokenHash]);

  async function continueWithToken() {
    if (!tokenHash) return;
    setVerifying(true);
    setLinkError("");
    const { error: otpError } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: "recovery",
    });
    if (otpError) {
      // Si ya hay sesión (p. ej. doble clic), igual se puede continuar.
      const { data: { session } } = await supabase.auth.getSession();
      if (session) setSessionReady(true);
      else setLinkError(LINK_EXPIRED);
    } else {
      setSessionReady(true);
    }
    setVerifying(false);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    if (!isMinLength) {
      setError("La contraseña debe tener al menos 6 caracteres.");
      return;
    }
    if (!passwordsMatch) {
      setError("Las contraseñas no coinciden.");
      return;
    }

    setSaving(true);

    const { error: authError } = await supabase.auth.updateUser({
      password: newPassword,
    });

    if (authError) {
      setError(authErrorMessage(authError));
      setSaving(false);
      return;
    }

    // Apaga la marca de "clave temporal" para que el portal no vuelva a
    // exigir el cambio. Ahora sí hay sesión en cookies, así que el servidor
    // reconoce al usuario.
    const flagCleared = await markPasswordChanged();
    if (!flagCleared) {
      console.error("No se pudo marcar must_change_password = false tras el restablecimiento");
    }

    setSuccess(true);
    setSaving(false);
  }

  if (success) {
    return (
      <div className="min-h-screen bg-[#ECEFF1] flex flex-col items-center justify-center px-4">
        <div className="bg-white rounded-lg shadow-sm border border-gray-200 w-full max-w-md p-8 text-center">
          <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4">
            <svg className="w-8 h-8 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <h2 className="text-xl font-bold text-[#003366] mb-2">
            Contrasena actualizada
          </h2>
          <p className="text-gray-600 mb-6">
            Tu contrasena ha sido restablecida exitosamente.
          </p>
          <a
            href="/portal"
            className="inline-block bg-[#4FC3F7] hover:bg-[#29B6F6] text-white font-medium px-6 py-3 rounded-lg transition"
          >
            Ir al Portal de Alumnos
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#ECEFF1] flex flex-col items-center justify-center px-4">
      {/* Logo */}
      <div className="mb-10 flex items-center gap-3">
        <Image
          src="/img/logo-enae.png"
          alt="ENAE"
          width={50}
          height={50}
          className="object-contain"
        />
        <div className="border-l border-gray-300 pl-3">
          <span className="text-2xl font-light text-[#003366]">
            ENAE <span className="text-[#F57C00]">TPEMS</span>
          </span>
          <p className="text-[10px] text-gray-400 -mt-0.5 tracking-wider">
            ELECTRONIC MANAGEMENT SYSTEM
          </p>
        </div>
      </div>

      <div className="bg-white rounded-lg shadow-sm border border-gray-200 w-full max-w-md p-8">
        <h1 className="text-2xl font-light text-center text-gray-700 mb-2">
          Restablecer Contrasena
        </h1>
        <p className="text-center text-gray-400 mb-6">
          Ingresa tu nueva contrasena.
        </p>

        {linkError ? (
          <div className="text-center py-6">
            <div className="bg-red-50 border border-red-200 text-red-600 px-4 py-3 rounded-md text-sm mb-4">
              {linkError}
            </div>
            <a href="/tpems/login" className="inline-block text-[#0288D1] hover:underline text-sm">
              Solicitar un nuevo enlace
            </a>
          </div>
        ) : !sessionReady && tokenHash ? (
          <div className="text-center py-4">
            <p className="text-gray-500 text-sm mb-5">
              Pulsa el botón para continuar con el restablecimiento de tu contraseña.
            </p>
            <button
              type="button"
              onClick={continueWithToken}
              disabled={verifying}
              className="w-full py-3.5 bg-[#4FC3F7] hover:bg-[#29B6F6] disabled:bg-[#B3E5FC] disabled:cursor-not-allowed text-white font-medium rounded-md transition text-base"
            >
              {verifying ? "Verificando..." : "Continuar"}
            </button>
          </div>
        ) : !sessionReady ? (
          <div className="text-center py-8 text-gray-400 text-sm">
            Verificando enlace de restablecimiento...
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">
                Nueva contrasena
              </label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                placeholder="Minimo 6 caracteres"
                className="w-full py-3 px-4 border border-gray-200 rounded-md text-gray-600 placeholder-gray-400 focus:outline-none focus:border-[#4FC3F7] focus:ring-1 focus:ring-[#4FC3F7]"
                autoFocus
              />
              {newPassword.length > 0 && (
                <div className="flex items-center gap-1.5 mt-1.5">
                  <div className={`w-3 h-3 rounded-full ${isMinLength ? "bg-green-500" : "bg-gray-300"}`} />
                  <span className={`text-xs ${isMinLength ? "text-green-600" : "text-gray-400"}`}>
                    Minimo 6 caracteres ({newPassword.length}/6)
                  </span>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">
                Confirmar contrasena
              </label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                placeholder="Repite la contrasena"
                className="w-full py-3 px-4 border border-gray-200 rounded-md text-gray-600 placeholder-gray-400 focus:outline-none focus:border-[#4FC3F7] focus:ring-1 focus:ring-[#4FC3F7]"
              />
              {confirmPassword.length > 0 && (
                <div className="flex items-center gap-1.5 mt-1.5">
                  <div className={`w-3 h-3 rounded-full ${passwordsMatch ? "bg-green-500" : "bg-red-400"}`} />
                  <span className={`text-xs ${passwordsMatch ? "text-green-600" : "text-red-500"}`}>
                    {passwordsMatch ? "Las contrasenas coinciden" : "Las contrasenas no coinciden"}
                  </span>
                </div>
              )}
            </div>

            {error && (
              <div className="bg-red-50 border border-red-200 text-red-600 px-4 py-3 rounded-md text-sm">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={!canSubmit}
              className="w-full py-3.5 bg-[#4FC3F7] hover:bg-[#29B6F6] disabled:bg-[#B3E5FC] disabled:cursor-not-allowed text-white font-medium rounded-md transition text-base"
            >
              {saving ? "Actualizando..." : "Restablecer Contrasena"}
            </button>
          </form>
        )}
      </div>

      <a
        href="/tpems/login"
        className="mt-6 inline-block text-[#4FC3F7] hover:text-[#0288D1] text-sm"
      >
        ← Volver al Login
      </a>
    </div>
  );
}
