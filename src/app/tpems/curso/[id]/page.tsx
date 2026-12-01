"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { formatAccessDeadline, daysUntilDeadline } from "@/lib/access-deadline";
import { supabase } from "@/lib/supabase";
import Link from "next/link";
import KalturaPlayer from "@/components/KalturaPlayer";
import ExamPlayer from "@/components/ExamPlayer";
import DiscussionPanel from "@/components/DiscussionPanel";
import InteractiveHtml from "@/components/InteractiveHtml";
import { jsPDF } from "jspdf";
import QRCode from "qrcode";

type CourseDelivery = {
  id: string;
  status: string;
  is_alumni: boolean;
  delivery_mode: "online" | "presencial";
  course_id: string;
  course_title: string;
  course_image: string | null;
  course_code: string;
  course_duration: string;
  course_description: string;
  course_modules: string[];
  session_dates: string;
  session_location: string;
  session_modality: string;
  course_modality: string;
  moodle_url: string | null;
  instructor_name: string | null;
  instructor_whatsapp: string | null;
  student_name: string;
  apendice_c_required: boolean;
  has_dgac_certificate: boolean;
  apendice_c_habilitation_text: string | null;
};

type ApendiceCProfile = {
  rut: string;
  profession: string;
  address: string;
  city: string;
};

type CourseModule = {
  id: string;
  sort_order: number;
  title: string;
  description: string | null;
  video_entry_id: string | null;
  video_title: string | null;
  activities: { type: string; title: string; description?: string; url?: string }[];
};

type ModuleProgress = {
  module_id: string;
  status: "not_started" | "in_progress" | "completed";
};

type SurveyResponse = {
  id: string;
  questionnaire_type: string;
  module_name: string | null;
  created_at: string;
};

type Message = {
  id: string;
  message: string;
  created_at: string;
  profiles: { first_name: string; last_name: string; role: string } | null;
};

type Tab = "info" | "modules" | "library" | "grades" | "evaluation" | "messages";

type GradeItemRow = { id: string; name: string; weight: number; is_practical?: boolean };
type GradeRow = { grade_item_id: string; score: number | null };
type DiplomaRow = { verification_code: string; final_score: number | null; status: string; issued_date: string };

type LessonData = {
  id: string;
  sort_order: number;
  type: string;
  title: string;
  description: string | null;
  module_id: string;
};

type ActivityProgress = {
  activity_id: string;
  status: "not_started" | "in_progress" | "completed";
};

const lessonIcons: Record<string, string> = {
  video: "🎬",
  task: "📝",
  exam: "📋",
  discussion: "💬",
  zoom: "🎥",
  reading: "📖",
  html: "🌐",
  h5p: "🎮",
};

const lessonLabels: Record<string, string> = {
  video: "Video",
  task: "Tarea",
  exam: "Examen",
  discussion: "Discusion",
  zoom: "Session Zoom",
  reading: "Lectura",
  html: "Contenido",
  h5p: "Interactivo",
};

