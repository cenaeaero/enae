import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-service";
import { requireInstructor } from "@/lib/auth-instructor";
import { type PracticeClass, classKey, locationKey, normTime, shiftsOf } from "@/lib/practice-calendar";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

// GET ?from=YYYY-MM-DD&to=YYYY-MM-DD -> clases prácticas programadas en el rango,
// agrupadas por instructor + fecha + hora + lugar. Lo usan el calendario del admin
// y el aviso de choques al programar una clase (admin e instructor).
// Los instructores no reciben nombres de alumnos, solo la ocupación.
export async function GET(request: Request) {
  const auth = await requireInstructor();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const u = new URL(request.url);
  const from = u.searchParams.get("from") || "";
  const to = u.searchParams.get("to") || from;
  if (!ISO.test(from) || !ISO.test(to)) {
    return NextResponse.json({ error: "from y to requeridos (YYYY-MM-DD)" }, { status: 400 });
  }

  const { data: rows, error } = await supabaseAdmin
    .from("instructor_assignments")
    .select("*, registrations(first_name, last_name, courses(title, code))")
    .gte("scheduled_date", from)
    .lte("scheduled_date", to)
    .in("kind", ["practical", "both"])
    .neq("status", "cancelled")
    .order("scheduled_date");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const [{ data: instructors }, { data: sites }] = await Promise.all([
    supabaseAdmin.from("profiles").select("email, first_name, last_name, role").in("role", ["instructor", "admin"]),
    // Si la migración de lugares no está, sites queda null y se usa el texto libre.
    supabaseAdmin.from("practice_sites").select("id, name, city, capacity_students, status").order("name"),
  ]);

  const nameOf: Record<string, string> = {};
  for (const p of instructors || []) {
    nameOf[(p.email || "").toLowerCase()] = [p.first_name, p.last_name].filter(Boolean).join(" ").trim() || p.email;
  }
  const siteOf: Record<string, { name: string; city: string | null; capacity_students: number | null }> = {};
  for (const s of sites || []) siteOf[s.id] = s;

  const groups = new Map<string, PracticeClass>();
  for (const r of (rows || []) as any[]) {
    const email = (r.instructor_email || "").toLowerCase();
    const time = normTime(r.start_time);
    const siteId: string | null = r.practice_site_id || null;
    const site = siteId ? siteOf[siteId] : null;
    const location: string | null = site?.name || r.location_name || null;
    const key = classKey(r.scheduled_date, email, time, locationKey(siteId, location));
    let g = groups.get(key);
    if (!g) {
      g = {
        key,
        date: r.scheduled_date,
        start_time: time,
        shifts: shiftsOf(time),
        instructor_email: email,
        instructor_name: nameOf[email] || email,
        site_id: siteId,
        location,
        city: r.city || site?.city || null,
        capacity: site?.capacity_students ?? null,
        courses: [],
        assignment_ids: [],
        students: [],
        count: 0,
        completed: true,
      };
      groups.set(key, g);
    }
    const reg = r.registrations;
    const course = reg?.courses?.code || reg?.courses?.title;
    if (course && !g.courses.includes(course)) g.courses.push(course);
    g.assignment_ids.push(r.id);
    if (auth.isAdmin) g.students.push([reg?.first_name, reg?.last_name].filter(Boolean).join(" ").trim() || "Alumno");
    g.count++;
    if (r.status !== "completed") g.completed = false;
  }

  const classes = Array.from(groups.values()).sort((a, b) =>
    a.date.localeCompare(b.date) || (a.start_time || "").localeCompare(b.start_time || ""));

  return NextResponse.json({
    classes,
    me: auth.email.toLowerCase(),
    isAdmin: auth.isAdmin,
    // Listas para los filtros y el verificador del calendario (solo admin)
    instructors: auth.isAdmin
      ? (instructors || [])
          .filter((p) => p.role === "instructor" || classes.some((c) => c.instructor_email === (p.email || "").toLowerCase()))
          .map((p) => ({ email: (p.email || "").toLowerCase(), name: nameOf[(p.email || "").toLowerCase()] }))
          .sort((a, b) => a.name.localeCompare(b.name))
      : [],
    sites: (sites || []).map((s) => ({ id: s.id, name: s.name, city: s.city, capacity: s.capacity_students, status: s.status })),
  });
}
