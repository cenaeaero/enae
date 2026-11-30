import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-service";
import { createSupabaseServer } from "@/lib/supabase-server";
import { parseStorageUrl } from "@/lib/html5-interactivo";

// Entrega el HTML de una actividad "HTML5 Interactivo" alojada en Storage, como
// texto dentro de un JSON (nunca como página de este dominio). El navegador lo
// muestra con iframe.srcdoc en un sandbox.
//   POST { activity_id }  → alumno inscrito en el curso, instructor o admin.
//                           La URL se lee de la base, no del navegador.
//   POST { url }          → solo admin/instructor (vista previa al editar).
// La descarga usa la credencial de servidor: sirve para buckets privados y para
// enlaces firmados vencidos, y la credencial nunca sale del servidor.

const MAX_BYTES = 8 * 1024 * 1024;

export async function POST(request: Request) {
  try {
    const supabase = await createSupabaseServer();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user?.email) return NextResponse.json({ error: "Inicia sesión para ver esta actividad." }, { status: 401 });

    const body = await request.json().catch(() => ({}));
    const activityId = typeof body?.activity_id === "string" ? body.activity_id : "";
    let url = typeof body?.url === "string" ? body.url.trim() : "";

    const { data: profile } = await supabaseAdmin
      .from("profiles").select("role").ilike("email", user.email.replace(/[\\%_]/g, "\\$&")).maybeSingle();
    const isStaff = profile?.role === "admin" || profile?.role === "instructor";

    if (activityId) {
      const { data: act } = await supabaseAdmin
        .from("module_activities").select("id, type, description, module_id").eq("id", activityId).maybeSingle();
      if (!act || act.type !== "h5p") return NextResponse.json({ error: "Actividad no encontrada." }, { status: 404 });
      if (!isStaff) {
        const { data: mod } = await supabaseAdmin
          .from("course_modules").select("course_id").eq("id", act.module_id).maybeSingle();
        const { data: regs } = mod?.course_id
          ? await supabaseAdmin.from("registrations").select("id")
              .eq("course_id", mod.course_id).ilike("email", user.email.replace(/[\\%_]/g, "\\$&"))
              .in("status", ["confirmed", "completed"]).limit(1)
          : { data: [] as any[] };
        if (!regs?.length) return NextResponse.json({ error: "No tienes acceso a esta actividad." }, { status: 403 });
      }
      url = String(act.description || "").trim();
    } else if (!isStaff) {
      return NextResponse.json({ error: "No autorizado." }, { status: 403 });
    }

    const ref = parseStorageUrl(url, process.env.NEXT_PUBLIC_SUPABASE_URL);
    if (!ref) return NextResponse.json({ error: "La dirección no corresponde al almacenamiento de la plataforma." }, { status: 400 });

    const { data: blob, error } = await supabaseAdmin.storage.from(ref.bucket).download(ref.path);
    if (error || !blob) {
      return NextResponse.json({ error: "No se encontró el archivo en el almacenamiento. Revisa que la dirección esté bien escrita." }, { status: 404 });
    }
    if (blob.size > MAX_BYTES) return NextResponse.json({ error: "El archivo supera el tamaño máximo (8 MB)." }, { status: 413 });
    const html = (await blob.text()).replace(/^﻿/, "");
    if (!/<(!doctype|html|head|body|script|div|main)\b/i.test(html)) {
      return NextResponse.json({ error: "El archivo no parece ser un documento HTML." }, { status: 415 });
    }
    return NextResponse.json(
      { html, origin: ref.origin, baseHref: ref.baseHref },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Error interno" }, { status: 500 });
  }
}
