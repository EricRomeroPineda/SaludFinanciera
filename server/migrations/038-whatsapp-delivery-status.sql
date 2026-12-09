ALTER TABLE calendario_whatsapp_envio
  ADD COLUMN id_mensaje VARCHAR(128) CHARACTER SET ascii NULL,
  ADD COLUMN fecha_compromiso DATE NULL,
  ADD COLUMN destinatario VARCHAR(15) CHARACTER SET ascii NULL,
  ADD INDEX idx_whatsapp_mensaje (id_mensaje);

CREATE TABLE whatsapp_confirmacion (
  id_mensaje VARCHAR(128) CHARACTER SET ascii NOT NULL,
  estado TINYINT UNSIGNED NOT NULL,
  actualizado TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id_mensaje)
);
