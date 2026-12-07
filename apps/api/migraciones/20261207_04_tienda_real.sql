-- Tienda con dinero real (apagada hasta tener cuentas de Google Play y App
-- Store). Cada compra se guarda con el recibo ya validado en el servidor; la
-- misma transacción no se acredita dos veces y un reembolso la revierte.

CREATE TABLE compras (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  jugador uuid NOT NULL REFERENCES jugadores (id) ON DELETE RESTRICT,
  tienda text NOT NULL CHECK (tienda IN ('google', 'apple')),
  producto text NOT NULL CHECK (producto ~ '^[a-z0-9-]{2,40}$'),
  -- orderId de Google o transactionId de Apple.
  transaccion text NOT NULL CHECK (char_length(transaccion) BETWEEN 1 AND 200),
  -- Precio total cobrado (IVA incluido), en pesos colombianos.
  precio_cop integer NOT NULL CHECK (precio_cop > 0),
  prueba boolean NOT NULL DEFAULT false,
  estado text NOT NULL DEFAULT 'pagada' CHECK (estado IN ('pagada', 'reembolsada')),
  creada timestamptz NOT NULL DEFAULT now(),
  reembolsada timestamptz,
  UNIQUE (tienda, transaccion)
);
CREATE INDEX compras_jugador ON compras (jugador, creada DESC);

-- Lo que una compra da y no son monedas ni objetos: quitar anuncios, pase.
CREATE TABLE derechos (
  jugador uuid NOT NULL REFERENCES jugadores (id) ON DELETE CASCADE,
  derecho text NOT NULL CHECK (derecho ~ '^[a-zA-Z0-9:-]{2,60}$'),
  hasta timestamptz,
  compra uuid REFERENCES compras (id),
  PRIMARY KEY (jugador, derecho)
);

ALTER TABLE compras ENABLE ROW LEVEL SECURITY;
ALTER TABLE derechos ENABLE ROW LEVEL SECURITY;

-- Solo tacazo_monedas registra compras y reembolsos.
GRANT SELECT, INSERT ON compras TO tacazo_monedas;
GRANT UPDATE (estado, reembolsada) ON compras TO tacazo_monedas;
GRANT SELECT, INSERT, UPDATE, DELETE ON derechos TO tacazo_monedas;
GRANT DELETE ON inventario TO tacazo_monedas;
CREATE POLICY compras_monedas ON compras FOR ALL TO tacazo_monedas USING (true) WITH CHECK (true);
CREATE POLICY derechos_monedas ON derechos FOR ALL TO tacazo_monedas USING (true) WITH CHECK (true);

-- Cada jugador ve sus compras y derechos.
GRANT SELECT ON compras, derechos TO tacazo_api;
CREATE POLICY compras_propias ON compras FOR SELECT TO tacazo_api USING (jugador = jugador_actual());
CREATE POLICY derechos_propios ON derechos FOR SELECT TO tacazo_api USING (jugador = jugador_actual());

-- Al borrar la cuenta los derechos se van; las compras quedan por contabilidad.
GRANT SELECT, DELETE ON derechos TO tacazo_cuentas;
CREATE POLICY derechos_cuentas ON derechos FOR ALL TO tacazo_cuentas USING (true) WITH CHECK (true);

ALTER TABLE movimientos DROP CONSTRAINT movimientos_tipo_check;
ALTER TABLE movimientos ADD CONSTRAINT movimientos_tipo_check
  CHECK (tipo IN ('bienvenida', 'diario', 'entrada', 'premio', 'devolucion', 'anuncio', 'compra', 'ajuste',
                  'evento', 'logro', 'real', 'reembolso'));
