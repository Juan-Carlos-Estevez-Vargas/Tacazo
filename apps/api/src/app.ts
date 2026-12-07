/**
 * API HTTP de Tacazo (Fastify + Zod): invitados, cuentas, perfil, ranking,
 * reportes y apelaciones. Cada petición de un jugador corre en `comoJugador`,
 * así que la seguridad por fila de la base decide qué ve.
 *
 * Autorización: `Authorization: Bearer <token>`, con un token de invitado
 * (`inv.…`) o un JWT de Neon Auth ya vinculado a un jugador.
 */
import cors from "@fastify/cors";
import { EDADES, ENGINE_VERSION, LEGAL } from "@tacazo/core";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { z } from "zod";
import {
  crearInvitado,
  firmarInvitado,
  jugadorDeCuenta,
  leerInvitado,
  limpiarNombre,
  REGIONES,
  VIDA_INVITADO_MS,
  vincular,
  type VerificarCuenta,
  type VerificarHumano,
} from "./cuentas.js";
import {
  acreditarAnuncio,
  ANUNCIOS_POR_DIA,
  anunciosDeHoy,
  clavesAdmob,
  ENTRADA_MINIMA,
  PREMIO_ANUNCIO,
  verificarAdmob,
  type ClavesAnuncio,
} from "./anuncios.js";
import { comoJugador, comoRol, type Base } from "./db.js";
import { apelar, MOTIVOS, reportar, restricciones } from "./moderacion.js";
import {
  CATALOGO,
  cobrarDiario,
  comoMonedas,
  conseguir,
  darBienvenida,
  diarioCobrado,
  hastaManana,
  inventario,
  premioDiario,
  revisarEquipo,
  saldo,
  SaldoInsuficiente,
  SALAS,
  type Equipado,
} from "./monedas.js";
import { crearAlertas, type Alertar } from "./alertas.js";
import {
  AceptacionInvalida,
  borrarJugador,
  estadoLegal,
  exportarDatos,
  jugadorVivo,
  registrarAceptacion,
} from "./legal.js";
import { MODOS, tablaAmigos, tablaGlobal, tablaPais } from "./ranking.js";
import {
  amigos,
  compartirPartida,
  crearClub,
  miClub,
  pedirAmistad,
  quitarAmistad,
  repeticionCompartida,
  salirClub,
  tablaClubes,
  tablaTemporada,
  temporadas,
  unirseClub,
} from "./social.js";
import { eventosActivos, proximoEvento } from "./eventos.js";
import { cobrados, cobrarLogro, logroPorId, medir, progreso } from "./logros.js";
import { ReciboRechazado, type VerificadorRecibos } from "./recibos.js";
import {
  acreditar,
  catalogoReal,
  cobrarExtraPase,
  CompraInvalida,
  derechosVigentes,
  EXTRA_DIARIO_PASE,
  productoPorSku,
  reembolsar,
  type ReciboValido,
} from "./tienda.js";

export interface OpcionesApi {
  readonly base: Base;
  readonly secreto: string;
  readonly verificarCuenta: VerificarCuenta;
  /** null desactiva Turnstile (solo en desarrollo). */
  readonly verificarHumano: VerificarHumano | null;
  readonly origenes: readonly string[];
  readonly ahora?: () => number;
  /** Peticiones por minuto por IP. */
  readonly limite?: number;
  /** Claves públicas para verificar los premios de AdMob (por defecto, las de Google). */
  readonly clavesAnuncio?: ClavesAnuncio;
  /** A quién avisar de los errores 500 (por defecto, solo al log). */
  readonly alertar?: Alertar;
  /**
   * Tienda con dinero real: verificadores de recibos de Google Play y App
   * Store. Sin esto (o sin ninguno de los dos) la tienda real está cerrada.
   */
  readonly recibos?: VerificadorRecibos | undefined;
}

const Uuid = z.uuid();
const Pais = z
  .string()
  .regex(/^[A-Z]{2}$/)
  .nullable();
