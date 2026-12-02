"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  type Availability, type PracticeClass, LEVEL_STYLE, checkAvailability,
} from "@/lib/practice-calendar";

// Aviso de disponibilidad al programar una clase práctica: dice si el turno está
// libre, si se puede agregar ese día en el otro turno, o si hay que reprogramar.
// Regla: choca si el mismo instructor o el mismo lugar ya tienen clase en el turno.
export default function AvailabilityNotice({
  date, startTime, instructorEmail, siteId, locationName, excludeIds, adding, onChange,
}: {
  date: string;
  startTime?: string;
  instructorEmail?: string;      // si falta, se usa el usuario conectado (instructor)
  siteId?: string | null;
  locationName?: string;
  excludeIds?: string[];
  adding?: number;
  onChange?: (a: Availability | null) => void;
}) {
  const [classes, setClasses] = useState<PracticeClass[] | null>(null);
  const [me, setMe] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    if (!date) return;
    let alive = true;
    fetch(`/api/practicas/calendario?from=${date}&to=${date}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive) return;
        setClasses(d?.classes || null);
        setMe(d?.me || "");
        setIsAdmin(!!d?.isAdmin);
      })
      .catch(() => { if (alive) setClasses(null); });
    return () => { alive = false; };
  }, [date]);

  const excludeKey = (excludeIds || []).join(",");
  const result = useMemo(() => {
    if (!date || !classes) return null;
    return checkAvailability(classes.filter((c) => c.date === date), {
      date,
      start_time: startTime || null,
      instructor_email: instructorEmail || me,
      site_id: siteId || null,
      location_name: locationName || null,
      exclude_ids: excludeKey ? excludeKey.split(",") : [],
      adding,
    });
  }, [date, classes, startTime, instructorEmail, me, siteId, locationName, excludeKey, adding]);

  useEffect(() => { onChange?.(result); }, [result]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!date || !result) return null;
  const st = LEVEL_STYLE[result.level];

  return (
    <div className={`text-[11px] border rounded p-2 ${st.box}`}>
      <p className="font-semibold">{st.icon} {result.title}</p>
      {result.lines.length > 0 && (
        <ul className="list-disc pl-5 mt-1 space-y-0.5">
          {result.lines.map((l) => <li key={l}>{l}</li>)}
        </ul>
      )}
      <p className="mt-1 opacity-75">
        {result.othersCount > 0 && `Ese día hay ${result.othersCount} clase${result.othersCount !== 1 ? "s" : ""} más de otros instructores en otros lugares (no chocan). `}
        {isAdmin && (
          <Link href={`/admin/calendario-practicas?fecha=${date}`} target="_blank" className="underline">Ver calendario</Link>
        )}
      </p>
    </div>
  );
}
