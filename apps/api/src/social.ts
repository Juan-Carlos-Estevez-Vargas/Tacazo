/**
 * Temporadas, amigos, clubes y repeticiones compartidas. Todo lo que hace un
 * jugador corre con su sesión (`tacazo_api`, seguridad por fila); el cierre de
 * temporada lo hace el trabajo nocturno con `tacazo_partidas`.
 */
import type { Consulta } from "./db.js";
import { MODOS } from "./ranking.js";

// ---------- Temporadas ----------

/** Temporada trimestral de una fecha (hora de Colombia): `2027-T1`. */
export function temporadaDe(ms: number): string {
  const d = new Date(ms - 5 * 3_600_000);
  return `${d.getUTCFullYear()}-T${Math.floor(d.getUTCMonth() / 3) + 1}`;
}

/** La temporada anterior a otra (`2027-T1` → `2026-T4`). */
export function temporadaAnterior(id: string): string {
  const [a, t] = id.split("-T").map(Number) as [number, number];
  return t === 1 ? `${a - 1}-T4` : `${a}-T${t - 1}`;
}

/** Reinicio suave: el rating se acerca a la mitad hacia 1500 y la incertidumbre sube. */
export const reinicioSuave = (r: number, rd: number) => ({
  r: 1500 + (r - 1500) / 2,
  rd: Math.min(350, rd + 80),
});

/**
 * Si empezó una temporada nueva, guarda la tabla final de la anterior y aplica
 * el reinicio suave. Correrlo varias veces no cambia nada: la temporada
 * cerrada queda anotada. La primera vez (sin temporadas) solo anota la anterior
 * como punto de partida, sin tocar ratings. Devuelve la temporada cerrada o null.
 */
export async function cerrarTemporadaSiToca(c: Consulta, ahora: number, minimo = 10): Promise<string | null> {
  const anterior = temporadaAnterior(temporadaDe(ahora));
  const { rows: ya } = await c.query<{ id: string }>("SELECT id FROM temporadas ORDER BY id DESC LIMIT 1");
  if (ya[0] && ya[0].id >= anterior) return null;
  await c.query("INSERT INTO temporadas (id) VALUES ($1)", [anterior]);
  if (!ya[0]) return null;
  await c.query(
    `INSERT INTO ratings_temporada (temporada, jugador, modo, visible, partidas, puesto)
     SELECT $1, jugador, modo, visible, partidas,
            rank() OVER (PARTITION BY modo ORDER BY visible DESC)::integer
     FROM ratings WHERE partidas >= $2`,
    [anterior, minimo],
  );
  // Lo mismo que reinicioSuave, en SQL para no leer fila por fila.
  await c.query(
    `UPDATE ratings SET r = 1500 + (r - 1500) / 2, rd = least(350, rd + 80), actualizado = now()
     WHERE partidas > 0`,
  );
  return anterior;
}

export async function temporadas(c: Consulta, jugador: string | null) {
  const { rows } = await c.query<{ id: string; cerrada: string }>(
    "SELECT id, cerrada FROM temporadas ORDER BY id DESC LIMIT 12",
  );
  const mias = jugador
    ? (
        await c.query<{ temporada: string; modo: string; visible: number; puesto: number }>(
          "SELECT temporada, modo, visible, puesto FROM ratings_temporada WHERE jugador = $1",
          [jugador],
        )
      ).rows
    : [];
  return rows.map((t) => ({ ...t, mias: mias.filter((m) => m.temporada === t.id) }));
}

export async function tablaTemporada(c: Consulta, temporada: string, modo: string) {
  if (!(MODOS as readonly string[]).includes(modo)) throw new Error("Modo inválido");
  const { rows } = await c.query(
    `SELECT t.puesto, t.visible, t.partidas, j.nombre, j.pais
     FROM ratings_temporada t JOIN jugadores j ON j.id = t.jugador
     WHERE t.temporada = $1 AND t.modo = $2 ORDER BY t.puesto, j.id LIMIT 100`,
    [temporada, modo],
  );
  return rows;
}

// ---------- Amigos ----------

