import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-service";
import { requireAdmin } from "@/lib/auth-instructor";
import { sendStudentCredentials } from "@/lib/email";
import crypto from "crypto";
import { changeStudentEmail } from "@/lib/cambiar-email";
import { normalizeOrganization } from "@/lib/organization";

// GET: lista todos los perfiles (server-side, bypass RLS)
export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { data, error } = await supabaseAdmin
    .from("profiles")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ profiles: data || [] });
}

// PATCH: actualiza un perfil (server-side, bypass RLS)
export async function PATCH(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await request.json();
  const { id, ...updates } = body;
  if (!id) return NextResponse.json({ error: "id requerido" }, { status: 400 });

  // Si cambia email: cuenta de acceso + ficha + inscripciones, todo junto
  let note: string | undefined;
  if (updates.email) {
    const { data: prof } = await supabaseAdmin.from("profiles").select("email").eq("id", id).maybeSingle();
    const next = String(updates.email).trim().toLowerCase();
    if (prof && (prof.email || "").trim().toLowerCase() !== next) {
      const r = await changeStudentEmail(prof.email, next, id);
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
      note = r.note;
    }
    updates.email = next;
  }

  // Si viene la organización: el vínculo con el maestro de empresas (company_id)
  // debe seguir al texto. Antes solo cambiaba el texto y el alumno seguía
  // figurando en la empresa anterior (ficha, supervisores, inscripción por empresa).
  let companySync: { company_id: string | null; organization: string | null } | null = null;
  if ("organization" in updates) {
    const org = normalizeOrganization(updates.organization);
    updates.organization = org;
    const { data: cur } = await supabaseAdmin
      .from("profiles").select("company_id, companies!profiles_company_id_fkey(name)").eq("id", id).maybeSingle();
    const curCompany = (cur as any)?.companies;
    const linkedName: string | null = (Array.isArray(curCompany) ? curCompany[0]?.name : curCompany?.name) || null;
    if (linkedName !== org) {
      let companyId: string | null = null;
      if (org) {
        const { data: co } = await supabaseAdmin.from("companies").select("id").eq("name", org).maybeSingle();
        companyId = co?.id || null;
      }
      updates.company_id = companyId;
      companySync = { company_id: companyId, organization: org };
    }
  }

  const { data, error } = await supabaseAdmin
    .from("profiles").update(updates).eq("id", id).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Las inscripciones del alumno guardan su propia copia de la empresa
  if (companySync && data?.email) {
    const { error: regErr } = await supabaseAdmin
      .from("registrations")
      .update({ company_id: companySync.company_id, organization: companySync.organization, company: companySync.organization })
      .eq("email", data.email);
    if (regErr) console.error("No se pudo actualizar la empresa en las inscripciones:", regErr.message);
  }
  return NextResponse.json({ profile: data, note });
}

// DELETE: borra perfil y su auth user
export async function DELETE(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id requerido" }, { status: 400 });

  const { data: prof } = await supabaseAdmin
    .from("profiles").select("user_id, email").eq("id", id).maybeSingle();

  // Borra las inscripciones del alumno para no dejar filas huérfanas.
  // Las tablas hijas (notas, exámenes, pagos, diplomas, etc.) caen por ON DELETE CASCADE.
  // 1) ligadas por profile_id
  await supabaseAdmin.from("registrations").delete().eq("profile_id", id);
  // 2) huérfanas por email (profile_id ya NULL de borrados anteriores)
  if (prof?.email) {
    await supabaseAdmin
      .from("registrations")
      .delete()
      .is("profile_id", null)
      .ilike("email", prof.email);
  }

  await supabaseAdmin.from("profiles").delete().eq("id", id);
  if (prof?.user_id) {
    try { await supabaseAdmin.auth.admin.deleteUser(prof.user_id); } catch {}
  }
  return NextResponse.json({ ok: true });
}

// Crea un perfil con un rol específico (student | instructor | supervisor | admin)
// Si el email no existe en auth, crea la cuenta y envía credenciales.
export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await request.json();
  const { email, first_name, last_name, rut, phone, role, company_id, organization, send_credentials } = body;

  if (!email || !first_name || !last_name || !role) {
    return NextResponse.json({ error: "email, first_name, last_name y role requeridos" }, { status: 400 });
  }
  if (!["student","instructor","supervisor","admin"].includes(role)) {
    return NextResponse.json({ error: "role inválido" }, { status: 400 });
  }

  const normalizedEmail = String(email).toLowerCase().trim();

  // ¿Existe auth?
  const { data: existingProfile } = await supabaseAdmin
    .from("profiles").select("id, user_id, role").eq("email", normalizedEmail).maybeSingle();

  // "supervisor" NO es un rol válido en profiles (CHECK: student|instructor|admin).
  // El acceso al portal de supervisor se otorga por filas en company_supervisors,
  // así que una persona puede ser supervisor y además alumno/instructor/admin.
  let dbRole: string = role === "supervisor" ? (existingProfile?.role || "student") : role;
  // Nunca degradar el rol de un perfil existente (p.ej. un admin que se registra
  // también como supervisor no debe perder su acceso de administrador).
  const rank: Record<string, number> = { student: 0, instructor: 1, admin: 2 };
  if (existingProfile?.role && (rank[existingProfile.role] ?? 0) > (rank[dbRole] ?? 0)) {
    dbRole = existingProfile.role;
  }

  let userId: string | undefined = existingProfile?.user_id || undefined;
  let createdCredentials = false;
  let password: string | null = null;

  if (!userId) {
    password = crypto.randomBytes(4).toString("hex");
    const { data: authData, error: authErr } = await supabaseAdmin.auth.admin.createUser({
      email: normalizedEmail, password, email_confirm: true,
      user_metadata: { full_name: `${first_name} ${last_name}` },
    });
    if (authErr && !authErr.message.includes("already been registered")) {
      return NextResponse.json({ error: authErr.message }, { status: 500 });
    }
    if (authData?.user) {
      userId = authData.user.id;
      createdCredentials = true;
    } else {
      // Buscar el usuario existente
      const { data: users } = await supabaseAdmin.auth.admin.listUsers();
      const ex = users?.users?.find((u: any) => u.email === normalizedEmail);
      if (ex) userId = ex.id;
    }
  }

  // Normaliza organización (trim + UPPERCASE) para no duplicar empresas por mayúsculas
  const orgClean = typeof organization === "string" && organization.trim()
    ? organization.trim().replace(/\s+/g, " ").toUpperCase()
    : null;

  const profilePayload: Record<string, any> = {
    user_id: userId,
    first_name, last_name, email: normalizedEmail,
    rut: rut || null, phone: phone || null,
    role: dbRole, company_id: company_id || null,
    organization: orgClean,
  };

  const { data: profile, error: pErr } = await supabaseAdmin
    .from("profiles").upsert(profilePayload, { onConflict: "email" }).select().single();
  if (pErr) return NextResponse.json({ error: pErr.message }, { status: 500 });

  // Enviar credenciales si se creó la cuenta y el admin lo pidió
  if (createdCredentials && password && send_credentials !== false) {
    try {
      await sendStudentCredentials(normalizedEmail, password, `${first_name} ${last_name}`, "Portal ENAE");
    } catch (e) { console.error(e); }
  }

  return NextResponse.json({ profile, credentialsSent: createdCredentials, tempPassword: createdCredentials ? password : null });
}
