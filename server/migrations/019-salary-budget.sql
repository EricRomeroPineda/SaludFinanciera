CREATE TABLE movimiento_presupuesto (
  id_movimiento INT UNSIGNED NOT NULL,
  necesidades DECIMAL(5,2) NOT NULL,
  gustos DECIMAL(5,2) NOT NULL,
  ahorro DECIMAL(5,2) NOT NULL,
  PRIMARY KEY (id_movimiento),
  CONSTRAINT fk_presupuesto_movimiento FOREIGN KEY (id_movimiento)
    REFERENCES movimiento(id) ON DELETE CASCADE,
  CONSTRAINT chk_presupuesto_porcentajes CHECK (
    necesidades BETWEEN 0 AND 100 AND gustos BETWEEN 0 AND 100
    AND ahorro BETWEEN 0 AND 100 AND necesidades + gustos + ahorro = 100
  )
) ENGINE=InnoDB;
