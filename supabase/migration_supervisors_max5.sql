-- Sube el tope de supervisores por empresa de 3 a 5.
-- Solo cambia la restricción del número de cupo; no toca datos existentes.
ALTER TABLE company_supervisors DROP CONSTRAINT IF EXISTS company_supervisors_slot_check;
ALTER TABLE company_supervisors ADD CONSTRAINT company_supervisors_slot_check CHECK (slot BETWEEN 1 AND 5);
