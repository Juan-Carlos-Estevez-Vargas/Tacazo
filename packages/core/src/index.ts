export * as bola8 from "./reglas/bola8.js";
export * as bola9 from "./reglas/bola9.js";
export * as carambola from "./reglas/carambola.js";
export * as snooker from "./reglas/snooker.js";
export {
  ballsOnTable,
  type BallInHand,
  type EstadoBase,
  type Player,
  type Veredicto,
} from "./reglas/comun.js";
export * from "./modos.js";
export * from "./bot.js";
export * from "./chat.js";
export * from "./dmath.js";
export * from "./legal.js";
export * from "./physics.js";
export * from "./protocolo.js";
export * from "./repeticion.js";
export * from "./rng.js";
export * from "./setup.js";
export * from "./table.js";
export * from "./vec.js";

/** Versión del motor. Cliente y servidor deben coincidir; sube con cada cambio de física. */
export const ENGINE_VERSION = 2;
