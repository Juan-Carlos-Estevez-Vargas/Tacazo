// Herramienta de moderación (la usa una persona, nunca un proceso automático):
//
//   DATABASE_URL=... pnpm --filter @tacazo/api moderar pendientes
//   DATABASE_URL=... pnpm --filter @tacazo/api moderar sancionar <revisión> <tu-nombre> "<motivo>"
//   DATABASE_URL=... pnpm --filter @tacazo/api moderar descartar <revisión> <tu-nombre> "<nota>"
//   DATABASE_URL=... pnpm --filter @tacazo/api moderar apelacion <sanción> aceptar|rechazar
import { basePg } from "./db.js";
import { comoModeracion, descartar, pendientes, resolverApelacion, sancionar } from "./moderacion.js";

const url = process.env.DATABASE_URL;
const [orden, a, b, c] = process.argv.slice(2);
const uso = () => {
  console.error(
    "Uso: moderar pendientes | sancionar <revisión> <revisor> <motivo> | descartar <revisión> <revisor> <nota> | apelacion <sanción> aceptar|rechazar",
  );
  process.exit(2);
};
if (!url) {
  console.error("Falta DATABASE_URL");
  process.exit(1);
}
const base = await basePg(url);
try {
  if (orden === "pendientes") {
    const p = await comoModeracion(base, pendientes);
    console.log(`Casos abiertos: ${p.revisiones.length}`);
    for (const r of p.revisiones)
      console.log(
        `  ${r.id}  ${r.nombre} (${r.jugador})  ${r.origen} · puntaje ${r.puntaje} · ${r.partidas} partidas · desde ${r.creada}`,
      );
    console.log(`\nApelaciones sin responder: ${p.apelaciones.length}`);
    for (const x of p.apelaciones)
      console.log(`  ${x.sancion}  nivel ${x.nivel} · ${x.motivo}\n    «${x.apelacion}»`);
  } else if (orden === "sancionar" && a && b && c) {
    const s = await comoModeracion(base, (q) => sancionar(q, a, b, c));
    console.log(`Sanción ${s.id} de nivel ${s.nivel}`);
  } else if (orden === "descartar" && a && b && c) {
    await comoModeracion(base, (q) => descartar(q, a, b, c));
    console.log("Caso cerrado sin sanción");
  } else if (orden === "apelacion" && a && (b === "aceptar" || b === "rechazar")) {
    await comoModeracion(base, (q) => resolverApelacion(q, a, b === "aceptar"));
    console.log(b === "aceptar" ? "Apelación aceptada: la sanción se levantó" : "Apelación rechazada");
  } else uso();
} finally {
  await base.cerrar();
}
