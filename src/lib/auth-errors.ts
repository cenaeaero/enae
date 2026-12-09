// Traduce al español los errores de Supabase Auth que ve el alumno al
// cambiar o restablecer su contraseña (Supabase los entrega en inglés).
type AuthLikeError = { message?: string; code?: string; status?: number } | null | undefined;

export function authErrorMessage(err: AuthLikeError): string {
  if (!err) return "";
  const code = err.code || "";
  const msg = (err.message || "").toLowerCase();

  if (code === "same_password" || msg.includes("different from the old password")) {
    return "La nueva contraseña debe ser distinta a la actual.";
  }
  if (code === "weak_password" || msg.includes("password should")) {
    const min = msg.match(/at least (\d+) characters/);
    if (min) return `La contraseña es muy débil: debe tener al menos ${min[1]} caracteres.`;
    return "La contraseña es muy débil. Usa al menos 8 caracteres combinando letras y números.";
  }
  if (code === "otp_expired" || msg.includes("link is invalid or has expired")) {
    return "El enlace expiró o ya fue utilizado. Solicita uno nuevo desde el login.";
  }
  if (
    code === "session_not_found" ||
    code === "session_expired" ||
    msg.includes("auth session missing") ||
    msg.includes("session from session_id")
  ) {
    return "Tu sesión de restablecimiento expiró. Solicita un nuevo enlace desde el login.";
  }
  if (code === "over_request_rate_limit" || err.status === 429 || msg.includes("rate limit")) {
    return "Demasiados intentos. Espera unos minutos y vuelve a intentarlo.";
  }
  return "No se pudo actualizar la contraseña. Intenta nuevamente.";
}

// Apaga la marca must_change_password del perfil. Reintenta una vez y
// devuelve false si el servidor no la pudo actualizar (p. ej. sin sesión).
export async function markPasswordChanged(): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch("/api/perfil/password-changed", {
        method: "POST",
        credentials: "same-origin",
      });
      if (res.ok) return true;
      if (res.status === 401) return false; // sin sesión: reintentar no ayuda
    } catch {
      // error de red: reintenta
    }
  }
  return false;
}
