-- Temporadas, amigos por código, clubes y repeticiones compartidas.

-- ---------- Temporadas ----------
-- Cada trimestre se guarda la tabla final de cada modo y los ratings se
-- acercan a 1500 (reinicio suave). El trabajo nocturno lo hace solo.
CREATE TABLE temporadas (
  id text PRIMARY KEY CHECK (id ~ '^\d{4}-T[1-4]$'),
  cerrada timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ratings_temporada (
  temporada text NOT NULL REFERENCES temporadas (id),
  jugador uuid NOT NULL REFERENCES jugadores (id) ON DELETE CASCADE,
  modo text NOT NULL,
  visible integer NOT NULL,
  partidas integer NOT NULL,
  puesto integer NOT NULL,
  PRIMARY KEY (temporada, modo, jugador)
);
CREATE INDEX ratings_temporada_jugador ON ratings_temporada (jugador);

ALTER TABLE temporadas ENABLE ROW LEVEL SECURITY;
ALTER TABLE ratings_temporada ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON temporadas, ratings_temporada TO tacazo_api;
CREATE POLICY temporadas_leer ON temporadas FOR SELECT TO tacazo_api USING (true);
CREATE POLICY ratings_temporada_leer ON ratings_temporada FOR SELECT TO tacazo_api USING (true);
GRANT SELECT, INSERT ON temporadas, ratings_temporada TO tacazo_partidas;
CREATE POLICY temporadas_partidas ON temporadas FOR ALL TO tacazo_partidas USING (true) WITH CHECK (true);
CREATE POLICY ratings_temporada_partidas ON ratings_temporada FOR ALL TO tacazo_partidas
  USING (true) WITH CHECK (true);
GRANT SELECT, DELETE ON ratings_temporada TO tacazo_cuentas;
CREATE POLICY ratings_temporada_cuentas ON ratings_temporada FOR ALL TO tacazo_cuentas USING (true) WITH CHECK (true);

-- ---------- Amigos ----------
-- Código público para agregar amigos sin mostrar el id.
ALTER TABLE jugadores ADD COLUMN codigo text UNIQUE
  DEFAULT upper(substr(md5(gen_random_uuid()::text), 1, 8)) CHECK (codigo ~ '^[0-9A-F]{8}$');
UPDATE jugadores SET codigo = upper(substr(md5(gen_random_uuid()::text), 1, 8)) WHERE codigo IS NULL;
ALTER TABLE jugadores ALTER COLUMN codigo SET NOT NULL;
GRANT SELECT (codigo) ON jugadores TO tacazo_api;

CREATE TABLE solicitudes_amistad (
  de uuid NOT NULL REFERENCES jugadores (id) ON DELETE CASCADE,
  para uuid NOT NULL REFERENCES jugadores (id) ON DELETE CASCADE,
  creada timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (de, para),
  CHECK (de <> para)
);
CREATE INDEX solicitudes_para ON solicitudes_amistad (para);

ALTER TABLE solicitudes_amistad ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, DELETE ON solicitudes_amistad TO tacazo_api;
CREATE POLICY solicitudes_ver ON solicitudes_amistad FOR SELECT TO tacazo_api
  USING (jugador_actual() IN (de, para));
CREATE POLICY solicitudes_mandar ON solicitudes_amistad FOR INSERT TO tacazo_api
  WITH CHECK (de = jugador_actual());
CREATE POLICY solicitudes_borrar ON solicitudes_amistad FOR DELETE TO tacazo_api
  USING (jugador_actual() IN (de, para));
GRANT SELECT, DELETE ON solicitudes_amistad TO tacazo_cuentas;
CREATE POLICY solicitudes_cuentas ON solicitudes_amistad FOR ALL TO tacazo_cuentas USING (true) WITH CHECK (true);

-- Una amistad solo se crea aceptando la solicitud del otro.
DROP POLICY amistades_propias ON amistades;
CREATE POLICY amistades_ver ON amistades FOR SELECT TO tacazo_api USING (jugador_actual() IN (a, b));
CREATE POLICY amistades_borrar ON amistades FOR DELETE TO tacazo_api USING (jugador_actual() IN (a, b));
CREATE POLICY amistades_aceptar ON amistades FOR INSERT TO tacazo_api
  WITH CHECK (
    jugador_actual() IN (a, b)
    AND EXISTS (
      SELECT 1 FROM solicitudes_amistad s
      WHERE s.para = jugador_actual() AND s.de = CASE WHEN a = jugador_actual() THEN b ELSE a END
    )
  );

-- ---------- Clubes ----------
CREATE TABLE clubes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre text NOT NULL CHECK (char_length(nombre) BETWEEN 3 AND 24),
  codigo text NOT NULL UNIQUE DEFAULT upper(substr(md5(gen_random_uuid()::text), 1, 6))
    CHECK (codigo ~ '^[0-9A-F]{6}$'),
  dueno uuid REFERENCES jugadores (id) ON DELETE SET NULL,
  creado timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX clubes_nombre ON clubes (lower(nombre));

-- Un jugador está en un club a la vez.
CREATE TABLE club_miembros (
  jugador uuid PRIMARY KEY REFERENCES jugadores (id) ON DELETE CASCADE,
  club uuid NOT NULL REFERENCES clubes (id) ON DELETE CASCADE,
  unido timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX club_miembros_club ON club_miembros (club);

ALTER TABLE clubes ENABLE ROW LEVEL SECURITY;
ALTER TABLE club_miembros ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, DELETE ON clubes TO tacazo_api;
GRANT UPDATE (dueno) ON clubes TO tacazo_api;
CREATE POLICY clubes_leer ON clubes FOR SELECT TO tacazo_api USING (true);
CREATE POLICY clubes_crear ON clubes FOR INSERT TO tacazo_api WITH CHECK (dueno = jugador_actual());
-- El dueño puede pasar el club a otro miembro o cerrarlo.
CREATE POLICY clubes_ceder ON clubes FOR UPDATE TO tacazo_api
  USING (dueno = jugador_actual())
  WITH CHECK (dueno IS NULL OR EXISTS (SELECT 1 FROM club_miembros m WHERE m.club = id AND m.jugador = dueno));
CREATE POLICY clubes_cerrar ON clubes FOR DELETE TO tacazo_api USING (dueno = jugador_actual());
GRANT SELECT, INSERT, DELETE ON club_miembros TO tacazo_api;
CREATE POLICY miembros_leer ON club_miembros FOR SELECT TO tacazo_api USING (true);
CREATE POLICY miembros_unirse ON club_miembros FOR INSERT TO tacazo_api WITH CHECK (jugador = jugador_actual());
CREATE POLICY miembros_salir ON club_miembros FOR DELETE TO tacazo_api USING (jugador = jugador_actual());
GRANT SELECT, DELETE ON club_miembros TO tacazo_cuentas;
CREATE POLICY miembros_cuentas ON club_miembros FOR ALL TO tacazo_cuentas USING (true) WITH CHECK (true);
GRANT SELECT ON clubes, club_miembros TO tacazo_moderacion;
CREATE POLICY clubes_moderacion ON clubes FOR SELECT TO tacazo_moderacion USING (true);
CREATE POLICY miembros_moderacion ON club_miembros FOR SELECT TO tacazo_moderacion USING (true);

-- ---------- Repeticiones compartidas ----------
-- Quien jugó una partida puede hacerla pública para compartir el enlace.
ALTER TABLE partidas ADD COLUMN compartida boolean NOT NULL DEFAULT false;
GRANT UPDATE (compartida) ON partidas TO tacazo_api;
CREATE POLICY partidas_compartir ON partidas FOR UPDATE TO tacazo_api
  USING (jugador_actual() IN (jugador_a, jugador_b))
  WITH CHECK (jugador_actual() IN (jugador_a, jugador_b));
CREATE POLICY partidas_compartidas ON partidas FOR SELECT TO tacazo_api USING (compartida);

-- Al borrar una cuenta: fuera de su club, sus solicitudes y, si era dueño, el club queda sin dueño.
GRANT SELECT ON clubes TO tacazo_cuentas;
GRANT UPDATE (dueno) ON clubes TO tacazo_cuentas;
CREATE POLICY clubes_cuentas ON clubes FOR ALL TO tacazo_cuentas USING (true) WITH CHECK (true);
