import { jsPDF } from "jspdf";

// Informe académico formal del alumno (portal supervisor): membrete de la
// Escuela, redacción de certificado, cursos numerados y firma de la Gerente de
// Operaciones Aéreas y Oficina Académica.

export const FIRMANTE = {
  nombre: "VIVIAN GARCÍA LOPERA",
  cargo: "Gerente de Operaciones Aéreas y Oficina Académica",
  institucion: "Escuela de Navegación Aérea",
};

export const DIRECCION = "Escuela de Navegación Aérea · Av. Providencia 1017, Of. 41, Providencia, Santiago";
export const OPERACIONES = "Operaciones: Aeródromo Eulogio Sánchez, Tobalaba (SCTB)";

type Seg = { t: string; b?: boolean };

export type InformeOpts = {
  /** Agrega calificaciones, avance por módulos y accesos de cada curso. */
  detalle?: boolean;
  /** Imágenes como data URL (PNG). Si faltan, el informe sale sin ellas. */
  logo?: string | null;
  firma?: string | null;
  acreditacion?: string | null;
  dgac?: string | null;
  fecha?: Date;
};

const NAVY: [number, number, number] = [0, 51, 102];
const INK: [number, number, number] = [30, 30, 30];
const GRAY: [number, number, number] = [110, 110, 110];

