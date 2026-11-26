import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-service";
import { createSupabaseServer } from "@/lib/supabase-server";
import { changeStudentEmail } from "@/lib/cambiar-email";

// POST: change a student's email everywhere (auth, profiles, registrations)
// Body: { registration_id: string, new_email: string }
export async function POST(request: Request) {
  try {
    const supabase = await createSupabaseServer();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user?.email) {
      return NextResponse.json({ error: "No autenticado" }, { status: 401 });
    }

    // Verify caller is admin
    const { data: callerProfile } = await supabaseAdmin
      .from("profiles")
      .select("role")
      .eq("user_id", user.id)
      .maybeSingle();
    let isAdmin = callerProfile?.role === "admin";
    if (!isAdmin) {
      const { data: byEmail } = await supabaseAdmin
        .from("profiles").select("role").eq("email", user.email).maybeSingle();
      isAdmin = byEmail?.role === "admin";
    }
    if (!isAdmin) {
      return NextResponse.json({ error: "No autorizado" }, { status: 403 });
    }

    const { registration_id, new_email } = await request.json();
    if (!registration_id || !new_email) {
      return NextResponse.json({ error: "registration_id y new_email son requeridos" }, { status: 400 });
    }

    const { data: reg } = await supabaseAdmin
      .from("registrations")
      .select("id, email")
      .eq("id", registration_id)
      .maybeSingle();
    if (!reg) {
      return NextResponse.json({ error: "Registro no encontrado" }, { status: 404 });
    }

    const result = await changeStudentEmail(reg.email, new_email);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ success: true, message: result.note });
  } catch (err: any) {
    console.error("cambiar-email error:", err?.message);
    return NextResponse.json({ error: err?.message || "Error interno" }, { status: 500 });
  }
}
