import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-service";
import { createSupabaseServer } from "@/lib/supabase-server";
import { isFreeFee } from "@/lib/fees";
import { normalizeOrganization } from "@/lib/organization";
import { sendAdminRegistrationNotification, sendReturningStudentWelcome } from "@/lib/email";
import { getWelcomeCourseInfo } from "@/lib/welcome-course-info";
import { ensureAccessDeadline } from "@/lib/access-deadline-server";

export async function POST(request: Request) {
  try {
    // Verify authenticated user
    const supabase = await createSupabaseServer();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "No autenticado. Inicia sesion primero." },
        { status: 401 }
      );
    }

    const { courseId, sessionId } = await request.json();

    if (!courseId) {
      return NextResponse.json(
        { error: "courseId es requerido." },
        { status: 400 }
      );
    }

    // Curso privado: no admite auto-inscripción (solo inscripción manual
    // desde el panel admin). select("*") tolera que la columna aún no exista.
    {
      const { data: courseVis } = await supabaseAdmin
        .from("courses")
        .select("*")
        .eq("id", courseId)
        .maybeSingle();
      if (courseVis?.is_private === true) {
        return NextResponse.json(
          { error: "Este curso no admite inscripción en línea. Contacta a ENAE Training." },
          { status: 403 }
        );
      }
    }

    // Get user's profile
    const { data: profile, error: profileErr } = await supabaseAdmin
      .from("profiles")
      .select("*")
      .eq("user_id", user.id)
      .single();

    if (profileErr || !profile) {
      return NextResponse.json(
        { error: "Perfil no encontrado." },
        { status: 400 }
      );
    }

    // Check if already registered for this course
    const { data: existingReg } = await supabaseAdmin
      .from("registrations")
      .select("id")
      .eq("email", profile.email)
      .eq("course_id", courseId)
      .single();

    if (existingReg) {
      return NextResponse.json(
        { error: "Ya estas inscrito en este curso.", registrationId: existingReg.id },
        { status: 400 }
      );
    }

    // Resolve session if not provided - get first active session
    let resolvedSessionId = sessionId || null;
    let resolvedSessionFee: string | null = null;
    if (!resolvedSessionId) {
      const { data: firstSession } = await supabaseAdmin
        .from("sessions")
        .select("id, fee")
        .eq("course_id", courseId)
        .eq("is_active", true)
        .limit(1)
        .single();
      if (firstSession) {
        resolvedSessionId = firstSession.id;
        resolvedSessionFee = firstSession.fee;
      }
    } else {
      const { data: sess } = await supabaseAdmin
        .from("sessions")
        .select("fee")
        .eq("id", resolvedSessionId)
        .single();
      if (sess) resolvedSessionFee = sess.fee;
    }

    const isFree = isFreeFee(resolvedSessionFee);

    // Create registration using existing profile data
    const regPayload: Record<string, any> = {
      course_id: courseId,
      session_id: resolvedSessionId,
      first_name: profile.first_name,
      last_name: profile.last_name,
      email: profile.email,
      rut: profile.rut || null,
      title: profile.title,
      job_title: profile.job_title,
      organization: normalizeOrganization(profile.organization),
      organization_type: profile.organization_type,
      address: profile.address,
      city: profile.city,
      state: profile.state,
      postal_code: profile.postal_code,
      country: profile.country || "Chile",
      phone: profile.phone,
      status: isFree ? "confirmed" : "pending",
    };

    let { data: registration, error: regError } = await supabaseAdmin
      .from("registrations")
      .insert(regPayload)
      .select()
      .single();

    // Fallback si la columna rut aún no existe
    if (regError && /rut|schema cache/i.test(regError.message)) {
      const { rut: _r, ...withoutRut } = regPayload;
      ({ data: registration, error: regError } = await supabaseAdmin
        .from("registrations")
        .insert(withoutRut)
        .select()
        .single());
    }

    if (regError) {
      return NextResponse.json(
        { error: "Error al crear registro: " + regError.message },
        { status: 400 }
      );
    }

    // Avisar al admin de la nueva inscripción (igual que el formulario público).
    try {
      const { data: course } = await supabaseAdmin
        .from("courses")
        .select("title")
        .eq("id", courseId)
        .single();
      const studentName = `${profile.first_name} ${profile.last_name}`;
      await sendAdminRegistrationNotification(
        studentName,
        profile.email,
        course?.title || "Curso",
        isFree
      );
    } catch (e) {
      console.error("Failed to send admin email (registro interno):", e);
    }

    // Bienvenida al alumno con la información del curso (antes no recibía nada).
    try {
      const welcome = await getWelcomeCourseInfo(courseId, resolvedSessionId);
      // Curso gratuito: el acceso queda habilitado ya y se fija el cierre.
      // Curso de pago: el cierre se fija al ingresar con el pago confirmado.
      const accessDeadline = isFree ? (await ensureAccessDeadline(registration.id)).deadline : null;
      await sendReturningStudentWelcome(
        profile.email,
        `${profile.first_name} ${profile.last_name}`,
        welcome.title,
        { ...welcome.info, accessDeadline },
        !isFree
      );
    } catch (e) {
      console.error("Failed to send student welcome (registro interno):", e);
    }

    return NextResponse.json({
      success: true,
      registrationId: registration.id,
    });
  } catch (error: any) {
    console.error("Internal registration error:", error);
    return NextResponse.json(
      { error: "Error interno del servidor" },
      { status: 500 }
    );
  }
}
