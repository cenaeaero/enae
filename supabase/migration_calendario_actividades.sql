-- =====================================================================
-- Calendario de actividades — clases teóricas y otros bloqueos
--
-- calendar_activities : actividad que ocupa el calendario sin ser una clase
--                       práctica por alumno (p. ej. un curso teórico de día
--                       completo, 08:30 a 17:30). Puede durar varios días.
--                       Aparece en Admin › Calendario de actividades y cuenta
--                       como ocupación del instructor y del lugar al programar
--                       clases prácticas.
--
-- Acceso: solo service_role (las pantallas usan endpoints con control de rol).
-- Idempotente. Ejecutar en Supabase › SQL Editor ANTES de usar la función.
-- =====================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.calendar_activities (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title             text NOT NULL,                       -- ej: Operador RPAS — teórico
  kind              text NOT NULL DEFAULT 'teorico' CHECK (kind IN ('teorico','otro')),
  date_from         date NOT NULL,
  date_to           date NOT NULL,
  include_weekends  boolean NOT NULL DEFAULT false,      -- en rangos de varios días
  start_time        time,                                -- vacío = día completo
  end_time          time,
  instructor_email  text,
  practice_site_id  uuid REFERENCES public.practice_sites(id) ON DELETE SET NULL,
  location_name     text,                                -- lugar escrito a mano
  notes             text,
  created_by        text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (date_to >= date_from)
);

CREATE INDEX IF NOT EXISTS idx_calendar_activities_dates
  ON public.calendar_activities(date_from, date_to);

ALTER TABLE public.calendar_activities ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS calendar_activities_service_only ON public.calendar_activities;
CREATE POLICY calendar_activities_service_only ON public.calendar_activities
  FOR ALL TO service_role USING (true) WITH CHECK (true);

COMMIT;

-- Verificación
select table_name from information_schema.tables
where table_schema = 'public' and table_name = 'calendar_activities';
