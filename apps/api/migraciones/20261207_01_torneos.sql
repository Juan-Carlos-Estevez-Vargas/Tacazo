-- Torneos de eliminación directa de 8 o 16 jugadores. El servidor de partidas
-- los arma en memoria y, al terminar, guarda aquí el cuadro y quién ganó.
-- Las entradas y premios van por el libro de monedas con claves
-- `entrada:torneo-<id>:<jugador>` y `premio:torneo-<id>` (idempotentes).

CREATE TABLE torneos (
  id text PRIMARY KEY CHECK (id ~ '^[A-Za-z0-9_-]{6,40}$'),
  modo text NOT NULL,
  formato text NOT NULL,
  tamano integer NOT NULL CHECK (tamano IN (8, 16)),
  entrada integer NOT NULL CHECK (entrada >= 0),
  jugadores uuid[] NOT NULL,
  cuadro jsonb NOT NULL,
  campeon uuid REFERENCES jugadores (id),
  subcampeon uuid REFERENCES jugadores (id),
  empezado timestamptz NOT NULL,
  terminado timestamptz NOT NULL DEFAULT now(),
  CHECK (cardinality(jugadores) = tamano)
);
CREATE INDEX torneos_terminado ON torneos (terminado DESC);

ALTER TABLE torneos ENABLE ROW LEVEL SECURITY;

-- El servidor de partidas los guarda; nadie los edita.
GRANT SELECT, INSERT ON torneos TO tacazo_partidas;
CREATE POLICY torneos_partidas ON torneos FOR ALL TO tacazo_partidas USING (true) WITH CHECK (true);

-- Cada jugador ve los torneos donde jugó.
GRANT SELECT ON torneos TO tacazo_api;
CREATE POLICY torneos_propios ON torneos FOR SELECT TO tacazo_api USING (jugador_actual() = ANY (jugadores));

-- Moderación los ve todos.
GRANT SELECT ON torneos TO tacazo_moderacion;
CREATE POLICY torneos_moderacion ON torneos FOR SELECT TO tacazo_moderacion USING (true);
