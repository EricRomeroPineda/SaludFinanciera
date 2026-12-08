-- Aplicar una sola vez en la base salud_financiera, con respaldo previo.
-- Conserva los planes existentes como programados y sus periodos actuales.
ALTER TABLE plan_futuro
  MODIFY COLUMN unidad_periodo VARCHAR(20) NULL,
  ADD COLUMN programado TINYINT UNSIGNED NOT NULL DEFAULT 1,
  ADD COLUMN intervalo_dias INT UNSIGNED NULL,
  ADD COLUMN fecha_aportacion_anual DATE NULL;
