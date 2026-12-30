// Navegación del panel de administración: una sola fuente para la barra
// superior y para la portada de mosaicos.

export type CounterKey =
  | "registros_pendientes" | "inscripciones_activas" | "cursos" | "pagos_pendientes"
  | "clases_proximas" | "diplomas" | "tramites_dgac" | "empresas" | "egresados"
  | "instructores" | "programas" | "lugares" | "facturacion" | "supervisores"
  | "perfiles" | "encuestas";

export type NavItem = {
  href: string;
  label: string;
  icon: string;
  /** Contador que muestra el mosaico */
  counter?: CounterKey;
  /** Qué cuenta el número (aparece al pie del mosaico) */
  unit?: string;
};
export type NavSection = { id: string; label: string; items: NavItem[] };

const I = {
  academico: { href: "/admin/academico", label: "Área académica", icon: "🏛️" },
  bandeja: { href: "/admin/bandeja", label: "Bandeja de trabajo", icon: "📥", counter: "registros_pendientes", unit: "por revisar" },
  alumnos: { href: "/admin/registros", label: "Alumnos", icon: "📋", counter: "inscripciones_activas", unit: "activos" },
  inscripcion: { href: "/admin/inscripcion", label: "Inscripción manual", icon: "✏️" },
  pagos: { href: "/admin/pagos", label: "Pagos", icon: "💳", counter: "pagos_pendientes", unit: "pendientes" },
  cursos: { href: "/admin/cursos", label: "Cursos", icon: "📚", counter: "cursos", unit: "activos" },
  clases: { href: "/admin/clases-sincronas", label: "Clases sincrónicas", icon: "🎥", counter: "clases_proximas", unit: "próximas" },
  diplomas: { href: "/admin/diplomas", label: "Diplomas", icon: "📜", counter: "diplomas", unit: "emitidos" },
  mensajes: { href: "/admin/mensajes", label: "Mensajes", icon: "💬" },
  bitacora: { href: "/admin/bitacora", label: "Bitácora del alumno", icon: "📓" },
  informe: { href: "/admin/informe-mandante", label: "Informe al mandante", icon: "📑" },
} satisfies Record<string, NavItem>;

export const NAV_SECTIONS: NavSection[] = [
  { id: "admision", label: "Admisión", items: [I.inscripcion, I.pagos] },
  {
    id: "formacion", label: "Formación", items: [
      { href: "/admin/programas", label: "Programas", icon: "📦", counter: "programas", unit: "programas" },
      I.cursos,
      { href: "/admin/cursos/nuevo", label: "Crear curso", icon: "➕" },
      I.clases,
      { href: "/admin/asistencia", label: "Asistencia", icon: "✅" },
      { href: "/admin/calificaciones", label: "Calificaciones", icon: "🎯" },
    ],
  },
  {
    id: "practicas", label: "Operaciones prácticas", items: [
      { href: "/admin/calendario-practicas", label: "Calendario de actividades", icon: "🗓️" },
      { href: "/admin/instructores", label: "Instructores y clases", icon: "🧑‍🏫", counter: "instructores", unit: "instructores" },
      { href: "/admin/lugares-practica", label: "Lugares de práctica", icon: "📍", counter: "lugares", unit: "lugares" },
    ],
  },
  {
    id: "dgac", label: "Certificación DGAC", items: [
      { href: "/admin/tramites-dgac", label: "Trámites DGAC", icon: "🗂️", counter: "tramites_dgac", unit: "trámites" },
      { href: "/admin/apendice-c", label: "Apéndice C", icon: "📄" },
      { href: "/admin/coordinacion-dgac", label: "Coordinación examen", icon: "🛩️" },
      { href: "/admin/certificados", label: "Certificados DGAC", icon: "🏅" },
    ],
  },
  {
    id: "egreso", label: "Egreso", items: [
      I.diplomas,
      { href: "/admin/alumni", label: "Egresados", icon: "🎓", counter: "egresados", unit: "egresados" },
    ],
  },
  {
    id: "alumnos", label: "Alumnos y empresas", items: [
      I.academico,
      I.alumnos,
      { href: "/admin/empresas", label: "Empresas", icon: "🏢", counter: "empresas", unit: "empresas" },
      { href: "/admin/supervisores", label: "Supervisores", icon: "🧑‍💼", counter: "supervisores", unit: "supervisores" },
      I.bitacora,
      I.informe,
    ],
  },
  {
    id: "comunicacion", label: "Comunicación", items: [
      I.mensajes,
      { href: "/admin/marketing", label: "Marketing", icon: "📣" },
      { href: "/admin/encuestas", label: "Encuestas", icon: "📝", counter: "encuestas", unit: "respuestas" },
    ],
  },
  {
    id: "finanzas", label: "Finanzas", items: [
      { href: "/admin/facturacion", label: "Facturación B2B", icon: "🧾", counter: "facturacion", unit: "casos" },
      { href: "/admin/honorarios", label: "Honorarios", icon: "💼" },
    ],
  },
  {
    id: "sistema", label: "Sistema", items: [
      { href: "/admin/perfiles", label: "Usuarios y perfiles", icon: "👥", counter: "perfiles", unit: "usuarios" },
      { href: "/admin/duplicados", label: "Duplicados", icon: "🧹" },
      { href: "/admin/huerfanos", label: "Huérfanos", icon: "🫥" },
      { href: "/admin/ver-como", label: "Ver como", icon: "🕵️" },
    ],
  },
];

/** Accesos de uso diario, primera fila de la portada. */
export const HOME_ITEMS: NavItem[] = [I.bandeja, I.academico, I.alumnos, I.bitacora, I.inscripcion, I.pagos, I.cursos, I.clases, I.informe, I.diplomas, I.mensajes];

/** Sección y página a las que pertenece una ruta (la coincidencia más larga gana). */
export function locate(pathname: string): { section: NavSection; item: NavItem } | null {
  let best: { section: NavSection; item: NavItem } | null = null;
  for (const section of NAV_SECTIONS) {
    for (const item of section.items) {
      if (pathname === item.href || pathname.startsWith(item.href + "/")) {
        if (!best || item.href.length > best.item.href.length) best = { section, item };
      }
    }
  }
  return best;
}
