-- Aplicar una sola vez después de 023, en la misma base de usuario.
-- Documento privado transaccional: grupos, sesiones, completitudes y logros históricos.
CREATE TABLE momentum_habitos (
  id_usuario INT UNSIGNED NOT NULL,
  documento JSON NOT NULL,
  actualizado_en TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
    ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id_usuario),
  CONSTRAINT fk_momentum_habitos_usuario FOREIGN KEY (id_usuario)
    REFERENCES usuario(id) ON DELETE CASCADE
) ENGINE=InnoDB;
