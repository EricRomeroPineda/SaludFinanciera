ALTER TABLE usuario_fondo
  ADD COLUMN apartado VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'menu',
  DROP PRIMARY KEY,
  ADD PRIMARY KEY (id_usuario, apartado);
