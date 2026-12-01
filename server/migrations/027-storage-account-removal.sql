-- Ejecutar manualmente en la MISMA base de datos de la aplicación, después de 026.
-- MySQL 8.0.16+. No modifica ni elimina datos existentes. Repetible.
-- Sin FK a usuario: la cola debe sobrevivir a la eliminación de la cuenta.
CREATE TABLE IF NOT EXISTS alm_baja_pendiente (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  id_usuario INT UNSIGNED NOT NULL,
  carpeta VARCHAR(500) NOT NULL,
  creado_en DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_alm_baja_usuario (id_usuario)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- La aplicación elimina metadatos en orden dentro de la transacción de baja.
-- Solo después del COMMIT procesa la subcarpeta física autorizada.
-- Si el disco falla, conserva esta cola y devuelve una advertencia explícita.
-- Reversión sin pérdida: conservar la tabla y los pendientes; no ejecutar DROP.
