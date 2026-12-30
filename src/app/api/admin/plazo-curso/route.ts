import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-service";
import { createSupabaseServer } from "@/lib/supabase-server";
import { computeAccessDeadline, endOfDayInSantiago, isAccessExpired } from "@/lib/access-deadline";

// Cierre del curso por alumno (Admin › ficha de la inscripción):
//   GET  ?registration_id=…                         → plazo del curso y cierre del alumno
//   POST { registration_id, deadline: ISO | null }  → fija una fecha exacta (null = sin cierre)
//   POST { registration_id, extend_days: n }        → suma n días al cierre vigente
//                                                     (o a hoy, si ya venció o no tenía)
//
// Cierre de todo un curso (Admin › Cursos › Editar):
//   GET  ?course_id=…                               → cuántos alumnos siguen en curso
//   POST { course_id, deadline_date: "AAAA-MM-DD" } → fija ese día, 23:59 hora de Chile,
//                                                     a todos los alumnos en curso

async function requireAdmin() {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email) return { ok: false as const, status: 401, error: "No autenticado" };
  const { data: profile } = await supabaseAdmin
    .from("profiles").select("role").eq("email", user.email).maybeSingle();
  if (profile?.role !== "admin") return { ok: false as const, status: 403, error: "No autorizado" };
  return { ok: true as const };
}

async function load(registrationId: string) {
  const { data: reg } = await supabaseAdmin
    .from("registrations").select("*").eq("id", registrationId).maybeSingle();
  if (!reg) return null;
  const { data: course } = reg.course_id
    ? await supabaseAdmin.from("courses").select("*").eq("id", reg.course_id).maybeSingle()
    : { data: null };
  return {
    // false = falta ejecutar migration_plazo_curso.sql
    available: "access_deadline" in reg,
    deadline: (reg.access_deadline as string | null) || null,
    accessDays: (course?.access_days as number | null) ?? null,
    status: reg.status as string,
    expired: isAccessExpired(reg),
  };
}

/**
 * Alumnos que siguen cursando: inscripción confirmada y no egresados. A los
 * que ya completaron el curso el cierre no les afecta, así que no se tocan.
 */
async function loadCourseInProgress(courseId: string) {
  const { data, error } = await supabaseAdmin
    .from("registrations").select("*").eq("course_id", courseId).eq("status", "confirmed");
  if (error) return { error: error.message };
  const regs = (data || []).filter((r) => !r.is_alumni);
  return {
    ids: regs.map((r) => r.id as string),
    in_progress: regs.length,
    expired: regs.filter((r) => isAccessExpired(r)).length,
  };
}

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const params = new URL(request.url).searchParams;
  const courseId = params.get("course_id");
  if (courseId) {
    const c = await loadCourseInProgress(courseId);
    if ("error" in c) return NextResponse.json({ error: c.error }, { status: 400 });
    return NextResponse.json({ in_progress: c.in_progress, expired: c.expired });
  }
  const registrationId = params.get("registration_id");
  if (!registrationId) return NextResponse.json({ error: "registration_id requerido" }, { status: 400 });
  const info = await load(registrationId);
  if (!info) return NextResponse.json({ error: "Inscripción no encontrada" }, { status: 404 });
  return NextResponse.json(info);
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await request.json();

  if (typeof body.course_id === "string" && body.course_id) {
    const end = typeof body.deadline_date === "string" ? endOfDayInSantiago(body.deadline_date) : null;
    if (!end) return NextResponse.json({ error: "Fecha no válida" }, { status: 400 });
    if (end.getTime() <= Date.now()) {
      return NextResponse.json({ error: "La fecha de cierre debe ser hoy o posterior." }, { status: 400 });
    }
    const c = await loadCourseInProgress(body.course_id);
    if ("error" in c) return NextResponse.json({ error: c.error }, { status: 400 });
    if (c.ids.length > 0) {
      const { error } = await supabaseAdmin
        .from("registrations").update({ access_deadline: end.toISOString() }).in("id", c.ids);
      if (error) {
        const missing = /access_deadline/.test(error.message);
        return NextResponse.json(
          { error: missing ? "Falta ejecutar supabase/migration_plazo_curso.sql en Supabase." : error.message },
          { status: 400 }
        );
      }
    }
    return NextResponse.json({ success: true, updated: c.ids.length, deadline: end.toISOString() });
  }

  const registrationId: string | undefined = body.registration_id;
  if (!registrationId) return NextResponse.json({ error: "registration_id requerido" }, { status: 400 });

  const current = await load(registrationId);
  if (!current) return NextResponse.json({ error: "Inscripción no encontrada" }, { status: 404 });
  if (!current.available) {
    return NextResponse.json(
      { error: "Falta ejecutar supabase/migration_plazo_curso.sql en Supabase." },
      { status: 400 }
    );
  }

  let next: string | null;
  if (typeof body.extend_days === "number" && body.extend_days > 0) {
    const base =
      current.deadline && new Date(current.deadline).getTime() > Date.now()
        ? new Date(current.deadline)
        : new Date();
    next = computeAccessDeadline(Math.floor(body.extend_days), base).toISOString();
  } else if (body.deadline === null) {
    next = null;
  } else if (typeof body.deadline === "string" && !isNaN(new Date(body.deadline).getTime())) {
    next = new Date(body.deadline).toISOString();
  } else {
    return NextResponse.json({ error: "Fecha no válida" }, { status: 400 });
  }

  const { error } = await supabaseAdmin
    .from("registrations").update({ access_deadline: next }).eq("id", registrationId);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  return NextResponse.json({ success: true, ...(await load(registrationId)) });
}
