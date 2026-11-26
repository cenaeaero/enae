// Texto con formato (negritas, listas, tablas) para descripciones de clases.
// Funciona igual en el navegador y en el servidor: solo manipula cadenas.

const ALLOWED = new Set([
  "p", "div", "br", "b", "strong", "i", "em", "u", "s", "span",
  "ul", "ol", "li", "table", "thead", "tbody", "tr", "td", "th",
  "h1", "h2", "h3", "h4", "a", "blockquote",
]);

export function escapeHtml(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** ¿El texto ya viene con formato HTML (y no es texto plano antiguo)? */
export function isRichHtml(text: string | null | undefined): boolean {
  return /<(p|div|br|table|ul|ol|li|b|strong|em|i|u|h[1-4]|span|a)\b[^>]*>/i.test(text || "");
}

/**
 * Deja solo etiquetas de formato y quita todos los atributos (salvo href en
 * enlaces y colspan/rowspan en celdas). Elimina scripts, estilos y la basura
 * que agregan Word y Excel al pegar.
 */
export function sanitizeRichHtml(html: string | null | undefined): string {
  let s = String(html || "");
  s = s.replace(/<!--[\s\S]*?-->/g, "");
  s = s.replace(/<(script|style|head|title|iframe|object|embed|svg|xml|noscript)\b[\s\S]*?<\/\1\s*>/gi, "");
  s = s.replace(/<\/?([a-zA-Z][a-zA-Z0-9:]*)\b([^>]*)>/g, (m, rawTag: string, attrs: string) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED.has(tag)) return "";
    if (m.startsWith("</")) return `</${tag}>`;
    let keep = "";
    if (tag === "a") {
      const href = /href\s*=\s*("([^"]*)"|'([^']*)')/i.exec(attrs);
      const url = (href?.[2] ?? href?.[3] ?? "").trim();
      if (/^(https?:\/\/|mailto:)/i.test(url)) keep = ` href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer"`;
    }
    if (tag === "td" || tag === "th") {
      for (const name of ["colspan", "rowspan"]) {
        const v = new RegExp(`${name}\\s*=\\s*["']?(\\d{1,2})`, "i").exec(attrs);
        if (v) keep += ` ${name}="${v[1]}"`;
      }
    }
    return tag === "br" ? "<br>" : `<${tag}${keep}>`;
  });
  // Restos de etiquetas sin cerrar
  s = s.replace(/<(?![/a-zA-Z])/g, "&lt;");
  // Vacíos típicos de Word
  s = s.replace(/<span>\s*<\/span>/g, "").replace(/(<p>(\s|&nbsp;)*<\/p>\s*){2,}/g, "<p>&nbsp;</p>");
  return s.trim();
}

/** Texto plano antiguo → HTML: conserva saltos de línea y convierte en tabla las líneas tabuladas. */
export function plainTextToRichHtml(text: string | null | undefined): string {
  const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  let rows: string[][] = [];
  const flush = () => {
    if (rows.length === 0) return;
    const cols = Math.max(...rows.map((r) => r.length));
    const body = rows
      .map((r) => `<tr>${Array.from({ length: cols }, (_, c) => `<td>${escapeHtml(r[c] || "")}</td>`).join("")}</tr>`)
      .join("");
    out.push(`<table><tbody>${body}</tbody></table>`);
    rows = [];
  };
  for (const line of lines) {
    const cells = line.split("\t").map((c) => c.trim());
    if (cells.filter(Boolean).length >= 2) { rows.push(cells); continue; }
    flush();
    out.push(line.trim() ? `<div>${escapeHtml(line.trim())}</div>` : "<div><br></div>");
  }
  flush();
  return out.join("");
}

/** Descripción (con formato o texto plano antiguo) lista para mostrar en pantalla. */
export function descriptionToDisplayHtml(text: string | null | undefined): string {
  if (!text) return "";
  return isRichHtml(text) ? sanitizeRichHtml(text) : plainTextToRichHtml(text);
}

/** HTML con formato → HTML de correo (estilos en línea, que es lo que respetan los clientes de correo). */
export function richToEmailHtml(html: string): string {
  const cell = "border: 1px solid #d1d5db; padding: 5px 8px; text-align: left; vertical-align: top; font-size: 13px;";
  return sanitizeRichHtml(html)
    .replace(/<table>/g, '<table cellpadding="0" cellspacing="0" style="border-collapse: collapse; width: 100%; margin: 8px 0; background: #ffffff;">')
    .replace(/<td( [^>]*)?>/g, (_m, a = "") => `<td${a} style="${cell}">`)
    .replace(/<th( [^>]*)?>/g, (_m, a = "") => `<th${a} style="${cell} background: #003366; color: #ffffff; font-weight: bold;">`)
    .replace(/<p>/g, '<p style="margin: 0 0 8px 0;">')
    .replace(/<(ul|ol)>/g, '<$1 style="margin: 6px 0; padding-left: 22px;">')
    .replace(/<h[1-4]>/g, '<p style="margin: 10px 0 6px 0; font-weight: bold; color: #003366; font-size: 15px;">')
    .replace(/<\/h[1-4]>/g, "</p>")
    .replace(/<a /g, '<a style="color: #0072CE;" ');
}

/** Clases de Tailwind para mostrar el contenido con formato (el reset de Tailwind quita bordes y viñetas). */
export const RICH_CLASS =
  "[&_table]:border-collapse [&_table]:my-2 [&_table]:w-full [&_td]:border [&_td]:border-gray-300 [&_td]:px-2 [&_td]:py-1 [&_td]:align-top " +
  "[&_th]:border [&_th]:border-gray-300 [&_th]:px-2 [&_th]:py-1 [&_th]:bg-[#003366] [&_th]:text-white [&_th]:text-left " +
  "[&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:mb-2 [&_a]:text-[#0072CE] [&_a]:underline " +
  "[&_h1]:font-bold [&_h2]:font-bold [&_h3]:font-bold [&_h4]:font-bold";
