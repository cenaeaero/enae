import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-service";
import { createSupabaseServer } from "@/lib/supabase-server";
import { buildCourseWelcomeEmail, sendCourseWelcomeEmail } from "@/lib/email";
import { getWelcomeCourseInfo } from "@/lib/welcome-course-info";
import { ensureAccessDeadline } from "@/lib/access-deadline-server";
import { computeAccessDeadline } from "@/lib/access-deadline";

// Correo de bienvenida a los alumnos de un curso (Admin › Cursos › Bienvenida):
//   GET  ?course_id=…                               → alumnos + vista previa del correo
//   POST { action: "prueba", course_id }            → envía una prueba al admin conectado
//   POST { action: "enviar", course_id, registration_id } → envía a UN alumno
// El envío a todos lo recorre el navegador alumno por alumno (progreso visible
// y sin riesgo de que la función se corte por tiempo).

async function requireAdmin() {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email) return { ok: false as const, status: 401, error: "No autenticado" };
  const { data: profile } = await supabaseAdmin
    .from("profiles").select("role, first_name").eq("email", user.email).maybeSingle();
  if (profile?.role !== "admin") return { ok: false as const, status: 403, error: "No autorizado" };
  return { ok: true as const, email: user.email, firstName: profile.first_name as string | null };
}

const ACTIVE_STATUSES = ["confirmed", "completed", "pending"];

type Student = {
  registration_id: string;
  name: string;
  email: string;
  status: string;
  session_id: string | null;
};

/** Alumnos del curso con inscripción vigente, sin correos repetidos. */
async function loadStudents(courseId: string): Promise<Student[]> {
  const { data } = await supabaseAdmin
    .from("registrations")
    .select("id, first_name, last_name, email, status, session_id, created_at")
    .eq("course_id", courseId)
    .in("status", ACTIVE_STATUSES)
    .order("last_name");
  const seen = new Set<string>();
  const out: Student[] = [];
  for (const r of data || []) {
    const email = (r.email || "").trim();
    const key = email.toLowerCase();
    if (!email || seen.has(key)) continue;
    seen.add(key);
    out.push({
      registration_id: r.id,
      name: `${r.first_name || ""} ${r.last_name || ""}`.trim(),
      email,
      status: r.status,
      session_id: r.session_id || null,
    });
  }
  return out;
}

/**
 * Cierre que se muestra en la vista previa y en la prueba: el del primer alumno
 * si ya lo tiene; si no, el que se le fijaría al enviar hoy. No guarda nada.
 */
async function sampleDeadline(student: Student | undefined, accessDays?: number | null): Promise<string | null> {
  if (student) {
    const { data } = await supabaseAdmin
      .from("registrations").select("*").eq("id", student.registration_id).maybeSingle();
    if (data?.access_deadline) return data.access_deadline;
  }
  return accessDays ? computeAccessDeadline(accessDays).toISOString() : null;
}

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const courseId = new URL(request.url).searchParams.get("course_id");
  if (!courseId) return NextResponse.json({ error: "course_id requerido" }, { status: 400 });

  const students = await loadStudents(courseId);
  const welcome = await getWelcomeCourseInfo(courseId, students[0]?.session_id);
  const preview = buildCourseWelcomeEmail({
    studentName: students[0]?.name || "Nombre del Alumno",
    courseName: welcome.title,
    courseInfo: { ...welcome.info, accessDeadline: await sampleDeadline(students[0], welcome.info.accessDays) },
  });

  return NextResponse.json({
    course_title: welcome.title,
    admin_email: auth.email,
    students: students.map(({ session_id: _s, ...s }) => s),
    preview,
  });
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { action, course_id: courseId, registration_id: registrationId } = await request.json();
  if (!courseId) return NextResponse.json({ error: "course_id requerido" }, { status: 400 });

  try {
    if (action === "prueba") {
      const students = await loadStudents(courseId);
      const welcome = await getWelcomeCourseInfo(courseId, students[0]?.session_id);
      await sendCourseWelcomeEmail({
        to: auth.email,
        subjectPrefix: "[PRUEBA] ",
        studentName: students[0]?.name || auth.firstName || "Nombre del Alumno",
        courseName: welcome.title,
        courseInfo: { ...welcome.info, accessDeadline: await sampleDeadline(students[0], welcome.info.accessDays) },
      });
      return NextResponse.json({ success: true, to: auth.email });
    }

    if (action === "enviar") {
      if (!registrationId) return NextResponse.json({ error: "registration_id requerido" }, { status: 400 });
      const { data: reg } = await supabaseAdmin
        .from("registrations")
        .select("id, first_name, last_name, email, status, session_id, course_id")
        .eq("id", registrationId)
        .maybeSingle();
      if (!reg || reg.course_id !== courseId || !reg.email) {
        return NextResponse.json({ error: "Inscripción no encontrada en este curso" }, { status: 404 });
      }
      const welcome = await getWelcomeCourseInfo(courseId, reg.session_id);
      // Fija el cierre del alumno si el curso tiene plazo y aún no tenía fecha
      // (solo inscripciones confirmadas), y lo informa en el correo.
      const access = await ensureAccessDeadline(reg.id);
      await sendCourseWelcomeEmail({
        to: reg.email,
        studentName: `${reg.first_name || ""} ${reg.last_name || ""}`.trim(),
        courseName: welcome.title,
        courseInfo: { ...welcome.info, accessDeadline: access.deadline },
        pendingPayment: reg.status === "pending",
      });
      return NextResponse.json({ success: true, to: reg.email });
    }

    return NextResponse.json({ error: "Acción no válida" }, { status: 400 });
  } catch (e: any) {
    console.error("[bienvenida-curso] fallo el envío", { action, courseId, registrationId, err: e?.message });
    return NextResponse.json({ error: e?.message || "Error al enviar el correo" }, { status: 500 });
  }
}
