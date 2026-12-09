ALTER TABLE calendario_whatsapp_envio
  ADD COLUMN clave_destinatario VARCHAR(15) CHARACTER SET ascii NOT NULL DEFAULT '';

UPDATE calendario_whatsapp_envio
SET clave_destinatario = COALESCE(destinatario, '')
WHERE evento LIKE 'collection-loan-%';

ALTER TABLE calendario_whatsapp_envio
  DROP INDEX uq_calendario_whatsapp_evento,
  ADD UNIQUE KEY uq_calendario_whatsapp_evento (id_usuario, fecha, evento, clave_destinatario);
