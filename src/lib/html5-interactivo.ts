// HTML5 Interactivo: simuladores y actividades alojados en Supabase Storage.
// Storage entrega los .html como text/plain (un iframe con src muestra el código
// fuente), así que el documento se descarga como texto y se muestra con
// iframe.srcdoc dentro de un sandbox sin allow-same-origin.
// Este archivo solo manipula cadenas: sirve en el navegador y en el servidor.

export type StorageRef = { origin: string; bucket: string; path: string; baseHref: string };

/** Si la URL apunta a Storage del proyecto Supabase indicado, devuelve bucket y ruta. */
export function parseStorageUrl(url: string, supabaseUrl: string | undefined): StorageRef | null {
  try {
    const u = new URL(url.trim());
    if (u.protocol !== "https:" || !supabaseUrl) return null;
    if (u.host !== new URL(supabaseUrl).host) return null;
    const m = /^\/storage\/v1\/object\/(?:(?:public|sign|authenticated)\/)?([^/]+)\/(.+)$/.exec(u.pathname);
    if (!m) return null;
    const path = m[2].split("/").map((seg) => decodeURIComponent(seg)).join("/");
    if (path.split("/").some((seg) => seg === ".." || seg === "." || seg === "")) return null;
    // Recursos relativos (imágenes, css): solo resuelven si el bucket es público
    const dir = m[2].includes("/") ? m[2].slice(0, m[2].lastIndexOf("/") + 1) : "";
    return {
      origin: u.origin,
      bucket: decodeURIComponent(m[1]),
      path,
      baseHref: `${u.origin}/storage/v1/object/public/${m[1]}/${dir}`,
    };
  } catch {
    return null;
  }
}

export const H5_HEIGHT_MSG = "enae-h5-height";

// Orígenes de los que la actividad puede cargar código o incrustar video.
const SCRIPT_CDNS = "https://cdn.jsdelivr.net https://cdnjs.cloudflare.com https://unpkg.com https://code.jquery.com";
const FRAME_HOSTS = "https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com";

/**
 * Prepara el documento para iframe.srcdoc: política de contenido (qué puede
 * cargar y a dónde puede conectarse), <base> para recursos relativos, almacenamiento
 * en memoria (en un sandbox sin origen localStorage lanza error) y aviso de alto.
 */
export function buildSrcDoc(html: string, ref: Pick<StorageRef, "origin" | "baseHref">): string {
  const csp = [
    "default-src 'none'",
    `script-src 'unsafe-inline' 'unsafe-eval' ${ref.origin} ${SCRIPT_CDNS}`,
    "style-src 'unsafe-inline' https:",
    "img-src data: blob: https:",
    "media-src data: blob: https:",
    "font-src data: https:",
    `connect-src ${ref.origin}`,
    `frame-src ${FRAME_HOSTS}`,
    `base-uri ${ref.origin}`,
    "form-action 'none'",
  ].join("; ");

  const shim = `<script>(function(){function mem(){var d={};return{getItem:function(k){return Object.prototype.hasOwnProperty.call(d,k)?d[k]:null},setItem:function(k,v){d[k]=String(v)},removeItem:function(k){delete d[k]},clear:function(){d={}},key:function(i){return Object.keys(d)[i]||null},get length(){return Object.keys(d).length}}}["localStorage","sessionStorage"].forEach(function(n){try{window[n].getItem("x")}catch(e){try{Object.defineProperty(window,n,{value:mem(),configurable:true})}catch(_){}}})})();</script>`;
  const head = `<meta http-equiv="Content-Security-Policy" content="${csp}">` +
    (/<base\b/i.test(html) ? "" : `<base href="${ref.baseHref}" target="_blank">`) + shim;

  // Alto del contenido (no de la ventana, que crecería en bucle al agrandar el
  // iframe). Tope de avisos por interacción, por si el diseño usa 100vh.
  const resize = `<script>(function(){var last=0,left=6;function send(){var b=document.body;if(!b||left<=0)return;var cs=getComputedStyle(b);var h=Math.ceil(b.getBoundingClientRect().height+(parseFloat(cs.marginTop)||0)+(parseFloat(cs.marginBottom)||0));if(h&&Math.abs(h-last)>2){last=h;left--;parent.postMessage({type:"${H5_HEIGHT_MSG}",height:h},"*")}}function again(){left=6;setTimeout(send,60)}window.addEventListener("load",send);window.addEventListener("resize",send);if(window.ResizeObserver&&document.body){new ResizeObserver(send).observe(document.body)}document.addEventListener("click",again,true);document.addEventListener("keyup",again,true);setTimeout(send,300)})();</script>`;

  // La política debe ir antes de cualquier script; el doctype se conserva primero.
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html)?.[0] ?? "";
  const rest = html.slice(doctype.length);
  const body = /<\/body\s*>/i.test(rest) ? rest.replace(/<\/body\s*>(?![\s\S]*<\/body\s*>)/i, `${resize}</body>`) : rest + resize;
  return `${doctype || "<!doctype html>"}${head}${body}`;
}
