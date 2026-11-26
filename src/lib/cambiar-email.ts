import { supabaseAdmin } from "@/lib/supabase-service";

// Cambia el correo de un alumno en todas partes: cuenta de acceso (auth),
// ficha (profiles) e inscripciones (registrations).

type Result = { ok: true; note?: string } | { ok: false; status: number; error: string };

// "_" y "%" son comodines de LIKE y "_" es común en correos.
const like = (e: string) => e.replace(/[\\%_]/g, (c) => "\\" + c);

async function findAuthByEmail(email: string): Promise<string | null> {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) return null;
    const hit = data.users.find((u: any) => (u.email || "").toLowerCase() === email);
    if (hit) return hit.id;
    if (data.users.length < 1000) break;
  }
  return null;
}

export async function changeStudentEmail(oldEmailRaw: string, newEmailRaw: string, profileId?: string): Promise<Result> {
  const oldEmail = String(oldEmailRaw || "").trim().toLowerCase();
  const newEmail = String(newEmailRaw || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) return { ok: false, status: 400, error: "Email inválido" };
  if (oldEmail === newEmail) return { ok: true, note: "El email es el mismo, no se realizó cambio" };

  // Ficha actual del alumno
  let oldProfile: any = null;
  if (profileId) {
    const { data } = await supabaseAdmin.from("profiles").select("id, user_id").eq("id", profileId).maybeSingle();
    oldProfile = data;
  } else {
    const { data } = await supabaseAdmin.from("profiles").select("id, user_id").ilike("email", like(oldEmail)).limit(1);
    oldProfile = data?.[0] || null;
  }

  // ¿El correo nuevo ya pertenece a OTRA ficha?
  const { data: clash } = await supabaseAdmin
    .from("profiles").select("id, first_name, last_name").ilike("email", like(newEmail));
  const other = (clash || []).find((p: any) => p.id !== oldProfile?.id);
  if (other) {
    const { count } = await supabaseAdmin
      .from("registrations").select("id", { count: "exact", head: true }).ilike("email", like(newEmail));
    const quien = `${other.first_name || ""} ${other.last_name || ""}`.trim() || "sin nombre";
    return {
      ok: false, status: 400,
      error: `El correo ${newEmail} ya está en uso por otra ficha (${quien}, ${count || 0} inscripción(es)). ` +
        `Si es la misma persona, fusiona ambas fichas en Admin → Duplicados; si la otra ficha sobra, elimínala en Admin → Perfiles y vuelve a intentar.`,
    };
  }

  // Cuenta de acceso actual y, si existe, una cuenta que ya tenga el correo nuevo
  const authUserId: string | null = oldProfile?.user_id || (oldEmail ? await findAuthByEmail(oldEmail) : null);
  const newAuthId = await findAuthByEmail(newEmail);
  let linkedUserId = authUserId;
  let note: string | undefined;

  if (newAuthId && newAuthId !== authUserId) {
    // Ya hay una cuenta de acceso con el correo correcto y ninguna ficha la usa:
    // se enlaza la ficha del alumno a esa cuenta en vez de renombrar la antigua.
    linkedUserId = newAuthId;
    note = `Ya existía una cuenta de acceso con ${newEmail}; la ficha quedó enlazada a esa cuenta. Si el alumno no recuerda su clave, asígnale una nueva desde su inscripción.`;
  } else if (authUserId) {
    const { error: authErr } = await supabaseAdmin.auth.admin.updateUserById(authUserId, {
      email: newEmail,
      email_confirm: true,
    });
    if (authErr) {
      return { ok: false, status: 500, error: "No se pudo cambiar el correo de la cuenta de acceso: " + authErr.message };
    }
  }

  if (oldProfile) {
    const upd: any = { email: newEmail };
    if (linkedUserId && linkedUserId !== oldProfile.user_id) upd.user_id = linkedUserId;
    const { error } = await supabaseAdmin.from("profiles").update(upd).eq("id", oldProfile.id);
    if (error) return { ok: false, status: 500, error: "Error actualizando la ficha: " + error.message };
  }

  if (oldEmail) {
    const { error } = await supabaseAdmin
      .from("registrations").update({ email: newEmail }).ilike("email", like(oldEmail));
    if (error) return { ok: false, status: 500, error: "Error actualizando inscripciones: " + error.message };
  }

  return { ok: true, note };
}
