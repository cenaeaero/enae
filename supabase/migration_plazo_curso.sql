-- =====================================================================
-- Plazo para completar un curso
--
--   courses.access_days            Días corridos que el alumno tiene para
--                                  completar el curso. NULL = sin límite.
--   registrations.access_deadline  Fecha y hora de cierre del curso para ESE
--                                  alumno. La fija la plataforma al habilitar
--                                  el acceso (hoy + access_days, 23:59 hora de
--                                  Chile) y el admin puede extenderla por alumno.
--
-- Al vencer, el alumno conserva sus calificaciones y mensajes, pero no puede
-- abrir los módulos ni iniciar exámenes. Los alumnos que ya completaron el
-- curso no se ven afectados.
--
-- Idempotente. Ejecutar en Supabase › SQL Editor.
-- =====================================================================

ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS access_days integer
  CHECK (access_days IS NULL OR access_days > 0);

COMMENT ON COLUMN public.courses.access_days IS
  'Días corridos para completar el curso desde la habilitación del acceso. NULL = sin límite.';

ALTER TABLE public.registrations
  ADD COLUMN IF NOT EXISTS access_deadline timestamptz;

COMMENT ON COLUMN public.registrations.access_deadline IS
  'Cierre del curso para este alumno. NULL = aún no fijado o curso sin plazo. Extensible por el admin.';

-- Verificación
SELECT column_name, data_type FROM information_schema.columns
WHERE table_schema = 'public'
  AND ((table_name = 'courses' AND column_name = 'access_days')
    OR (table_name = 'registrations' AND column_name = 'access_deadline'));
