import Link from "next/link";

// Mosaico de acceso de las portadas (alumno y supervisor), mismo formato que
// el panel de administración: título arriba, ícono y número abajo.
export type LaunchItem = {
  href: string;
  label: string;
  icon: string;
  value?: number | string | null;
  /** Texto al pie, p. ej. qué cuenta el número */
  foot?: string;
};

export const LAUNCH_GRID = "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2";
export const LAUNCH_BG = "bg-gradient-to-b from-[#12365c] via-[#3f6694] to-[#8fb0d6]";

export default function LaunchTile({ item }: { item: LaunchItem }) {
  const external = /^https?:/.test(item.href);
  const cls = "group flex flex-col justify-between bg-white rounded-sm shadow-sm hover:shadow-lg hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white transition h-[128px] sm:h-[140px] p-3.5";
  const body = (
    <>
      <span className="text-[13px] leading-snug text-gray-700 group-hover:text-[#0a4a8a] line-clamp-3">{item.label}</span>
      <span className="flex items-end justify-end gap-2 text-gray-500">
        <span className="text-xl grayscale opacity-60 mb-1" aria-hidden="true">{item.icon}</span>
        {item.value != null && <span className="text-[32px] leading-none font-light tabular-nums text-gray-600">{item.value}</span>}
      </span>
      <span className="text-[10px] text-gray-500 min-h-[14px] truncate">{item.foot || "Abrir"}</span>
    </>
  );
  return external || item.href.startsWith("#")
    ? <a href={item.href} className={cls}>{body}</a>
    : <Link href={item.href} className={cls}>{body}</Link>;
}
