ALTER TABLE categorias
  ADD COLUMN id_usuario INT UNSIGNED NULL DEFAULT NULL AFTER id_ahorros,
  ADD COLUMN fecha_creacion TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD CONSTRAINT fk_categorias_usuario
    FOREIGN KEY (id_usuario) REFERENCES usuario(id) ON DELETE CASCADE,
  ADD INDEX idx_categorias_usuario_tipo_recientes (id_usuario, tipo, fecha_creacion),
  ADD UNIQUE KEY uq_categorias_usuario_tipo_nombre (id_usuario, tipo, nombre);