export default function TpemsCourseDetail() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialTab = (searchParams.get("tab") as Tab) || "info";
  // Enlace directo al examen (QR de clase sincrónica): ?examen=<id de la actividad>
  const directExamId = searchParams.get("examen");

  const [course, setCourse] = useState<CourseDelivery | null>(null);
  const [loading, setLoading] = useState(true);
  const [apendiceForm, setApendiceForm] = useState<ApendiceCProfile>({ rut: "", profession: "", address: "", city: "" });
  const [apendiceFileUrl, setApendiceFileUrl] = useState<string | null>(null);
  const [apendiceUploading, setApendiceUploading] = useState(false);
  const [apendiceMsg, setApendiceMsg] = useState<string | null>(null);
  // Cédula de identidad (un solo PDF con ambos lados)
  const [cedulaUrl, setCedulaUrl] = useState<string | null>(null);
  const [cedulaUploading, setCedulaUploading] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>(initialTab);
  const [modules, setModules] = useState<CourseModule[]>([]);
  const [progress, setProgress] = useState<ModuleProgress[]>([]);
  const [selectedModuleId, setSelectedModuleId] = useState<string | null>(null);
  const [surveyResponses, setSurveyResponses] = useState<SurveyResponse[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState("");
  const [sendingMessage, setSendingMessage] = useState(false);
  const [updatingProgress, setUpdatingProgress] = useState(false);
  const [lessons, setLessons] = useState<LessonData[]>([]);
  const [activityProgress, setActivityProgress] = useState<ActivityProgress[]>([]);
  const [expandedLessonId, setExpandedLessonId] = useState<string | null>(null);
  const [gradeItems, setGradeItems] = useState<GradeItemRow[]>([]);
  const [studentGrades, setStudentGrades] = useState<GradeRow[]>([]);
  const [examAttempts, setExamAttempts] = useState<{ activity_id: string; score: number }[]>([]);
  const [diploma, setDiploma] = useState<DiplomaRow | null>(null);
  const [fullscreenExam, setFullscreenExam] = useState<{ lessonId: string; lessonTitle: string } | null>(null);
  const [libraryDocs, setLibraryDocs] = useState<{ id: string; title: string; description: string | null; file_name: string | null; file_size: number | null; uploaded_at: string }[]>([]);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [libraryDownloading, setLibraryDownloading] = useState<string | null>(null);

  const registrationId = params.id as string;
  // Plazo para completar el curso (lo resuelve el servidor; fija el cierre en el primer ingreso)
  const [access, setAccess] = useState<{ deadline: string | null; accessDays: number | null; expired: boolean } | null>(null);
  useEffect(() => {
    if (!registrationId) return;
    fetch(`/api/acceso/plazo?registration_id=${registrationId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setAccess(d))
      .catch(() => {});
  }, [registrationId]);

  // Scroll to top when lesson changes
  useEffect(() => {
    if (expandedLessonId) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [expandedLessonId]);

  // Lazy load library documents when the tab opens for the first time
  useEffect(() => {
    if (activeTab !== "library") return;
    if (libraryDocs.length > 0 || libraryLoading) return;
    const courseId = course?.course_id;
    if (!courseId) return;
    setLibraryLoading(true);
    supabase
      .from("course_documents")
      .select("id, title, description, file_name, file_size, uploaded_at, sort_order")
      .eq("course_id", courseId)
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .order("uploaded_at", { ascending: false })
      .then(({ data }) => {
        setLibraryDocs((data || []) as any);
        setLibraryLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, course?.course_id]);

  async function downloadLibraryDoc(docId: string) {
    setLibraryDownloading(docId);
    try {
      const res = await fetch(`/api/biblioteca/download?document_id=${docId}`);
      const json = await res.json();
      if (res.ok && json.url) {
        window.open(json.url, "_blank");
      } else {
        alert(json.error || "Error al descargar documento");
      }
    } catch (e: any) {
      alert(e?.message || "Error al descargar documento");
    } finally {
      setLibraryDownloading(null);
    }
  }

  // Content protection: block print, view source, save, copy, devtools
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      // Block Ctrl+P (print), Ctrl+U (source), Ctrl+S (save), Ctrl+Shift+I (devtools), F12
      if ((e.ctrlKey || e.metaKey) && (e.key === "p" || e.key === "u" || e.key === "s")) {
        e.preventDefault();
        e.stopPropagation();
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === "I" || e.key === "i" || e.key === "J" || e.key === "j" || e.key === "C" || e.key === "c")) {
        e.preventDefault();
        e.stopPropagation();
      }
      if (e.key === "F12") {
        e.preventDefault();
        e.stopPropagation();
      }
      // Block Ctrl+A (select all) in lesson area
      if ((e.ctrlKey || e.metaKey) && e.key === "a") {
        const target = e.target as HTMLElement;
        if (!target.closest("input") && !target.closest("textarea")) {
          e.preventDefault();
        }
      }
    }
    function handleBeforePrint() {
      document.body.style.visibility = "hidden";
    }
    function handleAfterPrint() {
      document.body.style.visibility = "visible";
    }
    function handleCopy(e: ClipboardEvent) {
      const target = e.target as HTMLElement;
      if (!target.closest("input") && !target.closest("textarea")) {
        e.preventDefault();
      }
    }
    function handleContextMenu(e: MouseEvent) {
      const target = e.target as HTMLElement;
      if (!target.closest("input") && !target.closest("textarea")) {
        e.preventDefault();
      }
    }
    document.addEventListener("keydown", handleKeyDown, true);
    document.addEventListener("copy", handleCopy, true);
    document.addEventListener("contextmenu", handleContextMenu, true);
    window.addEventListener("beforeprint", handleBeforePrint);
    window.addEventListener("afterprint", handleAfterPrint);
    return () => {
      document.removeEventListener("keydown", handleKeyDown, true);
      document.removeEventListener("copy", handleCopy, true);
      document.removeEventListener("contextmenu", handleContextMenu, true);
      window.removeEventListener("beforeprint", handleBeforePrint);
      window.removeEventListener("afterprint", handleAfterPrint);
    };
  }, []);

  async function downloadGradesPDF() {
    if (!course) return;
    const doc = new jsPDF();
    const pw = doc.internal.pageSize.getWidth();
    const ph = doc.internal.pageSize.getHeight();
    const mx = 25; // margin x
    const contentW = pw - mx * 2;

    // Helper to load images
    function loadImg(src: string): Promise<HTMLImageElement> {
      return new Promise((resolve, reject) => {
        const img = new window.Image();
        img.crossOrigin = "anonymous";
        img.onload = () => resolve(img);
        img.onerror = () => reject();
        img.src = src;
      });
    }

    // ── Top accent bar ──
    doc.setFillColor(0, 51, 102);
    doc.rect(0, 0, pw, 4, "F");

    // ── Logo (left) + Title (right of logo) ──
    let headerBottom = 30;
    try {
      const logoImg = await loadImg("/img/logo-enae.png");
      const logoH = 22;
      const logoW = (logoImg.width / logoImg.height) * logoH;
      doc.addImage(logoImg, "PNG", mx, 12, logoW, logoH);

      const textX = mx + logoW + 8;
      doc.setFontSize(14);
      doc.setTextColor(0, 51, 102);
      doc.text("Escuela de Navegacion Aerea", textX, 22);
      doc.setFontSize(9);
      doc.setTextColor(120, 120, 120);
      doc.text("Centro de formacion aeronautica", textX, 28);
      headerBottom = 38;
    } catch {
      doc.setFontSize(16);
      doc.setTextColor(0, 51, 102);
      doc.text("ENAE - Escuela de Navegacion Aerea", pw / 2, 20, { align: "center" });
      headerBottom = 28;
    }

    // ── Title ──
    doc.setFillColor(240, 244, 248);
    doc.roundedRect(mx, headerBottom, contentW, 14, 2, 2, "F");
    doc.setFontSize(13);
    doc.setTextColor(0, 51, 102);
    doc.text("CERTIFICADO DE CALIFICACIONES", pw / 2, headerBottom + 9, { align: "center" });

    // ── Student info card ──
    const infoY = headerBottom + 22;
    doc.setDrawColor(220, 225, 230);
    doc.setLineWidth(0.3);
    doc.roundedRect(mx, infoY, contentW, 32, 2, 2, "S");

    // Row 1: Alumno + Fecha
    doc.setFontSize(7);
    doc.setTextColor(150, 150, 150);
    doc.text("ALUMNO", mx + 5, infoY + 6);
    doc.text("FECHA", pw - mx - 5, infoY + 6, { align: "right" });

    doc.setFontSize(10);
    doc.setTextColor(30, 30, 30);
    doc.text(course.student_name, mx + 5, infoY + 12);
    doc.text(new Date().toLocaleDateString("es-CL"), pw - mx - 5, infoY + 12, { align: "right" });

    // Separator line
    doc.setDrawColor(235, 238, 241);
    doc.line(mx + 5, infoY + 16, pw - mx - 5, infoY + 16);

    // Row 2: Curso + Codigo
    doc.setFontSize(7);
    doc.setTextColor(150, 150, 150);
    doc.text("CURSO", mx + 5, infoY + 21);
    doc.text("CODIGO", pw - mx - 5, infoY + 21, { align: "right" });

    doc.setFontSize(9);
    doc.setTextColor(30, 30, 30);
    // Truncate course title if too long
    const maxTitleW = contentW - 60;
    let titleText = course.course_title;
    while (doc.getTextWidth(titleText) > maxTitleW && titleText.length > 10) {
      titleText = titleText.substring(0, titleText.length - 2);
    }
    if (titleText !== course.course_title) titleText += "...";
    doc.text(titleText, mx + 5, infoY + 27);
    doc.setTextColor(0, 51, 102);
    doc.text(course.course_code || "", pw - mx - 5, infoY + 27, { align: "right" });

    // ── Build module data ──
    type PdfRow = {
      name: string;
      hasExam: boolean;
      typeLabel: string; // "Examen" | "Práctico" | "Contenido"
      showScore: boolean;
      score: number | null;
      weight: number;
    };
    const rows: PdfRow[] = [];
    const examGradeItems: { weight: number; score: number | null }[] = [];

    const matchedGradeItemIds = new Set<string>();
    modules.forEach((mod, idx) => {
      const modLessons = lessons.filter((l) => l.module_id === mod.id);
      const hasExam = modLessons.some((l) => l.type === "exam");
      const gradeItem = gradeItems.find((gi) =>
        gi.name.toLowerCase().includes(mod.title.toLowerCase()) ||
        gi.name.toLowerCase().includes(`modulo ${idx + 1}`) ||
        gi.name.toLowerCase().includes(`módulo ${idx + 1}`)
      );
      if (gradeItem) matchedGradeItemIds.add(gradeItem.id);
      const grade = gradeItem ? studentGrades.find((g) => g.grade_item_id === gradeItem.id) : null;
      // Fallback: get score from exam_attempts
      let score: number | null = null;
      if (hasExam) {
        if (grade) {
          score = grade.score;
        } else {
          const examLesson = modLessons.find((l) => l.type === "exam");
          if (examLesson) {
            const attempt = examAttempts.find((a) => a.activity_id === examLesson.id);
            if (attempt) score = attempt.score;
          }
        }
      }
      rows.push({
        name: `${idx + 1}. ${mod.title}`,
        hasExam,
        typeLabel: hasExam ? "Examen" : "Contenido",
        showScore: hasExam,
        score,
        weight: gradeItem?.weight || 0,
      });
      if (hasExam) examGradeItems.push({ weight: gradeItem?.weight || 0, score });
    });

    // Append grade_items that weren't linked to any course_module — these are
    // typically practical evaluations (is_practical=true) that live outside the
    // module hierarchy but still count towards the final grade.
    gradeItems
      .filter((gi) => !matchedGradeItemIds.has(gi.id))
      .forEach((gi) => {
        const grade = studentGrades.find((g) => g.grade_item_id === gi.id);
        const score = grade?.score ?? null;
        const rowNum = rows.length + 1;
        const isPractical = gi.is_practical === true;
        rows.push({
          name: `${rowNum}. ${gi.name}`,
          hasExam: false,
          typeLabel: isPractical ? "Practico" : "Evaluacion",
          showScore: true,
          score,
          weight: gi.weight || 0,
        });
        examGradeItems.push({ weight: gi.weight || 0, score });
      });

    // ── Table ──
    const tableX = mx;
    const tableRight = pw - mx;
    const tipoCenterX = 118;
    const notaCenterX = 148;
    const estadoCenterX = 175;
    const rowH = 10;
    const bottomLimit = ph - 22; // reserve space for footer
    let y = infoY + 40;

    // Section label
    doc.setFontSize(9);
    doc.setTextColor(0, 51, 102);
    doc.text("DETALLE DE MODULOS", tableX, y);
    y += 5;

    // Helper to draw table header (reusable on new pages)
    const drawTableHeader = () => {
      const headerH = 12;
      doc.setFillColor(0, 51, 102);
      doc.roundedRect(tableX, y, contentW, headerH, 2, 2, "F");
      doc.setFontSize(8);
      doc.setTextColor(255, 255, 255);
      doc.text("Modulo", tableX + 6, y + 8);
      doc.text("Tipo", tipoCenterX, y + 8, { align: "center" });
      doc.text("Nota", notaCenterX, y + 8, { align: "center" });
      doc.text("Estado", estadoCenterX, y + 8, { align: "center" });
      y += headerH + 3;
    };

    // Helper to draw footer on current page
    const drawFooter = () => {
      doc.setDrawColor(0, 51, 102);
      doc.setLineWidth(0.3);
      doc.line(mx, ph - 18, pw - mx, ph - 18);
      doc.setFontSize(7);
      doc.setTextColor(160, 160, 160);
      doc.text("ENAE - Escuela de Navegacion Aerea  |  www.enae.cl", pw / 2, ph - 13, { align: "center" });
      doc.text("Documento generado automaticamente por el sistema TPEMS", pw / 2, ph - 9, { align: "center" });
    };

    drawTableHeader();

    // Table rows — with pagination
    rows.forEach((row, i) => {
      // Check if we need a page break (row would overlap footer)
      if (y + rowH > bottomLimit) {
        drawFooter();
        doc.addPage();
        // Top accent bar on new page
        doc.setFillColor(0, 51, 102);
        doc.rect(0, 0, pw, 4, "F");
        y = 20;
        // Section label
        doc.setFontSize(9);
        doc.setTextColor(0, 51, 102);
        doc.text("DETALLE DE MODULOS (continuacion)", tableX, y);
        y += 5;
        drawTableHeader();
      }

      // Alternating background
      if (i % 2 === 0) {
        doc.setFillColor(247, 249, 252);
        doc.rect(tableX, y - 6, contentW, rowH, "F");
      }
      // Row border bottom
      doc.setDrawColor(235, 238, 241);
      doc.setLineWidth(0.2);
      doc.line(tableX, y + rowH - 6, tableRight, y + rowH - 6);

      // Left border accent: blue for exams, green for practical evaluations
      if (row.hasExam) {
        doc.setFillColor(0, 114, 206);
        doc.rect(tableX, y - 6, 2, rowH, "F");
      } else if (row.typeLabel === "Practico") {
        doc.setFillColor(22, 163, 74);
        doc.rect(tableX, y - 6, 2, rowH, "F");
      }

      // Module name
      doc.setFontSize(8.5);
      doc.setTextColor(40, 40, 40);
      const maxLen = 38;
      const name = row.name.length > maxLen ? row.name.substring(0, maxLen) + "..." : row.name;
      doc.text(name, tableX + 6, y);

      // Tipo badge (centered)
      doc.setFontSize(7);
      const tipoText = row.typeLabel || (row.hasExam ? "Examen" : "Contenido");
      const tipoBadgeW = doc.getTextWidth(tipoText) + 5;
      const isPracticoBadge = tipoText === "Practico";
      if (row.hasExam) {
        doc.setFillColor(219, 234, 254);
        doc.roundedRect(tipoCenterX - tipoBadgeW / 2, y - 4, tipoBadgeW, 6, 1, 1, "F");
        doc.setTextColor(30, 64, 175);
      } else if (isPracticoBadge) {
        doc.setFillColor(220, 252, 231);
        doc.roundedRect(tipoCenterX - tipoBadgeW / 2, y - 4, tipoBadgeW, 6, 1, 1, "F");
        doc.setTextColor(21, 128, 61);
      } else {
        doc.setFillColor(229, 231, 235);
        doc.roundedRect(tipoCenterX - tipoBadgeW / 2, y - 4, tipoBadgeW, 6, 1, 1, "F");
        doc.setTextColor(75, 85, 99);
      }
      doc.text(tipoText, tipoCenterX, y, { align: "center" });

      // Nota (centered)
      doc.setFontSize(9);
      if (row.showScore && row.score != null) {
        doc.setTextColor(row.score >= 80 ? 22 : 220, row.score >= 80 ? 163 : 38, row.score >= 80 ? 74 : 38);
        doc.text(`${row.score}%`, notaCenterX, y, { align: "center" });
      } else {
        doc.setTextColor(180, 180, 180);
        doc.text("—", notaCenterX, y, { align: "center" });
      }

      // Estado badge (centered)
      doc.setFontSize(7);
      let estadoText = "";
      if (row.showScore && row.score != null) {
        estadoText = row.score >= 80 ? "Aprobado" : "Reprobado";
        const estadoBadgeW = doc.getTextWidth(estadoText) + 5;
        if (row.score >= 80) {
          doc.setFillColor(220, 252, 231);
          doc.setTextColor(22, 101, 52);
        } else {
          doc.setFillColor(254, 226, 226);
          doc.setTextColor(153, 27, 27);
        }
        doc.roundedRect(estadoCenterX - estadoBadgeW / 2, y - 4, estadoBadgeW, 6, 1, 1, "F");
        doc.text(estadoText, estadoCenterX, y, { align: "center" });
      } else if (row.hasExam) {
        doc.setTextColor(150, 150, 150);
        doc.text("Pendiente", estadoCenterX, y, { align: "center" });
      } else {
        estadoText = "Aprobado";
        const estadoBadgeW = doc.getTextWidth(estadoText) + 5;
        doc.setFillColor(220, 252, 231);
        doc.roundedRect(estadoCenterX - estadoBadgeW / 2, y - 4, estadoBadgeW, 6, 1, 1, "F");
        doc.setTextColor(22, 101, 52);
        doc.text(estadoText, estadoCenterX, y, { align: "center" });
      }

      y += rowH;
    });

    // Table bottom border
    doc.setDrawColor(200, 205, 210);
    doc.setLineWidth(0.3);
    doc.line(tableX, y - 4, tableRight, y - 4);

    // ── Final score box ──
    if (examGradeItems.length > 0) {
      const scoredExams = examGradeItems.filter((e) => e.score !== null);
      if (scoredExams.length > 0) {
        let finalScore: number;
        if (scoredExams.length === 1) {
          finalScore = scoredExams[0].score!;
        } else {
          let wSum = 0, totalW = 0;
          scoredExams.forEach((e) => { wSum += e.score! * e.weight; totalW += e.weight; });
          finalScore = totalW > 0 ? Math.round((wSum / totalW) * 100) / 100 : 0;
        }

        y += 4;
        const boxH = 16;
        const passed = finalScore >= 80;

        // If the final score box would overlap footer, add new page
        if (y + boxH > bottomLimit) {
          drawFooter();
          doc.addPage();
          doc.setFillColor(0, 51, 102);
          doc.rect(0, 0, pw, 4, "F");
          y = 20;
        }
        doc.setFillColor(passed ? 240 : 254, passed ? 253 : 242, passed ? 244 : 242);
        doc.roundedRect(mx, y, contentW, boxH, 2, 2, "F");
        doc.setDrawColor(passed ? 34 : 239, passed ? 197 : 68, passed ? 94 : 68);
        doc.setLineWidth(0.5);
        doc.roundedRect(mx, y, contentW, boxH, 2, 2, "S");

        // Left accent
        doc.setFillColor(passed ? 34 : 239, passed ? 197 : 68, passed ? 94 : 68);
        doc.rect(mx, y + 1, 3, boxH - 2, "F");

        doc.setFontSize(10);
        doc.setTextColor(0, 51, 102);
        doc.text(scoredExams.length > 1 ? "NOTA FINAL (Promedio Ponderado)" : "NOTA FINAL", mx + 8, y + 10);

        doc.setFontSize(14);
        doc.setTextColor(passed ? 22 : 185, passed ? 101 : 28, passed ? 52 : 28);
        doc.text(`${finalScore}%`, notaCenterX, y + 11, { align: "center" });

        doc.setFontSize(9);
        doc.text(passed ? "APROBADO" : "REPROBADO", estadoCenterX, y + 11, { align: "center" });
      }
    }

    // ── Footer on last page ──
    drawFooter();

    doc.save(`Calificaciones_${course.course_code || "curso"}.pdf`);
  }

  async function downloadCertificadoDGAC() {
    if (!course) return;
    try {
      const res = await fetch(`/api/certificado-dgac?registration_id=${registrationId}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        alert("No se pudo descargar el certificado: " + (err.error || res.statusText));
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const cd = res.headers.get("Content-Disposition") || "";
      const match = cd.match(/filename="([^"]+)"/);
      a.download = match?.[1] || `Certificado_DGAC_${course.course_code || "curso"}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      alert("Error: " + (err?.message || "Error desconocido"));
    }
  }

  async function downloadDiplomaPDF() {
    if (!diploma || !course) return;
    const doc = new jsPDF("landscape");
    const pw = doc.internal.pageSize.getWidth();
    const ph = doc.internal.pageSize.getHeight();
    const cx = pw / 2;

    // Helper to load images
    function loadImg(src: string): Promise<HTMLImageElement> {
      return new Promise((resolve, reject) => {
        const img = new window.Image();
        img.crossOrigin = "anonymous";
        img.onload = () => resolve(img);
        img.onerror = () => reject();
        img.src = src;
      });
    }

    // Try to load diploma template
    let hasTemplate = false;
    try {
      const tpl = await loadImg("/img/diploma-template.png");
      doc.addImage(tpl, "PNG", 0, 0, pw, ph);
      hasTemplate = true;
    } catch {
      // Default design
      // Outer border - navy
      doc.setDrawColor(0, 51, 102);
      doc.setLineWidth(3);
      doc.rect(8, 8, pw - 16, ph - 16);
      // Gold inner border
      doc.setDrawColor(180, 160, 100);
      doc.setLineWidth(1);
      doc.rect(13, 13, pw - 26, ph - 26);
      // Thin navy inner
      doc.setDrawColor(0, 51, 102);
      doc.setLineWidth(0.3);
      doc.rect(16, 16, pw - 32, ph - 32);
    }

    // Load logos
    try {
      const logoEnae = await loadImg("/img/logo-enae.png");
      doc.addImage(logoEnae, "PNG", 30, 22, 22, 22);
    } catch {}
    try {
      const logoDgac = await loadImg("/img/logo-DGAC.jpg");
      doc.addImage(logoDgac, "JPEG", pw - 52, 22, 22, 22);
    } catch {}

    // Institution name
    doc.setFontSize(11);
    doc.setTextColor(100, 100, 100);
    doc.text("ESCUELA DE NAVEGACION AEREA SpA", cx, 30, { align: "center" });
    doc.setFontSize(8);
    doc.setTextColor(140, 140, 140);
    doc.text("AOC 1521 - DGAC Chile", cx, 36, { align: "center" });

    // CERTIFICADO
    doc.setFontSize(36);
    doc.setTextColor(0, 51, 102);
    doc.text("CERTIFICADO", cx, 55, { align: "center" });

    // Gold line
    doc.setDrawColor(180, 160, 100);
    doc.setLineWidth(1);
    doc.line(cx - 65, 60, cx + 65, 60);

    // "Se certifica que"
    doc.setFontSize(12);
    doc.setTextColor(100, 100, 100);
    doc.text("Se certifica que", cx, 72, { align: "center" });

    // Student name
    doc.setFontSize(26);
    doc.setTextColor(0, 51, 102);
    doc.text(course.student_name || "Alumno", cx, 87, { align: "center" });

    // "ha completado satisfactoriamente el curso"
    doc.setFontSize(12);
    doc.setTextColor(100, 100, 100);
    doc.text("ha completado satisfactoriamente el curso", cx, 98, { align: "center" });

    // Course title
    doc.setFontSize(20);
    doc.setTextColor(0, 75, 135);
    doc.text(course.course_title, cx, 113, { align: "center" });

    // Course code
    if (course.course_code) {
      doc.setFontSize(9);
      doc.setTextColor(140, 140, 140);
      doc.text(`Codigo: ${course.course_code}`, cx, 120, { align: "center" });
    }

    // Score and status
    doc.setFontSize(11);
    doc.setTextColor(60, 60, 60);
    doc.text(`Calificacion Final: ${diploma.final_score}%   |   Estado: ${diploma.status === "approved" ? "APROBADO" : "REPROBADO"}`, cx, 131, { align: "center" });

    // Issue date
    const issuedDate = new Date(diploma.issued_date).toLocaleDateString("es-CL", { day: "2-digit", month: "long", year: "numeric" });
    doc.setFontSize(10);
    doc.setTextColor(100, 100, 100);
    doc.text(`Fecha de Emision: ${issuedDate}`, cx, 139, { align: "center" });

    // Verification code
    doc.setFontSize(9);
    doc.setTextColor(0, 51, 102);
    doc.text(`Codigo de Verificacion: ${diploma.verification_code}`, cx, 147, { align: "center" });

    // Signatures with images
    const sigY = ph - 42;
    doc.setDrawColor(150, 150, 150);
    doc.setLineWidth(0.3);

    // Left signature - Vivian Garcia (Directora Academica)
    try {
      const firmaVivian = await loadImg("/img/Firma Vivian García.png");
      doc.addImage(firmaVivian, "PNG", 55, sigY - 20, 50, 18);
    } catch {}
    doc.line(40, sigY, 125, sigY);
    doc.setFontSize(9);
    doc.setTextColor(60, 60, 60);
    doc.text("Vivian Garcia Lopera", 82.5, sigY + 5, { align: "center" });
    doc.setFontSize(7);
    doc.setTextColor(120, 120, 120);
    doc.text("Directora Academica", 82.5, sigY + 10, { align: "center" });
    doc.text("Escuela de Navegacion Aerea SpA", 82.5, sigY + 14, { align: "center" });

    // Right signature - Ivan Araos (Director)
    try {
      const firmaIvan = await loadImg("/img/Firma Ivan Araos.png");
      doc.addImage(firmaIvan, "PNG", pw - 105, sigY - 20, 50, 18);
    } catch {}
    doc.line(pw - 125, sigY, pw - 40, sigY);
    doc.setFontSize(9);
    doc.setTextColor(60, 60, 60);
    doc.text("Ivan Araos Mancilla", pw - 82.5, sigY + 5, { align: "center" });
    doc.setFontSize(7);
    doc.setTextColor(120, 120, 120);
    doc.text("Director", pw - 82.5, sigY + 10, { align: "center" });
    doc.text("Escuela de Navegacion Aerea SpA", pw - 82.5, sigY + 14, { align: "center" });

    // QR code
    try {
      const verifyUrl = `https://www.enae.cl/verificar?code=${diploma.verification_code}`;
      const qrDataUrl = await QRCode.toDataURL(verifyUrl, { width: 300, margin: 1, color: { dark: "#003366", light: "#FFFFFF" } });
      doc.addImage(qrDataUrl, "PNG", cx - 12, ph - 40, 24, 24);
      doc.setFontSize(6);
      doc.setTextColor(150, 150, 150);
      doc.text("Escanea para verificar", cx, ph - 15, { align: "center" });
    } catch (e) {
      console.error("QR generation failed:", e);
    }

    // Footer
    doc.setFontSize(7);
    doc.setTextColor(170, 170, 170);
    doc.text(`www.enae.cl/verificar?code=${diploma.verification_code}`, cx, ph - 11, { align: "center" });

    doc.save(`Diploma_${course.course_code || "curso"}_${diploma.verification_code}.pdf`);
  }

  useEffect(() => {
    async function load() {
      const { data, error } = await supabase
        .from("registrations")
        .select(
          `
          id,
          status,
          is_alumni,
          delivery_mode,
          first_name,
          last_name,
          course_id,
          courses (title, code, duration, description, image_url, modules, moodle_url, instructor_name, instructor_whatsapp, apendice_c_required, apendice_c_habilitation_text, has_dgac_certificate, modality),
          sessions (dates, location, modality)
        `
        )
        .eq("id", registrationId)
        .single();

      if (!error && data) {
        const r = data as any;

        // Block access if course is not paid (status pending/rejected/cancelled)
        // Only allow confirmed or completed status
        const isAdminBypass = searchParams.get("admin_view") === "1";
        if (!isAdminBypass && r.status !== "confirmed" && r.status !== "completed") {
          router.push("/tpems");
          return;
        }

        const courseData: CourseDelivery = {
          id: r.id,
          status: r.status,
          is_alumni: !!r.is_alumni,
          delivery_mode: r.delivery_mode === "presencial" ? "presencial" : "online",
          course_id: r.course_id,
          course_title: r.courses?.title || "",
          course_image: r.courses?.image_url || null,
          course_code: r.courses?.code || "",
          course_duration: r.courses?.duration || "",
          course_description: r.courses?.description || "",
          course_modules: r.courses?.modules || [],
          session_dates: r.sessions?.dates || "",
          session_location: r.sessions?.location || "",
          session_modality: r.sessions?.modality || "",
          course_modality: r.courses?.modality || "",
          moodle_url: r.courses?.moodle_url || null,
          instructor_name: r.courses?.instructor_name || null,
          instructor_whatsapp: r.courses?.instructor_whatsapp || null,
          student_name: `${r.first_name || ""} ${r.last_name || ""}`.trim(),
          apendice_c_required: !!r.courses?.apendice_c_required,
          has_dgac_certificate: !!r.courses?.has_dgac_certificate,
          apendice_c_habilitation_text: r.courses?.apendice_c_habilitation_text || null,
        };
        setCourse(courseData);

        // Load profile + apendice C status if course requires it
        if (courseData.apendice_c_required) {
          const { data: { user } } = await supabase.auth.getUser();
          if (user?.email) {
            const { data: prof } = await supabase
              .from("profiles")
              .select("rut, job_title, address, city")
              .eq("email", user.email)
              .maybeSingle();
            if (prof) {
              setApendiceForm({
                rut: prof.rut || "",
                profession: prof.job_title || "",
                address: prof.address || "",
                city: prof.city || "",
              });
            }
          }
          const { data: proc } = await supabase
            .from("dgac_procedures")
            .select("apendice_c_file_url, cedula_url")
            .eq("registration_id", r.id)
            .maybeSingle();
          if (proc?.apendice_c_file_url) setApendiceFileUrl(proc.apendice_c_file_url);
          if (proc?.cedula_url) setCedulaUrl(proc.cedula_url);
        }

        // Load course modules (hide instructor-only modules from student view)
        const { data: modulesData } = await supabase
          .from("course_modules")
          .select("*")
          .eq("course_id", r.course_id)
          .or("is_instructor_only.is.null,is_instructor_only.eq.false")
          .order("sort_order");

        if (modulesData && modulesData.length > 0) {
          setModules(modulesData as CourseModule[]);

          // Load progress
          const { data: progressData } = await supabase
            .from("module_progress")
            .select("module_id, status")
            .eq("registration_id", r.id);

          if (progressData) {
            setProgress(progressData as ModuleProgress[]);
          }

          // Load lessons (module_activities) for all modules
          const modIds = modulesData.map((m: any) => m.id);
          const { data: lessonsData } = await supabase
            .from("module_activities")
            .select("*")
            .in("module_id", modIds)
            .order("sort_order");
          if (lessonsData) setLessons(lessonsData as LessonData[]);

          // Acceso directo: abre el examen aunque los módulos previos no estén completados.
          const directExam = directExamId
            ? (lessonsData || []).find((l: any) => l.id === directExamId && l.type === "exam")
            : null;

          // Load activity progress
          const lessonIds = (lessonsData || []).map((l: any) => l.id);
          if (lessonIds.length > 0) {
            const { data: actProg } = await supabase
              .from("activity_progress")
              .select("activity_id, status")
              .eq("registration_id", r.id)
              .in("activity_id", lessonIds);
            if (actProg) setActivityProgress(actProg as ActivityProgress[]);
          }

          // Auto-select last in-progress or first module.
          // Para presenciales solo se expone el módulo del simulador → autoseleccionarlo.
          const isPresencialReg = r.delivery_mode === "presencial";
          const stripAccents = (s: string) =>
            (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
          const simuladorMod = isPresencialReg
            ? (modulesData as any[]).find((m) => stripAccents(m.title).includes("simulador"))
            : null;
          const inProgressMod = progressData?.find(
            (p: any) => p.status === "in_progress"
          );
          if (directExam) {
            setSelectedModuleId(directExam.module_id);
            setActiveTab("modules");
            setFullscreenExam({ lessonId: directExam.id, lessonTitle: directExam.title });
          } else if (simuladorMod) {
            setSelectedModuleId(simuladorMod.id);
          } else if (inProgressMod) {
            setSelectedModuleId((inProgressMod as any).module_id);
          } else {
            setSelectedModuleId(modulesData[0].id);
          }
        }

        // Load grades and diploma
        const { data: gItems } = await supabase
          .from("grade_items")
          .select("id, name, weight, is_practical")
          .eq("course_id", r.course_id)
          .order("sort_order");
        if (gItems) setGradeItems(gItems as GradeItemRow[]);

        if (gItems && gItems.length > 0) {
          const { data: grades } = await supabase
            .from("student_grades")
            .select("grade_item_id, score")
            .eq("registration_id", r.id);
          if (grades) setStudentGrades(grades as GradeRow[]);
        }

        // Load exam attempts as fallback for grades
        const { data: attempts } = await supabase
          .from("exam_attempts")
          .select("exam_id, score, status, exams(activity_id)")
          .eq("registration_id", r.id)
          .eq("status", "completed")
          .order("completed_at", { ascending: false });
        if (attempts) {
          const seen = new Set<string>();
          const mapped = attempts
            .filter((a: any) => a.exams?.activity_id && !seen.has(a.exams.activity_id))
            .map((a: any) => { seen.add(a.exams.activity_id); return { activity_id: a.exams.activity_id, score: a.score }; });
          setExamAttempts(mapped);
        }

        const { data: diplomaData } = await supabase
          .from("diplomas")
          .select("verification_code, final_score, status, issued_date")
          .eq("registration_id", r.id)
          .maybeSingle();
        if (diplomaData) setDiploma(diplomaData as DiplomaRow);

        // Load survey responses always (alumno may have responded even if status is confirmed)
        const { data: responses } = await supabase
          .from("survey_responses")
          .select("id, questionnaire_type, module_name, created_at")
          .eq("registration_id", r.id);
        if (responses) setSurveyResponses(responses);
      }
      // Log course access directly via Supabase client
      (async () => {
        try {
          // Check throttle: only log if last access > 5 min ago
          const { data: lastLog } = await supabase
            .from("course_access_log")
            .select("accessed_at")
            .eq("registration_id", registrationId)
            .order("accessed_at", { ascending: false })
            .limit(1)
            .maybeSingle();

          const shouldLog = !lastLog || (Date.now() - new Date(lastLog.accessed_at).getTime() > 5 * 60 * 1000);
          if (shouldLog) {
            await supabase.from("course_access_log").insert({ registration_id: registrationId });
          }
        } catch {}
      })();

      setLoading(false);
    }
    load();
  }, [registrationId]);

  const loadMessages = useCallback(async () => {
    const res = await fetch(`/api/mensajes?registrationId=${registrationId}`);
    const data = await res.json();
    if (data.messages) setMessages(data.messages);
  }, [registrationId]);

  useEffect(() => {
    if (activeTab === "messages") loadMessages();
  }, [activeTab, loadMessages]);

  async function updateModuleProgress(
    moduleId: string,
    status: "in_progress" | "completed"
  ) {
    setUpdatingProgress(true);
    await fetch("/api/modulos/progreso", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ registrationId, moduleId, status }),
    });

    setProgress((prev) => {
      const existing = prev.find((p) => p.module_id === moduleId);
      if (existing) {
        return prev.map((p) =>
          p.module_id === moduleId ? { ...p, status } : p
        );
      }
      return [...prev, { module_id: moduleId, status }];
    });

    // If completed, auto-advance to next module
    if (status === "completed") {
      const currentIdx = modules.findIndex((m) => m.id === moduleId);
      if (currentIdx < modules.length - 1) {
        const nextModule = modules[currentIdx + 1];
        setSelectedModuleId(nextModule.id);
        // Auto-mark next as in_progress
        await fetch("/api/modulos/progreso", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            registrationId,
            moduleId: nextModule.id,
            status: "in_progress",
          }),
        });
        setProgress((prev) => {
          const ex = prev.find((p) => p.module_id === nextModule.id);
          if (ex) {
            return prev.map((p) =>
              p.module_id === nextModule.id
                ? { ...p, status: "in_progress" }
                : p
            );
          }
          return [
            ...prev,
            { module_id: nextModule.id, status: "in_progress" },
          ];
        });
      }
    }
    setUpdatingProgress(false);
  }

  async function sendMessage() {
    if (!newMessage.trim()) return;
    setSendingMessage(true);
    await fetch("/api/mensajes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ registrationId, message: newMessage }),
    });
    setNewMessage("");
    await loadMessages();
    setSendingMessage(false);
  }

  function getModuleStatus(moduleId: string): string {
    return progress.find((p) => p.module_id === moduleId)?.status || "not_started";
  }

  // Progress calculation
  const isPresencial = course?.delivery_mode === "presencial";

  // For presencial courses: gate downloads by presence of "examen final" grade.
  // Match grade_items by name (case-insensitive, accent-insensitive).
  const normalizeForMatch = (s: string) =>
    (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const finalExamGradeItem = gradeItems.find((gi) => {
    const n = normalizeForMatch(gi.name);
    return n.includes("examen final") || n.trim() === "final";
  });
  const hasFinalExamGrade = finalExamGradeItem
    ? studentGrades.some(
        (g) => g.grade_item_id === finalExamGradeItem.id && g.score != null
      )
    : false;
  // If the course has no item named "Examen Final", don't apply this extra gate.
  const presencialDownloadAllowed =
    !isPresencial || !finalExamGradeItem || hasFinalExamGrade;
  const completedCount = progress.filter((p) => p.status === "completed").length;
  const totalModules = modules.length;
  const rawProgress = totalModules > 0 ? Math.round((completedCount / totalModules) * 100) : 0;
  const progressPercent = isPresencial ? 100 : rawProgress;

  // Course is "completed" for survey/diploma purposes if status is completed OR 100% progress OR presencial
  const courseCompleted = isPresencial || course?.status === "completed" || progressPercent === 100;

  // Egresado: solo cuando el admin promueve al alumno (is_alumni). Mientras tanto puede revisar módulos.
  const isEgresado = !!course?.is_alumni;

  // Para presenciales: solo se expone el módulo del simulador (módulo 9 / "Simulador")
  // como práctica del examen DGAC. Los demás módulos del curso son online y no aplican.
  const normalizeText = (s: string) =>
    (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const visibleModules = isPresencial && !directExamId
    ? modules.filter((m) => normalizeText(m.title).includes("simulador"))
    : modules;
  const visibleModuleIds = new Set(visibleModules.map((m) => m.id));
  const visibleLessons = isPresencial && !directExamId
    ? lessons.filter((l) => visibleModuleIds.has(l.module_id))
    : lessons;

  const selectedModule = visibleModules.find((m) => m.id === selectedModuleId);

  if (loading) {
    return <div className="text-center py-16 text-gray-400">Cargando...</div>;
  }

  if (!course) {
    return (
      <div className="text-center py-16">
        <h2 className="text-lg text-gray-500">Curso no encontrado</h2>
        <Link href="/tpems" className="text-[#0072CE] hover:underline text-sm mt-2 inline-block">
          Volver al dashboard
        </Link>
      </div>
    );
  }

  // Plazo vencido (y curso sin completar): se cierran los módulos y exámenes.
  // La vista del admin (?admin_view=1) no se bloquea.
  const accessExpired =
    !!access?.expired && !courseCompleted && !isEgresado && searchParams.get("admin_view") !== "1";

  // En Módulos la página usa casi todo el ancho de la pantalla, para que las
  // lecciones (video, láminas, HTML interactivo) se vean grandes; el resto de
  // las pestañas mantiene un ancho de lectura cómodo.
  const pageWidth = activeTab === "modules" ? "max-w-[1760px]" : "max-w-6xl";

  const tabs: { key: Tab; label: string }[] = [
    { key: "info", label: "Info" },
    ...(visibleModules.length > 0 && visibleLessons.length > 0 && !isEgresado && !accessExpired ? [{ key: "modules" as Tab, label: `Módulos (${visibleModules.length})` }] : []),
    { key: "library", label: "Biblioteca" },
    { key: "grades", label: "Calificaciones" },
    { key: "evaluation", label: "Encuesta" },
    { key: "messages", label: "Mensajes" },
  ];

  // Nombre de pila para la bienvenida (los nombres se guardan en mayúsculas)
  const welcomeName = (() => {
    const first = (course.student_name || "").trim().split(/\s+/)[0] || "";
    return first ? first.charAt(0).toUpperCase() + first.slice(1).toLowerCase() : "";
  })();

  // Guía breve de cada sección, mostrada en la pestaña Info
  const TAB_GUIDE: Partial<Record<Tab, { icon: string; title: string; text: string }>> = {
    modules: {
      icon: "📚",
      title: "Módulos",
      text: "El contenido del curso, en orden: lecciones, videos, lecturas, actividades y exámenes. Tu avance se guarda solo y se refleja en el porcentaje de progreso.",
    },
    library: {
      icon: "📁",
      title: "Biblioteca",
      text: "Material de apoyo y documentos de consulta del curso, disponibles para revisar o descargar cuando los necesites.",
    },
    grades: {
      icon: "📊",
      title: "Calificaciones",
      text: "Tus notas de exámenes y evaluaciones y, al aprobar el curso, la descarga de tu diploma.",
    },
    evaluation: {
      icon: "📝",
      title: "Encuesta",
      text: "Encuestas de satisfacción del curso. Tu opinión nos ayuda a mejorar la instrucción.",
    },
    messages: {
      icon: "💬",
      title: "Mensajes",
      text: "Canal directo con la escuela y tu instructor para resolver dudas sobre el curso o la plataforma.",
    },
  };

  function formatDate(dateStr: string) {
    return new Date(dateStr).toLocaleDateString("es-CL", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  }

  function buildQuestionnaireList() {
    const items: { name: string; type: string; moduleName?: string; completed: boolean; dateCompleted?: string }[] = [];
    const courseResponse = surveyResponses.find((r) => r.questionnaire_type === "course");
    items.push({ name: "Encuesta de satisfacción del curso", type: "course", completed: !!courseResponse, dateCompleted: courseResponse?.created_at });
    return items;
  }

  const tabIcons: Record<Tab, string> = {
    info: "ℹ️",
    modules: "📚",
    library: "📁",
    grades: "📊",
    evaluation: "📋",
    messages: "💬",
  };

  return (
    <>
      {/* Course header */}
      <div className="bg-gradient-to-r from-[#003366] via-[#004B87] to-[#0072CE] text-white">
        <div className={`${pageWidth} mx-auto px-4 sm:px-6 py-5`}>
          <div className="flex items-center gap-4">
            <button
              onClick={() => router.push("/tpems")}
              className="w-10 h-10 rounded-xl bg-white/10 backdrop-blur flex items-center justify-center hover:bg-white/20 transition shrink-0"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <div className="flex-1 min-w-0">
              <h1 className="text-lg font-bold leading-tight truncate">{course.course_title}</h1>
              <div className="flex items-center gap-2 mt-1 text-white/60 text-xs">
                <span className="bg-white/10 px-2 py-0.5 rounded">{course.course_code}</span>
                <span className="hidden sm:inline">{course.session_dates}</span>
                <span className="hidden sm:inline">·</span>
                <span className="hidden sm:inline">{course.session_location}</span>
              </div>
            </div>
            {modules.length > 0 && (
              <div className="hidden sm:flex items-center gap-3 bg-white/10 backdrop-blur rounded-xl px-4 py-2.5">
                <div className="text-right">
                  <p className="text-[10px] uppercase tracking-wider text-white/50 font-medium">Progreso</p>
                  <p className="text-lg font-bold leading-none">{progressPercent}%</p>
                </div>
                <div className="w-16 h-16 relative">
                  <svg className="w-16 h-16 -rotate-90" viewBox="0 0 36 36">
                    <path d="M18 2.0845a 15.9155 15.9155 0 0 1 0 31.831a 15.9155 15.9155 0 0 1 0 -31.831" fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth="3" />
                    <path d="M18 2.0845a 15.9155 15.9155 0 0 1 0 31.831a 15.9155 15.9155 0 0 1 0 -31.831" fill="none" stroke="white" strokeWidth="3" strokeDasharray={`${progressPercent}, 100`} strokeLinecap="round" />
                  </svg>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="bg-white border-b border-gray-200 sticky top-0 z-10">
        <div className={`${pageWidth} mx-auto px-4 sm:px-6`}>
          <div className="flex gap-1 overflow-x-auto scrollbar-hide -mb-px">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`flex items-center gap-1.5 px-4 py-3.5 text-sm font-medium whitespace-nowrap transition-all border-b-2 ${
                  activeTab === tab.key
                    ? "text-[#003366] border-[#F57C00]"
                    : "text-gray-400 border-transparent hover:text-gray-600 hover:border-gray-300"
                }`}
              >
                <span className="text-xs">{tabIcons[tab.key]}</span>
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className={`${pageWidth} mx-auto px-4 sm:px-6 py-6`}>
        {/* ============ INFO TAB ============ */}
        {activeTab === "info" && (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
            <div className="relative bg-gradient-to-r from-[#003366] to-[#004B87] overflow-hidden">
              {course.course_image && (
                <>
                  {/* Imagen del curso (Admin › Cursos › Editar › Imagen) */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={course.course_image}
                    alt={course.course_title}
                    className="absolute inset-y-0 right-0 h-full w-full sm:w-3/5 object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-r from-[#003366] via-[#003366]/85 to-[#003366]/20" />
                </>
              )}
              <div className={`relative px-6 ${course.course_image ? "py-12 sm:py-16" : "py-8 sm:py-10"}`}>
              <div className="flex flex-col sm:flex-row items-start gap-5">
                <div className="w-16 h-16 rounded-2xl bg-white/10 backdrop-blur flex items-center justify-center shrink-0">
                  <svg className="w-8 h-8 text-white/80" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                  </svg>
                </div>
                <div className="sm:max-w-[60%]">
                  <h2 className="text-xl font-bold text-white">{course.course_title}</h2>
                  <p className="text-white/60 text-sm mt-1">{course.course_code}</p>
                </div>
              </div>
              </div>
            </div>
            <div className="p-6">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
                <div className="flex items-center gap-3 bg-gray-50 rounded-xl px-4 py-3">
                  <div className="w-9 h-9 rounded-lg bg-blue-100 flex items-center justify-center text-blue-600 text-sm">⏱</div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-gray-400 font-medium">Duración</p>
                    <p className="text-sm font-semibold text-gray-800">{course.course_duration}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 bg-gray-50 rounded-xl px-4 py-3">
                  <div className="w-9 h-9 rounded-lg bg-purple-100 flex items-center justify-center text-purple-600 text-sm">🎓</div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-gray-400 font-medium">Modalidad</p>
                    <p className="text-sm font-semibold text-gray-800">{course.course_modality || course.session_modality || "—"}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 bg-gray-50 rounded-xl px-4 py-3">
                  <div className="w-9 h-9 rounded-lg bg-amber-100 flex items-center justify-center text-amber-600 text-sm">👨‍🏫</div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-gray-400 font-medium">Instructor</p>
                    <p className="text-sm font-semibold text-gray-800">{course.instructor_name || "Por confirmar"}</p>
                  </div>
                </div>
              </div>
              {/* Plazo del curso */}
              {accessExpired ? (
                <div className="mb-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3">
                  <p className="text-sm font-semibold text-red-700">El plazo para completar este curso venció</p>
                  <p className="text-sm text-red-700 mt-1">
                    El curso cerró el {formatAccessDeadline(access?.deadline)}. Ya no puedes abrir los módulos ni
                    rendir exámenes. Si necesitas más tiempo, solicita una extensión a la escuela desde la pestaña{" "}
                    <button type="button" onClick={() => setActiveTab("messages")} className="underline font-medium">
                      Mensajes
                    </button>
                    .
                  </p>
                </div>
              ) : access?.deadline && !courseCompleted && !isEgresado ? (
                <div className="mb-6 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3">
                  <p className="text-sm font-semibold text-orange-800">
                    Cierre del curso: {formatAccessDeadline(access.deadline)}
                  </p>
                  <p className="text-sm text-orange-800 mt-1">
                    {daysUntilDeadline(access.deadline) > 0
                      ? `Te quedan ${daysUntilDeadline(access.deadline)} día(s).`
                      : "El curso cierra hoy."}{" "}
                    Completa todos los módulos y exámenes antes de esa fecha y hora; después el acceso se cierra.
                  </p>
                </div>
              ) : null}
              {/* Bienvenida */}
              <div className="mb-6">
                <h3 className="text-lg font-bold text-[#003366]">
                  {welcomeName ? `Te damos la bienvenida, ${welcomeName}` : "Te damos la bienvenida"}
                </h3>
                <p className="text-sm text-gray-600 leading-relaxed mt-1.5">
                  Gracias por capacitarte con ENAE Training. En este espacio encontrarás todo lo
                  necesario para completar tu curso: el contenido, el material de apoyo, tus
                  calificaciones y un canal directo con la escuela. Avanza a tu ritmo y, ante
                  cualquier duda, escríbenos: estamos para acompañarte.
                </p>
              </div>
              {course.course_description && (
                <div className="mb-6">
                  <h3 className="text-sm font-bold text-[#003366] mb-1.5">Sobre este curso</h3>
                  <p className="text-sm text-gray-600 leading-relaxed">{course.course_description}</p>
                </div>
              )}
              {/* Cómo funciona la plataforma */}
              <div className="mb-6">
                <h3 className="text-sm font-bold text-[#003366]">Cómo funciona la plataforma</h3>
                <p className="text-sm text-gray-600 leading-relaxed mt-1.5 mb-3">
                  El curso se organiza en las pestañas que ves arriba. Puedes entrar a cada
                  sección desde ahí o tocando una de estas tarjetas:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {tabs.filter((t) => t.key !== "info").map((t) => {
                    const guide = TAB_GUIDE[t.key];
                    if (!guide) return null;
                    return (
                      <button
                        key={t.key}
                        type="button"
                        onClick={() => setActiveTab(t.key)}
                        className="text-left bg-gray-50 hover:bg-blue-50 border border-gray-100 hover:border-[#0072CE]/40 rounded-xl px-4 py-3 transition"
                      >
                        <p className="text-sm font-semibold text-gray-800">
                          <span className="mr-1.5" aria-hidden>{guide.icon}</span>
                          {guide.title}
                        </p>
                        <p className="text-xs text-gray-600 leading-relaxed mt-1">{guide.text}</p>
                      </button>
                    );
                  })}
                </div>
              </div>
              {isPresencial ? (
                <div className="flex flex-wrap items-center gap-3">
                  <div className="inline-flex items-center gap-2 bg-orange-50 border border-orange-200 text-orange-700 text-sm font-medium px-5 py-3 rounded-xl">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" /></svg>
                    Curso presencial — contenido fuera de la plataforma
                  </div>
                  {visibleModules.length > 0 && visibleLessons.length > 0 && !isEgresado && (
                    <button onClick={() => setActiveTab("modules")} className="inline-flex items-center gap-2 bg-white border border-[#0072CE] text-[#0072CE] hover:bg-[#0072CE] hover:text-white text-sm font-semibold px-5 py-3 rounded-xl transition">
                      Practicar simulador
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" /></svg>
                    </button>
                  )}
                </div>
              ) : modules.length > 0 && !isEgresado && !accessExpired && (
                courseCompleted ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="inline-flex items-center gap-2 bg-green-100 text-green-700 text-sm font-semibold px-5 py-3 rounded-xl">
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
                      Curso Completado
                    </span>
                    <button onClick={() => setActiveTab("modules")} className="inline-flex items-center gap-2 bg-white border border-[#0072CE] text-[#0072CE] hover:bg-[#0072CE] hover:text-white text-sm font-semibold px-5 py-3 rounded-xl transition">
                      Revisar módulos
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" /></svg>
                    </button>
                  </div>
                ) : (
                  <button onClick={() => setActiveTab("modules")} className="inline-flex items-center gap-2 bg-gradient-to-r from-[#0072CE] to-[#005BA1] hover:from-[#005BA1] hover:to-[#003366] text-white text-sm font-semibold px-6 py-3 rounded-xl transition shadow-sm shadow-blue-200">
                    {completedCount > 0 ? "Continuar Curso" : "Iniciar Curso"}
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" /></svg>
                  </button>
                )
              )}
            </div>
          </div>
        )}

        {/* ============ APENDICE C (inside Info tab) ============ */}
        {activeTab === "info" && course?.apendice_c_required && (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 mt-4">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-9 h-9 rounded-lg bg-blue-100 flex items-center justify-center text-blue-600 text-lg">📄</div>
              <div>
                <h2 className="text-base font-bold text-[#003366]">Apéndice C (DGAC)</h2>
                <p className="text-xs text-gray-500">Declaración jurada simple de haber recibido instrucción</p>
              </div>
            </div>
            <p className="text-sm text-gray-600 mb-4">
              Descarga el Apéndice C pre-llenado con tus datos, fírmalo, ponle la huella del pulgar, escanéalo y súbelo aquí. Después lo enviaremos a SIPA DGAC.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-4">
              <div>
                <label className="block text-xs text-gray-500 uppercase mb-1">RUT</label>
                <input type="text" value={apendiceForm.rut} onChange={(e) => setApendiceForm({ ...apendiceForm, rut: e.target.value })} placeholder="12.345.678-9" className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs text-gray-500 uppercase mb-1">Profesión</label>
                <input type="text" value={apendiceForm.profession} onChange={(e) => setApendiceForm({ ...apendiceForm, profession: e.target.value })} placeholder="Ingeniero, topógrafo..." className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs text-gray-500 uppercase mb-1">Domicilio</label>
                <input type="text" value={apendiceForm.address} onChange={(e) => setApendiceForm({ ...apendiceForm, address: e.target.value })} placeholder="Calle y número" className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs text-gray-500 uppercase mb-1">Ciudad</label>
                <input type="text" value={apendiceForm.city} onChange={(e) => setApendiceForm({ ...apendiceForm, city: e.target.value })} placeholder="Santiago" className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
              </div>
            </div>

            <div className="flex flex-wrap gap-3 items-center">
              <button
                onClick={async () => {
                  try {
                    const { data: { user } } = await supabase.auth.getUser();
                    if (!user?.email) {
                      setApendiceMsg("No se pudo identificar al usuario.");
                      return;
                    }
                    const { error: upErr } = await supabase.from("profiles").update({
                      rut: apendiceForm.rut || null,
                      job_title: apendiceForm.profession || null,
                      address: apendiceForm.address || null,
                      city: apendiceForm.city || null,
                    }).eq("email", user.email);
                    if (upErr) throw upErr;
                    setApendiceMsg("Datos guardados correctamente.");
                  } catch (err: any) {
                    setApendiceMsg("Error guardando: " + (err?.message || "desconocido"));
                  }
                }}
                className="inline-flex items-center gap-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-sm font-semibold px-5 py-2.5 rounded-xl transition"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
                Guardar datos
              </button>

              <button
                onClick={async () => {
                  try {
                    // Save profile fields so next time they come pre-filled
                    const { data: { user } } = await supabase.auth.getUser();
                    if (user?.email) {
                      await supabase.from("profiles").update({
                        rut: apendiceForm.rut || null,
                        job_title: apendiceForm.profession || null,
                        address: apendiceForm.address || null,
                        city: apendiceForm.city || null,
                      }).eq("email", user.email);
                    }

                    // Get/create verification code
                    const prepRes = await fetch("/api/apendice-c/prepare", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ registration_id: course.id }),
                    });
                    const prepJson = await prepRes.json();
                    if (!prepRes.ok) throw new Error(prepJson?.error || "Error preparando codigo");
                    const verificationCode = prepJson.verification_code as string;
                    const verificationUrl = `${window.location.origin}/verify/apendice-c/${verificationCode}`;

                    const { generateApendiceCPDF } = await import("@/lib/apendice-c-pdf");
                    const pdf = await generateApendiceCPDF({
                      student_name: course.student_name,
                      rut: apendiceForm.rut,
                      profession: apendiceForm.profession,
                      address: apendiceForm.address,
                      city: apendiceForm.city,
                      date: new Date(),
                      habilitation_text: course.apendice_c_habilitation_text || "",
                      verification_code: verificationCode,
                      verification_url: verificationUrl,
                    });
                    pdf.save(`Apendice_C_${(course.student_name || "alumno").replace(/\s+/g, "_")}.pdf`);
                    setApendiceMsg("PDF descargado. Fírmalo, ponle la huella y súbelo aquí.");
                  } catch (err: any) {
                    setApendiceMsg("Error generando PDF: " + (err?.message || "desconocido"));
                  }
                }}
                className="inline-flex items-center gap-2 bg-[#0072CE] hover:bg-[#005BA1] text-white text-sm font-semibold px-5 py-2.5 rounded-xl transition"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
                Descargar Apéndice C
              </button>

              <label className={`inline-flex items-center gap-2 text-sm font-semibold px-5 py-2.5 rounded-xl transition cursor-pointer ${apendiceUploading ? "bg-gray-200 text-gray-400 cursor-wait" : "bg-green-600 hover:bg-green-700 text-white"}`}>
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" /></svg>
                {apendiceUploading ? "Subiendo..." : "Subir Apéndice C firmado"}
                <input
                  type="file"
                  accept="application/pdf,image/*"
                  className="hidden"
                  disabled={apendiceUploading}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setApendiceUploading(true);
                    setApendiceMsg(null);
                    try {
                      const fd = new FormData();
                      fd.append("file", file);
                      fd.append("registration_id", course.id);
                      const res = await fetch("/api/apendice-c/upload", { method: "POST", body: fd });
                      const json = await res.json();
                      if (!res.ok) throw new Error(json?.error || "Upload falló");
                      setApendiceFileUrl(json.url);
                      setApendiceMsg("Apéndice C subido correctamente.");
                    } catch (err: any) {
                      setApendiceMsg("Error subiendo: " + (err?.message || "desconocido"));
                    } finally {
                      setApendiceUploading(false);
                      (e.target as HTMLInputElement).value = "";
                    }
                  }}
                />
              </label>

              {apendiceFileUrl && (
                <span className="inline-flex items-center gap-2 text-xs text-green-700 bg-green-50 border border-green-200 px-3 py-1.5 rounded-lg">
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
                  Apéndice C cargado
                </span>
              )}
            </div>
            {apendiceMsg && (
              <p className="text-xs text-gray-500 mt-3">{apendiceMsg}</p>
            )}

            {/* Cédula de identidad — un solo PDF con ambos lados */}
            <div className="mt-5 pt-5 border-t border-gray-100">
              <div className="flex items-center justify-between mb-1">
                <h3 className="text-sm font-bold text-[#003366]">Cédula de identidad (PDF)</h3>
                {cedulaUrl && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-green-700 bg-green-50 border border-green-200 px-2 py-0.5 rounded-md">
                    <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
                    Cargada
                  </span>
                )}
              </div>
              <p className="text-xs text-gray-500 mb-3">
                Sube <strong>un solo archivo PDF</strong> con tu cédula por ambos lados (frente y reverso).
              </p>
              <label className={`inline-flex items-center gap-2 text-sm font-semibold px-5 py-2.5 rounded-xl transition cursor-pointer ${cedulaUploading ? "bg-gray-200 text-gray-400 cursor-wait" : cedulaUrl ? "bg-gray-100 hover:bg-gray-200 text-gray-700" : "bg-[#0072CE] hover:bg-[#005BA1] text-white"}`}>
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" /></svg>
                {cedulaUploading ? "Subiendo..." : cedulaUrl ? "Reemplazar PDF" : "Subir PDF de la cédula"}
                <input
                  type="file"
                  accept="application/pdf"
                  className="hidden"
                  disabled={cedulaUploading}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
                      setApendiceMsg("La cédula debe subirse en formato PDF.");
                      (e.target as HTMLInputElement).value = "";
                      return;
                    }
                    setCedulaUploading(true);
                    setApendiceMsg(null);
                    try {
                      const fd = new FormData();
                      fd.append("file", file);
                      fd.append("registration_id", course.id);
                      const res = await fetch("/api/apendice-c/cedula", { method: "POST", body: fd });
                      const json = await res.json();
                      if (!res.ok) throw new Error(json?.error || "Upload falló");
                      setCedulaUrl(json.url);
                      setApendiceMsg("Cédula subida correctamente.");
                    } catch (err: any) {
                      setApendiceMsg("Error subiendo cédula: " + (err?.message || "desconocido"));
                    } finally {
                      setCedulaUploading(false);
                      (e.target as HTMLInputElement).value = "";
                    }
                  }}
                />
              </label>
            </div>
          </div>
        )}

        {/* ============ MODULES TAB ============ */}
        {activeTab === "modules" && visibleModules.length > 0 && !isEgresado && !accessExpired && (() => {
          // Para presenciales: solo se ve el módulo del simulador. Reemplazamos
          // las referencias locales para que toda la navegación quede acotada.
          const modules = visibleModules;
          const lessons = visibleLessons;
          const moduleLessons = selectedModuleId ? lessons.filter((l) => l.module_id === selectedModuleId) : [];

          function getLessonStatus(lessonId: string) {
            return activityProgress.find((p) => p.activity_id === lessonId)?.status || "not_started";
          }

          function isLessonUnlocked(lessonIdx: number) {
            if (lessonIdx === 0) return true;
            const prevLesson = moduleLessons[lessonIdx - 1];
            return prevLesson ? getLessonStatus(prevLesson.id) === "completed" : true;
          }

          async function completeLesson(lessonId: string) {
            setUpdatingProgress(true);
            await fetch("/api/actividades/progreso", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ registration_id: registrationId, activity_id: lessonId, status: "completed" }),
            });
            const newProgress = (() => {
              const exists = activityProgress.find((p) => p.activity_id === lessonId);
              if (exists) return activityProgress.map((p) => p.activity_id === lessonId ? { ...p, status: "completed" as const } : p);
              return [...activityProgress, { activity_id: lessonId, status: "completed" as const }];
            })();
            setActivityProgress(newProgress);

            // Refresh module progress
            const { data: mp } = await supabase.from("module_progress").select("module_id, status").eq("registration_id", registrationId);
            if (mp) setProgress(mp as ModuleProgress[]);

            // Check if current module is now fully completed → advance to next
            const currentModLessons = moduleLessons;
            const allDone = currentModLessons.every((l) =>
              newProgress.find((p) => p.activity_id === l.id)?.status === "completed"
            );

            if (allDone && selectedModuleId) {
              const currentModIdx = modules.findIndex((m) => m.id === selectedModuleId);
              const nextMod = currentModIdx >= 0 && currentModIdx < modules.length - 1 ? modules[currentModIdx + 1] : null;
              if (nextMod) {
                // Move to next module
                setSelectedModuleId(nextMod.id);
                setExpandedLessonId(null);
                // Auto-expand first NON-EXAM lesson of next module
                const nextModLessons = lessons.filter((l) => l.module_id === nextMod.id);
                const firstNonExam = nextModLessons.find((l) => l.type !== "exam");
                if (firstNonExam) {
                  setTimeout(() => setExpandedLessonId(firstNonExam.id), 300);
                }
              }
            } else {
              // Advance to next NON-EXAM lesson in current module
              const currentLessonIdx = currentModLessons.findIndex((l) => l.id === lessonId);
              const nextLesson = currentModLessons.slice(currentLessonIdx + 1).find((l) => l.type !== "exam");
              if (nextLesson) {
                setExpandedLessonId(nextLesson.id);
              }
            }

            setUpdatingProgress(false);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }

          function parseLessonData(les: LessonData) {
            let desc = les.description || "";
            let entryId = "";
            let zoomUrl = "";
            let zoomDatetime = "";
            if ((les.type === "video" || les.type === "zoom") && desc.startsWith("{")) {
              try {
                const p = JSON.parse(desc);
                if (les.type === "video") { desc = p.text || ""; entryId = p.entry_id || ""; }
                if (les.type === "zoom") { zoomUrl = p.url || ""; zoomDatetime = p.datetime || ""; desc = ""; }
              } catch {}
            }
            return { desc, entryId, zoomUrl, zoomDatetime };
          }

          // Fullscreen exam mode
          if (fullscreenExam) {
            return (
              <div className="fixed inset-0 z-50 bg-gray-50 overflow-y-auto">
                <div className="max-w-3xl mx-auto px-4 py-6">
                  {/* Header */}
                  <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 mb-6 flex items-center justify-between">
                    <div>
                      <h2 className="text-lg font-bold text-gray-800">{fullscreenExam.lessonTitle}</h2>
                      <p className="text-xs text-gray-500">{course?.course_title}</p>
                    </div>
                    <button
                      onClick={() => { if (confirm("¿Salir del examen? Tu progreso se ha guardado automáticamente.")) setFullscreenExam(null); }}
                      className="text-sm text-gray-500 hover:text-gray-700 border border-gray-200 px-3 py-1.5 rounded-lg transition"
                    >
                      Salir
                    </button>
                  </div>
                  {/* Exam player */}
                  <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6">
                    <ExamPlayer
                      examId={fullscreenExam.lessonId}
                      registrationId={registrationId}
                      onComplete={() => {
                        // Marcar actividad como completada independientemente del resultado.
                        // Las notas son parciales y se promedian al final del curso; reprobar
                        // un modulo no debe bloquear el avance al siguiente.
                        completeLesson(fullscreenExam.lessonId);
                      }}
                    />
                    {/* Button to return after reviewing results */}
                    <button
                      onClick={() => { setFullscreenExam(null); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                      className="mt-6 w-full bg-[#003366] hover:bg-[#004B87] text-white py-3 rounded-lg font-medium transition"
                    >
                      Volver al curso
                    </button>
                  </div>
                </div>
              </div>
            );
          }

          return (
          <div className="flex gap-6">
            {/* Module sidebar */}
            <div className="w-72 shrink-0 hidden lg:block">
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 mb-4">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold text-gray-700 uppercase tracking-wider">Progreso</span>
                  <span className="text-sm font-bold text-[#0072CE]">{progressPercent}%</span>
                </div>
                <div className="w-full h-2.5 bg-gray-100 rounded-full overflow-hidden">
                  <div className="h-full bg-gradient-to-r from-[#0072CE] to-[#4FC3F7] rounded-full transition-all duration-500" style={{ width: `${progressPercent}%` }} />
                </div>
                <p className="text-xs text-gray-400 mt-2">{completedCount} de {totalModules} modulos completados</p>
              </div>

              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                <div className="px-4 py-3 border-b border-gray-100">
                  <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Contenido del curso</h3>
                </div>
                {modules.map((mod, idx) => {
                  const status = getModuleStatus(mod.id);
                  const isSelected = mod.id === selectedModuleId;
                  const modLessons = lessons.filter((l) => l.module_id === mod.id);
                  const completedLessons = modLessons.filter((l) => getLessonStatus(l.id) === "completed").length;
                  // Module is unlocked if previous module is completed in DB OR all its lessons are completed
                  const prevMod = idx > 0 ? modules[idx - 1] : null;
                  const prevModStatus = prevMod ? getModuleStatus(prevMod.id) : "completed";
                  const prevModLessons = prevMod ? lessons.filter((l) => l.module_id === prevMod.id) : [];
                  const prevModAllDone = prevModLessons.length > 0 && prevModLessons.every((l) => getLessonStatus(l.id) === "completed");
                  const prevModuleCompleted = idx === 0 || prevModStatus === "completed" || prevModAllDone;
                  const isModuleLocked = !prevModuleCompleted;
                  const lessonPercent = modLessons.length > 0 ? Math.round((completedLessons / modLessons.length) * 100) : 0;
                  return (
                    <button key={mod.id}
                      onClick={() => { if (!isModuleLocked) { setSelectedModuleId(mod.id); setExpandedLessonId(null); } }}
                      disabled={isModuleLocked}
                      className={`w-full text-left px-4 py-3.5 flex items-start gap-3 transition border-b border-gray-50 last:border-0 ${isSelected ? "bg-blue-50/80 border-l-[3px] border-l-[#0072CE]" : isModuleLocked ? "opacity-40 cursor-not-allowed" : "hover:bg-gray-50"}`}>
                      <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 text-xs font-bold ${status === "completed" ? "bg-green-500 text-white" : status === "in_progress" ? "bg-[#F57C00] text-white" : "bg-gray-100 text-gray-400"}`}>
                        {status === "completed" ? (
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" /></svg>
                        ) : isModuleLocked ? "🔒" : (idx + 1)}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className={`text-sm leading-tight truncate ${isSelected ? "font-semibold text-[#003366]" : isModuleLocked ? "text-gray-400" : "text-gray-700"}`}>{mod.title}</p>
                        {isModuleLocked ? (
                          <span className="text-[11px] text-gray-400">Completa el modulo anterior</span>
                        ) : (
                          <div className="flex items-center gap-2 mt-1.5">
                            <div className="flex-1 h-1 bg-gray-100 rounded-full overflow-hidden">
                              <div className={`h-full rounded-full transition-all ${status === "completed" ? "bg-green-400" : "bg-[#0072CE]"}`} style={{ width: `${lessonPercent}%` }} />
                            </div>
                            <span className="text-[11px] text-gray-400 shrink-0">{completedLessons}/{modLessons.length}</span>
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Module content */}
            <div className="flex-1 min-w-0">
              <div className="lg:hidden mb-4">
                <select value={selectedModuleId || ""} onChange={(e) => setSelectedModuleId(e.target.value)} className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm font-medium bg-white shadow-sm">
                  {modules.map((mod, idx) => (<option key={mod.id} value={mod.id}>{idx + 1}. {mod.title} {getModuleStatus(mod.id) === "completed" ? "✓" : ""}</option>))}
                </select>
              </div>

              {selectedModule && (
                <div className="space-y-5">
                  <div className="bg-gradient-to-r from-[#003366] to-[#004B87] rounded-2xl p-6 text-white">
                    <div className="flex items-start gap-4">
                      <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center shrink-0 text-lg font-bold">
                        {modules.findIndex(m => m.id === selectedModuleId) + 1}
                      </div>
                      <div>
                        <h2 className="text-lg font-bold">{selectedModule.title}</h2>
                        {selectedModule.description && <p className="text-sm text-white/60 mt-1 leading-relaxed">{selectedModule.description}</p>}
                        <div className="flex items-center gap-4 mt-3">
                          <span className="text-xs text-white/40">{moduleLessons.length} lecciones</span>
                          <span className="text-xs text-white/40">·</span>
                          <span className="text-xs text-white/40">{moduleLessons.filter(l => getLessonStatus(l.id) === "completed").length} completadas</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Lessons list */}
                  <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                    <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-gray-800">Lecciones</h3>
                      <span className="text-xs text-gray-400 bg-gray-50 px-2.5 py-1 rounded-full">
                        {moduleLessons.filter(l => getLessonStatus(l.id) === "completed").length}/{moduleLessons.length}
                      </span>
                    </div>
                    <div className="divide-y divide-gray-50">
                      {moduleLessons.map((les, idx) => {
                        const status = getLessonStatus(les.id);
                        const unlocked = isLessonUnlocked(idx);
                        const expanded = expandedLessonId === les.id;
                        const { desc, entryId, zoomUrl, zoomDatetime } = parseLessonData(les);

                        return (
                          <div key={les.id} className={`transition ${!unlocked ? "opacity-50" : ""}`}>
                            {/* Lesson header */}
                            <button
                              onClick={() => {
                                if (!unlocked) return;
                                const newId = expanded ? null : les.id;
                                setExpandedLessonId(newId);
                                if (newId) setTimeout(() => window.scrollTo({ top: 0, behavior: "smooth" }), 100);
                              }}
                              disabled={!unlocked}
                              className={`w-full text-left px-5 py-4 flex items-center gap-4 transition ${unlocked && !expanded ? "hover:bg-gray-50" : ""} ${expanded ? "bg-blue-50/50" : ""}`}
                            >
                              <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-sm ${status === "completed" ? "bg-green-100 text-green-600" : unlocked ? "bg-blue-100 text-[#0072CE]" : "bg-gray-100 text-gray-300"}`}>
                                {status === "completed" ? (
                                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" /></svg>
                                ) : lessonIcons[les.type] || "•"}
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className={`text-sm font-medium ${status === "completed" ? "text-green-700" : "text-gray-800"}`}>{les.title}</p>
                                <span className={`text-xs ${status === "completed" ? "text-green-500" : "text-gray-400"}`}>{lessonLabels[les.type] || les.type}</span>
                              </div>
                              {!unlocked && <span className="text-xs text-gray-300">🔒</span>}
                              {unlocked && (
                                <svg className={`w-4 h-4 text-gray-300 transition-transform ${expanded ? "rotate-180" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                                </svg>
                              )}
                            </button>

                            {/* Lesson expanded content */}
                            {expanded && unlocked && (
                              <div className="px-5 pb-5 pt-1 bg-gray-50/50">
                                {/* Video lesson */}
                                {les.type === "video" && (
                                  <div>
                                    {desc && <p className="text-sm text-gray-600 mb-3">{desc}</p>}
                                    {entryId && <KalturaPlayer entryId={entryId} />}
                                    {status !== "completed" && (
                                      <button onClick={() => completeLesson(les.id)} disabled={updatingProgress} className="mt-3 bg-green-600 hover:bg-green-700 text-white text-sm px-4 py-2 rounded-lg transition disabled:opacity-50">
                                        {updatingProgress ? "Guardando..." : "Marcar como completado"}
                                      </button>
                                    )}
                                  </div>
                                )}

                                {/* Task lesson */}
                                {les.type === "task" && (
                                  <div>
                                    {desc && <p className="text-sm text-gray-600 mb-3">{desc}</p>}
                                    {status !== "completed" && (
                                      <button onClick={() => completeLesson(les.id)} disabled={updatingProgress} className="bg-green-600 hover:bg-green-700 text-white text-sm px-4 py-2 rounded-lg transition disabled:opacity-50">
                                        {updatingProgress ? "Guardando..." : "Marcar tarea como completada"}
                                      </button>
                                    )}
                                  </div>
                                )}

                                {/* Exam lesson — show start button instead of auto-loading */}
                                {les.type === "exam" && (
                                  <div className="text-center py-6">
                                    {status === "completed" ? (
                                      <div className="bg-green-50 border border-green-200 rounded-xl p-6">
                                        <div className="text-3xl mb-2">✅</div>
                                        <p className="text-green-800 font-medium mb-4">Examen completado</p>
                                        <button
                                          onClick={() => setFullscreenExam({ lessonId: les.id, lessonTitle: les.title })}
                                          className="bg-white border border-[#0072CE] text-[#0072CE] hover:bg-[#0072CE] hover:text-white px-6 py-2.5 rounded-lg font-medium transition text-sm"
                                        >
                                          Revisar examen
                                        </button>
                                      </div>
                                    ) : (
                                      <div className="bg-blue-50 border border-blue-200 rounded-xl p-6">
                                        <div className="text-3xl mb-3">📝</div>
                                        <h3 className="text-lg font-semibold text-gray-800 mb-2">{les.title}</h3>
                                        <p className="text-sm text-gray-600 mb-4">
                                          Al iniciar el examen se abrirá en pantalla completa. Asegúrate de tener una conexión estable a internet.
                                          Tus respuestas se guardan automáticamente cada 30 segundos.
                                        </p>
                                        <button
                                          onClick={() => setFullscreenExam({ lessonId: les.id, lessonTitle: les.title })}
                                          className="bg-[#0072CE] hover:bg-[#005fa3] text-white px-8 py-3 rounded-lg font-medium transition"
                                        >
                                          Iniciar Examen
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                )}

                                {/* Discussion lesson */}
                                {les.type === "discussion" && (
                                  <div>
                                    {desc && <p className="text-sm text-gray-600 mb-3">{desc}</p>}
                                    <DiscussionPanel
                                      activityId={les.id}
                                      registrationId={registrationId}
                                      onPostSubmitted={() => {
                                        if (status !== "completed") completeLesson(les.id);
                                      }}
                                    />
                                  </div>
                                )}

                                {/* Zoom lesson */}
                                {les.type === "zoom" && (
                                  <div>
                                    {zoomDatetime && (
                                      <p className="text-sm text-gray-600 mb-2">
                                        📅 {new Date(zoomDatetime).toLocaleString("es-CL", { weekday: "long", day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                                      </p>
                                    )}
                                    {zoomUrl && (
                                      <a href={zoomUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 rounded-lg text-sm font-medium transition">
                                        🎥 Unirse a la sesion Zoom
                                      </a>
                                    )}
                                    {status !== "completed" && (
                                      <button onClick={() => completeLesson(les.id)} disabled={updatingProgress} className="ml-3 bg-green-600 hover:bg-green-700 text-white text-sm px-4 py-2 rounded-lg transition disabled:opacity-50">
                                        Marcar como completado
                                      </button>
                                    )}
                                  </div>
                                )}

                                {/* Reading lesson */}
                                {les.type === "reading" && (
                                  <div>
                                    {desc && desc.split("\n").filter(Boolean).map((url, i) => (
                                      <a key={i} href={url.trim()} target="_blank" rel="noopener noreferrer" className="block text-sm text-[#0072CE] hover:underline mb-2">
                                        📄 {url.trim().split("/").pop() || `Documento ${i + 1}`}
                                      </a>
                                    ))}
                                    {status !== "completed" && (
                                      <button onClick={() => completeLesson(les.id)} disabled={updatingProgress} className="mt-2 bg-green-600 hover:bg-green-700 text-white text-sm px-4 py-2 rounded-lg transition disabled:opacity-50">
                                        Marcar lectura como completada
                                      </button>
                                    )}
                                  </div>
                                )}

                                {/* HTML content lesson — protected via sandboxed iframe */}
                                {les.type === "html" && (
                                  <div>
                                    {desc && (() => {
                                      const protectionCSS = `<style>
*{-webkit-user-select:none!important;user-select:none!important;-webkit-touch-callout:none!important;}
img,video,canvas,svg{pointer-events:none!important;-webkit-user-drag:none!important;}
iframe{pointer-events:auto!important;}
/* El iframe NUNCA debe scrollear por dentro: sólo la ventana scrollea (con su
   barra fija). Si el iframe mostrara su propia barra vertical, restaría ancho,
   re-acomodaría el contenido a un alto distinto y volvería a rebotar cada 500ms
   (le pasaba a 8.2 en adelante). scrollHeight sigue midiendo el alto real aunque
   overflow sea hidden, y el padre siempre agranda el iframe para que todo quepa. */
html,body{overflow:hidden!important;}
@media print{html,body{display:none!important;visibility:hidden!important;}}
::selection{background:transparent!important;color:inherit!important;}
::-moz-selection{background:transparent!important;color:inherit!important;}
</style>`;
                                      const protectionJS = `<script>(function(){
var d=document;
d.addEventListener('contextmenu',function(e){e.preventDefault();},true);
d.addEventListener('copy',function(e){e.preventDefault();},true);
d.addEventListener('cut',function(e){e.preventDefault();},true);
d.addEventListener('selectstart',function(e){e.preventDefault();},true);
d.addEventListener('dragstart',function(e){e.preventDefault();},true);
d.addEventListener('keydown',function(e){
  var k=e.key,c=e.ctrlKey||e.metaKey;
  if(c&&(k==='p'||k==='u'||k==='s'||k==='a'||k==='c'))e.preventDefault();
  if(c&&e.shiftKey&&(k==='I'||k==='i'||k==='J'||k==='j'||k==='C'||k==='c'))e.preventDefault();
  if(k==='F12')e.preventDefault();
},true);
d.addEventListener('mousedown',function(e){if(e.detail>1)e.preventDefault();},true);
})();</script>`;
                                      const isFullDoc = desc.trim().toLowerCase().startsWith("<!doctype") || desc.trim().toLowerCase().startsWith("<html");
                                      // Auto-resize + scroll-to-top on navigation clicks
                                      const resizeJS = `<script>
(function(){
  var lastH=0;
  function r(){
    var h=Math.ceil(document.body.scrollHeight||document.documentElement.scrollHeight);
    if(Math.abs(h-lastH)>2){lastH=h;window.parent.postMessage({type:'iframe-height',height:h,id:'${les.id}'},'*');}
    setTimeout(r,500);
  }
  if(document.readyState==='complete')r();else window.addEventListener('load',r);
  // Intercept navigation buttons to scroll parent to top
  document.addEventListener('click',function(e){
    var t=e.target;while(t&&t!==document){
      if(t.tagName==='A'||t.tagName==='BUTTON'){
        var txt=(t.textContent||'').toLowerCase();
        if(txt.indexOf('siguiente')>=0||txt.indexOf('anterior')>=0||txt.indexOf('next')>=0||txt.indexOf('prev')>=0){
          window.parent.postMessage({type:'scroll-top'},'*');
        }
      }
      t=t.parentElement;
    }
  },true);
})();
</script>`;
                                      const fullProtectionJS = protectionJS + resizeJS;
                                      const htmlDoc = isFullDoc
                                        ? desc.replace(/<\/head>/i, `${protectionCSS}</head>`).replace(/<\/body>/i, `${fullProtectionJS}</body>`)
                                        : `<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0">${protectionCSS}</head><body>${desc}${fullProtectionJS}</body></html>`;
                                      // Use Blob URL for cross-origin isolation (prevents parent from reading iframe content)
                                      const blob = new Blob([htmlDoc], { type: "text/html" });
                                      const blobUrl = URL.createObjectURL(blob);
                                      return (
                                        <iframe
                                          src={blobUrl}
                                          className="w-full border-0 rounded-lg mb-3"
                                          style={{ minHeight: "500px" }}
                                          sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-presentation"
                                          allow="autoplay; fullscreen; encrypted-media"
                                          ref={(el) => {
                                            if (!el) return;
                                            // Prevent duplicate listeners
                                            if ((el as any).__resizeHandler) {
                                              window.removeEventListener('message', (el as any).__resizeHandler);
                                            }
                                            const handler = (e: MessageEvent) => {
                                              if (e.data?.type === 'scroll-top') {
                                                window.scrollTo({ top: 0, behavior: "smooth" });
                                                return;
                                              }
                                              if (e.data?.type === 'iframe-height' && e.data?.id === les.id) {
                                                const newH = e.data.height;
                                                const curH = parseInt(el.style.height) || 0;
                                                // Anti-oscilación ("cambia cada 1 segundo"): crecer siempre
                                                // (nunca recortar el contenido), pero encoger sólo ante un
                                                // cambio real —p. ej. pasar a otra lección más corta—, nunca
                                                // ante el rebote de ~15px que provoca la barra de scroll al
                                                // aparecer/desaparecer. Así el alto deja de rebotar.
                                                if (newH > curH || curH - newH > 24) {
                                                  el.style.height = `${newH}px`;
                                                }
                                              }
                                            };
                                            (el as any).__resizeHandler = handler;
                                            window.addEventListener('message', handler);
                                            el.addEventListener('load', () => {
                                              setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
                                            }, { once: true });
                                          }}
                                        />
                                      );
                                    })()}
                                    {status !== "completed" && (
                                      <button onClick={() => completeLesson(les.id)} disabled={updatingProgress} className="bg-green-600 hover:bg-green-700 text-white text-sm px-4 py-2 rounded-lg transition disabled:opacity-50">
                                        {updatingProgress ? "Guardando..." : "Marcar como completado"}
                                      </button>
                                    )}
                                  </div>
                                )}

                                {/* HTML5 interactive content */}
                                {les.type === "h5p" && (
                                  <div>
                                    {desc && desc.startsWith("http") && (
                                      <div className="rounded-lg overflow-hidden border border-gray-200 mb-3">
                                        <InteractiveHtml url={desc} activityId={les.id} height={500} />
                                      </div>
                                    )}
                                    {status !== "completed" && (
                                      <button onClick={() => completeLesson(les.id)} disabled={updatingProgress} className="bg-green-600 hover:bg-green-700 text-white text-sm px-4 py-2 rounded-lg transition disabled:opacity-50">
                                        {updatingProgress ? "Guardando..." : "Marcar como completado"}
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {moduleLessons.length === 0 && (
                        <div className="px-5 py-8 text-center">
                          <p className="text-gray-400 text-sm">Este modulo aun no tiene lecciones configuradas.</p>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Module status */}
                  <div className="flex items-center justify-between">
                    {getModuleStatus(selectedModule.id) === "not_started" && moduleLessons.length > 0 && (
                      <button onClick={() => updateModuleProgress(selectedModule.id, "in_progress")} disabled={updatingProgress}
                        className="bg-gradient-to-r from-[#F57C00] to-[#E65100] hover:from-[#E65100] hover:to-[#BF360C] text-white text-sm font-semibold px-6 py-3 rounded-xl transition disabled:opacity-50 shadow-sm shadow-orange-200">
                        Iniciar modulo
                      </button>
                    )}
                    {getModuleStatus(selectedModule.id) === "completed" && (
                      <div className="inline-flex items-center gap-2 bg-green-50 text-green-700 text-sm font-semibold px-4 py-2.5 rounded-xl border border-green-200">
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                        Modulo completado
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
          );
        })()}

        {/* ============ LIBRARY TAB ============ */}
        {activeTab === "library" && (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
            <div className="px-6 py-5 border-b border-gray-100 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-purple-100 flex items-center justify-center text-purple-600 text-lg">📁</div>
              <div>
                <h2 className="text-base font-bold text-[#003366]">Biblioteca del curso</h2>
                <p className="text-xs text-gray-500">Material complementario disponible para descarga</p>
              </div>
            </div>
            {libraryLoading ? (
              <div className="p-10 text-center text-gray-400 text-sm">Cargando documentos...</div>
            ) : libraryDocs.length === 0 ? (
              <div className="p-10 text-center text-gray-400 text-sm">
                Aún no hay documentos disponibles para este curso.
              </div>
            ) : (
              <ul className="divide-y divide-gray-100">
                {libraryDocs.map((d) => (
                  <li key={d.id} className="px-6 py-4 flex items-start gap-4 hover:bg-gray-50/60 transition">
                    <div className="w-10 h-10 rounded-lg bg-red-50 flex items-center justify-center text-red-500 text-sm shrink-0">PDF</div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-gray-800">{d.title}</p>
                      {d.description && <p className="text-xs text-gray-500 mt-0.5">{d.description}</p>}
                      <p className="text-[11px] text-gray-400 mt-1">
                        {d.file_name || ""}
                        {d.file_size ? ` · ${(d.file_size / 1024 / 1024).toFixed(1)} MB` : ""}
                      </p>
                    </div>
                    <button
                      onClick={() => downloadLibraryDoc(d.id)}
                      disabled={libraryDownloading === d.id}
                      className="text-sm bg-[#0072CE] hover:bg-[#005BA1] text-white px-4 py-2 rounded-lg transition disabled:opacity-50 shrink-0"
                    >
                      {libraryDownloading === d.id ? "Abriendo..." : "Descargar"}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* ============ GRADES TAB ============ */}
        {activeTab === "grades" && (
          <div className="space-y-6">
            {modules.length === 0 ? (
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-10 text-center">
                <div className="w-14 h-14 bg-gray-100 rounded-2xl flex items-center justify-center mx-auto mb-4 text-2xl">📊</div>
                <p className="text-gray-500 font-medium">Las calificaciones estarán disponibles una vez que completes los módulos.</p>
              </div>
            ) : (() => {
              // Build module rows with exam info
              const matchedGradeItemIds = new Set<string>();
              const moduleRows = modules.map((mod, idx) => {
                const modLessons = lessons.filter((l) => l.module_id === mod.id);
                const hasExam = modLessons.some((l) => l.type === "exam");
                const gradeItem = gradeItems.find((gi) =>
                  gi.name.toLowerCase().includes(mod.title.toLowerCase()) ||
                  gi.name.toLowerCase().includes(`modulo ${idx + 1}`) ||
                  gi.name.toLowerCase().includes(`módulo ${idx + 1}`)
                );
                if (gradeItem) matchedGradeItemIds.add(gradeItem.id);
                const grade = gradeItem ? studentGrades.find((g) => g.grade_item_id === gradeItem.id) : null;
                // Fallback: get score from exam_attempts if no student_grade
                let score: number | null = null;
                if (hasExam) {
                  if (grade) {
                    score = grade.score;
                  } else {
                    // Find exam attempt for this module's exam activity
                    const examLesson = modLessons.find((l) => l.type === "exam");
                    if (examLesson) {
                      const attempt = examAttempts.find((a) => a.activity_id === examLesson.id);
                      if (attempt) score = attempt.score;
                    }
                  }
                }
                return {
                  key: mod.id,
                  title: mod.title,
                  idx,
                  hasExam,
                  isPractical: false,
                  showScore: hasExam,
                  typeLabel: hasExam ? "Examen" : "Contenido",
                  score,
                  weight: gradeItem?.weight || 0,
                };
              });

              // Append grade_items without a matching module (practical evaluations)
              const extraRows = gradeItems
                .filter((gi) => !matchedGradeItemIds.has(gi.id))
                .map((gi) => {
                  const grade = studentGrades.find((g) => g.grade_item_id === gi.id);
                  const isPractical = gi.is_practical === true;
                  return {
                    key: `gi-${gi.id}`,
                    title: gi.name,
                    idx: moduleRows.length, // placeholder, row number computed below
                    hasExam: false,
                    isPractical,
                    showScore: true,
                    typeLabel: isPractical ? "Práctico" : "Evaluación",
                    score: grade?.score ?? null,
                    weight: gi.weight || 0,
                  };
                });

              // Combined rows with continuous 1-based numbering
              const allRows = [...moduleRows, ...extraRows].map((r, i) => ({ ...r, idx: i }));

              // Final score: include any scored row (exam or practical)
              const scoredRows = allRows.filter((r) => r.showScore && r.score !== null);
              let finalScore: number | null = null;
              if (scoredRows.length === 1) {
                finalScore = scoredRows[0].score;
              } else if (scoredRows.length > 1) {
                let wSum = 0, totalW = 0;
                scoredRows.forEach((e) => { wSum += e.score! * e.weight; totalW += e.weight; });
                finalScore = totalW > 0 ? Math.round((wSum / totalW) * 100) / 100 : 0;
              }
              const examModules = scoredRows; // kept for label logic below

              return (
                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                  <div className="px-6 py-4 border-b border-gray-100 flex items-center gap-3">
                    <div className="w-8 h-8 bg-blue-100 rounded-lg flex items-center justify-center text-sm">📊</div>
                    <h3 className="font-semibold text-gray-800">Mis Calificaciones</h3>
                  </div>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-gray-50 text-left text-xs text-gray-500 uppercase">
                        <th className="px-6 py-3 font-medium">Módulo</th>
                        <th className="px-6 py-3 font-medium text-center">Tipo</th>
                        <th className="px-6 py-3 font-medium text-center">Nota</th>
                        <th className="px-6 py-3 font-medium text-center">Estado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {allRows.map((row) => {
                        const highlightClass = row.hasExam
                          ? "bg-blue-50/30"
                          : row.isPractical
                          ? "bg-emerald-50/30"
                          : "";
                        const tipoClass = row.hasExam
                          ? "bg-blue-100 text-blue-700"
                          : row.isPractical
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-gray-100 text-gray-500";
                        const borderClass = row.hasExam
                          ? "border-l-4 border-l-[#0072CE]"
                          : row.isPractical
                          ? "border-l-4 border-l-emerald-500"
                          : "border-l-4 border-l-transparent";
                        return (
                        <tr key={row.key} className={`border-t border-gray-50 ${highlightClass} ${borderClass}`}>
                          <td className="px-6 py-3 text-gray-700">
                            <span className="text-gray-400 mr-1">{row.idx + 1}.</span>
                            {row.title}
                          </td>
                          <td className="px-6 py-3 text-center">
                            <span className={`text-xs font-medium px-2 py-0.5 rounded ${tipoClass}`}>
                              {row.typeLabel}
                            </span>
                          </td>
                          <td className="px-6 py-3 text-center">
                            {row.showScore ? (
                              row.score !== null ? (
                                <span className={`font-bold ${row.score >= 80 ? "text-green-600" : "text-red-600"}`}>{row.score}%</span>
                              ) : (
                                <span className="text-gray-300">—</span>
                              )
                            ) : (
                              <span className="text-gray-300">—</span>
                            )}
                          </td>
                          <td className="px-6 py-3 text-center">
                            {row.showScore ? (
                              row.score !== null ? (
                                <span className={`text-xs font-medium px-2 py-1 rounded ${row.score >= 80 ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"}`}>
                                  {row.score >= 80 ? "Aprobado" : "Reprobado"}
                                </span>
                              ) : (
                                <span className="text-xs text-gray-400">Pendiente</span>
                              )
                            ) : (
                              <span className="text-xs font-medium px-2 py-1 rounded bg-green-100 text-green-800">Aprobado</span>
                            )}
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>

                  {/* Download grades button */}
                  <div className="px-6 py-3 border-t border-gray-100">
                    <button
                      onClick={downloadGradesPDF}
                      className="inline-flex items-center gap-2 text-sm text-[#003366] hover:text-[#004B87] font-medium transition"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
                      Descargar Calificaciones (PDF)
                    </button>
                  </div>

                  {/* Final score */}
                  {finalScore !== null && (
                    <div className="px-6 py-4 border-t border-gray-200 bg-gray-50 flex items-center justify-between">
                      <span className="font-semibold text-gray-800">
                        {examModules.length > 1 ? "Nota Final (Promedio Ponderado)" : "Nota Final"}
                      </span>
                      <span className={`text-xl font-bold ${finalScore >= 80 ? "text-green-600" : "text-red-600"}`}>{finalScore}%</span>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Diploma */}
            {diploma && (() => {
              const surveys = buildQuestionnaireList();
              const allSurveysCompleted = surveys.length > 0 && surveys.every((s) => s.completed);
              const pendingSurveys = surveys.filter((s) => !s.completed);

              return (
                <div className="bg-white rounded-2xl border border-green-200 shadow-sm overflow-hidden">
                  <div className="bg-green-50 px-6 py-4 flex items-center gap-3">
                    <svg className="w-6 h-6 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4M7.835 4.697a3.42 3.42 0 001.946-.806 3.42 3.42 0 014.438 0 3.42 3.42 0 001.946.806 3.42 3.42 0 013.138 3.138 3.42 3.42 0 00.806 1.946 3.42 3.42 0 010 4.438 3.42 3.42 0 00-.806 1.946 3.42 3.42 0 01-3.138 3.138 3.42 3.42 0 00-1.946.806 3.42 3.42 0 01-4.438 0 3.42 3.42 0 00-1.946-.806 3.42 3.42 0 01-3.138-3.138 3.42 3.42 0 00-.806-1.946 3.42 3.42 0 010-4.438 3.42 3.42 0 00.806-1.946 3.42 3.42 0 013.138-3.138z" />
                    </svg>
                    <div>
                      <h3 className="font-bold text-green-800">Diploma Emitido</h3>
                      <p className="text-sm text-green-600">Tu certificado ha sido emitido exitosamente.</p>
                    </div>
                  </div>
                  <div className="p-6">
                    <div className="grid grid-cols-2 gap-4 text-sm">
                      <div>
                        <p className="text-xs text-gray-500 uppercase">Código de Verificación</p>
                        <p className="font-mono font-bold text-[#003366] text-lg">{diploma.verification_code}</p>
                      </div>
                      <div>
                        <p className="text-xs text-gray-500 uppercase">Calificación Final</p>
                        <p className="font-bold text-lg text-green-600">{diploma.final_score}%</p>
                      </div>
                      <div>
                        <p className="text-xs text-gray-500 uppercase">Estado</p>
                        <span className="text-xs font-medium px-2.5 py-1 rounded bg-green-100 text-green-800">
                          {diploma.status === "approved" ? "Aprobado" : "Reprobado"}
                        </span>
                      </div>
                      <div>
                        <p className="text-xs text-gray-500 uppercase">Fecha de Emisión</p>
                        <p className="text-gray-700">{new Date(diploma.issued_date).toLocaleDateString("es-CL", { day: "2-digit", month: "long", year: "numeric" })}</p>
                      </div>
                    </div>

                    {!presencialDownloadAllowed ? (
                      <div className="mt-4 pt-4 border-t border-gray-100">
                        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
                          <div className="flex items-start gap-3">
                            <span className="text-xl shrink-0">📝</span>
                            <div>
                              <p className="text-sm font-semibold text-amber-800">
                                Pendiente de calificar el examen final
                              </p>
                              <p className="text-xs text-amber-600 mt-1">
                                Para descargar el diploma y el certificado debes contar con la nota del <strong>Examen Final</strong>. El instructor la registrará una vez rendido.
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>
                    ) : !allSurveysCompleted ? (
                      <div className="mt-4 pt-4 border-t border-gray-100">
                        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
                          <div className="flex items-start gap-3">
                            <span className="text-xl shrink-0">📋</span>
                            <div>
                              <p className="text-sm font-semibold text-amber-800">Para descargar tu diploma debes completar las encuestas de evaluación</p>
                              <p className="text-xs text-amber-600 mt-1">Tienes {pendingSurveys.length} encuesta{pendingSurveys.length > 1 ? "s" : ""} pendiente{pendingSurveys.length > 1 ? "s" : ""}:</p>
                              <ul className="mt-2 space-y-1">
                                {pendingSurveys.map((s, i) => (
                                  <li key={i}>
                                    <Link
                                      href={`/tpems/curso/${course.id}/encuesta/${s.type}${s.moduleName ? `?module=${encodeURIComponent(s.moduleName)}` : ""}`}
                                      className="text-xs text-[#0072CE] hover:underline"
                                    >
                                      → {s.name}
                                    </Link>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-4 pt-4 border-t border-gray-100 flex gap-3 flex-wrap">
                        <a
                          href={`/verificar?code=${diploma.verification_code}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-2 bg-[#003366] hover:bg-[#004B87] text-white text-sm font-medium px-4 py-2 rounded-lg transition"
                        >
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" /></svg>
                          Verificar Diploma
                        </a>
                        <button
                          onClick={downloadDiplomaPDF}
                          className="inline-flex items-center gap-2 bg-green-600 hover:bg-green-700 text-white text-sm font-medium px-4 py-2 rounded-lg transition"
                        >
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
                          Descargar Diploma (PDF)
                        </button>
                        {course.has_dgac_certificate && (
                          <button
                            onClick={downloadCertificadoDGAC}
                            className="inline-flex items-center gap-2 bg-purple-600 hover:bg-purple-700 text-white text-sm font-medium px-4 py-2 rounded-lg transition"
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" /></svg>
                            Descargar Certificado DGAC
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* ============ EVALUATION TAB ============ */}
        {activeTab === "evaluation" && (
          <>
            {!courseCompleted ? (
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-10 text-center">
                <div className="w-14 h-14 bg-amber-50 rounded-2xl flex items-center justify-center mx-auto mb-4 text-2xl">🔒</div>
                <p className="text-gray-700 font-semibold">Los cuestionarios estarán disponibles al finalizar el curso</p>
                <p className="text-sm text-gray-400 mt-2 max-w-md mx-auto">Una vez que completes el 100% del curso, podrás responder las encuestas de evaluación.</p>
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-100">
                      <th className="text-left px-6 py-4 font-medium text-gray-500 uppercase text-xs tracking-wider">Encuesta</th>
                      <th className="text-left px-6 py-4 font-medium text-gray-500 uppercase text-xs tracking-wider">Estado</th>
                      <th className="text-left px-6 py-4 font-medium text-gray-500 uppercase text-xs tracking-wider">Fecha</th>
                    </tr>
                  </thead>
                  <tbody>
                    {buildQuestionnaireList().map((item, idx) => (
                      <tr key={idx} className="border-b border-gray-50 last:border-0 hover:bg-gray-50 transition">
                        <td className="px-6 py-4">
                          {item.completed ? (
                            <span className="text-gray-600">{item.name}</span>
                          ) : (
                            <Link href={`/tpems/curso/${course.id}/encuesta/${item.type}${item.moduleName ? `?module=${encodeURIComponent(item.moduleName)}` : ""}`} className="text-[#0072CE] hover:underline">{item.name}</Link>
                          )}
                        </td>
                        <td className="px-6 py-4">
                          <span className={`inline-flex text-xs font-medium px-2.5 py-1 rounded border ${item.completed ? "bg-green-100 text-green-800 border-green-200" : "bg-yellow-100 text-yellow-800 border-yellow-200"}`}>
                            {item.completed ? "Completada" : "Pendiente"}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-gray-500">{item.dateCompleted ? formatDate(item.dateCompleted) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {/* ============ MESSAGES TAB ============ */}
        {activeTab === "messages" && (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
            {/* Instructor contact */}
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-gray-800">Mensajería</h3>
                {course.instructor_name && (
                  <p className="text-xs text-gray-500">Instructor: {course.instructor_name}</p>
                )}
              </div>
              {course.instructor_whatsapp && (
                <a
                  href={`https://wa.me/${course.instructor_whatsapp.replace(/[^0-9]/g, "")}?text=${encodeURIComponent(`Hola, soy alumno del curso ${course.course_title} (${course.course_code})`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 bg-green-500 hover:bg-green-600 text-white text-xs font-medium px-3 py-1.5 rounded-lg transition"
                >
                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
                  WhatsApp
                </a>
              )}
            </div>

            {/* Messages list */}
            <div className="h-80 overflow-y-auto px-5 py-4 space-y-3 bg-gray-50">
              {messages.length === 0 ? (
                <p className="text-center text-gray-400 text-sm py-8">No hay mensajes aún. Escribe al instructor.</p>
              ) : (
                messages.map((msg) => {
                  const isStudent = (msg.profiles as any)?.role === "student";
                  return (
                    <div key={msg.id} className={`flex ${isStudent ? "justify-end" : "justify-start"}`}>
                      <div className={`max-w-[75%] rounded-lg px-3 py-2 ${isStudent ? "bg-[#0072CE] text-white" : "bg-white border border-gray-200"}`}>
                        <p className={`text-xs font-medium mb-0.5 ${isStudent ? "text-white/70" : "text-gray-500"}`}>
                          {(msg.profiles as any)?.first_name} {(msg.profiles as any)?.last_name}
                        </p>
                        <p className="text-sm">{msg.message}</p>
                        <p className={`text-xs mt-1 ${isStudent ? "text-white/50" : "text-gray-400"}`}>
                          {new Date(msg.created_at).toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" })}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Message input */}
            <div className="px-5 py-3 border-t border-gray-100 flex gap-2">
              <input
                type="text"
                value={newMessage}
                onChange={(e) => setNewMessage(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && sendMessage()}
                placeholder="Escribe un mensaje..."
                className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-[#0072CE]"
              />
              <button
                onClick={sendMessage}
                disabled={sendingMessage || !newMessage.trim()}
                className="bg-[#0072CE] hover:bg-[#005BA1] disabled:bg-blue-300 text-white px-4 py-2 rounded-lg text-sm font-medium transition"
              >
                {sendingMessage ? "..." : "Enviar"}
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
