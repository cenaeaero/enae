import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-service";
import { requireAdmin } from "@/lib/auth-instructor";
import { normalizeOrganization } from "@/lib/organization";

// Área académica: consulta por empresa. Solo lectura.
//   GET                     → índice de empresas con su número de inscripciones
//   GET ?empresa=A&empresa=B → capacitaciones de esas empresas (todas las fechas),
//                              con fechas, sesiones (clases) y diplomas.

const PAGE = 1000;
const REG_COLS =
  "id, first_name, last_name, email, status, delivery_mode, organization, company, company_id, course_id, folio_enae, final_score, grade_status, is_alumni, theoretical_start, practical_end, instruction_city, created_at, completed_at, courses(title, code, duration, modality, has_dgac_certificate), sessions(dates, location)";

/** Trae todas las filas de una consulta, más allá del tope de 1000 de Supabase. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function fetchAll(build: () => any): Promise<any[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const out: any[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build().range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < PAGE) return out;
  }
}

/** `.in()` por tramos, para no pasar el largo máximo de la URL. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function inChunks(ids: string[], run: (chunk: string[]) => any): Promise<any[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const out: any[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const chunk = ids.slice(i, i + 150);
    out.push(...(await fetchAll(() => run(chunk))));
  }
  return out;
}

/**
 * Al convocar a un alumno la fila nace como "absent" sin marcar. Mientras nadie
 * pase lista (marked_at vacío) eso no es una ausencia: es "sin registro".
 */
const estadoAsistencia = (a: { status: string; marked_at?: string | null }) =>
  a.status === "absent" && !a.marked_at ? "unmarked" : a.status;

const likeExact = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const { data: companies, error: cErr } = await supabaseAdmin.from("companies").select("id, name, rut, legal_name");
    if (cErr) throw new Error(cErr.message);
    const companyById = new Map((companies || []).map((c) => [c.id, c]));
    const companyByName = new Map((companies || []).map((c) => [normalizeOrganization(c.name) || "", c]));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const empresaDe = (r: any): string | null =>
      (r.company_id && normalizeOrganization(companyById.get(r.company_id)?.name)) ||
      normalizeOrganization(r.organization || r.company);

    const empresas = new URL(request.url).searchParams.getAll("empresa").map((e) => normalizeOrganization(e)).filter(Boolean) as string[];

    // ── Índice de empresas ──────────────────────────────────────────────
    if (empresas.length === 0) {
      const regs = await fetchAll(() =>
        supabaseAdmin.from("registrations").select("id, organization, company, company_id, status").order("id"));
      const count = new Map<string, number>();
      for (const r of regs) {
        if (!["confirmed", "completed"].includes(r.status)) continue;
        const name = empresaDe(r);
        if (name) count.set(name, (count.get(name) || 0) + 1);
      }
      for (const name of companyByName.keys()) if (name && !count.has(name)) count.set(name, 0);
      const list = Array.from(count, ([name, total]) => ({ name, total, rut: companyByName.get(name)?.rut || null }))
        .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "es"));
      return NextResponse.json({ empresas: list });
    }

    // ── Capacitaciones de las empresas pedidas ──────────────────────────
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const byId = new Map<string, any>();
    for (const name of empresas) {
      const company = companyByName.get(name);
      const queries = [
        () => supabaseAdmin.from("registrations").select(REG_COLS).ilike("organization", likeExact(name)).order("id"),
        () => supabaseAdmin.from("registrations").select(REG_COLS).ilike("company", likeExact(name)).order("id"),
      ];
      if (company) queries.push(() => supabaseAdmin.from("registrations").select(REG_COLS).eq("company_id", company.id).order("id"));
      for (const q of queries) for (const r of await fetchAll(q)) byId.set(r.id, r);
    }
    // Una inscripción vinculada a otra empresa del maestro no corresponde aquí
    const regs = Array.from(byId.values()).filter((r) => empresas.includes(empresaDe(r) || ""));
    const regIds = regs.map((r) => r.id);
    const emails = Array.from(new Set(regs.map((r) => String(r.email || "").toLowerCase()).filter(Boolean)));

    const [profiles, diplomas, attendance] = await Promise.all([
      inChunks(emails, (c) => supabaseAdmin.from("profiles").select("id, email, rut, folio_enae, role").in("email", c).order("id")),
      inChunks(regIds, (c) => supabaseAdmin.from("diplomas").select("id, registration_id, verification_code, student_name, course_title, course_code, final_score, status, issued_date").in("registration_id", c).order("id")),
      inChunks(regIds, (c) => supabaseAdmin.from("class_attendance").select("id, registration_id, status, marked_at, synchronous_classes(id, title, kind, status, starts_at, scheduled_at)").in("registration_id", c).order("id")),
    ]);
    const profByEmail = new Map(profiles.map((p) => [String(p.email || "").toLowerCase(), p]));
    const dipByReg = new Map(diplomas.map((d) => [d.registration_id, d]));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const classesByReg = new Map<string, any[]>();
    for (const a of attendance) {
      const c = Array.isArray(a.synchronous_classes) ? a.synchronous_classes[0] : a.synchronous_classes;
      if (!c || c.status === "cancelled") continue;
      const list = classesByReg.get(a.registration_id) || [];
      list.push({ id: c.id, title: c.title, kind: c.kind, date: c.starts_at || c.scheduled_at || null, status: estadoAsistencia(a) });
      classesByReg.set(a.registration_id, list);
    }

    const rows = regs
      .filter((r) => !["admin", "instructor"].includes(profByEmail.get(String(r.email || "").toLowerCase())?.role))
      .map((r) => {
        const prof = profByEmail.get(String(r.email || "").toLowerCase());
        const diploma = dipByReg.get(r.id) || null;
        const clases = (classesByReg.get(r.id) || []).sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
        const fechas = clases.map((c) => c.date).filter(Boolean);
        const inicio = r.theoretical_start || fechas[0] || r.created_at || null;
        const termino = r.practical_end || r.completed_at || diploma?.issued_date || fechas[fechas.length - 1] || null;
        return {
          id: r.id,
          profile_id: prof?.id || null,
          first_name: r.first_name || "",
          last_name: r.last_name || "",
          email: r.email,
          rut: prof?.rut || null,
          folio: prof?.folio_enae || r.folio_enae || null,
          empresa: empresaDe(r),
          status: r.status,
          course_id: r.course_id,
          course: r.courses?.title || "Curso",
          course_code: r.courses?.code || null,
          duration: r.courses?.duration || null,
          modality: r.delivery_mode || r.courses?.modality || null,
          has_certificate: r.courses?.has_dgac_certificate === true,
          convocatoria: r.sessions?.dates || null,
          lugar: r.sessions?.location || r.instruction_city || null,
          inicio,
          termino,
          anio: inicio ? Number(String(inicio).slice(0, 4)) : null,
          final_score: r.final_score != null ? Number(r.final_score) : null,
          grade_status: r.grade_status || null,
          is_alumni: r.is_alumni === true,
          diploma,
          clases,
        };
      });

    return NextResponse.json({ rows });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Error interno" }, { status: 500 });
  }
}
