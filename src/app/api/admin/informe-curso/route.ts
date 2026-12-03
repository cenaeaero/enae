import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-service";
import { requireAdmin } from "@/lib/auth-instructor";
import { findFinalExam } from "@/lib/examen-directo";

// Datos para el informe al mandante de un curso: descripción, objetivos y
// materias; alumnos con asistencia, notas y resultado. Solo lectura.
export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const courseId = new URL(request.url).searchParams.get("course_id");
  if (!courseId) return NextResponse.json({ error: "course_id requerido" }, { status: 400 });

  try {
    const { data: course } = await supabaseAdmin.from("courses").select("*").eq("id", courseId).maybeSingle();
    if (!course) return NextResponse.json({ error: "Curso no encontrado" }, { status: 404 });

    const [{ data: modules }, { data: items }, { data: classes }, regsRes] = await Promise.all([
      supabaseAdmin.from("course_modules").select("*").eq("course_id", courseId).order("sort_order"),
      supabaseAdmin.from("grade_items").select("id, name, weight, sort_order").eq("course_id", courseId).order("sort_order"),
      supabaseAdmin.from("synchronous_classes").select("*").eq("course_id", courseId),
      supabaseAdmin.from("registrations").select("*").eq("course_id", courseId).in("status", ["confirmed", "completed"]).order("last_name"),
    ]);
    if (regsRes.error) throw new Error(regsRes.error.message);
    const regs: any[] = regsRes.data || [];
    const regIds = regs.map((r) => r.id);
    const emails = regs.map((r) => r.email).filter(Boolean);
    const classList = (classes || [])
      .map((c: any) => ({ id: c.id, title: c.title, date: c.starts_at || c.scheduled_at || null, kind: c.kind || "class" }))
      .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
    const classIds = classList.map((c) => c.id);

    const exam = await findFinalExam(courseId).catch(() => null);
    const none = { data: [] as any[] };
    const [{ data: grades }, { data: att }, { data: attempts }, { data: diplomas }, { data: profiles }] = await Promise.all([
      regIds.length ? supabaseAdmin.from("student_grades").select("registration_id, grade_item_id, score").in("registration_id", regIds) : none,
      regIds.length && classIds.length
        ? supabaseAdmin.from("class_attendance").select("registration_id, synchronous_class_id, status").in("synchronous_class_id", classIds).in("registration_id", regIds)
        : none,
      regIds.length && exam
        ? supabaseAdmin.from("exam_attempts").select("registration_id, score").eq("exam_id", exam.examId).eq("status", "completed").in("registration_id", regIds)
        : none,
      regIds.length ? supabaseAdmin.from("diplomas").select("registration_id, verification_code").in("registration_id", regIds) : none,
      emails.length ? supabaseAdmin.from("profiles").select("email, rut, role").in("email", emails) : none,
    ]);
    const profByEmail = new Map((profiles || []).map((p: any) => [String(p.email || "").toLowerCase(), p]));

    const students = regs
      .filter((r) => !["admin", "instructor"].includes(profByEmail.get(String(r.email || "").toLowerCase())?.role))
      .map((r) => {
        const mine = (att || []).filter((a: any) => a.registration_id === r.id);
        const present = mine.filter((a: any) => a.status === "present").length;
        const late = mine.filter((a: any) => a.status === "late").length;
        const tries = (attempts || []).filter((a: any) => a.registration_id === r.id);
        const g: Record<string, number> = {};
        for (const row of grades || []) if (row.registration_id === r.id && row.score != null) g[row.grade_item_id] = Number(row.score);
        return {
          id: r.id,
          name: `${r.first_name || ""} ${r.last_name || ""}`.trim(),
          rut: r.rut || profByEmail.get(String(r.email || "").toLowerCase())?.rut || null,
          email: r.email,
          organization: r.organization || r.company || null,
          status: r.status,
          // Asistencia solo sobre clases donde el alumno fue convocado
          attendance: { present, late, absent: mine.length - present - late, total: mine.length },
          grades: g,
          exam_score: tries.length ? Math.max(...tries.map((a: any) => Number(a.score) || 0)) : null,
          final_score: r.final_score != null ? Number(r.final_score) : null,
          grade_status: r.grade_status || null,
          diploma: (diplomas || []).find((d: any) => d.registration_id === r.id)?.verification_code || null,
        };
      });

    return NextResponse.json({
      course: {
        id: course.id, title: course.title, code: course.code, description: course.description || null,
        goal: course.goal || null, objectives: course.objectives || null, topics: course.modules || null,
        duration: course.duration || null, modality: course.modality || null, area: course.area || null,
        min_attendance_pct: course.min_attendance_pct ?? null,
      },
      modules: (modules || []).map((m: any) => ({ id: m.id, title: m.title, description: m.description || null })),
      grade_items: items || [],
      classes: classList,
      exam: exam ? { title: exam.activityTitle, passing: exam.passingScore, questions: exam.questionsPerAttempt || exam.questionCount } : null,
      students,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Error interno" }, { status: 500 });
  }
}
