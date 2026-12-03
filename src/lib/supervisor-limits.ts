// Tope de supervisores por empresa. Debe coincidir con el CHECK de
// company_supervisors.slot (supabase/migration_supervisors_max5.sql).
export const MAX_SUPERVISORS = 5;
export const SUPERVISOR_SLOTS = Array.from({ length: MAX_SUPERVISORS }, (_, i) => i + 1);

/** Mensaje claro si la base de datos todavía tiene el tope anterior. */
export function slotErrorMessage(error: { code?: string; message: string }): string {
  return error.code === "23514"
    ? `La base de datos aún no acepta más de 3 supervisores por empresa. Falta ejecutar supabase/migration_supervisors_max5.sql en Supabase.`
    : error.message;
}
