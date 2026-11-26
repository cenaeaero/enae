"use client";

import { useEffect, useRef } from "react";
import { RICH_CLASS, descriptionToDisplayHtml, escapeHtml, plainTextToRichHtml, sanitizeRichHtml } from "@/lib/rich-text";

// Editor de texto con formato: negritas, listas y tablas. Al pegar desde Word,
// Excel o una página web conserva tablas y formato básico.
export default function RichTextEditor({
  value,
  onChange,
  minHeight = 140,
}: {
  value: string;
  onChange: (html: string) => void;
  minHeight?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);

  // Contenido inicial (una sola vez: el editor no es controlado para no perder el cursor)
  useEffect(() => {
    if (ref.current) ref.current.innerHTML = descriptionToDisplayHtml(value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function emit() {
    const el = ref.current;
    if (!el) return;
    const empty = !el.textContent?.trim() && !el.querySelector("table");
    onChange(empty ? "" : sanitizeRichHtml(el.innerHTML));
  }

  function cmd(command: string, arg?: string) {
    ref.current?.focus();
    document.execCommand(command, false, arg);
    emit();
  }

  function insertTable() {
    const rows = Math.min(30, Math.max(1, Number(prompt("¿Cuántas filas?", "3")) || 0));
    if (!rows) return;
    const cols = Math.min(10, Math.max(1, Number(prompt("¿Cuántas columnas?", "3")) || 0));
    if (!cols) return;
    const head = `<tr>${Array.from({ length: cols }, (_, c) => `<th>Título ${c + 1}</th>`).join("")}</tr>`;
    const body = Array.from({ length: Math.max(0, rows - 1) }, () => `<tr>${"<td><br></td>".repeat(cols)}</tr>`).join("");
    cmd("insertHTML", `<table><tbody>${head}${body}</tbody></table><div><br></div>`);
  }

  function onPaste(e: React.ClipboardEvent<HTMLDivElement>) {
    e.preventDefault();
    const html = e.clipboardData.getData("text/html");
    const text = e.clipboardData.getData("text/plain");
    if (html) {
      // Solo el fragmento copiado (Word/Excel envuelven todo en un documento completo)
      const frag = /<!--StartFragment-->([\s\S]*?)<!--EndFragment-->/i.exec(html)?.[1] ?? html;
      let clean = sanitizeRichHtml(frag);
      // Celdas sueltas de Excel sin <table>
      if (/^<tr>/i.test(clean)) clean = `<table><tbody>${clean}</tbody></table>`;
      cmd("insertHTML", clean);
    } else if (text.includes("\t")) {
      cmd("insertHTML", plainTextToRichHtml(text));
    } else {
      cmd("insertHTML", escapeHtml(text).replace(/\r?\n/g, "<br>"));
    }
  }

  const btn = "px-2 py-1 text-xs rounded hover:bg-gray-200 text-gray-700 min-w-[28px]";
  // onMouseDown + preventDefault: el botón no le quita la selección al editor
  const B = ({ label, title, run, className = "" }: { label: string; title: string; run: () => void; className?: string }) => (
    <button type="button" title={title} onMouseDown={(e) => { e.preventDefault(); run(); }} className={`${btn} ${className}`}>{label}</button>
  );

  return (
    <div className="border border-gray-300 rounded overflow-hidden">
      <div className="flex flex-wrap items-center gap-0.5 bg-gray-50 border-b border-gray-200 px-1.5 py-1">
        <B label="N" title="Negrita" run={() => cmd("bold")} className="font-bold" />
        <B label="K" title="Cursiva" run={() => cmd("italic")} className="italic" />
        <B label="S" title="Subrayado" run={() => cmd("underline")} className="underline" />
        <span className="w-px h-4 bg-gray-300 mx-1" />
        <B label="• Lista" title="Lista con viñetas" run={() => cmd("insertUnorderedList")} />
        <B label="1. Lista" title="Lista numerada" run={() => cmd("insertOrderedList")} />
        <B label="▦ Tabla" title="Insertar tabla" run={insertTable} />
        <B label="🔗 Enlace" title="Convertir el texto seleccionado en enlace" run={() => {
          const url = prompt("Dirección del enlace (https://…)", "https://");
          if (url && /^https?:\/\//i.test(url)) cmd("createLink", url);
        }} />
        <span className="w-px h-4 bg-gray-300 mx-1" />
        <B label="Quitar formato" title="Quita negritas, cursivas y enlaces del texto seleccionado" run={() => { cmd("removeFormat"); cmd("unlink"); }} />
        <span className="ml-auto text-[10px] text-gray-400 pr-1">Puedes pegar tablas desde Word o Excel</span>
      </div>
      <div
        ref={ref}
        contentEditable
        suppressContentEditableWarning
        onInput={emit}
        onBlur={emit}
        onPaste={onPaste}
        style={{ minHeight }}
        className={`px-3 py-2 text-sm text-gray-800 focus:outline-none max-h-[420px] overflow-y-auto ${RICH_CLASS}`}
      />
    </div>
  );
}