const Region = z.enum(REGIONES);

const Acepta = z.strictObject({
  terminos: z.string().max(20),
  privacidad: z.string().max(20),
  edad: z.enum(EDADES),
  autorizacion: z.boolean().default(false),
});

const esquemas = {
  invitado: z.strictObject({
    nombre: z.string().max(60),
    pais: Pais.default(null),
    region: Region.default("sa"),
    turnstile: z.string().max(2048).default(""),
    acepta: Acepta,
  }),
  acepta: Acepta,
  borrar: z.strictObject({ confirmar: z.literal("BORRAR") }),
  vincular: z.strictObject({ jwt: z.string().min(10).max(8192) }),
  perfil: z.strictObject({
    nombre: z.string().max(60).optional(),
    pais: Pais.optional(),
    region: Region.optional(),
  }),
  codigoAmigo: z.strictObject({ codigo: z.string().regex(/^[0-9A-Fa-f]{8}$/) }),
  club: z.strictObject({ nombre: z.string().min(3).max(24) }),
  ranking: z.strictObject({
    alcance: z.enum(["global", "pais", "amigos"]).default("global"),
    pais: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .optional(),
  }),
  reporte: z.strictObject({
    partida: Uuid,
    reportado: Uuid,
    motivo: z.enum(MOTIVOS),
    detalle: z.string().max(500).optional(),
  }),
  apelacion: z.strictObject({ texto: z.string().max(1000) }),
  equipado: z.strictObject({
    taco: z.string().max(40).optional(),
    pano: z.string().max(40).optional(),
    marco: z.string().max(40).optional(),
  }),
  objeto: z.string().regex(/^[a-z0-9_]{2,40}$/),
  compraGoogle: z.strictObject({
    sku: z.string().regex(/^tacazo_[a-z0-9_]{2,40}$/),
    token: z.string().min(10).max(4096),
  }),
  compraApple: z.strictObject({ jws: z.string().min(10).max(12_000) }),
  avisoApple: z.object({ signedPayload: z.string().min(10).max(60_000) }),
};

/** Vida del token para el servidor de partidas. */
export const SESION_JUEGO_MS = 2 * 60 * 60 * 1000;

class ErrorApi extends Error {
  constructor(
    readonly estado: number,
    readonly codigo: string,
    mensaje: string,
  ) {
    super(mensaje);
  }
}

