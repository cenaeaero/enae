// Calendario de clases prácticas — turnos y reglas de choque (admin e instructor).
//
// Turnos: mañana (inicio antes de las 13:00) y tarde (desde las 13:00). Una clase
// sin hora de inicio ocupa el día completo (ambos turnos).
// Choque: un turno está OCUPADO para una clase nueva si el mismo instructor o el
// mismo lugar de práctica ya tienen una clase en ese turno. Otro instructor en
// otro lugar puede ir en paralelo.

export type Shift = "manana" | "tarde";
export const SHIFTS: Shift[] = ["manana", "tarde"];
export const SHIFT_LABEL: Record<Shift, string> = { manana: "Mañana", tarde: "Tarde" };
export const SHIFT_CUTOFF = "13:00";

export function normTime(t: string | null | undefined): string | null {
  if (!t) return null;
  const m = /^(\d{1,2}):(\d{2})/.exec(t.trim());
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : null;
}

export function shiftOfTime(t: string | null | undefined): Shift | null {
  const n = normTime(t);
  if (!n) return null;
  return n < SHIFT_CUTOFF ? "manana" : "tarde";
}

// Turnos que ocupa una clase (sin hora = día completo)
export function shiftsOf(t: string | null | undefined): Shift[] {
  const s = shiftOfTime(t);
  return s ? [s] : [...SHIFTS];
}

// Turnos que ocupa una actividad con hora de inicio y término (p. ej. un curso
// teórico de 08:30 a 17:30 ocupa ambos). Sin horas = día completo.
export function shiftsOfRange(start: string | null | undefined, end: string | null | undefined): Shift[] {
  const s = normTime(start);
  const e = normTime(end);
  if (!s && !e) return [...SHIFTS];
  const out: Shift[] = [];
  if (!s || s < SHIFT_CUTOFF) out.push("manana");
  if (e ? e > SHIFT_CUTOFF : !s || s >= SHIFT_CUTOFF) out.push("tarde");
  return out.length ? out : [...SHIFTS];
}

// Una clase = grupo de alumnos con el mismo instructor, fecha, hora y lugar.
export type PracticeClass = {
  key: string;
  date: string;                 // YYYY-MM-DD
  start_time: string | null;    // HH:MM
  shifts: Shift[];
  instructor_email: string;
  instructor_name: string;
  site_id: string | null;
  location: string | null;      // nombre del lugar
  city: string | null;
  capacity: number | null;      // capacidad de alumnos del lugar (catálogo)
  courses: string[];            // códigos o títulos
  assignment_ids: string[];
  students: string[];           // nombres (solo admin; vacío para instructores)
  count: number;
  completed: boolean;           // todas las asignaciones completadas
  // Solo en actividades del calendario (clase teórica u otro bloqueo), que no
  // son clases prácticas por alumno. Ver migration_calendario_actividades.sql.
  activity_id?: string;
  activity_kind?: "teorico" | "otro";
  title?: string;
  end_time?: string | null;     // HH:MM
  notes?: string | null;
  date_from?: string;
  date_to?: string;
};

export function isActivity(c: PracticeClass): boolean {
  return !!c.activity_id;
}

/** "08:30 a 17:30", "Desde 08:30" o "Día completo" */
export function activityHours(c: PracticeClass): string {
  if (c.start_time && c.end_time) return `${c.start_time} a ${c.end_time}`;
  if (c.start_time) return `Desde ${c.start_time}`;
  return "Día completo";
}

