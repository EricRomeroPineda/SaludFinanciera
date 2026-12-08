CREATE TABLE usuario_fondo (
  id_usuario INT UNSIGNED NOT NULL,
  foto VARCHAR(500) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  modo ENUM('mosaic', 'centered', 'stretched') NOT NULL DEFAULT 'stretched',
  PRIMARY KEY (id_usuario),
  CONSTRAINT fk_usuario_fondo_usuario
    FOREIGN KEY (id_usuario) REFERENCES usuario(id)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4;
