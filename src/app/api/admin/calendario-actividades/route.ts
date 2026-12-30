import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-service";
import { requireAdmin } from "@/lib/auth-instructor";
import { normTime } from "@/lib/practice-calendar";

// Actividades del calendario que no son clases prácticas por alumno
// (p. ej. un curso teórico de día completo). Ver migration_calendario_actividades.sql.
//   POST   { title, date_from, date_to?, start_time?, end_time?, include_weekends?,
//            instructor_email?, practice_site_id?, location_name?, notes?, kind? }
//   DELETE ?id=…
// La lectura va por /api/practicas/calendario, junto con las clases prácticas.

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 92;

function missingTable(msg: string) {
  return /calendar_activities/.test(msg) && /(does not exist|schema cache|not find)/i.test(msg);
}
const MIGRATION = "Falta ejecutar supabase/migration_calendario_actividades.sql en Supabase.";

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const b = await request.json().catch(() => ({}));
  const title = typeof b.title === "string" ? b.title.trim() : "";
  const dateFrom: string = b.date_from || "";
  const dateTo: string = b.date_to || dateFrom;
  if (!title) return NextResponse.json({ error: "Indica el nombre de la actividad." }, { status: 400 });
  if (!ISO.test(dateFrom) || !ISO.test(dateTo)) return NextResponse.json({ error: "Fecha no válida." }, { status: 400 });
  if (dateTo < dateFrom) return NextResponse.json({ error: "La fecha de término es anterior a la de inicio." }, { status: 400 });
  const days = (Date.parse(dateTo) - Date.parse(dateFrom)) / 86_400_000 + 1;
  if (days > MAX_DAYS) return NextResponse.json({ error: `El rango no puede superar ${MAX_DAYS} días.` }, { status: 400 });

  const start = normTime(b.start_time);
  const end = normTime(b.end_time);
  if (start && end && end <= start) {
    return NextResponse.json({ error: "La hora de término debe ser posterior a la de inicio." }, { status: 400 });
  }

  const { data, error } = await supabaseAdmin
    .from("calendar_activities")
    .insert({
      title,
      kind: b.kind === "otro" ? "otro" : "teorico",
      date_from: dateFrom,
      date_to: dateTo,
      include_weekends: !!b.include_weekends,
      start_time: start,
      end_time: end,
      instructor_email: typeof b.instructor_email === "string" && b.instructor_email ? b.instructor_email.toLowerCase() : null,
      practice_site_id: b.practice_site_id || null,
      location_name: typeof b.location_name === "string" && b.location_name.trim() ? b.location_name.trim() : null,
      notes: typeof b.notes === "string" && b.notes.trim() ? b.notes.trim() : null,
      created_by: auth.email,
    })
    .select("id")
    .single();
  if (error) {
    return NextResponse.json({ error: missingTable(error.message) ? MIGRATION : error.message }, { status: 400 });
  }
  return NextResponse.json({ success: true, id: data.id });
}

export async function DELETE(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id requerido" }, { status: 400 });
  const { error } = await supabaseAdmin.from("calendar_activities").delete().eq("id", id);
  if (error) {
    return NextResponse.json({ error: missingTable(error.message) ? MIGRATION : error.message }, { status: 400 });
  }
  return NextResponse.json({ success: true });
}
