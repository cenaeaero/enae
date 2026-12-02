-- Reparación: alumnos cuya organización (texto) se cambió en el perfil pero
-- siguieron vinculados a la empresa anterior (company_id).
-- Deja el vínculo igual al texto: la empresa del maestro con ese nombre, o
-- ninguna si no existe. Idempotente. Ejecutar en Supabase › SQL Editor.

-- 1) Revisar primero a quiénes afecta
SELECT p.first_name, p.last_name, p.email, p.organization AS organizacion_actual, c.name AS empresa_vinculada
FROM profiles p
JOIN companies c ON c.id = p.company_id
WHERE p.organization IS DISTINCT FROM c.name;

-- 2) Corregir perfiles
UPDATE profiles p
SET company_id = (SELECT c2.id FROM companies c2 WHERE c2.name = p.organization)
FROM companies c
WHERE c.id = p.company_id
  AND p.organization IS DISTINCT FROM c.name;

-- 3) Corregir las inscripciones de esos alumnos
UPDATE registrations r
SET company_id = (SELECT c2.id FROM companies c2 WHERE c2.name = r.organization),
    company    = r.organization
FROM companies c
WHERE c.id = r.company_id
  AND r.organization IS DISTINCT FROM c.name;
