-- Aplicar una sola vez, con respaldo previo, en salud_financiera.
CREATE TABLE usuario_imagen_registro (
  id_usuario INT UNSIGNED NOT NULL,
  relacion ENUM('account', 'plan', 'subscription', 'loan') NOT NULL,
  id_registro INT UNSIGNED NOT NULL,
  archivo VARCHAR(500) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (id_usuario, relacion, id_registro),
  CONSTRAINT fk_imagen_registro_usuario FOREIGN KEY (id_usuario) REFERENCES usuario(id)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4;

ALTER TABLE archivo_borrado_pendiente
  MODIFY COLUMN tipo ENUM('evidencia', 'perfil', 'tarjeta') NOT NULL;
