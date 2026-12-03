import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-service";
import { requireAdmin } from "@/lib/auth-instructor";
import type { CounterKey } from "@/lib/admin-nav";

// Contadores de la portada del panel. Solo conteos (head: true): no trae filas.
// Si una tabla o columna no existe, ese contador queda en null y el mosaico
// simplemente no muestra número.
export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const head = (table: string) => supabaseAdmin.from(table).select("id", { count: "exact", head: true });
  const now = new Date().toISOString();

  const queries: Record<CounterKey, PromiseLike<{ count: number | null; error: unknown }>> = {
    registros_pendientes: head("registrations").eq("status", "pending"),
    inscripciones_activas: head("registrations").eq("status", "confirmed"),
    egresados: head("registrations").eq("status", "completed"),
    cursos: head("courses").eq("is_active", true),
    pagos_pendientes: head("payments").eq("status", "pending"),
    clases_proximas: head("synchronous_classes").gte("starts_at", now),
    diplomas: head("diplomas"),
    tramites_dgac: head("dgac_procedures"),
    empresas: head("companies"),
    instructores: head("profiles").eq("role", "instructor"),
    programas: head("programs"),
    lugares: head("practice_sites"),
    facturacion: head("billing_cases"),
    supervisores: head("company_supervisors"),
    perfiles: head("profiles"),
    encuestas: head("survey_responses"),
  };

  const keys = Object.keys(queries) as CounterKey[];
  const settled = await Promise.allSettled(keys.map((k) => queries[k]));
  const counts = {} as Record<CounterKey, number | null>;
  keys.forEach((k, i) => {
    const r = settled[i];
    counts[k] = r.status === "fulfilled" && !r.value.error ? r.value.count ?? 0 : null;
  });

  return NextResponse.json({ counts, at: now }, { headers: { "Cache-Control": "private, no-store" } });
}