export async function amigos(c: Consulta, yo: string) {
  const { rows: lista } = await c.query<{ codigo: string; nombre: string; pais: string | null }>(
    `SELECT j.codigo, j.nombre, j.pais FROM amistades a
     JOIN jugadores j ON j.id = CASE WHEN a.a = $1 THEN a.b ELSE a.a END
     WHERE j.borrado IS NULL ORDER BY j.nombre`,
    [yo],
  );
  const { rows: recibidas } = await c.query<{ codigo: string; nombre: string }>(
    `SELECT j.codigo, j.nombre FROM solicitudes_amistad s JOIN jugadores j ON j.id = s.de
     WHERE s.para = $1 AND j.borrado IS NULL ORDER BY s.creada`,
    [yo],
  );
  const { rows: enviadas } = await c.query<{ codigo: string; nombre: string }>(
    `SELECT j.codigo, j.nombre FROM solicitudes_amistad s JOIN jugadores j ON j.id = s.para
     WHERE s.de = $1 ORDER BY s.creada`,
    [yo],
  );
  const { rows: mio } = await c.query<{ codigo: string }>("SELECT codigo FROM jugadores WHERE id = $1", [yo]);
  return { codigo: mio[0]?.codigo ?? null, amigos: lista, recibidas, enviadas };
}

async function porCodigo(c: Consulta, codigo: string): Promise<string> {
  const { rows } = await c.query<{ id: string }>(
    "SELECT id FROM jugadores WHERE codigo = $1 AND borrado IS NULL",
    [codigo.toUpperCase()],
  );
  if (!rows[0]) throw new Error("Ese código no es de ningún jugador");
  return rows[0].id;
}

/**
 * Pide amistad por código. Si el otro ya me la había pedido, quedan como amigos.
 * Devuelve "amigos" o "enviada".
 */
export async function pedirAmistad(c: Consulta, yo: string, codigo: string): Promise<"amigos" | "enviada"> {
  const otro = await porCodigo(c, codigo);
  if (otro === yo) throw new Error("Ese código es el tuyo");
  const [a, b] = yo < otro ? [yo, otro] : [otro, yo];
  const { rows: ya } = await c.query("SELECT 1 FROM amistades WHERE a = $1 AND b = $2", [a, b]);
  if (ya.length) throw new Error("Ya son amigos");
  const { rows: suya } = await c.query("SELECT 1 FROM solicitudes_amistad WHERE de = $1 AND para = $2", [
    otro,
    yo,
  ]);
  if (suya.length) {
    await c.query("INSERT INTO amistades (a, b) VALUES ($1, $2)", [a, b]);
    await c.query(
      "DELETE FROM solicitudes_amistad WHERE (de = $1 AND para = $2) OR (de = $2 AND para = $1)",
      [yo, otro],
    );
    return "amigos";
  }
  await c.query("INSERT INTO solicitudes_amistad (de, para) VALUES ($1, $2) ON CONFLICT DO NOTHING", [
    yo,
    otro,
  ]);
  return "enviada";
}

/** Quita la amistad o rechaza/cancela la solicitud con ese jugador. */
export async function quitarAmistad(c: Consulta, yo: string, codigo: string): Promise<void> {
  const otro = await porCodigo(c, codigo);
  const [a, b] = yo < otro ? [yo, otro] : [otro, yo];
  await c.query("DELETE FROM amistades WHERE a = $1 AND b = $2", [a, b]);
  await c.query("DELETE FROM solicitudes_amistad WHERE (de = $1 AND para = $2) OR (de = $2 AND para = $1)", [
    yo,
    otro,
  ]);
}

// ---------- Clubes ----------

/** Cuántos de los mejores miembros cuentan para el rating del club. */
export const MEJORES_DEL_CLUB = 5;

export async function miClub(c: Consulta, yo: string, modo = "bola8") {
  const { rows } = await c.query<{ id: string; nombre: string; codigo: string; dueno: string | null }>(
    `SELECT c.id, c.nombre, c.codigo, c.dueno FROM club_miembros m JOIN clubes c ON c.id = m.club
     WHERE m.jugador = $1`,
    [yo],
  );
  const club = rows[0];
  if (!club) return null;
  const { rows: miembros } = await c.query<{
    nombre: string;
    codigo: string;
    visible: number | null;
    yo: boolean;
  }>(
    `SELECT j.nombre, j.codigo, r.visible, j.id = $2 AS yo FROM club_miembros m
     JOIN jugadores j ON j.id = m.jugador
     LEFT JOIN ratings r ON r.jugador = j.id AND r.modo = $3
     WHERE m.club = $1 ORDER BY r.visible DESC NULLS LAST, j.nombre`,
    [club.id, yo, modo],
  );
  return { nombre: club.nombre, codigo: club.codigo, soyDueno: club.dueno === yo, miembros };
}

