-- Aplicar una sola vez, con respaldo previo, en salud_financiera.
CREATE TABLE negocio (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  id_usuario INT UNSIGNED NOT NULL,
  nombre VARCHAR(100) NOT NULL,
  tipo ENUM('classic-investment', 'point-of-sale') NOT NULL,
  id_cuenta_usuario INT UNSIGNED NULL,
  creado TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_negocio_usuario (id_usuario),
  CONSTRAINT fk_negocio_usuario FOREIGN KEY (id_usuario) REFERENCES usuario(id),
  CONSTRAINT fk_negocio_cuenta_usuario FOREIGN KEY (id_cuenta_usuario) REFERENCES cuenta(id)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4;

CREATE TABLE negocio_cuenta (
  id_negocio INT UNSIGNED NOT NULL,
  saldo DECIMAL(15,2) NOT NULL DEFAULT 0,
  PRIMARY KEY (id_negocio),
  CONSTRAINT fk_negocio_cuenta_negocio FOREIGN KEY (id_negocio) REFERENCES negocio(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4;

ALTER TABLE usuario_imagen_registro
  MODIFY COLUMN relacion ENUM('account', 'plan', 'subscription', 'loan', 'business') NOT NULL;
