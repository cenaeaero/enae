-- =====================================================================
-- Curso privado (activo, pero no publicado)
--
-- Agrega courses.is_private. Un curso privado:
--   · sigue ACTIVO: alumnos inscritos, admin, instructores, supervisores,
--     clases, exámenes y certificados funcionan igual (las APIs del servidor
--     usan service_role y no dependen de estas políticas).
--   · NO es legible por visitantes anónimos (catálogo, detalle, calendario,
--     formulario de contacto, página de registro) ni por alumnos que no
--     estén inscritos en él.
--   · sus sesiones (fechas/lugares) tampoco son legibles públicamente.
--
-- Antes:  "Courses are viewable by everyone"  -> USING (true)
--         "Sessions are viewable by everyone" -> USING (true)
-- Después: público solo ve cursos con is_private = false; los privados solo
--          los ve el admin y el alumno inscrito.
--
-- Idempotente. Ejecutar en Supabase › SQL Editor ANTES de marcar el curso.
-- Reversión al final del archivo.
-- =====================================================================

BEGIN;

ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS is_private boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.courses.is_private IS
  'true = curso activo pero no publicado: no aparece en el sitio público ni admite inscripción pública.';

-- ---------- Funciones auxiliares (mismas definiciones de Seguridad Fase 3;
-- se recrean aquí por si esa migración no se hubiera aplicado)
CREATE OR REPLACE FUNCTION public.enae_jwt_email() RETURNS text
LANGUAGE sql STABLE AS $$ SELECT lower(coalesce(auth.jwt() ->> 'email', '')) $$;

CREATE OR REPLACE FUNCTION public.enae_is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles p
                 WHERE lower(p.email) = public.enae_jwt_email() AND p.role = 'admin')
$$;

CREATE OR REPLACE FUNCTION public.enae_my_course_ids() RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(array_agg(DISTINCT r.course_id), '{}') FROM public.registrations r
  WHERE lower(r.email) = public.enae_jwt_email() AND r.course_id IS NOT NULL
$$;

-- ---------- Quitar las políticas de lectura abierta (USING true) de courses y sessions
DO $$
DECLARE pol record;
BEGIN
  FOR pol IN
    SELECT tablename, policyname FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('courses', 'sessions')
      AND cmd = 'SELECT'
      AND qual = 'true'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, pol.tablename);
  END LOOP;
END $$;

-- ---------- courses
DROP POLICY IF EXISTS courses_public_read ON public.courses;
CREATE POLICY courses_public_read ON public.courses
  FOR SELECT TO anon, authenticated
  USING (is_private = false);

DROP POLICY IF EXISTS courses_private_read ON public.courses;
CREATE POLICY courses_private_read ON public.courses
  FOR SELECT TO authenticated
  USING (
    is_private = true
    AND (
      id = ANY ((SELECT public.enae_my_course_ids())::uuid[])
      OR (SELECT public.enae_is_admin())
    )
  );

-- ---------- sessions: visibles solo si su curso es visible para quien consulta
-- (la subconsulta respeta el RLS de courses)
DROP POLICY IF EXISTS sessions_visible_course_read ON public.sessions;
CREATE POLICY sessions_visible_course_read ON public.sessions
  FOR SELECT TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.courses c WHERE c.id = sessions.course_id));

COMMIT;

-- ---------- Verificación: no debe quedar ninguna política SELECT con qual = true
SELECT tablename, policyname, roles, cmd, qual
FROM pg_policies
WHERE schemaname = 'public' AND tablename IN ('courses', 'sessions')
ORDER BY tablename, policyname;

-- =====================================================================
-- MARCAR EL CURSO COMO PRIVADO (también se puede hacer desde
-- Admin › Cursos › Editar › "Curso privado")
-- =====================================================================
-- 1) Revisar qué curso es (debe devolver UNA fila, y NO el ENAE/UAS/MEP-026-2):
--
--   SELECT id, code, title, is_active, is_private
--   FROM public.courses
--   WHERE title ILIKE '%Mantención de Eficiencia Profesional%';
--
-- 2) Marcarlo usando el id obtenido:
--
--   UPDATE public.courses SET is_private = true WHERE id = '<ID-DEL-CURSO>';

-- =====================================================================
-- REVERSIÓN (vuelve a la lectura pública total)
-- =====================================================================
--   BEGIN;
--   DROP POLICY IF EXISTS courses_public_read ON public.courses;
--   DROP POLICY IF EXISTS courses_private_read ON public.courses;
--   DROP POLICY IF EXISTS sessions_visible_course_read ON public.sessions;
--   CREATE POLICY "Courses are viewable by everyone" ON public.courses FOR SELECT USING (true);
--   CREATE POLICY "Sessions are viewable by everyone" ON public.sessions FOR SELECT USING (true);
--   COMMIT;
