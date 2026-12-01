import { supabaseAdmin } from "@/lib/supabase-service";
import { computeAccessDeadline, isAccessExpired } from "@/lib/access-deadline";

export type AccessStatus = {
  /** Cierre del curso para el alumno (ISO) o null si no aplica */
  deadline: string | null;
  /** Plazo del curso en días, o null si el curso no tiene límite */
  accessDays: number | null;
  expired: boolean;
};

const NONE: AccessStatus = { deadline: null, accessDays: null, expired: false };

/**
 * Devuelve el cierre del curso para una inscripción y, si el curso tiene plazo
 * y el alumno ya tiene el acceso habilitado (inscripción confirmada) pero aún
 * no tiene fecha, la fija: hoy + access_days.
 *
 * Usa select("*") y nunca lanza, para que nada falle si la migración
 * migration_plazo_curso.sql todavía no se ha aplicado.
 */
export async function ensureAccessDeadline(registrationId: string): Promise<AccessStatus> {
  try {
    const { data: reg } = await supabaseAdmin
      .from("registrations")
      .select("*")
      .eq("id", registrationId)
      .maybeSingle();
    if (!reg || !reg.course_id) return NONE;

    const { data: course } = await supabaseAdmin
      .from("courses")
      .select("*")
      .eq("id", reg.course_id)
      .maybeSingle();
    const accessDays: number | null =
      typeof course?.access_days === "number" && course.access_days > 0 ? course.access_days : null;

    let deadline: string | null = reg.access_deadline || null;

    if (!deadline && accessDays && reg.status === "confirmed" && !reg.is_alumni) {
      const computed = computeAccessDeadline(accessDays).toISOString();
      // .is(null) evita pisar una fecha fijada en paralelo (p. ej. por el admin)
      const { error } = await supabaseAdmin
        .from("registrations")
        .update({ access_deadline: computed })
        .eq("id", registrationId)
        .is("access_deadline", null);
      if (!error) deadline = computed;
    }

    return {
      deadline,
      accessDays,
      expired: isAccessExpired({ access_deadline: deadline, status: reg.status, is_alumni: reg.is_alumni }),
    };
  } catch (e) {
    console.error("[access-deadline] no se pudo resolver el plazo", e);
    return NONE;
  }
}
