// Plazo para completar un curso — utilidades puras (sirven en servidor y navegador).
// Ver supabase/migration_plazo_curso.sql.

const TZ = "America/Santiago";

function santiagoParts(d: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value || 0);
  return { y: n("year"), m: n("month"), d: n("day"), h: n("hour"), mi: n("minute"), s: n("second") };
}

/** Instante UTC que corresponde a una fecha y hora de reloj en Chile. */
function santiagoWallTimeToDate(y: number, m: number, d: number, h: number, mi: number, s: number): Date {
  const target = Date.UTC(y, m - 1, d, h, mi, s);
  let guess = target;
  // Dos pasadas bastan para resolver el desfase horario (incluye cambios de hora)
  for (let i = 0; i < 2; i++) {
    const p = santiagoParts(new Date(guess));
    const shown = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
    guess += target - shown;
  }
  return new Date(guess);
}

/**
 * Cierre del curso: las 23:59:59 (hora de Chile) del día que resulta de sumar
 * `days` días corridos a la fecha de habilitación.
 */
export function computeAccessDeadline(days: number, from: Date = new Date()): Date {
  const p = santiagoParts(from);
  // Date.UTC normaliza el desborde de días (p. ej. 31 + 14)
  const end = new Date(Date.UTC(p.y, p.m - 1, p.d + days));
  return santiagoWallTimeToDate(end.getUTCFullYear(), end.getUTCMonth() + 1, end.getUTCDate(), 23, 59, 59);
}

/** Las 23:59:59 (hora de Chile) de una fecha "AAAA-MM-DD"; null si no es válida. */
export function endOfDayInSantiago(date: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  return santiagoWallTimeToDate(y, mo, d, 23, 59, 59);
}

/** "31 de diciembre de 2026, 23:59 hrs (hora de Chile)" */
export function formatAccessDeadline(iso: string | Date | null | undefined): string {
  if (!iso) return "";
  const d = typeof iso === "string" ? new Date(iso) : iso;
  if (isNaN(d.getTime())) return "";
  const fecha = new Intl.DateTimeFormat("es-CL", {
    timeZone: TZ,
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(d);
  const hora = new Intl.DateTimeFormat("es-CL", {
    timeZone: TZ,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(d);
  return `${fecha}, ${hora} hrs (hora de Chile)`;
}

/** Días completos que faltan para el cierre (0 si es hoy o ya venció). */
export function daysUntilDeadline(iso: string | null | undefined, now: Date = new Date()): number {
  if (!iso) return 0;
  const ms = new Date(iso).getTime() - now.getTime();
  return ms <= 0 ? 0 : Math.floor(ms / 86_400_000);
}

/**
 * El plazo solo bloquea a quien sigue cursando: una inscripción completada
 * (o de egresado) conserva el acceso para repasar.
 */
export function isAccessExpired(
  reg: { access_deadline?: string | null; status?: string | null; is_alumni?: boolean | null },
  now: Date = new Date()
): boolean {
  if (!reg.access_deadline) return false;
  if (reg.status === "completed" || reg.is_alumni) return false;
  return new Date(reg.access_deadline).getTime() < now.getTime();
}