export async function crearClub(c: Consulta, yo: string, nombre: string) {
  const n = nombre.trim();
  if (n.length < 3 || n.length > 24) throw new Error("El nombre del club va de 3 a 24 caracteres");
  const { rows: ya } = await c.query("SELECT 1 FROM club_miembros WHERE jugador = $1", [yo]);
  if (ya.length) throw new Error("Ya estás en un club: sal primero");
  const { rows: igual } = await c.query("SELECT 1 FROM clubes WHERE lower(nombre) = lower($1)", [n]);
  if (igual.length) throw new Error("Ese nombre de club ya existe");
  const { rows } = await c.query<{ id: string; codigo: string }>(
    "INSERT INTO clubes (nombre, dueno) VALUES ($1, $2) RETURNING id, codigo",
    [n, yo],
  );
  await c.query("INSERT INTO club_miembros (jugador, club) VALUES ($1, $2)", [yo, rows[0]!.id]);
  return { codigo: rows[0]!.codigo };
}

export const MAX_MIEMBROS = 50;

export async function unirseClub(c: Consulta, yo: string, codigo: string) {
  const { rows } = await c.query<{ id: string }>("SELECT id FROM clubes WHERE codigo = $1", [
    codigo.toUpperCase(),
  ]);
  if (!rows[0]) throw new Error("Ese código no es de ningún club");
  const { rows: ya } = await c.query("SELECT 1 FROM club_miembros WHERE jugador = $1", [yo]);
  if (ya.length) throw new Error("Ya estás en un club: sal primero");
  const { rows: n } = await c.query<{ n: string }>(
    "SELECT count(*) AS n FROM club_miembros WHERE club = $1",
    [rows[0].id],
  );
  if (Number(n[0]!.n) >= MAX_MIEMBROS) throw new Error(`Este club ya tiene ${MAX_MIEMBROS} miembros`);
  await c.query("INSERT INTO club_miembros (jugador, club) VALUES ($1, $2)", [yo, rows[0].id]);
}

/**
 * Sale del club. Si era el dueño, pasa el club al miembro más antiguo; si no
 * queda nadie, el club se cierra.
 */
export async function salirClub(c: Consulta, yo: string): Promise<void> {
  const { rows } = await c.query<{ club: string; dueno: string | null }>(
    "SELECT m.club, c.dueno FROM club_miembros m JOIN clubes c ON c.id = m.club WHERE m.jugador = $1",
    [yo],
  );
  const r = rows[0];
  if (!r) return;
  if (r.dueno === yo) {
    const { rows: otro } = await c.query<{ jugador: string }>(
      "SELECT jugador FROM club_miembros WHERE club = $1 AND jugador <> $2 ORDER BY unido LIMIT 1",
      [r.club, yo],
    );
    if (otro[0]) await c.query("UPDATE clubes SET dueno = $2 WHERE id = $1", [r.club, otro[0].jugador]);
    else {
      await c.query("DELETE FROM clubes WHERE id = $1", [r.club]);
      return;
    }
  }
  await c.query("DELETE FROM club_miembros WHERE jugador = $1", [yo]);
}

/** Clubes por el promedio de sus mejores miembros en un modo. */
export async function tablaClubes(c: Consulta, modo: string) {
  if (!(MODOS as readonly string[]).includes(modo)) throw new Error("Modo inválido");
  const { rows } = await c.query(
    `WITH puestos AS (
       SELECT m.club, r.visible, row_number() OVER (PARTITION BY m.club ORDER BY r.visible DESC) AS n
       FROM club_miembros m JOIN ratings r ON r.jugador = m.jugador AND r.modo = $1
     )
     SELECT c.nombre, c.codigo, round(avg(p.visible))::integer AS rating,
            (SELECT count(*) FROM club_miembros x WHERE x.club = c.id)::integer AS miembros
     FROM puestos p JOIN clubes c ON c.id = p.club
     WHERE p.n <= $2
     GROUP BY c.id ORDER BY rating DESC, c.nombre LIMIT 100`,
    [modo, MEJORES_DEL_CLUB],
  );
  return rows;
}

// ---------- Repeticiones compartidas ----------

export async function compartirPartida(c: Consulta, id: string): Promise<boolean> {
  const { rows } = await c.query("UPDATE partidas SET compartida = true WHERE id = $1 RETURNING id", [id]);
  return rows.length > 0;
}

export async function repeticionCompartida(c: Consulta, id: string) {
  const { rows } = await c.query<{ modo: string; repeticion: unknown; terminada: string }>(
    // El chat queda solo para moderación: no se publica con la repetición.
    "SELECT modo, repeticion - 'chat' AS repeticion, terminada FROM partidas WHERE id = $1 AND compartida",
    [id],
  );
  return rows[0] ?? null;
}
