import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-service";
import { requireAdmin } from "@/lib/auth-instructor";
import { sendSynchronousClassInvitation, buildSynchronousClassInvitation } from "@/lib/email";

async function loadInvitation(id: string) {
  const { data: cls } = await supabaseAdmin
    .from("synchronous_classes")
    .select("*, courses(title, code)")
    .eq("id", id).maybeSingle();
  if (!cls) return null;

  // Alumnos seleccionados para esta clase (via class_attendance)
  const { data: att } = await supabaseAdmin
    .from("class_attendance").select("registration_id").eq("synchronous_class_id", id);
  const regIds = (att || []).map((a: any) => a.registration_id);
  const { data: regs } = regIds.length === 0
    ? { data: [] as any[] }
    : await supabaseAdmin
        .from("registrations")
        .select("first_name, last_name, email")
        .in("id", regIds);

  // starts_at/ends_at son la fuente vigente; scheduled_at/duration_minutes son legacy.
  const startsAt: string = cls.starts_at || cls.scheduled_at;
  const durationMin: number = cls.ends_at
    ? Math.max(1, Math.round((new Date(cls.ends_at).getTime() - new Date(startsAt).getTime()) / 60000))
    : cls.duration_minutes;

  const base = {
    courseTitle: cls.courses?.title || "Curso",
    classTitle: cls.title,
    kind: cls.kind,
    scheduledAt: startsAt,
    endsAt: cls.ends_at,
    durationMin,
    linkUrl: cls.link_url,
    description: cls.description,
  };
  const recipients = (regs || [])
    .map((r: any) => ({ email: r.email as string, name: `${r.first_name || ""} ${r.last_name || ""}`.trim() }))
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
  return { base, recipients };
}

// GET: vista previa — exactamente el correo que se enviará, sin enviar nada.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { id } = await params;
  const inv = await loadInvitation(id);
  if (!inv) return NextResponse.json({ error: "Clase no encontrada" }, { status: 404 });
  const sample = inv.recipients[0]?.name || "Nombre del alumno";
  const { subject, html } = buildSynchronousClassInvitation({ ...inv.base, studentName: sample });
  return NextResponse.json({ subject, html, recipients: inv.recipients, admin_email: auth.email });
}

// POST: envía. Con { test: true } manda una sola copia de prueba al administrador.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { id } = await params;
  const inv = await loadInvitation(id);
  if (!inv) return NextResponse.json({ error: "Clase no encontrada" }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  if (body?.test) {
    if (!auth.email) return NextResponse.json({ error: "No se pudo determinar tu correo" }, { status: 400 });
    try {
      await sendSynchronousClassInvitation({
        ...inv.base, to: auth.email, subjectPrefix: "[PRUEBA] ",
        studentName: inv.recipients[0]?.name || "Nombre del alumno",
      });
    } catch (e: any) {
      return NextResponse.json({ error: e?.message || "No se pudo enviar la prueba" }, { status: 500 });
    }
    return NextResponse.json({ test_sent_to: auth.email });
  }

  const results: { email: string; ok: boolean; error?: string }[] = [];
  for (const r of inv.recipients) {
    try {
      await sendSynchronousClassInvitation({ ...inv.base, to: r.email, studentName: r.name });
      results.push({ email: r.email, ok: true });
    } catch (e: any) {
      results.push({ email: r.email, ok: false, error: e?.message || "fallo" });
    }
  }

  await supabaseAdmin
    .from("synchronous_classes")
    .update({ invitation_sent_at: new Date().toISOString() })
    .eq("id", id);

  return NextResponse.json({
    sent: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
    results,
  });
}
