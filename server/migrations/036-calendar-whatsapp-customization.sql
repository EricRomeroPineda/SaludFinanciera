ALTER TABLE usuario
  ADD COLUMN whatsapp_calendario_pais CHAR(2) CHARACTER SET ascii NULL,
  ADD COLUMN whatsapp_calendario_mensajes JSON NULL,
  ADD COLUMN whatsapp_calendario_ultima_prueba DATETIME NULL;

ALTER TABLE calendario_whatsapp_envio
  ADD COLUMN mensaje TEXT CHARACTER SET utf8mb4 NULL;
