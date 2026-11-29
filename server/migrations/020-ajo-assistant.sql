ALTER TABLE movimiento
  ADD COLUMN descripcion VARCHAR(150) NULL;

CREATE TABLE ajo_confirmacion (
  id_usuario INT UNSIGNED NOT NULL,
  clave CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  id_movimiento INT UNSIGNED NULL,
  fecha_creacion TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id_usuario, clave),
  UNIQUE KEY uq_ajo_confirmacion_movimiento (id_movimiento),
  CONSTRAINT fk_ajo_confirmacion_usuario FOREIGN KEY (id_usuario)
    REFERENCES usuario(id) ON DELETE CASCADE,
  CONSTRAINT fk_ajo_confirmacion_movimiento FOREIGN KEY (id_movimiento)
    REFERENCES movimiento(id) ON DELETE SET NULL
) ENGINE=InnoDB;
