-- Ejecutar una sola vez, con respaldo, despues de las migraciones 001-040.
CREATE TABLE cache_apartado_version (
  apartado VARCHAR(40) CHARACTER SET ascii NOT NULL,
  version BIGINT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (apartado)
) ENGINE=InnoDB;

INSERT INTO cache_apartado_version (apartado) VALUES
('finance'), ('family'), ('business'), ('storage'),
('momentum'), ('catalog'), ('profile'), ('admin');

DELIMITER $$
CREATE PROCEDURE actualizar_cache_apartado(IN grupo VARCHAR(40))
BEGIN
  UPDATE cache_apartado_version SET version = version + 1
  WHERE grupo = 'all' OR apartado = grupo
    OR (grupo = 'finance' AND apartado IN ('business', 'catalog'))
    OR (grupo = 'family' AND apartado IN ('finance', 'catalog'))
    OR (grupo = 'business' AND apartado = 'catalog');
END$$

CREATE TRIGGER cache_usuario_i AFTER INSERT ON usuario FOR EACH ROW CALL actualizar_cache_apartado('all')$$
CREATE TRIGGER cache_usuario_u AFTER UPDATE ON usuario FOR EACH ROW CALL actualizar_cache_apartado('all')$$
CREATE TRIGGER cache_usuario_d AFTER DELETE ON usuario FOR EACH ROW CALL actualizar_cache_apartado('all')$$

CREATE TRIGGER cache_cuenta_i AFTER INSERT ON cuenta FOR EACH ROW CALL actualizar_cache_apartado('finance')$$
CREATE TRIGGER cache_cuenta_u AFTER UPDATE ON cuenta FOR EACH ROW CALL actualizar_cache_apartado('finance')$$
CREATE TRIGGER cache_cuenta_d AFTER DELETE ON cuenta FOR EACH ROW CALL actualizar_cache_apartado('finance')$$
CREATE TRIGGER cache_movimiento_i AFTER INSERT ON movimiento FOR EACH ROW CALL actualizar_cache_apartado('finance')$$
CREATE TRIGGER cache_movimiento_u AFTER UPDATE ON movimiento FOR EACH ROW CALL actualizar_cache_apartado('finance')$$
CREATE TRIGGER cache_movimiento_d AFTER DELETE ON movimiento FOR EACH ROW CALL actualizar_cache_apartado('finance')$$
CREATE TRIGGER cache_categoria_i AFTER INSERT ON categorias FOR EACH ROW CALL actualizar_cache_apartado('finance')$$
CREATE TRIGGER cache_categoria_u AFTER UPDATE ON categorias FOR EACH ROW CALL actualizar_cache_apartado('finance')$$
CREATE TRIGGER cache_categoria_d AFTER DELETE ON categorias FOR EACH ROW CALL actualizar_cache_apartado('finance')$$
CREATE TRIGGER cache_plan_i AFTER INSERT ON plan_futuro FOR EACH ROW CALL actualizar_cache_apartado('finance')$$
CREATE TRIGGER cache_plan_u AFTER UPDATE ON plan_futuro FOR EACH ROW CALL actualizar_cache_apartado('finance')$$
CREATE TRIGGER cache_plan_d AFTER DELETE ON plan_futuro FOR EACH ROW CALL actualizar_cache_apartado('finance')$$
CREATE TRIGGER cache_sub_i AFTER INSERT ON suscripciones FOR EACH ROW CALL actualizar_cache_apartado('finance')$$
CREATE TRIGGER cache_sub_u AFTER UPDATE ON suscripciones FOR EACH ROW CALL actualizar_cache_apartado('finance')$$
CREATE TRIGGER cache_sub_d AFTER DELETE ON suscripciones FOR EACH ROW CALL actualizar_cache_apartado('finance')$$
CREATE TRIGGER cache_prestamo_i AFTER INSERT ON prestamo FOR EACH ROW CALL actualizar_cache_apartado('finance')$$
CREATE TRIGGER cache_prestamo_u AFTER UPDATE ON prestamo FOR EACH ROW CALL actualizar_cache_apartado('finance')$$
CREATE TRIGGER cache_prestamo_d AFTER DELETE ON prestamo FOR EACH ROW CALL actualizar_cache_apartado('finance')$$
CREATE TRIGGER cache_presupuesto_i AFTER INSERT ON movimiento_presupuesto FOR EACH ROW CALL actualizar_cache_apartado('finance')$$
CREATE TRIGGER cache_presupuesto_u AFTER UPDATE ON movimiento_presupuesto FOR EACH ROW CALL actualizar_cache_apartado('finance')$$
CREATE TRIGGER cache_presupuesto_d AFTER DELETE ON movimiento_presupuesto FOR EACH ROW CALL actualizar_cache_apartado('finance')$$
CREATE TRIGGER cache_evidencia_i AFTER INSERT ON movimiento_evidencia FOR EACH ROW CALL actualizar_cache_apartado('finance')$$
CREATE TRIGGER cache_evidencia_u AFTER UPDATE ON movimiento_evidencia FOR EACH ROW CALL actualizar_cache_apartado('finance')$$
CREATE TRIGGER cache_evidencia_d AFTER DELETE ON movimiento_evidencia FOR EACH ROW CALL actualizar_cache_apartado('finance')$$
CREATE TRIGGER cache_whatsapp_i AFTER INSERT ON calendario_whatsapp_envio FOR EACH ROW CALL actualizar_cache_apartado('finance')$$
CREATE TRIGGER cache_whatsapp_u AFTER UPDATE ON calendario_whatsapp_envio FOR EACH ROW CALL actualizar_cache_apartado('finance')$$
CREATE TRIGGER cache_whatsapp_d AFTER DELETE ON calendario_whatsapp_envio FOR EACH ROW CALL actualizar_cache_apartado('finance')$$

