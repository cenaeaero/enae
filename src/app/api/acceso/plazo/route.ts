import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-service";
import { createSupabaseServer } from "@/lib/supabase-server";
import { ensureAccessDeadline } from "@/lib/access-deadline-server";

// GET ?registration_id=… → cierre del curso para el alumno conectado.
// Si el curso tiene plazo y la inscripción aún no tiene fecha, la fija en este
// momento (primer ingreso con el acceso habilitado).
export async function GET(request: Request) {
  try {
    const supabase = await createSupabaseServer();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user?.email) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

    const registrationId = new URL(request.url).searchParams.get("registration_id");
    if (!registrationId) return NextResponse.json({ error: "registration_id requerido" }, { status: 400 });

    const { data: reg } = await supabaseAdmin
      .from("registrations")
      .select("id, email")
      .eq("id", registrationId)
      .maybeSingle();
    if (!reg) return NextResponse.json({ error: "Registro no encontrado" }, { status: 404 });

    const isOwner = (reg.email || "").toLowerCase() === user.email.toLowerCase();
    if (!isOwner) {
      const { data: profile } = await supabaseAdmin
        .from("profiles").select("role").eq("email", user.email).maybeSingle();
      if (profile?.role !== "admin") return NextResponse.json({ error: "No autorizado" }, { status: 403 });
      // El admin que revisa el curso de un alumno no debe iniciar su plazo
      const { data: full } = await supabaseAdmin
        .from("registrations").select("*").eq("id", registrationId).maybeSingle();
      return NextResponse.json({ deadline: full?.access_deadline || null, accessDays: null, expired: false });
    }

    return NextResponse.json(await ensureAccessDeadline(registrationId));
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Error interno" }, { status: 500 });
  }
}