export async function crearApi(o: OpcionesApi): Promise<FastifyInstance> {
  const ahora = o.ahora ?? Date.now;
  const clavesAnuncio = o.clavesAnuncio ?? clavesAdmob();
  const app = Fastify({ bodyLimit: 16 * 1024, logger: false, trustProxy: true });
  await app.register(cors, { origin: [...o.origenes], methods: ["GET", "POST", "PATCH", "DELETE"] });

  // Límite simple por IP y minuto.
  const cuentas = new Map<string, { n: number; desde: number }>();
  const limite = o.limite ?? 120;
  app.addHook("onRequest", async (req) => {
    const t = ahora();
    const k = req.ip;
    const x = cuentas.get(k);
    if (!x || t - x.desde > 60_000) cuentas.set(k, { n: 1, desde: t });
    else if (++x.n > limite) throw new ErrorApi(429, "limite", "Demasiadas peticiones, espera un momento");
    if (cuentas.size > 50_000) cuentas.clear();
  });

  const alertar = o.alertar ?? crearAlertas({ servicio: "api" });
  app.setErrorHandler((e: unknown, req, res) => {
    if (e instanceof ErrorApi) return res.code(e.estado).send({ error: e.codigo, mensaje: e.message });
    if (e instanceof AceptacionInvalida) return res.code(400).send({ error: "legal", mensaje: e.message });
    if (e instanceof ReciboRechazado) return res.code(402).send({ error: "recibo", mensaje: e.message });
    if (e instanceof CompraInvalida) return res.code(409).send({ error: "compra", mensaje: e.message });
    if (e instanceof SaldoInsuficiente) return res.code(409).send({ error: "saldo", mensaje: e.message });
    if (e instanceof z.ZodError) return res.code(400).send({ error: "datos", mensaje: "Datos inválidos" });
    const err = e as { statusCode?: number; message?: string };
    if (err.statusCode && err.statusCode < 500)
      return res.code(err.statusCode).send({ error: "peticion", mensaje: "Petición inválida" });
    const msg = err.message ?? "";
    // Errores de reglas del negocio (lanzados a propósito) son 409.
    if (/^(Ya |Esta |Este |Ese |Cuéntanos|Motivo|Se desbloquea|El nombre|Modo inválido)/.test(msg))
      return res.code(409).send({ error: "regla", mensaje: msg });
    if (/row-level security|violates foreign key/.test(msg))
      return res.code(403).send({ error: "permiso", mensaje: "No puedes hacer eso" });
    alertar(`${req.method} ${req.routeOptions.url ?? "?"}`, e);
    return res.code(500).send({ error: "interno", mensaje: "Algo falló de nuestro lado" });
  });

  const bearer = (req: FastifyRequest) => {
    const h = req.headers.authorization;
    return h?.startsWith("Bearer ") ? h.slice(7).trim() : null;
  };

  /** Jugador de la petición, o error 401. */
  async function quien(req: FastifyRequest): Promise<string> {
    const t = bearer(req);
    if (!t) throw new ErrorApi(401, "sesion", "Falta la sesión");
    if (t.startsWith("inv.")) {
      const j = leerInvitado(t, o.secreto, ahora());
      if (!j || !(await jugadorVivo(o.base, j)))
        throw new ErrorApi(401, "sesion", "Sesión inválida o vencida");
      return j;
    }
    const cuenta = await o.verificarCuenta(t);
    if (!cuenta || cuenta.bloqueada) throw new ErrorApi(401, "sesion", "Sesión inválida o vencida");
    const j = await jugadorDeCuenta(o.base, cuenta.sub);
    if (!j) throw new ErrorApi(401, "sin_vincular", "Esta cuenta todavía no tiene jugador");
    return j;
  }

  const tokenInvitado = (j: string) => firmarInvitado(j, ahora() + VIDA_INVITADO_MS, o.secreto);

  // Salud real: si la base no responde, 503 para que el monitor avise.
  app.get("/salud", async (_req, res) => {
    const t = Date.now();
    try {
      await o.base.query("SELECT 1");
    } catch (e) {
      alertar("salud", e);
      return res.code(503).send({ ok: false, base: false });
    }
    return { ok: true, base: true, ms: Date.now() - t, motor: ENGINE_VERSION };
  });

  app.post("/invitados", async (req, res) => {
    const d = esquemas.invitado.parse(req.body);
    if (o.verificarHumano && !(await o.verificarHumano(d.turnstile, req.ip)))
      throw new ErrorApi(403, "humano", "No pudimos comprobar que eres una persona");
    const jugador = await crearInvitado(o.base, d);
    await comoMonedas(o.base, (c) => darBienvenida(c, jugador));
    return res.code(201).send({ jugador, token: tokenInvitado(jugador) });
  });

  app.post("/cuenta/vincular", async (req) => {
    const t = bearer(req);
    const leido = t ? leerInvitado(t, o.secreto, ahora()) : null;
    const invitado = leido && (await jugadorVivo(o.base, leido)) ? leido : null;
    if (!invitado) throw new ErrorApi(401, "sesion", "Hace falta la sesión de invitado");
    const { jwt } = esquemas.vincular.parse(req.body);
    const cuenta = await o.verificarCuenta(jwt);
    if (!cuenta) throw new ErrorApi(401, "cuenta", "No pudimos verificar la cuenta");
    return vincular(o.base, invitado, cuenta);
  });

  /**
   * Token corto para el servidor de partidas (cola clasificatoria). Sirve igual
   * para invitados y para cuentas: el servidor solo necesita saber qué jugador es.
   */
  app.post("/sesion-juego", async (req) => {
    const j = await quien(req);
    return { jugador: j, token: firmarInvitado(j, ahora() + SESION_JUEGO_MS, o.secreto) };
  });

  app.get("/yo", async (req) => {
    const j = await quien(req);
    return comoJugador(o.base, j, async (c) => {
      const { rows } = await c.query(
        "SELECT id, nombre, pais, region, invitado, equipado FROM jugadores WHERE id = $1",
        [j],
      );
      const { rows: ratings } = await c.query(
        "SELECT modo, visible, partidas FROM ratings WHERE jugador = $1 ORDER BY modo",
        [j],
      );
      return { ...rows[0], ratings, legal: await estadoLegal(c, j) };
    });
  });

  // ---------- Legal (Ley 1581): aceptar, consultar y borrar ----------

  app.get("/legal", async () => LEGAL);

  /** Vuelve a aceptar cuando cambia una versión. */
  app.post("/yo/consentimientos", async (req, res) => {
    const j = await quien(req);
    const d = esquemas.acepta.parse(req.body);
    await comoJugador(o.base, j, (c) => registrarAceptacion(c, j, d));
    return res.code(201).send(await comoJugador(o.base, j, (c) => estadoLegal(c, j)));
  });

  app.get("/yo/datos", async (req, res) => {
    const j = await quien(req);
    const datos = await exportarDatos(o.base, j, ahora());
    return res
      .header("Content-Disposition", 'attachment; filename="tacazo-mis-datos.json"')
      .header("Cache-Control", "no-store")
      .send(datos);
  });

  app.delete("/yo", async (req, res) => {
    const j = await quien(req);
    esquemas.borrar.parse(req.body);
    await borrarJugador(o.base, j);
    return res.code(204).send();
  });

  app.patch("/yo", async (req) => {
    const j = await quien(req);
    const d = esquemas.perfil.parse(req.body);
    return comoJugador(o.base, j, async (c) => {
      const { rows } = await c.query(
        `UPDATE jugadores SET
           nombre = coalesce($2, nombre),
           pais = CASE WHEN $3::boolean THEN $4 ELSE pais END,
           region = coalesce($5, region)
         WHERE id = $1 RETURNING id, nombre, pais, region`,
        [
          j,
          d.nombre === undefined ? null : limpiarNombre(d.nombre),
          d.pais !== undefined,
          d.pais ?? null,
          d.region ?? null,
        ],
      );
      return rows[0];
    });
  });

  app.get<{ Params: { modo: string } }>("/ranking/:modo", async (req) => {
    const modo = z.enum(MODOS).parse(req.params.modo);
    const q = esquemas.ranking.parse(req.query);
    if (q.alcance === "amigos") {
      const j = await quien(req);
      return comoJugador(o.base, j, (c) => tablaAmigos(c, modo));
    }
    if (q.alcance === "pais") {
      if (!q.pais) throw new ErrorApi(400, "datos", "Falta el país");
      return comoJugador(o.base, null, (c) => tablaPais(c, modo, q.pais!));
    }
    return comoJugador(o.base, null, (c) => tablaGlobal(c, modo));
  });

  /** Últimas partidas clasificatorias del jugador, con el rival, para reportar o compartir. */
  app.get("/yo/partidas", async (req) => {
    const j = await quien(req);
    return comoJugador(o.base, j, async (c) => {
      const { rows } = await c.query(
        `SELECT p.id, p.modo, p.terminada,
                CASE WHEN p.jugador_a = $1 THEN p.jugador_b ELSE p.jugador_a END AS rival,
                r.nombre AS "rivalNombre",
                CASE WHEN p.ganador IS NULL THEN NULL ELSE p.ganador = $1 END AS gane
         FROM partidas p
         JOIN jugadores r ON r.id = CASE WHEN p.jugador_a = $1 THEN p.jugador_b ELSE p.jugador_a END
         WHERE p.jugador_a = $1 OR p.jugador_b = $1
         ORDER BY p.terminada DESC LIMIT 20`,
        [j],
      );
      return rows;
    });
  });

  app.post("/reportes", async (req, res) => {
    const j = await quien(req);
    const d = esquemas.reporte.parse(req.body);
    const id = await comoJugador(o.base, j, (c) => reportar(c, j, d));
    return res.code(201).send({ id });
  });

  app.get("/sanciones", async (req) => {
    const j = await quien(req);
    const lista = await comoJugador(
      o.base,
      j,
      async (c) =>
        (
          await c.query(
            "SELECT id, nivel, motivo, desde, hasta, apelacion_estado, levantada FROM sanciones ORDER BY desde DESC",
          )
        ).rows,
    );
    const vigentes = await comoRol(o.base, "tacazo_partidas", null, (c) => restricciones(c, j));
    return { vigentes, lista };
  });

  app.post<{ Params: { id: string } }>("/sanciones/:id/apelacion", async (req, res: FastifyReply) => {
    const j = await quien(req);
    const id = Uuid.parse(req.params.id);
    const { texto } = esquemas.apelacion.parse(req.body);
    await comoJugador(o.base, j, (c) => apelar(c, id, texto));
    return res.code(204).send();
  });

  // ---------- Temporadas, amigos, clubes y repeticiones compartidas ----------

  const CodigoAmigo = z.string().regex(/^[0-9A-Fa-f]{8}$/);
  const CodigoClub = z.string().regex(/^[0-9A-Fa-f]{6}$/);
  const Temporada = z.string().regex(/^\d{4}-T[1-4]$/);

  app.get("/temporadas", async (req) => {
    const j = bearer(req) ? await quien(req) : null;
    return comoJugador(o.base, j, (c) => temporadas(c, j));
  });

  app.get<{ Params: { id: string; modo: string } }>("/temporadas/:id/ranking/:modo", async (req) => {
    const id = Temporada.parse(req.params.id);
    const modo = z.enum(MODOS).parse(req.params.modo);
    return comoJugador(o.base, null, (c) => tablaTemporada(c, id, modo));
  });

  app.get("/amigos", async (req) => {
    const j = await quien(req);
    return comoJugador(o.base, j, (c) => amigos(c, j));
  });

  app.post("/amigos", async (req, res) => {
    const j = await quien(req);
    const { codigo } = esquemas.codigoAmigo.parse(req.body);
    const estado = await comoJugador(o.base, j, (c) => pedirAmistad(c, j, codigo));
    return res.code(estado === "amigos" ? 201 : 202).send({ estado });
  });

  app.delete<{ Params: { codigo: string } }>("/amigos/:codigo", async (req, res) => {
    const j = await quien(req);
    const codigo = CodigoAmigo.parse(req.params.codigo);
    await comoJugador(o.base, j, (c) => quitarAmistad(c, j, codigo));
    return res.code(204).send();
  });

  app.get("/clubes/mio", async (req) => {
    const j = await quien(req);
    const { modo } = z.strictObject({ modo: z.enum(MODOS).default("bola8") }).parse(req.query);
    return { club: await comoJugador(o.base, j, (c) => miClub(c, j, modo)) };
  });

  app.post("/clubes", async (req, res) => {
    const j = await quien(req);
    const { nombre } = esquemas.club.parse(req.body);
    return res.code(201).send(await comoJugador(o.base, j, (c) => crearClub(c, j, limpiarNombre(nombre))));
  });

  app.post<{ Params: { codigo: string } }>("/clubes/:codigo/unirse", async (req, res) => {
    const j = await quien(req);
    const codigo = CodigoClub.parse(req.params.codigo);
    await comoJugador(o.base, j, (c) => unirseClub(c, j, codigo));
    return res.code(204).send();
  });

  app.delete("/clubes/mio", async (req, res) => {
    const j = await quien(req);
    await comoJugador(o.base, j, (c) => salirClub(c, j));
    return res.code(204).send();
  });

  app.get<{ Params: { modo: string } }>("/clubes/ranking/:modo", async (req) => {
    const modo = z.enum(MODOS).parse(req.params.modo);
    return comoJugador(o.base, null, (c) => tablaClubes(c, modo));
  });

  // ---------- Eventos y logros ----------

  app.get("/eventos", async () => {
    const t = ahora();
    return { activos: eventosActivos(t), proximo: proximoEvento(t) };
  });

  app.get("/yo/logros", async (req) => {
    const j = await quien(req);
    const medidas = await comoJugador(o.base, j, (c) => medir(c, j));
    const ya = await comoMonedas(o.base, (c) => cobrados(c, j));
    return progreso(medidas, ya);
  });

  app.post<{ Params: { id: string } }>("/yo/logros/:id/cobrar", async (req) => {
    const j = await quien(req);
    const l = logroPorId(z.string().max(40).parse(req.params.id));
    if (!l) throw new ErrorApi(404, "logro", "Ese logro no existe");
    const medidas = await comoJugador(o.base, j, (c) => medir(c, j));
    if (medidas[l.medida] < l.meta) throw new ErrorApi(409, "logro", "Todavía no tienes ese logro");
    return comoMonedas(o.base, async (c) => {
      if (!(await cobrarLogro(c, j, l))) throw new ErrorApi(409, "logro", "Ya cobraste ese logro");
      return { monto: l.premio, saldo: await saldo(c, j) };
    });
  });

  /** Hace pública la repetición de una partida propia para compartir el enlace. */
  app.post<{ Params: { id: string } }>("/yo/partidas/:id/compartir", async (req, res) => {
    const j = await quien(req);
    const id = Uuid.parse(req.params.id);
    const ok = await comoJugador(o.base, j, (c) => compartirPartida(c, id));
    if (!ok) throw new ErrorApi(404, "partida", "No encontramos esa partida entre las tuyas");
    return res.code(204).send();
  });

  app.get<{ Params: { id: string } }>("/repeticiones/:id", async (req) => {
    const id = Uuid.parse(req.params.id);
    const r = await comoJugador(o.base, null, (c) => repeticionCompartida(c, id));
    if (!r) throw new ErrorApi(404, "repeticion", "Esa repetición no existe o no es pública");
    return r;
  });

  // ---------- Monedas y cosméticos ----------

  /** Partidas clasificatorias jugadas (todas las modalidades), para desbloqueos. */
  const partidasDe = (j: string) =>
    comoJugador(o.base, j, async (c) => {
      const { rows } = await c.query<{ n: string | number | null }>(
        "SELECT coalesce(sum(partidas), 0) AS n FROM ratings WHERE jugador = $1",
        [j],
      );
      return Number(rows[0]?.n ?? 0);
    });

  app.get("/monedas", async (req) => {
    const j = await quien(req);
    return comoMonedas(o.base, async (c) => {
      // Quien existía antes de las monedas recibe su bienvenida aquí (una sola vez).
      await darBienvenida(c, j);
      const t = ahora();
      const cobrado = await diarioCobrado(c, j, t);
      const s = await saldo(c, j);
      const restantes = Math.max(0, ANUNCIOS_POR_DIA - (await anunciosDeHoy(c, j, t)));
      return {
        saldo: s,
        salas: SALAS,
        diario: { monto: premioDiario(t), disponible: !cobrado, enMs: cobrado ? hastaManana(t) : 0 },
        // Solo se ofrece cuando no alcanza para la sala más barata.
        anuncio: { monto: PREMIO_ANUNCIO, restantes, disponible: s < ENTRADA_MINIMA && restantes > 0 },
      };
    });
  });

  app.post("/monedas/diario", async (req) => {
    const j = await quien(req);
    return comoMonedas(o.base, async (c) => {
      const t = ahora();
      const cobrado = await cobrarDiario(c, j, t);
      if (!cobrado) throw new ErrorApi(409, "diario", "Ya cobraste el premio de hoy");
      const pase = (await derechosVigentes(c, j, t)).some((d) => d.startsWith("pase:"));
      const extra = pase && (await cobrarExtraPase(c, j, t)) ? EXTRA_DIARIO_PASE : 0;
      return { monto: premioDiario(t) + extra, extra, saldo: await saldo(c, j) };
    });
  });

  /**
   * Verificación del lado del servidor de AdMob. Responde 200 a toda llamada
   * bien firmada (aunque no acredite, para que AdMob no reintente) y 403 al resto.
   */
  app.get("/anuncios/admob", async (req, res) => {
    const url = req.raw.url ?? "";
    const consulta = url.includes("?") ? url.slice(url.indexOf("?") + 1) : "";
    const premio = await verificarAdmob(consulta, clavesAnuncio);
    if (!premio) throw new ErrorApi(403, "firma", "Firma inválida");
    const resultado = await comoMonedas(o.base, (c) => acreditarAnuncio(c, premio, ahora()));
    return res.code(200).send({ resultado });
  });

  /**
   * Con «Sin anuncios» comprado, el premio por anuncio se cobra sin ver el
   * anuncio (mismas reglas: solo sin saldo para la sala más barata y con el
   * mismo límite diario).
   */
  app.post("/monedas/sin-anuncio", async (req) => {
    const j = await quien(req);
    return comoMonedas(o.base, async (c) => {
      const t = ahora();
      if (!(await derechosVigentes(c, j, t)).includes("sin-anuncios"))
        throw new ErrorApi(403, "derecho", "Esto es para quien compró «Sin anuncios»");
      const n = await anunciosDeHoy(c, j, t);
      const resultado = await acreditarAnuncio(c, { jugador: j, transaccion: `sin:${j}:${t}:${n}` }, t);
      if (resultado !== "acreditado")
        throw new ErrorApi(
          409,
          resultado,
          resultado === "limite" ? "Ya cobraste los de hoy" : "Ya tienes saldo para jugar",
        );
      return { monto: PREMIO_ANUNCIO, saldo: await saldo(c, j) };
    });
  });

  app.get("/tienda", async (req) => {
    const j = await quien(req);
    const partidas = await partidasDe(j);
    const equipado = await comoJugador(o.base, j, async (c) => {
      const { rows } = await c.query<{ equipado: Equipado }>("SELECT equipado FROM jugadores WHERE id = $1", [
        j,
      ]);
      return rows[0]?.equipado ?? {};
    });
    const { tiene, monedas } = await comoMonedas(o.base, async (c) => ({
      tiene: await inventario(c, j),
      monedas: await saldo(c, j),
    }));
    return { catalogo: CATALOGO, tiene, equipado, partidas, saldo: monedas };
  });

  app.post<{ Params: { objeto: string } }>("/tienda/:objeto", async (req) => {
    const j = await quien(req);
    const objeto = esquemas.objeto.parse(req.params.objeto);
    const partidas = await partidasDe(j);
    return comoMonedas(o.base, async (c) => {
      const resultado = await conseguir(c, j, objeto, partidas);
      return { resultado, saldo: await saldo(c, j) };
    });
  });

  app.patch("/yo/equipado", async (req) => {
    const j = await quien(req);
    const cambio = esquemas.equipado.parse(req.body) as Equipado;
    const tiene = await comoMonedas(o.base, (c) => inventario(c, j));
    return comoJugador(o.base, j, async (c) => {
      const { rows } = await c.query<{ equipado: Equipado }>("SELECT equipado FROM jugadores WHERE id = $1", [
        j,
      ]);
      const nuevo = revisarEquipo(rows[0]?.equipado ?? {}, cambio, tiene);
      await c.query("UPDATE jugadores SET equipado = $2 WHERE id = $1", [j, JSON.stringify(nuevo)]);
      return { equipado: nuevo };
    });
  });

  // ---------- Tienda con dinero real (cerrada hasta configurar las tiendas) ----------

  const recibos = o.recibos ?? {};
  const abierta = Boolean(recibos.google || recibos.apple);

  /** Solo mayores de edad compran con dinero real (último rango declarado). */
  async function mayorDeEdad(j: string): Promise<boolean> {
    return comoJugador(o.base, j, async (c) => {
      const { rows } = await c.query<{ edad: string }>(
        "SELECT edad FROM consentimientos WHERE jugador = $1 ORDER BY aceptado DESC, id DESC LIMIT 1",
        [j],
      );
      return rows[0]?.edad === "18+";
    });
  }

  async function comprar(req: FastifyRequest, validar: () => Promise<ReciboValido>) {
    const j = await quien(req);
    if (!(await mayorDeEdad(j)))
      throw new ErrorApi(403, "edad", "Las compras con dinero real son solo para mayores de edad");
    const recibo = await validar();
    // Pago pendiente (efectivo, PSE...): la app vuelve a mandar el recibo cuando se confirme.
    if (recibo.estado === "pendiente") return { resultado: "pendiente" as const, producto: recibo.sku };
    return comoMonedas(o.base, async (c) => {
      const resultado = await acreditar(c, j, recibo, ahora());
      return {
        resultado,
        producto: recibo.sku,
        saldo: await saldo(c, j),
        derechos: await derechosVigentes(c, j, ahora()),
      };
    });
  }

  app.get("/tienda-real", async () => ({
    abierta,
    tiendas: { google: Boolean(recibos.google), apple: Boolean(recibos.apple) },
    productos: abierta ? catalogoReal() : [],
  }));

  app.get("/yo/derechos", async (req) => {
    const j = await quien(req);
    return { derechos: await comoMonedas(o.base, (c) => derechosVigentes(c, j, ahora())) };
  });

  app.get("/yo/compras", async (req) => {
    const j = await quien(req);
    return comoJugador(o.base, j, async (c) => {
      const { rows } = await c.query(
        `SELECT producto, tienda, precio_cop AS "precioCop", estado, creada, reembolsada
         FROM compras WHERE jugador = $1 ORDER BY creada DESC LIMIT 50`,
        [j],
      );
      return rows;
    });
  });

  app.post("/tienda-real/google", async (req) => {
    const google = recibos.google;
    if (!google) throw new ErrorApi(404, "cerrada", "La tienda de Google Play no está abierta");
    const d = esquemas.compraGoogle.parse(req.body);
    const p = productoPorSkuSeguro(d.sku);
    return comprar(req, () => google(d.sku, d.token, p.tipo === "monedas"));
  });

  app.post("/tienda-real/apple", async (req) => {
    const apple = recibos.apple;
    if (!apple) throw new ErrorApi(404, "cerrada", "La App Store no está abierta");
    const { jws } = esquemas.compraApple.parse(req.body);
    return comprar(req, () => apple(jws));
  });

  /** Reembolsos de Google Play (Pub/Sub push). 204 siempre que el aviso sea auténtico. */
  app.post("/tienda-real/google/avisos", { bodyLimit: 64 * 1024 }, async (req, res) => {
    if (!recibos.avisoGoogle) throw new ErrorApi(404, "cerrada", "Avisos de Google sin configurar");
    const tx = await recibos.avisoGoogle(req.headers.authorization, req.body);
    if (tx) await comoMonedas(o.base, (c) => reembolsar(c, "google", tx));
    return res.code(204).send();
  });

  /** Reembolsos de la App Store (App Store Server Notifications v2). */
  app.post("/tienda-real/apple/avisos", { bodyLimit: 64 * 1024 }, async (req, res) => {
    if (!recibos.avisoApple) throw new ErrorApi(404, "cerrada", "Avisos de Apple sin configurar");
    const { signedPayload } = esquemas.avisoApple.parse(req.body);
    const tx = await recibos.avisoApple(signedPayload);
    if (tx) await comoMonedas(o.base, (c) => reembolsar(c, "apple", tx));
    return res.code(204).send();
  });

  return app;
}

function productoPorSkuSeguro(s: string) {
  const p = productoPorSku(s);
  if (!p) throw new CompraInvalida("Ese producto no existe");
  return p;
}
