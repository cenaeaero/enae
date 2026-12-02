import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-service";
import {
  sendStudentCredentials,
  sendAdminRegistrationNotification,
} from "@/lib/email";
import { isFreeFee } from "@/lib/fees";
import { normalizeOrganization } from "@/lib/organization";
import { validateId, formatRut, rutVariants } from "@/lib/rut";
import crypto from "crypto";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const {
      courseId,
      courseTitle,
      courseCode,
      sessionDates,
      title,
      firstName,
      lastName,
      email,
      nationalId,
      rut: rutRaw,
      ageGroup,
      jobTitle,
      organization: rawOrganization,
      organizationType,
      supervisorName,
      supervisorEmail,
      address,
      city,
      state,
      postalCode,
      country,
      phone,
      secondaryPhone,
      billingName,
      billingAddress,
      billingCity,
      billingCountry,
      howFound,
      comments,
      deliveryMode,
    } = body;

    const organization = normalizeOrganization(rawOrganization);

    // 0a. Validar identificador (RUT / DNI / Pasaporte) — obligatorio
    const idCheck = validateId(nationalId ?? rutRaw);
    if (!idCheck.valid) {
      return NextResponse.json({ error: idCheck.error }, { status: 400 });
    }
    const rutStored = formatRut(nationalId ?? rutRaw);

    // 0b. Unicidad de RUT: no permitir el mismo RUT con un email distinto
    const { data: rutConflicts } = await supabaseAdmin
      .from("profiles")
      .select("email")
      .in("rut", rutVariants(nationalId ?? rutRaw));
    const conflict = (rutConflicts || []).find(
      (p: any) => (p.email || "").toLowerCase() !== (email || "").toLowerCase(),
    );
    if (conflict) {
      return NextResponse.json(
        {
          error:
            "Ese RUT / identificador ya está registrado con otro correo. Ingresa al portal de alumnos con la cuenta existente.",
          existingStudent: true,
        },
        { status: 409 },
      );
    }

    // 0. Resolve course UUID first — needed to check duplicate registrations
    let resolvedCourseId = courseId;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(courseId);
    if (!isUuid) {
      // Try matching by code first, then by title
      let courseMatch = null;
      if (courseCode) {
        const { data } = await supabaseAdmin
          .from("courses")
          .select("id")
          .eq("code", courseCode)
          .single();
        courseMatch = data;
      }
      if (!courseMatch && courseTitle) {
        const { data } = await supabaseAdmin
          .from("courses")
          .select("id")
          .eq("title", courseTitle)
          .single();
        courseMatch = data;
      }
      if (courseMatch) {
        resolvedCourseId = courseMatch.id;
      } else {
        return NextResponse.json(
          { error: "Curso no encontrado en la base de datos." },
          { status: 400 }
        );
      }
    }

    // Curso privado: activo, pero sin inscripción pública (solo inscripción
    // manual desde el panel admin). select("*") para no fallar si la columna
    // is_private aún no existe en la base.
    {
      const { data: courseVis } = await supabaseAdmin
        .from("courses")
        .select("*")
        .eq("id", resolvedCourseId)
        .maybeSingle();
      if (courseVis?.is_private === true) {
        return NextResponse.json(
          { error: "Este curso no admite inscripción en línea. Contacta a ENAE Training." },
          { status: 403 }
        );
      }
    }

    // 1. Check if student already exists — check BOTH profile and auth
    const { data: existingProfile } = await supabaseAdmin
      .from("profiles")
      .select("id, user_id, email")
      .eq("email", email)
      .single();

    // Also check registrations directly (covers case where profile has no user_id)
    const { data: existingRegs } = await supabaseAdmin
      .from("registrations")
      .select("id, course_id")
      .eq("email", email);

    const hasExistingAccount = existingProfile != null || (existingRegs && existingRegs.length > 0);

    if (hasExistingAccount) {
      // Check if already registered for THIS specific course
      const alreadyInCourse = existingRegs?.some(
        (r: any) => r.course_id === resolvedCourseId
      );

      if (alreadyInCourse) {
        return NextResponse.json({
          existingStudent: true,
          alreadyCourseRegistered: true,
          message:
            "Ya estas registrado en este curso. Ingresa al portal de alumnos para ver tu inscripcion.",
        });
      }

      return NextResponse.json({
        existingStudent: true,
        message:
          "Ya tienes una cuenta en ENAE. Ingresa al portal de alumnos para adquirir este curso desde la seccion Cursos Disponibles.",
      });
    }

    // 2. New student — create auth user with temporary password
    const password = crypto.randomBytes(4).toString("hex"); // 8 char hex

    const { data: authData, error: authError } =
      await supabaseAdmin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: `${firstName} ${lastName}`,
        },
      });

    let userId = authData?.user?.id;

    if (authError) {
      if (authError.message.includes("already been registered")) {
        // Auth user exists in Supabase Auth but has no profile/registrations
        // This means they have an account — redirect to portal
        return NextResponse.json({
          existingStudent: true,
          message:
            "Ya tienes una cuenta en ENAE. Ingresa al portal de alumnos para adquirir este curso desde la seccion Cursos Disponibles.",
        });
      } else {
        return NextResponse.json(
          { error: "Error al crear usuario: " + authError.message },
          { status: 400 }
        );
      }
    }

    // 3. Create profile
    const profileData: Record<string, any> = {
      user_id: userId,
      title,
      first_name: firstName,
      last_name: lastName,
      email,
      rut: rutStored,
      job_title: jobTitle,
      organization,
      organization_type: organizationType,
      supervisor_name: supervisorName,
      supervisor_email: supervisorEmail,
      address,
      city,
      state,
      postal_code: postalCode,
      country: country || "Chile",
      phone,
      secondary_phone: secondaryPhone,
      role: "student",
    };

    // Try with must_change_password first; if column doesn't exist, retry without
    let { error: profileError } = await supabaseAdmin
      .from("profiles")
      .upsert({ ...profileData, must_change_password: true }, { onConflict: "email" });

    if (profileError) {
      console.error("Profile upsert error (with must_change_password):", profileError);
      // Retry without must_change_password in case column doesn't exist yet
      const { error: retryError } = await supabaseAdmin
        .from("profiles")
        .upsert(profileData, { onConflict: "email" });
      if (retryError) {
        console.error("Profile upsert retry error:", retryError);
      }
    }

    // 4. Resolve session UUID
    let resolvedSessionId = null;
    let resolvedSessionFee: string | null = null;
    if (sessionDates && resolvedCourseId) {
      const { data: sessionMatch } = await supabaseAdmin
        .from("sessions")
        .select("id, fee")
        .eq("course_id", resolvedCourseId)
        .eq("dates", sessionDates)
        .single();
      if (sessionMatch) {
        resolvedSessionId = sessionMatch.id;
        resolvedSessionFee = sessionMatch.fee;
      } else {
        // Fallback: get first active session for this course
        const { data: firstSession } = await supabaseAdmin
          .from("sessions")
          .select("id, fee")
          .eq("course_id", resolvedCourseId)
          .eq("is_active", true)
          .limit(1)
          .single();
        if (firstSession) {
          resolvedSessionId = firstSession.id;
          resolvedSessionFee = firstSession.fee;
        }
      }
    }

    const isFree = isFreeFee(resolvedSessionFee);

    // 4b. Cupos por modalidad (cursos híbridos con elección de asistencia).
    // Presencial y Online tienen su propio cupo en la sesión; si la modalidad
    // elegida está llena, se bloquea la inscripción con un mensaje claro.
    if ((deliveryMode === "online" || deliveryMode === "presencial") && resolvedSessionId) {
      const { data: sess } = await supabaseAdmin
        .from("sessions")
        .select("capacity_presencial, capacity_online")
        .eq("id", resolvedSessionId)
        .maybeSingle();
      const cap = deliveryMode === "online"
        ? (sess as any)?.capacity_online
        : (sess as any)?.capacity_presencial;
      if (typeof cap === "number" && cap >= 0) {
        const { count } = await supabaseAdmin
          .from("registrations")
          .select("id", { count: "exact", head: true })
          .eq("session_id", resolvedSessionId)
          .eq("delivery_mode", deliveryMode)
          .in("status", ["pending", "confirmed", "completed"]);
        if ((count || 0) >= cap) {
          return NextResponse.json({
            error: deliveryMode === "online"
              ? "Los cupos online sincrónicos de esta sesión están completos. Escríbenos a escuela@enae.cl para ampliar el cupo."
              : "Los cupos presenciales de esta sesión están completos. Puedes inscribirte en modalidad online sincrónico o escribirnos a escuela@enae.cl.",
            capacity_full: true,
          }, { status: 409 });
        }
      }
    }

    // 5. Create registration
    const regPayload: Record<string, any> = {
      course_id: resolvedCourseId,
      session_id: resolvedSessionId,
      first_name: firstName,
      last_name: lastName,
      email,
      rut: rutStored,
      title,
      age_group: ageGroup,
      job_title: jobTitle,
      organization,
      organization_type: organizationType,
      supervisor_name: supervisorName,
      supervisor_email: supervisorEmail,
      address,
      city,
      state,
      postal_code: postalCode,
      country: country || "Chile",
      phone,
      billing_name: billingName,
      billing_address: billingAddress,
      billing_city: billingCity,
      billing_country: billingCountry,
      how_found: howFound,
      comments,
      status: isFree ? "confirmed" : "pending",
      source: "self",
      ...(deliveryMode === "online" || deliveryMode === "presencial" ? { delivery_mode: deliveryMode } : {}),
    };

    let { data: registration, error: regError } = await supabaseAdmin
      .from("registrations")
      .insert(regPayload)
      .select()
      .single();

    // Fallback si la columna rut aún no existe (migración no corrida todavía)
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

    // 6. Get course name for emails
    const { data: course } = await supabaseAdmin
      .from("courses")
      .select("title")
      .eq("id", resolvedCourseId)
      .single();

    const courseName = course?.title || "Curso ENAE";
    const studentName = `${firstName} ${lastName}`;

    // 7. Send emails (don't fail the request if email fails)
    try {
      await sendStudentCredentials(email, password, studentName, courseName, isFree);
    } catch (e) {
      console.error("Failed to send student email:", e);
    }

    try {
      await sendAdminRegistrationNotification(studentName, email, courseName, isFree);
    } catch (e) {
      console.error("Failed to send admin email:", e);
    }

    return NextResponse.json({
      success: true,
      registrationId: registration.id,
    });
  } catch (error: any) {
    console.error("Registration error:", error);
    return NextResponse.json(
      { error: "Error interno del servidor" },
      { status: 500 }
    );
  }
}
