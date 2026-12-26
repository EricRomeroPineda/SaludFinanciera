-- Aplicar una sola vez, despues de 041, con respaldo y la aplicacion detenida.
-- Los meses calendario siguen la zona horaria de MySQL.
CREATE TABLE finanza_historial (
  revision BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  entidad VARCHAR(24) CHARACTER SET ascii NOT NULL,
  id_registro INT UNSIGNED NOT NULL,
  registrado DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  datos JSON NULL,
  KEY ix_finanza_historial_corte (entidad, id_registro, registrado, revision)
) ENGINE=InnoDB;

CREATE TABLE finanza_corte_config (
  id_usuario INT UNSIGNED NOT NULL PRIMARY KEY,
  inicio DATETIME(6) NOT NULL,
  CONSTRAINT fk_corte_config_usuario FOREIGN KEY (id_usuario) REFERENCES usuario(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE finanza_corte_mensual (
  id_usuario INT UNSIGNED NOT NULL,
  periodo CHAR(7) CHARACTER SET ascii NOT NULL,
  datos JSON NOT NULL,
  creado TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id_usuario, periodo),
  CONSTRAINT fk_corte_usuario FOREIGN KEY (id_usuario) REFERENCES usuario(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Una representacion comun evita diferencias entre la carga inicial y los triggers.
CREATE VIEW finanza_estado_actual AS
SELECT 'account' AS entidad, id AS id_registro,
  JSON_OBJECT('id', id, 'userId', id_usuario, 'name', nombre, 'type', tipo,
    'total', CAST(total AS CHAR), 'available', CAST(disponible AS CHAR), 'statementDate', fecha_corte,
    'paymentDueDate', fecha_limite_pago, 'paymentToAvoidInterest', CAST(pago_para_no_generar_intereses AS CHAR),
    'confirmedPaymentDueDate', fecha_pago_confirmado, 'confirmedPaymentAmount', CAST(monto_pago_confirmado AS CHAR),
    'depositDetails', datos_deposito) AS datos FROM cuenta
UNION ALL
SELECT 'plan', id, JSON_OBJECT('id', id, 'userId', id_usuario, 'name', nombre,
  'goal', CAST(meta AS CHAR), 'saved', CAST(monetizado AS CHAR), 'visible', mostrar, 'periodUnit', unidad_periodo,
  'contribution', CAST(aportacion_periodo AS CHAR), 'contributionDay', dia_aportacion,
  'scheduleEnabled', programado, 'intervalDays', intervalo_dias, 'annualDate', fecha_aportacion_anual,
  'startDate', fecha_inicio, 'depositDetails', datos_deposito) FROM plan_futuro
UNION ALL
SELECT 'subscription', id, JSON_OBJECT('id', id, 'userId', id_usuario, 'name', nombre,
  'cost', CAST(costo AS CHAR), 'frequency', frecuencia, 'type', tipo, 'monthlyCost', CAST(costo_mensual AS CHAR),
  'monetized', CAST(monetizado AS CHAR), 'billingDay', dia_cobro, 'paymentType', tipo_pago,
  'status', estatus, 'startDate', fecha_inicio, 'depositDetails', datos_deposito) FROM suscripciones
UNION ALL
SELECT 'loan', id, JSON_OBJECT('id', id, 'userId', id_usuario, 'name', persona, 'type', tipo,
  'amount', CAST(monto AS CHAR), 'startDate', fecha_inicio, 'dueDate', fecha_compromiso,
  'accountId', id_cuenta, 'previous', anterior, 'notes', notas) FROM prestamo
UNION ALL
SELECT 'movement', id, JSON_OBJECT('id', id, 'userId', id_usuario, 'recipientId', id_usuario_destino,
  'amount', CAST(monto AS CHAR), 'description', descripcion, 'date', fecha, 'categoryId', id_categoria,
  'planId', id_plan_futuro, 'subscriptionId', id_suscripcion,
  'originAccountId', id_cuenta_origen, 'destinationAccountId', id_cuenta_destino,
  'loanId', id_prestamo, 'loanKind', clase_prestamo, 'familyArchive', archivo_familiar) FROM movimiento
UNION ALL
SELECT 'category', id, JSON_OBJECT('id', id, 'userId', id_usuario, 'name', nombre, 'type', tipo) FROM categorias
UNION ALL
SELECT 'budget', id_movimiento, JSON_OBJECT('movementId', id_movimiento,
  'needs', necesidades, 'wants', gustos, 'savings', ahorro) FROM movimiento_presupuesto;

DELIMITER $$
CREATE PROCEDURE registrar_historial_financiero(IN clase VARCHAR(24), IN registro INT UNSIGNED)
BEGIN
  DECLARE contenido JSON DEFAULT NULL;
  SET contenido = (SELECT datos FROM finanza_estado_actual WHERE entidad = clase AND id_registro = registro);
  INSERT INTO finanza_historial (entidad, id_registro, datos) VALUES (clase, registro, contenido);
END$$

CREATE TRIGGER cierre_cuenta_i AFTER INSERT ON cuenta FOR EACH ROW CALL registrar_historial_financiero('account', NEW.id)$$
CREATE TRIGGER cierre_cuenta_u AFTER UPDATE ON cuenta FOR EACH ROW CALL registrar_historial_financiero('account', NEW.id)$$
CREATE TRIGGER cierre_cuenta_d AFTER DELETE ON cuenta FOR EACH ROW CALL registrar_historial_financiero('account', OLD.id)$$
CREATE TRIGGER cierre_plan_i AFTER INSERT ON plan_futuro FOR EACH ROW CALL registrar_historial_financiero('plan', NEW.id)$$
CREATE TRIGGER cierre_plan_u AFTER UPDATE ON plan_futuro FOR EACH ROW CALL registrar_historial_financiero('plan', NEW.id)$$
CREATE TRIGGER cierre_plan_d AFTER DELETE ON plan_futuro FOR EACH ROW CALL registrar_historial_financiero('plan', OLD.id)$$
CREATE TRIGGER cierre_sub_i AFTER INSERT ON suscripciones FOR EACH ROW CALL registrar_historial_financiero('subscription', NEW.id)$$
CREATE TRIGGER cierre_sub_u AFTER UPDATE ON suscripciones FOR EACH ROW CALL registrar_historial_financiero('subscription', NEW.id)$$
CREATE TRIGGER cierre_sub_d AFTER DELETE ON suscripciones FOR EACH ROW CALL registrar_historial_financiero('subscription', OLD.id)$$
CREATE TRIGGER cierre_prestamo_i AFTER INSERT ON prestamo FOR EACH ROW CALL registrar_historial_financiero('loan', NEW.id)$$
CREATE TRIGGER cierre_prestamo_u AFTER UPDATE ON prestamo FOR EACH ROW CALL registrar_historial_financiero('loan', NEW.id)$$
CREATE TRIGGER cierre_prestamo_d AFTER DELETE ON prestamo FOR EACH ROW CALL registrar_historial_financiero('loan', OLD.id)$$
CREATE TRIGGER cierre_mov_i AFTER INSERT ON movimiento FOR EACH ROW CALL registrar_historial_financiero('movement', NEW.id)$$
CREATE TRIGGER cierre_mov_u AFTER UPDATE ON movimiento FOR EACH ROW CALL registrar_historial_financiero('movement', NEW.id)$$
CREATE TRIGGER cierre_mov_d AFTER DELETE ON movimiento FOR EACH ROW CALL registrar_historial_financiero('movement', OLD.id)$$
CREATE TRIGGER cierre_cat_i AFTER INSERT ON categorias FOR EACH ROW CALL registrar_historial_financiero('category', NEW.id)$$
CREATE TRIGGER cierre_cat_u AFTER UPDATE ON categorias FOR EACH ROW CALL registrar_historial_financiero('category', NEW.id)$$
CREATE TRIGGER cierre_cat_d AFTER DELETE ON categorias FOR EACH ROW CALL registrar_historial_financiero('category', OLD.id)$$
CREATE TRIGGER cierre_pres_i AFTER INSERT ON movimiento_presupuesto FOR EACH ROW CALL registrar_historial_financiero('budget', NEW.id_movimiento)$$
CREATE TRIGGER cierre_pres_u AFTER UPDATE ON movimiento_presupuesto FOR EACH ROW CALL registrar_historial_financiero('budget', NEW.id_movimiento)$$
CREATE TRIGGER cierre_pres_d AFTER DELETE ON movimiento_presupuesto FOR EACH ROW CALL registrar_historial_financiero('budget', OLD.id_movimiento)$$
CREATE TRIGGER cierre_usuario_i AFTER INSERT ON usuario FOR EACH ROW
  INSERT INTO finanza_corte_config (id_usuario, inicio) VALUES (NEW.id, CURRENT_TIMESTAMP(6))$$
DELIMITER ;

START TRANSACTION;
INSERT INTO finanza_historial (entidad, id_registro, datos)
  SELECT entidad, id_registro, datos FROM finanza_estado_actual;
INSERT INTO finanza_corte_config (id_usuario, inicio) SELECT id, CURRENT_TIMESTAMP(6) FROM usuario;
COMMIT;