function fechaLarga(d: string | Date | null | undefined): string | null {
  if (!d) return null;
  // Una fecha sin hora ("2026-11-26") se toma como ese día, no como medianoche UTC.
  const dt = d instanceof Date ? d : new Date(/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d}T12:00:00-04:00` : d);
  if (isNaN(dt.getTime())) return null;
  return dt.toLocaleDateString("es-CL", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Santiago" });
}

function modalidad(m: string | null | undefined): string | null {
  if (!m) return null;
  const v = m.toLowerCase();
  if (v === "online") return "modalidad en línea";
  if (v === "presencial") return "modalidad presencial";
  if (v === "hibrido" || v === "híbrido" || v === "hybrid") return "modalidad híbrida";
  return `modalidad ${v}`;
}

function nota(n: number | null | undefined): string | null {
  if (n == null) return null;
  return `${Math.round(Number(n) * 10) / 10}%`.replace(".", ",");
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function buildInformeAcademico(dossier: any, opts: InformeOpts = {}): jsPDF {
  const doc = new jsPDF({ unit: "mm", format: "letter", compress: true });
  const pw = doc.internal.pageSize.getWidth();
  const ph = doc.internal.pageSize.getHeight();
  const mx = 25;
  const top = 44;
  const bottom = ph - 24;
  const width = pw - mx * 2;
  const hoy = opts.fecha || new Date();
  let y = top;

  function membrete() {
    if (opts.logo) {
      try { doc.addImage(opts.logo, "PNG", mx, 11, 21, 20.7); } catch { /* sin logo */ }
    }
    const tx = opts.logo ? mx + 26 : mx;
    doc.setFont("helvetica", "bold").setFontSize(13).setTextColor(...NAVY);
    doc.text("ESCUELA DE NAVEGACIÓN AÉREA", tx, 16.5);
    doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(...GRAY);
    doc.text("Gerencia de Operaciones Aéreas y Oficina Académica", tx, 21.5);
    doc.text("Av. Providencia 1017, Of. 41, Providencia, Santiago", tx, 25.8);
    doc.text("escuela@enae.cl · www.enae.cl", tx, 30.1);
    doc.setDrawColor(...NAVY).setLineWidth(0.6).line(mx, 35, pw - mx, 35);
    doc.setLineWidth(0.15).line(mx, 36.2, pw - mx, 36.2);
  }

  function nuevaPagina() {
    doc.addPage();
    membrete();
    y = top;
  }
  function espacio(h: number) {
    if (y + h > bottom) nuevaPagina();
  }

  /** Párrafo con tramos en negrita, ajustado al ancho. */
  function parrafo(segs: Seg[], x: number, maxW: number, size = 10.5, lh = 5.6, color = INK) {
    doc.setFontSize(size).setTextColor(...color);
    const words: { w: string; b: boolean; width: number; glue: boolean }[] = [];
    for (const s of segs) {
      const parts = s.t.split(/(\s+)/).filter((p) => p.length > 0);
      for (const p of parts) {
        if (/^\s+$/.test(p)) { if (words.length) words[words.length - 1].glue = false; continue; }
        doc.setFont("helvetica", s.b ? "bold" : "normal");
        // glue=true: va pegado a la palabra siguiente (p. ej. negrita seguida de coma)
        words.push({ w: p, b: !!s.b, width: doc.getTextWidth(p), glue: true });
      }
    }
    doc.setFont("helvetica", "normal");
    const space = doc.getTextWidth(" ");
    let line: typeof words = [];
    let lineW = 0;
    const flush = (ultima = false) => {
      if (!line.length) return;
      espacio(lh);
      doc.setFontSize(size).setTextColor(...color);
      // Justificado: el sobrante de la línea se reparte entre los espacios
      // (la última línea del párrafo queda alineada a la izquierda).
      const huecos = line.filter((wd, i) => i < line.length - 1 && !wd.glue).length;
      const ancho = line.reduce((t, wd) => t + wd.width, 0) + huecos * space;
      const extra = !ultima && huecos > 0 ? Math.max(0, maxW - ancho) / huecos : 0;
      let cx = x;
      line.forEach((wd, i) => {
        doc.setFont("helvetica", wd.b ? "bold" : "normal");
        doc.text(wd.w, cx, y);
        cx += wd.width + (wd.glue && i < line.length - 1 ? 0 : space + extra);
      });
      y += lh;
      line = []; lineW = 0;
    };
    // Agrupa palabras pegadas para no cortar "TÍTULO" de su coma.
    let i = 0;
    while (i < words.length) {
      const grupo = [words[i]];
      while (grupo[grupo.length - 1].glue && i + 1 < words.length) { i++; grupo.push(words[i]); }
      i++;
      const gw = grupo.reduce((s, g) => s + g.width, 0);
      if (line.length && lineW + space + gw > maxW) flush();
      lineW += (line.length ? space : 0) + gw;
      line.push(...grupo);
    }
    flush(true);
    doc.setFont("helvetica", "normal");
  }

  function titulo(t: string) {
    espacio(16);
    y += 3;
    doc.setFont("helvetica", "bold").setFontSize(10.5).setTextColor(...NAVY);
    doc.text(t, mx, y);
    doc.setDrawColor(200, 208, 220).setLineWidth(0.2).line(mx, y + 1.6, pw - mx, y + 1.6);
    y += 8;
  }

  // ---------------------------------------------------------------- datos
  const p = dossier.profile || {};
  const nombre = `${p.first_name || ""} ${p.last_name || ""}`.trim().toUpperCase() || String(p.email || "");
  const empresa: string | null = p.companies?.legal_name || p.companies?.name || p.organization || null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const regs: any[] = dossier.registrations || [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const diplomaDe = (id: string) => (dossier.diplomas || []).find((d: any) => d.registration_id === id);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fin = (r: any) => diplomaDe(r.id)?.issued_date || r.completed_at || null;

  const aprobados = regs.filter((r) => r.status === "completed")
    .sort((a, b) => (Date.parse(fin(a) || a.created_at) || 0) - (Date.parse(fin(b) || b.created_at) || 0));
  const enCurso = regs.filter((r) => r.status === "confirmed")
    .sort((a, b) => (Date.parse(a.created_at) || 0) - (Date.parse(b.created_at) || 0));

  // ------------------------------------------------------------ documento
  membrete();

  y += 6;
  doc.setFont("helvetica", "bold").setFontSize(16).setTextColor(...INK);
  doc.text(opts.detalle ? "INFORME ACADÉMICO DETALLADO" : "INFORME ACADÉMICO", pw / 2, y, { align: "center" });
  y += 13;

  const intro: Seg[] = [
    { t: "La Gerente de Operaciones Aéreas y Oficina Académica de la " },
    { t: "Escuela de Navegación Aérea (ENAE)", b: true },
    { t: " que suscribe, informa que " },
    { t: p.rut ? `${nombre}, R.U.N. / Pasaporte N° ${p.rut}` : nombre, b: true },
    { t: "," },
  ];
  if (empresa) intro.push({ t: " perteneciente a " }, { t: empresa.toUpperCase(), b: true }, { t: "," });
  intro.push({ t: " registra en esta institución la situación académica que a continuación se indica:" });
  parrafo(intro, mx, width);
  y += 2;

  let n = 0;
  const numW = 9;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function curso(r: any, tipo: "aprobado" | "curso") {
    n++;
    espacio(14);
    const c = r.courses || {};
    const d = diplomaDe(r.id);
    doc.setFont("helvetica", "bold").setFontSize(10.5).setTextColor(...INK);
    doc.text(`${n}.`, mx + 1, y);

    const segs: Seg[] = [{ t: `${String(c.title || "Curso").toUpperCase()}${c.code ? ` (${c.code})` : ""}`, b: true }];
    const extra: Seg[] = [];
    const mod = modalidad(r.delivery_mode || c.modality);
    if (mod) extra.push({ t: mod });
    if (tipo === "aprobado") {
      const f = fechaLarga(fin(r));
      if (f) extra.push({ t: "aprobado el " }, { t: f, b: true });
      if (c.duration) extra.push({ t: "con una duración de " }, { t: String(c.duration), b: true });
      const nf = nota(r.final_score ?? d?.final_score);
      if (nf) extra.push({ t: "nota final " }, { t: nf, b: true });
    } else {
      const f = fechaLarga(r.created_at);
      if (f) extra.push({ t: `inscrito el ${f}` });
      if (r.sessions?.dates) extra.push({ t: `sesión: ${r.sessions.dates}` });
      if (c.duration) extra.push({ t: `duración: ${c.duration}` });
      const nf = nota(r.final_score);
      if (tipo === "curso" && nf) extra.push({ t: "calificación parcial " }, { t: nf, b: true });
    }
    // Une los datos con comas: "TÍTULO, dato, dato, dato."
    let abierto = false;
    for (const s of extra) {
      if (!abierto) segs.push({ t: ", " });
      segs.push(s);
      abierto = s.t.endsWith(" ");
    }
    segs.push({ t: "." });
    parrafo(segs, mx + numW, width - numW);

    const sub: string[] = [];
    if (tipo === "aprobado") {
      const cert: string[] = [];
      if (r.folio_enae) cert.push(`Certificado folio N° ${r.folio_enae}`);
      if (d?.verification_code) cert.push(`código de verificación ${d.verification_code}`);
      if (cert.length) sub.push(cert.join(", ") + ".");
    }
    if (opts.detalle) {
      const mods = dossier.modulesByCourse?.[r.course_id] || [];
      const prog = dossier.progressByReg?.[r.id] || [];
      const acc = dossier.accessByReg?.[r.id];
      const linea: string[] = [];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if (mods.length) linea.push(`Avance: ${prog.filter((x: any) => x.status === "completed").length} de ${mods.length} módulos`);
      if (acc?.count) linea.push(`ingresos a la plataforma: ${acc.count}${fechaLarga(acc.last) ? ` (último, ${fechaLarga(acc.last)})` : ""}`);
      if (linea.length) sub.push(linea.join("; ") + ".");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const grades: any[] = dossier.gradesByReg?.[r.id] || [];
      if (grades.length) {
        sub.push("Calificaciones: " + grades.map((g) => `${g.grade_items?.name || "Evaluación"} ${nota(g.score) || "—"}`).join("; ") + ".");
      }
    }
    y -= 0.6;
    for (const s of sub) parrafo([{ t: s }], mx + numW, width - numW, 9, 4.6, GRAY);
    y += 0.6;
    y += 3.2;
  }

  if (aprobados.length) {
    titulo("I. CURSOS APROBADOS");
    aprobados.forEach((r) => curso(r, "aprobado"));
  }
  if (enCurso.length) {
    titulo(`${aprobados.length ? "II" : "I"}. CURSOS EN DESARROLLO`);
    enCurso.forEach((r) => curso(r, "curso"));
  }
  if (!aprobados.length && !enCurso.length) {
    parrafo([{ t: "A la fecha no registra cursos vigentes en esta institución." }], mx, width);
  }

  // Cierre y firma: se mantienen juntos en la misma página.
  // (reserva además el espacio de las certificaciones al pie de la última hoja)
  espacio(78 + 30);
  y += 5;
  parrafo([
    { t: "Se extiende el presente informe " },
    ...(empresa ? [{ t: "a solicitud de " }, { t: empresa.toUpperCase(), b: true }, { t: "," }] : [{ t: "a petición del interesado," }]),
    { t: " para los fines que estime pertinentes." },
  ], mx, width);

  const cx = pw / 2;
  const lineY = y + 36;
  if (opts.firma) {
    try { doc.addImage(opts.firma, "PNG", cx - 15.5, lineY - 31, 31, 41.3); } catch { /* sin firma */ }
  }
  doc.setDrawColor(90, 90, 90).setLineWidth(0.25).line(cx - 42, lineY, cx + 42, lineY);
  doc.setFont("helvetica", "bold").setFontSize(10.5).setTextColor(...INK);
  doc.text(FIRMANTE.nombre, cx, lineY + 5.5, { align: "center" });
  doc.setFont("helvetica", "normal").setFontSize(9.5);
  doc.text(FIRMANTE.cargo, cx, lineY + 10.5, { align: "center" });
  doc.text(FIRMANTE.institucion, cx, lineY + 15, { align: "center" });

  y = lineY + 28;
  doc.setFont("helvetica", "bold").setFontSize(10).setTextColor(...INK);
  doc.text(`SANTIAGO, ${fechaLarga(hoy)}.`, mx, y);

  // Certificaciones, al pie de la última hoja (sobre el pie de página)
  {
    const yc = ph - 32.5;
    const mid = pw / 2;
    doc.setDrawColor(200, 208, 220).setLineWidth(0.2);
    doc.line(mx, yc - 11.5, pw - mx, yc - 11.5);
    doc.line(mid, yc - 7, mid, yc + 7);
    // DGAC
    const dh = 15, dw = dh * 364 / 549;
    let lx = mx + 6;
    if (opts.dgac) {
      try { doc.addImage(opts.dgac, "PNG", lx, yc - dh / 2, dw, dh); lx += dw + 5; } catch { /* sin logo DGAC */ }
    }
    doc.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(...GRAY);
    doc.text("Certificado por la Dirección General", lx, yc - 3.4);
    doc.text("de Aeronáutica Civil", lx, yc + 0.4);
    doc.setFont("helvetica", "bold").setFontSize(10.5).setTextColor(...NAVY);
    doc.text("N° AOC 1521", lx, yc + 5.6);
    // ISO 9001:2015 (sellos UAF / IAF)
    const aw = 34, ah = aw * 131 / 364;
    let rx = mid + 8;
    if (opts.acreditacion) {
      try { doc.addImage(opts.acreditacion, "PNG", rx, yc - ah / 2, aw, ah); rx += aw + 5; } catch { /* sin sellos */ }
    }
    doc.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(...GRAY);
    doc.text("Certificación", rx, yc - 1);
    doc.setFont("helvetica", "bold").setFontSize(10.5).setTextColor(...NAVY);
    doc.text("ISO 9001:2015", rx, yc + 4.2);
  }

  // Pie de página en todas las hojas
  const total = doc.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    doc.setDrawColor(...NAVY).setLineWidth(0.2).line(mx, ph - 17, pw - mx, ph - 17);
    doc.setFont("helvetica", "normal").setFontSize(7.5).setTextColor(...NAVY);
    doc.text(DIRECCION, pw / 2, ph - 12.5, { align: "center" });
    doc.text(`${OPERACIONES} · escuela@enae.cl · www.enae.cl · Página ${i} de ${total}`, pw / 2, ph - 9, { align: "center" });
  }
  return doc;
}

async function dataUrl(src: string): Promise<string | null> {
  try {
    const blob = await fetch(src).then((r) => (r.ok ? r.blob() : Promise.reject()));
    return await new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.onerror = () => reject();
      fr.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/** Genera y descarga el informe en el navegador. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function descargarInformeAcademico(dossier: any, opts: { detalle?: boolean } = {}) {
  const [logo, firma, acreditacion, dgac] = await Promise.all([
    dataUrl("/img/logo-enae.png"),
    dataUrl(encodeURI("/img/Firma Vivian García.png")),
    dataUrl("/img/acreditacion-iso-uaf-iaf.png"),
    dataUrl("/img/logo-dgac.png"),
  ]);
  const doc = buildInformeAcademico(dossier, { ...opts, logo, firma, acreditacion, dgac });
  const p = dossier.profile || {};
  doc.save(`Informe_Academico_${p.last_name || ""}_${p.first_name || ""}.pdf`.replace(/\s+/g, "_"));
}
