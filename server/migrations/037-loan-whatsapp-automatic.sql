ALTER TABLE prestamo
  ADD COLUMN notificacion_whatsapp_automatica TINYINT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN hora_notificacion_whatsapp CHAR(5) CHARACTER SET ascii NOT NULL DEFAULT '09:00';