CREATE TRIGGER cache_familia_i AFTER INSERT ON familia FOR EACH ROW CALL actualizar_cache_apartado('family')$$
CREATE TRIGGER cache_familia_u AFTER UPDATE ON familia FOR EACH ROW CALL actualizar_cache_apartado('family')$$
CREATE TRIGGER cache_familia_d AFTER DELETE ON familia FOR EACH ROW CALL actualizar_cache_apartado('family')$$
CREATE TRIGGER cache_integrante_i AFTER INSERT ON familia_integrante FOR EACH ROW CALL actualizar_cache_apartado('family')$$
CREATE TRIGGER cache_integrante_u AFTER UPDATE ON familia_integrante FOR EACH ROW CALL actualizar_cache_apartado('family')$$
CREATE TRIGGER cache_integrante_d AFTER DELETE ON familia_integrante FOR EACH ROW CALL actualizar_cache_apartado('family')$$

CREATE TRIGGER cache_negocio_i AFTER INSERT ON negocio FOR EACH ROW CALL actualizar_cache_apartado('business')$$
CREATE TRIGGER cache_negocio_u AFTER UPDATE ON negocio FOR EACH ROW CALL actualizar_cache_apartado('business')$$
CREATE TRIGGER cache_negocio_d AFTER DELETE ON negocio FOR EACH ROW CALL actualizar_cache_apartado('business')$$
CREATE TRIGGER cache_negocio_cuenta_i AFTER INSERT ON negocio_cuenta FOR EACH ROW CALL actualizar_cache_apartado('business')$$
CREATE TRIGGER cache_negocio_cuenta_u AFTER UPDATE ON negocio_cuenta FOR EACH ROW CALL actualizar_cache_apartado('business')$$
CREATE TRIGGER cache_negocio_cuenta_d AFTER DELETE ON negocio_cuenta FOR EACH ROW CALL actualizar_cache_apartado('business')$$

CREATE TRIGGER cache_imagen_i AFTER INSERT ON usuario_imagen_registro FOR EACH ROW CALL actualizar_cache_apartado('catalog')$$
CREATE TRIGGER cache_imagen_u AFTER UPDATE ON usuario_imagen_registro FOR EACH ROW CALL actualizar_cache_apartado('catalog')$$
CREATE TRIGGER cache_imagen_d AFTER DELETE ON usuario_imagen_registro FOR EACH ROW CALL actualizar_cache_apartado('catalog')$$
CREATE TRIGGER cache_catalogo_i AFTER INSERT ON catalogo_tarjeta_imagen FOR EACH ROW CALL actualizar_cache_apartado('catalog')$$
CREATE TRIGGER cache_catalogo_u AFTER UPDATE ON catalogo_tarjeta_imagen FOR EACH ROW CALL actualizar_cache_apartado('catalog')$$
CREATE TRIGGER cache_catalogo_d AFTER DELETE ON catalogo_tarjeta_imagen FOR EACH ROW CALL actualizar_cache_apartado('catalog')$$
CREATE TRIGGER cache_alias_i AFTER INSERT ON catalogo_tarjeta_alias FOR EACH ROW CALL actualizar_cache_apartado('catalog')$$
CREATE TRIGGER cache_alias_u AFTER UPDATE ON catalogo_tarjeta_alias FOR EACH ROW CALL actualizar_cache_apartado('catalog')$$
CREATE TRIGGER cache_alias_d AFTER DELETE ON catalogo_tarjeta_alias FOR EACH ROW CALL actualizar_cache_apartado('catalog')$$
CREATE TRIGGER cache_fondo_i AFTER INSERT ON usuario_fondo FOR EACH ROW CALL actualizar_cache_apartado('profile')$$
CREATE TRIGGER cache_fondo_u AFTER UPDATE ON usuario_fondo FOR EACH ROW CALL actualizar_cache_apartado('profile')$$
CREATE TRIGGER cache_fondo_d AFTER DELETE ON usuario_fondo FOR EACH ROW CALL actualizar_cache_apartado('profile')$$