function normText(s: string | null | undefined) {
  return (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

// Identidad del lugar: el del catálogo si existe; si no, el nombre escrito a mano.
export function locationKey(siteId: string | null | undefined, locationName: string | null | undefined): string | null {
  if (siteId) return `site:${siteId}`;
  const n = normText(locationName);
  return n ? `loc:${n}` : null;
}

export function classKey(date: string, instructorEmail: string, time: string | null, locKey: string | null) {
  return [date, instructorEmail.toLowerCase(), time || "-", locKey || "-"].join("|");
}

export type AvailabilityLevel = "libre" | "turno_libre" | "misma_clase" | "ocupado";

export type Availability = {
  level: AvailabilityLevel;
  title: string;
  lines: string[];          // detalle de lo que ya hay ese día
  freeShifts: Shift[];      // turnos libres para este instructor y lugar
  othersCount: number;      // clases de otros instructores en otros lugares ese día
};

export type AvailabilityQuery = {
  date: string;
  start_time?: string | null;
  shift?: Shift | null;             // alternativa a start_time
  instructor_email?: string | null;
  site_id?: string | null;
  location_name?: string | null;
  exclude_ids?: string[];           // asignaciones que se están reprogramando
  adding?: number;                  // alumnos que se sumarían (para la capacidad)
};

function describe(c: PracticeClass) {
  if (isActivity(c)) {
    const tipo = c.activity_kind === "otro" ? "Actividad" : "Clase teórica";
    return `${tipo} ${activityHours(c).toLowerCase()} · ${c.title || "Sin nombre"}${c.instructor_name ? ` · ${c.instructor_name}` : ""}${c.location ? ` · ${c.location}` : ""}`;
  }
  const turno = c.start_time ? `${SHIFT_LABEL[c.shifts[0]]} ${c.start_time}` : "Día completo (sin hora)";
  return `${turno} · ${c.instructor_name}${c.location ? ` · ${c.location}` : ""} · ${c.courses.join(", ") || "Curso"} · ${c.count} alumno${c.count !== 1 ? "s" : ""}`;
}

export function checkAvailability(classes: PracticeClass[], q: AvailabilityQuery): Availability {
  const exclude = new Set(q.exclude_ids || []);
  const email = (q.instructor_email || "").toLowerCase();
  const qLoc = locationKey(q.site_id, q.location_name);
  const qTime = normTime(q.start_time);
  const qShifts: Shift[] = qTime ? shiftsOf(qTime) : q.shift ? [q.shift] : [...SHIFTS];
  const shiftKnown = !!qTime || !!q.shift;

  const day = classes
    .filter((c) => c.date === q.date)
    .map((c) => {
      const left = c.assignment_ids.filter((id) => !exclude.has(id));
      return left.length === c.assignment_ids.length ? c : { ...c, assignment_ids: left, count: left.length };
    })
    // Las actividades (clase teórica) no tienen alumnos asignados pero sí ocupan
    .filter((c) => c.count > 0 || isActivity(c));

  const busy: Record<Shift, boolean> = { manana: false, tarde: false };
  const conflicts: string[] = [];
  const otherShift: string[] = [];
  let same: PracticeClass | null = null;
  let others = 0;

  for (const c of day) {
    const instMatch = !!email && c.instructor_email.toLowerCase() === email;
    const locMatch = !!qLoc && locationKey(c.site_id, c.location) === qLoc;
    if (!instMatch && !locMatch) { others++; continue; }

    // Mismo instructor, misma hora y mismo lugar: es la misma clase (se suman alumnos)
    if (!isActivity(c) && instMatch && qTime && c.start_time === qTime && (locMatch || !qLoc || !locationKey(c.site_id, c.location))) {
      same = c;
      continue;
    }
    for (const s of c.shifts) busy[s] = true;
    const why = instMatch && locMatch ? "mismo instructor y lugar" : instMatch ? "instructor ocupado" : "lugar en uso";
    const line = `${describe(c)} — ${why}`;
    if (c.shifts.some((s) => qShifts.includes(s))) conflicts.push(line); else otherShift.push(line);
  }

  const freeShifts = SHIFTS.filter((s) => !busy[s]);
  const freeTxt = freeShifts.map((s) => SHIFT_LABEL[s].toLowerCase()).join(" y ");
  const base = { freeShifts, othersCount: others };

  if (conflicts.length > 0) {
    // Sin turno indicado: no es un choque todavía si queda algún turno libre
    if (!shiftKnown && freeShifts.length > 0) {
      return { ...base, level: "turno_libre", title: `Día con clases: queda libre el turno ${freeTxt}. Indica la hora para confirmar.`, lines: conflicts };
    }
    return {
      ...base,
      level: "ocupado",
      title: freeShifts.length > 0
        ? `Turno ocupado. Puedes agregarlo ese día en el turno ${freeTxt}.`
        : "Día ocupado en ambos turnos: debes reprogramar para otro día.",
      lines: conflicts,
    };
  }
  if (same) {
    const total = same.count + (q.adding || 0);
    const over = same.capacity != null && total > same.capacity;
    return {
      ...base,
      level: over ? "ocupado" : "misma_clase",
      title: over
        ? `Supera la capacidad del lugar: ${total} alumnos para ${same.capacity} cupos.`
        : `Se suma a una clase ya programada (${same.count} alumno${same.count !== 1 ? "s" : ""}${same.capacity != null ? ` de ${same.capacity} cupos` : ""}).`,
      lines: [describe(same)],
    };
  }
  if (otherShift.length > 0) {
    return { ...base, level: "turno_libre", title: `Puedes agregarlo: el turno ${SHIFT_LABEL[qShifts[0]].toLowerCase()} está libre (ese día ya hay clase en el otro turno).`, lines: otherShift };
  }
  return { ...base, level: "libre", title: shiftKnown ? "Turno libre." : "Día libre.", lines: [] };
}

export const LEVEL_STYLE: Record<AvailabilityLevel, { box: string; icon: string; label: string }> = {
  libre:       { box: "bg-green-50 border-green-200 text-green-900",   icon: "✅", label: "Libre" },
  turno_libre: { box: "bg-amber-50 border-amber-200 text-amber-900",   icon: "🟡", label: "Turno disponible" },
  misma_clase: { box: "bg-blue-50 border-blue-200 text-blue-900",      icon: "➕", label: "Misma clase" },
  ocupado:     { box: "bg-red-50 border-red-200 text-red-800",         icon: "⛔", label: "Ocupado" },
};
