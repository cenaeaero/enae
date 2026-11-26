import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-service";
import { createSupabaseServer } from "@/lib/supabase-server";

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

    const newEmail = String(new_email).trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(newEmail)) {
      return NextResponse.json({ error: "Email inválido" }, { status: 400 });
    }

    // Get the current registration + linked profile
    const { data: reg } = await supabaseAdmin
      .from("registrations")
      .select("id, email")
      .eq("id", registration_id)
      .maybeSingle();
    if (!reg) {
      return NextResponse.json({ error: "Registro no encontrado" }, { status: 404 });
    }

    const oldEmail = String(reg.email || "").trim().toLowerCase();
    if (oldEmail === newEmail) {
      return NextResponse.json({ success: true, message: "El email es el mismo, no se realizó cambio" });
    }

    // Comparación sin distinguir mayúsculas (hay correos guardados con mayúsculas);
    // se escapan los comodines de LIKE porque "_" es común en correos.
    const like = (e: string) => e.replace(/[\\%_]/g, (c) => "\\" + c);

    // Ficha actual del alumno (por el correo antiguo)
    const { data: oldProfiles } = await supabaseAdmin
      .from("profiles")
      .select("id, user_id")
      .ilike("email", like(oldEmail))
      .limit(1);
    const oldProfile = oldProfiles?.[0] || null;

    // ¿El correo nuevo ya pertenece a OTRA ficha?
    const { data: clash } = await supabaseAdmin
      .from("profiles")
      .select("id, first_name, last_name")
      .ilike("email", like(newEmail));
    const other = (clash || []).find((p: any) => p.id !== oldProfile?.id);
    if (other) {
      const { count } = await supabaseAdmin
        .from("registrations")
        .select("id", { count: "exact", head: true })
        .ilike("email", like(newEmail));
      const quien = `${other.first_name || ""} ${other.last_name || ""}`.trim() || "sin nombre";
      return NextResponse.json({
        error: `El correo ${newEmail} ya está en uso por otra ficha (${quien}, ${count || 0} inscripción(es)). ` +
          `Si es la misma persona, fusiona ambas fichas en Admin → Duplicados; si la otra ficha sobra, elimínala en Admin → Perfiles y vuelve a intentar.`,
      }, { status: 400 });
    }

    // Cuenta de acceso: la enlazada a la ficha o, si no hay enlace, la que tenga el correo antiguo
    const findAuthByEmail = async (email: string): Promise<string | null> => {
      for (let page = 1; page <= 20; page++) {
        const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
        if (error) return null;
        const hit = data.users.find((u: any) => (u.email || "").toLowerCase() === email);
        if (hit) return hit.id;
        if (data.users.length < 1000) break;
      }
      return null;
    };
    const authUserId: string | null = oldProfile?.user_id || (await findAuthByEmail(oldEmail));

    if (authUserId) {
      const { error: authErr } = await supabaseAdmin.auth.admin.updateUserById(authUserId, {
        email: newEmail,
        email_confirm: true,
      });
      if (authErr) {
        const taken = /already|registered|exists/i.test(authErr.message);
        return NextResponse.json({
          error: taken
            ? `Ya existe una cuenta de acceso con el correo ${newEmail} (sin ficha asociada). Elimínala en Supabase → Authentication → Users y vuelve a intentar.`
            : "Error actualizando la cuenta de acceso: " + authErr.message,
        }, { status: taken ? 400 : 500 });
      }
    }

    // Ficha del alumno
    if (oldProfile) {
      const upd: any = { email: newEmail };
      if (!oldProfile.user_id && authUserId) upd.user_id = authUserId;
      const { error: profErr } = await supabaseAdmin.from("profiles").update(upd).eq("id", oldProfile.id);
      if (profErr) {
        return NextResponse.json({ error: "Error actualizando profile: " + profErr.message }, { status: 500 });
      }
    }

    // TODAS las inscripciones del alumno (puede estar en varios cursos)
    const { error: regErr } = await supabaseAdmin
      .from("registrations")
      .update({ email: newEmail })
      .ilike("email", like(oldEmail));
    if (regErr) {
      return NextResponse.json({ error: "Error actualizando registrations: " + regErr.message }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error("cambiar-email error:", err?.message);
    return NextResponse.json({ error: err?.message || "Error interno" }, { status: 500 });
  }
}
