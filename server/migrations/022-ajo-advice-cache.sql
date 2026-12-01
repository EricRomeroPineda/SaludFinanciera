CREATE TABLE ajo_consejo_cache (
  id_usuario INT UNSIGNED NOT NULL PRIMARY KEY,
  respuesta JSON NULL,
  vence_ms BIGINT UNSIGNED NOT NULL DEFAULT 0,
  CONSTRAINT fk_ajo_consejo_usuario FOREIGN KEY (id_usuario)
    REFERENCES usuario(id) ON DELETE CASCADE
) ENGINE=InnoDB;
