-- Reportes por chat ofensivo, y movimientos de monedas por eventos y logros.

ALTER TABLE reportes DROP CONSTRAINT reportes_motivo_check;
ALTER TABLE reportes ADD CONSTRAINT reportes_motivo_check
  CHECK (motivo IN ('trampa', 'nombre', 'abandono', 'chat', 'otro'));

ALTER TABLE movimientos DROP CONSTRAINT movimientos_tipo_check;
ALTER TABLE movimientos ADD CONSTRAINT movimientos_tipo_check
  CHECK (tipo IN ('bienvenida', 'diario', 'entrada', 'premio', 'devolucion', 'anuncio', 'compra', 'ajuste',
                  'evento', 'logro'));
