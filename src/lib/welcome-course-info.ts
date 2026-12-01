import { supabaseAdmin } from "@/lib/supabase-service";
import type { WelcomeCourseInfo } from "@/lib/email";

/**
 * Reúne los datos del curso (y de la sesión, si la hay) que se informan al
 * alumno en el correo de bienvenida. Nunca lanza: ante un error devuelve lo
 * que tenga, para no bloquear la inscripción.
 */
export async function getWelcomeCourseInfo(
  courseId: string,
  sessionId?: string | null
): Promise<{ title: string; info: WelcomeCourseInfo }> {
  let title = "Curso ENAE";
  const info: WelcomeCourseInfo = {};
  try {
    const { data: c } = await supabaseAdmin
      .from("courses")
      .select("*")
      .eq("id", courseId)
      .maybeSingle();
    if (c) {
      title = c.title || title;
      info.code = c.code ?? null;
      info.duration = c.duration ?? null;
      info.modality = c.modality ?? null;
      info.instructor = c.instructor_name ?? null;
      info.description = c.description ?? null;
      info.imageUrl = c.image_url ?? null;
      info.accessDays = typeof c.access_days === "number" && c.access_days > 0 ? c.access_days : null;
    }
    let q = supabaseAdmin
      .from("sessions")
      .select("dates, location, modality")
      .eq("course_id", courseId);
    q = sessionId ? q.eq("id", sessionId) : q.eq("is_active", true);
    const { data: sess } = await q.limit(1).maybeSingle();
    if (sess) {
      info.dates = sess.dates ?? null;
      info.location = sess.location ?? null;
      if (sess.modality) info.modality = sess.modality;
    }
  } catch (e) {
    console.error("[welcome-course-info] no se pudo leer el curso", e);
  }
  return { title, info };
}
