-- Nube privada. Aplicación MANUAL; no es ejecutado por Node.
-- Requiere MySQL 8.0.16+ (CHECK aplicados), InnoDB, usuario.id INT UNSIGNED.
-- Independiente de 025; depende de usuario/correo/correo_verificado ya usados por la aplicación.
-- CREATE IF NOT EXISTS permite repetir la instalación, NO actualiza tablas preexistentes incompatibles.
-- No contiene DROP, DELETE ni ALTER de tablas existentes.
SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS alm_espacio (
  id_usuario INT UNSIGNED NOT NULL PRIMARY KEY,
  carpeta VARCHAR(500) NOT NULL,
  configuracion JSON NULL,
  creado_en DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_alm_espacio_usuario FOREIGN KEY (id_usuario) REFERENCES usuario(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS alm_carpeta (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  id_usuario INT UNSIGNED NOT NULL,
  id_padre CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  nombre VARCHAR(200) NOT NULL,
  creada_en DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id_usuario, id),
  KEY idx_alm_carpeta_padre (id_usuario, id_padre, nombre),
  CONSTRAINT fk_alm_carpeta_espacio FOREIGN KEY (id_usuario) REFERENCES alm_espacio(id_usuario) ON DELETE RESTRICT,
  CONSTRAINT fk_alm_carpeta_padre FOREIGN KEY (id_usuario, id_padre) REFERENCES alm_carpeta(id_usuario, id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS alm_blob (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  id_usuario INT UNSIGNED NOT NULL,
  sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  bytes BIGINT UNSIGNED NOT NULL,
  mime VARCHAR(100) NOT NULL,
  tipo ENUM('foto','video','documento','otro') NOT NULL,
  metadatos JSON NULL,
  miniatura BOOLEAN NOT NULL DEFAULT FALSE,
  analisis_estado ENUM('pendiente','procesando','listo','error','omitido') NOT NULL DEFAULT 'pendiente',
  analisis JSON NULL,
  analisis_error VARCHAR(300) NULL,
  analisis_inicio DATETIME(3) NULL,
  creado_en DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id_usuario, id),
  UNIQUE KEY uq_alm_blob_hash (id_usuario, sha256),
  KEY idx_alm_blob_analisis (id_usuario, analisis_estado, creado_en),
  CONSTRAINT fk_alm_blob_espacio FOREIGN KEY (id_usuario) REFERENCES alm_espacio(id_usuario) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS alm_dispositivo (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  id_usuario INT UNSIGNED NOT NULL,
  nombre VARCHAR(200) NOT NULL,
  plataforma ENUM('web','android','ios') NOT NULL,
  configuracion JSON NULL,
  creado_en DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id_usuario, id),
  CONSTRAINT fk_alm_dispositivo_espacio FOREIGN KEY (id_usuario) REFERENCES alm_espacio(id_usuario) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS alm_respaldo (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  id_usuario INT UNSIGNED NOT NULL,
  id_dispositivo CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  estado ENUM('en_curso','completo','interrumpido','error') NOT NULL DEFAULT 'en_curso',
  alcance VARCHAR(200) NOT NULL,
  creado_en DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  terminado_en DATETIME(3) NULL,
  PRIMARY KEY (id_usuario, id),
  KEY idx_alm_respaldo_fecha (id_usuario, creado_en),
  CONSTRAINT fk_alm_respaldo_dispositivo FOREIGN KEY (id_usuario, id_dispositivo)
    REFERENCES alm_dispositivo(id_usuario, id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS alm_archivo (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  id_usuario INT UNSIGNED NOT NULL,
  id_blob CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  id_carpeta CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  nombre VARCHAR(200) NOT NULL,
  favorito BOOLEAN NOT NULL DEFAULT FALSE,
  estado ENUM('activo','papelera','purga') NOT NULL DEFAULT 'activo',
  eliminado_en DATETIME(3) NULL,
  id_dispositivo CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  id_respaldo CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  origen_local VARCHAR(500) NULL,
  modificado_local BIGINT UNSIGNED NULL,
  recomendacion_descartada BOOLEAN NOT NULL DEFAULT FALSE,
  creado_en DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id_usuario, id),
  KEY idx_alm_archivo_lista (id_usuario, estado, creado_en, id),
  KEY idx_alm_archivo_carpeta (id_usuario, id_carpeta, estado),
  KEY idx_alm_archivo_blob (id_usuario, id_blob, estado),
  KEY idx_alm_archivo_favorito (id_usuario, favorito, estado),
  KEY idx_alm_archivo_respaldo (id_usuario, id_respaldo),
  CONSTRAINT fk_alm_archivo_blob FOREIGN KEY (id_usuario, id_blob) REFERENCES alm_blob(id_usuario, id) ON DELETE RESTRICT,
  CONSTRAINT fk_alm_archivo_carpeta FOREIGN KEY (id_usuario, id_carpeta) REFERENCES alm_carpeta(id_usuario, id) ON DELETE RESTRICT,
  CONSTRAINT fk_alm_archivo_dispositivo FOREIGN KEY (id_usuario, id_dispositivo) REFERENCES alm_dispositivo(id_usuario, id) ON DELETE RESTRICT,
  CONSTRAINT fk_alm_archivo_respaldo FOREIGN KEY (id_usuario, id_respaldo) REFERENCES alm_respaldo(id_usuario, id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS alm_album (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  id_usuario INT UNSIGNED NOT NULL,
  nombre VARCHAR(200) NOT NULL,
  descripcion VARCHAR(1000) NOT NULL DEFAULT '',
  id_portada CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  creado_en DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  actualizado_en DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id_usuario, id),
  CONSTRAINT fk_alm_album_espacio FOREIGN KEY (id_usuario) REFERENCES alm_espacio(id_usuario) ON DELETE RESTRICT,
  CONSTRAINT fk_alm_album_portada FOREIGN KEY (id_usuario, id_portada) REFERENCES alm_archivo(id_usuario, id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS alm_album_archivo (
  id_usuario INT UNSIGNED NOT NULL,
  id_album CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  id_archivo CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  posicion INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (id_usuario, id_album, id_archivo),
  KEY idx_alm_album_orden (id_usuario, id_album, posicion),
  KEY idx_alm_album_archivo (id_usuario, id_archivo),
  CONSTRAINT fk_alm_relacion_album FOREIGN KEY (id_usuario, id_album) REFERENCES alm_album(id_usuario, id) ON DELETE CASCADE,
  CONSTRAINT fk_alm_relacion_archivo FOREIGN KEY (id_usuario, id_archivo) REFERENCES alm_archivo(id_usuario, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS alm_transferencia (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  id_usuario INT UNSIGNED NOT NULL,
  nombre VARCHAR(200) NOT NULL,
  bytes BIGINT UNSIGNED NOT NULL,
  recibidos BIGINT UNSIGNED NOT NULL DEFAULT 0,
  id_carpeta CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  id_album CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  id_dispositivo CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  id_respaldo CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  origen_local VARCHAR(500) NULL,
  modificado_local BIGINT UNSIGNED NULL,
  estado ENUM('pendiente','completa','cancelada') NOT NULL DEFAULT 'pendiente',
  id_archivo CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  actualizado_en DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  creado_en DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id_usuario, id),
  KEY idx_alm_transferencia_estado (id_usuario, estado, actualizado_en),
  CONSTRAINT chk_alm_transferencia_limite CHECK (recibidos <= bytes),
  CONSTRAINT fk_alm_transferencia_espacio FOREIGN KEY (id_usuario) REFERENCES alm_espacio(id_usuario) ON DELETE RESTRICT,
  CONSTRAINT fk_alm_transferencia_carpeta FOREIGN KEY (id_usuario, id_carpeta) REFERENCES alm_carpeta(id_usuario, id) ON DELETE RESTRICT,
  CONSTRAINT fk_alm_transferencia_album FOREIGN KEY (id_usuario, id_album) REFERENCES alm_album(id_usuario, id) ON DELETE RESTRICT,
  CONSTRAINT fk_alm_transferencia_dispositivo FOREIGN KEY (id_usuario, id_dispositivo) REFERENCES alm_dispositivo(id_usuario, id) ON DELETE RESTRICT,
  CONSTRAINT fk_alm_transferencia_respaldo FOREIGN KEY (id_usuario, id_respaldo) REFERENCES alm_respaldo(id_usuario, id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS alm_enlace (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  id_usuario INT UNSIGNED NOT NULL,
  token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  id_archivo CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  id_album CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  vence_en DATETIME(3) NOT NULL,
  revocado BOOLEAN NOT NULL DEFAULT FALSE,
  creado_en DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id_usuario, id),
  UNIQUE KEY uq_alm_enlace_token (token_hash),
  CONSTRAINT chk_alm_enlace_objetivo CHECK ((id_archivo IS NULL) <> (id_album IS NULL)),
  CONSTRAINT fk_alm_enlace_archivo FOREIGN KEY (id_usuario, id_archivo) REFERENCES alm_archivo(id_usuario, id) ON DELETE CASCADE,
  CONSTRAINT fk_alm_enlace_album FOREIGN KEY (id_usuario, id_album) REFERENCES alm_album(id_usuario, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS alm_actividad (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  id_usuario INT UNSIGNED NOT NULL,
  accion VARCHAR(80) NOT NULL,
  referencia CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  creado_en DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_alm_actividad_usuario (id_usuario, id),
  CONSTRAINT fk_alm_actividad_espacio FOREIGN KEY (id_usuario) REFERENCES alm_espacio(id_usuario) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Cola duradera; únicamente se procesa por petición explícita, nunca por retención/cron.
CREATE TABLE IF NOT EXISTS alm_purga (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  id_usuario INT UNSIGNED NOT NULL,
  sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  creado_en DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id_usuario, id),
  KEY idx_alm_purga_fecha (id_usuario, creado_en),
  CONSTRAINT fk_alm_purga_espacio FOREIGN KEY (id_usuario) REFERENCES alm_espacio(id_usuario) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Aislamiento: todas las relaciones compuestas incluyen id_usuario.
-- RESTRICT exige usar la baja de cuenta de la aplicación: elimina metadatos en orden
-- y registra la eliminación física duradera (requiere también migración 027).
-- La papelera/retención son lógicas: este script no borra archivos ni programa purgas.
-- Reversión no destructiva: retirar la integración frontend/backend y conservar tablas/disco.
-- No se proporciona DROP: requeriría respaldo y autorización expresa por pérdida de metadatos.
