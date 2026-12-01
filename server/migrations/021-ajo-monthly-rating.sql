CREATE TABLE ajo_evaluacion_mensual (
  id_usuario INT UNSIGNED NOT NULL,
  mes DATE NOT NULL,
  calificacion TINYINT UNSIGNED NULL,
  ingresos DECIMAL(15,2) NOT NULL,
  gastos DECIMAL(15,2) NOT NULL,
  fecha_evaluacion TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id_usuario, mes),
  CONSTRAINT fk_ajo_evaluacion_usuario FOREIGN KEY (id_usuario)
    REFERENCES usuario(id) ON DELETE CASCADE
) ENGINE=InnoDB;