CREATE TRIGGER cache_tarea_i AFTER INSERT ON momentum_tarea FOR EACH ROW CALL actualizar_cache_apartado('momentum')$$
CREATE TRIGGER cache_tarea_u AFTER UPDATE ON momentum_tarea FOR EACH ROW CALL actualizar_cache_apartado('momentum')$$
CREATE TRIGGER cache_tarea_d AFTER DELETE ON momentum_tarea FOR EACH ROW CALL actualizar_cache_apartado('momentum')$$
CREATE TRIGGER cache_estado_i AFTER INSERT ON momentum_estado FOR EACH ROW CALL actualizar_cache_apartado('momentum')$$
CREATE TRIGGER cache_estado_u AFTER UPDATE ON momentum_estado FOR EACH ROW CALL actualizar_cache_apartado('momentum')$$
CREATE TRIGGER cache_estado_d AFTER DELETE ON momentum_estado FOR EACH ROW CALL actualizar_cache_apartado('momentum')$$
CREATE TRIGGER cache_habitos_i AFTER INSERT ON momentum_habitos FOR EACH ROW CALL actualizar_cache_apartado('momentum')$$
CREATE TRIGGER cache_habitos_u AFTER UPDATE ON momentum_habitos FOR EACH ROW CALL actualizar_cache_apartado('momentum')$$
CREATE TRIGGER cache_habitos_d AFTER DELETE ON momentum_habitos FOR EACH ROW CALL actualizar_cache_apartado('momentum')$$
CREATE TRIGGER cache_momentum_catalogo_i AFTER INSERT ON momentum_catalogo FOR EACH ROW CALL actualizar_cache_apartado('momentum')$$
CREATE TRIGGER cache_momentum_catalogo_u AFTER UPDATE ON momentum_catalogo FOR EACH ROW CALL actualizar_cache_apartado('momentum')$$
CREATE TRIGGER cache_momentum_catalogo_d AFTER DELETE ON momentum_catalogo FOR EACH ROW CALL actualizar_cache_apartado('momentum')$$

CREATE TRIGGER cache_alm_espacio_i AFTER INSERT ON alm_espacio FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_espacio_u AFTER UPDATE ON alm_espacio FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_espacio_d AFTER DELETE ON alm_espacio FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_carpeta_i AFTER INSERT ON alm_carpeta FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_carpeta_u AFTER UPDATE ON alm_carpeta FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_carpeta_d AFTER DELETE ON alm_carpeta FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_blob_i AFTER INSERT ON alm_blob FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_blob_u AFTER UPDATE ON alm_blob FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_blob_d AFTER DELETE ON alm_blob FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_archivo_i AFTER INSERT ON alm_archivo FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_archivo_u AFTER UPDATE ON alm_archivo FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_archivo_d AFTER DELETE ON alm_archivo FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_album_i AFTER INSERT ON alm_album FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_album_u AFTER UPDATE ON alm_album FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_album_d AFTER DELETE ON alm_album FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_relacion_i AFTER INSERT ON alm_album_archivo FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_relacion_u AFTER UPDATE ON alm_album_archivo FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_relacion_d AFTER DELETE ON alm_album_archivo FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_enlace_i AFTER INSERT ON alm_enlace FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_enlace_u AFTER UPDATE ON alm_enlace FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_enlace_d AFTER DELETE ON alm_enlace FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_dispositivo_i AFTER INSERT ON alm_dispositivo FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_dispositivo_u AFTER UPDATE ON alm_dispositivo FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_dispositivo_d AFTER DELETE ON alm_dispositivo FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_respaldo_i AFTER INSERT ON alm_respaldo FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_respaldo_u AFTER UPDATE ON alm_respaldo FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_respaldo_d AFTER DELETE ON alm_respaldo FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_transferencia_i AFTER INSERT ON alm_transferencia FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_transferencia_u AFTER UPDATE ON alm_transferencia FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
CREATE TRIGGER cache_alm_transferencia_d AFTER DELETE ON alm_transferencia FOR EACH ROW CALL actualizar_cache_apartado('storage')$$
DELIMITER ;
