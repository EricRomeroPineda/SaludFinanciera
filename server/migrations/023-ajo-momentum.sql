CREATE TABLE momentum_tarea (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  id_usuario INT UNSIGNED NOT NULL,
  titulo VARCHAR(200) NOT NULL,
  completada TINYINT(1) NOT NULL DEFAULT 0,
  creada_en TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_momentum_tarea_usuario (id_usuario, id),
  CONSTRAINT fk_momentum_tarea_usuario FOREIGN KEY (id_usuario)
    REFERENCES usuario(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE momentum_estado (
  id_usuario INT UNSIGNED NOT NULL,
  id_tarea INT UNSIGNED NULL,
  estado ENUM('idle', 'running', 'paused', 'finished') NOT NULL DEFAULT 'idle',
  microaccion VARCHAR(240) NOT NULL DEFAULT '',
  duracion_segundos INT UNSIGNED NOT NULL DEFAULT 300,
  transcurrido_ms BIGINT UNSIGNED NOT NULL DEFAULT 0,
  inicio_ms BIGINT UNSIGNED NULL,
  version INT UNSIGNED NOT NULL DEFAULT 0,
  ultimo_comando CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  huella_comando CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  PRIMARY KEY (id_usuario),
  CONSTRAINT fk_momentum_estado_usuario FOREIGN KEY (id_usuario)
    REFERENCES usuario(id) ON DELETE CASCADE,
  CONSTRAINT fk_momentum_estado_tarea FOREIGN KEY (id_tarea)
    REFERENCES momentum_tarea(id) ON DELETE SET NULL
) ENGINE=InnoDB;
