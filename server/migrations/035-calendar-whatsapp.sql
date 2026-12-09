ALTER TABLE usuario
  ADD COLUMN whatsapp_calendario_activo TINYINT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN whatsapp_calendario_telefono VARCHAR(15) CHARACTER SET ascii NULL,
  ADD COLUMN whatsapp_calendario_hora CHAR(5) CHARACTER SET ascii NOT NULL DEFAULT '09:00',
  ADD COLUMN whatsapp_calendario_zona VARCHAR(64) CHARACTER SET ascii NOT NULL DEFAULT 'America/Mexico_City';

CREATE TABLE calendario_whatsapp_envio (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  id_usuario INT UNSIGNED NOT NULL,
  fecha DATE NOT NULL,
  evento VARCHAR(64) CHARACTER SET ascii NOT NULL,
  estado ENUM('pendiente', 'enviado', 'fallido') NOT NULL DEFAULT 'pendiente',
  error VARCHAR(255) NULL,
  fecha_creacion TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_calendario_whatsapp_evento (id_usuario, fecha, evento),
  CONSTRAINT fk_calendario_whatsapp_usuario
    FOREIGN KEY (id_usuario) REFERENCES usuario(id) ON DELETE CASCADE
);
