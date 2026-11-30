import { createClient } from "@supabase/supabase-js";
import type { Course } from "@/data/courses";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

// Lightweight client for public read-only queries in server components
// No cookies/auth needed since we only read public data with anon key
const supabase = createClient(supabaseUrl, supabaseAnonKey);

type DbCourseRow = {
  id: string;
  code: string | null;
  title: string;
  description: string;
  area: string;
  area_slug: string;
  subarea: string | null;
  level: string;
  duration: string;
  modality: "Presencial" | "Híbrido" | "Online";
  language: string;
  goal: string | null;
  objectives: string[] | null;
  modules: string[] | null;
  target_audience: string[] | null;
  prerequisites: string[] | null;
  is_active: boolean;
  /** Curso activo pero no publicado (ver supabase/migration_curso_privado.sql) */
  is_private?: boolean | null;
  image_url: string | null;
  brochure_url: string | null;
  sessions: {
    dates: string;
    location: string;
    modality: string;
    fee: string | null;
    seats: number | null;
    is_active: boolean;
  }[];
};

function mapDbCourseToPublic(row: DbCourseRow): Course {
  const activeSessions = (row.sessions || []).filter((s) => s.is_active);
  const locations = [
    ...new Set(activeSessions.map((s) => s.location).filter(Boolean)),
  ];
  const dates = activeSessions.map((s) => s.dates).filter(Boolean);

  return {
    id: row.id,
    code: row.code ?? undefined,
    title: row.title,
    description: row.description,
    area: row.area,
    areaSlug: row.area_slug,
    subarea: row.subarea ?? undefined,
    level: row.level,
    duration: row.duration,
    modality: row.modality,
    language: row.language ?? undefined,
    goal: row.goal ?? undefined,
    objectives: row.objectives ?? undefined,
    modules: row.modules ?? undefined,
    targetAudience: row.target_audience ?? undefined,
    prerequisites: row.prerequisites ?? undefined,
    image: row.image_url ?? undefined,
    brochureUrl: row.brochure_url ?? undefined,
    locations: locations.length > 0 ? locations : ["Por confirmar"],
    dates,
    sessions: activeSessions.map((s) => ({
      dates: s.dates,
      location: s.location,
      modality: s.modality,
      fee: s.fee ?? undefined,
      schedule: (s as any).schedule ?? undefined,
    })),
  };
}

/** Fetch a single active course by ID from Supabase (for server components) */
export async function fetchPublicCourseServer(
  id: string
): Promise<Course | null> {
  const { data, error } = await supabase
    .from("courses")
    .select("*, sessions(*)")
    .eq("id", id)
    .eq("is_active", true)
    .single();

  if (error || !data) return null;
  // Los cursos privados nunca se muestran en páginas públicas
  if ((data as DbCourseRow).is_private === true) return null;

  return mapDbCourseToPublic(data as DbCourseRow);
}
