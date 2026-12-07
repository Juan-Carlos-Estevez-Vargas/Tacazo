/**
 * Pantalla de torneos: elegir formato, esperar a que se llene, ver el cuadro y
 * entrar a cada partida cuando toca. El servidor decide todo; aquí solo se
 * pregunta cada 2 s y se muestra.
 */
import {
  estadoTorneo,
  formatosTorneo,
  inscribirTorneo,
  salirTorneo,
  type EstadoTorneo,
  type LlaveVista,
} from "./cuenta.js";
import { msg, numero } from "./i18n/index.js";
import type { Asiento } from "./red.js";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Nombre de cada ronda contando desde la final. */
export function nombreRonda(i: number, total: number): string {
  const r = msg().torneo.rondas;
  return r[total - 1 - i] ?? r[r.length - 1]!;
}

/** El cuadro como columnas de llaves (lista accesible, sin dibujo). */
export function pintarCuadro(cont: HTMLElement, cuadro: readonly (readonly LlaveVista[])[]): void {
  cont.replaceChildren(
    ...cuadro.map((ronda, i) => {
      const col = document.createElement("section");
      col.className = "ronda";
      const h = document.createElement("h3");
      h.textContent = nombreRonda(i, cuadro.length);
      const ul = document.createElement("ul");
      for (const l of ronda) {
        const li = document.createElement("li");
        for (const lado of [l.a, l.b]) {
          const s = document.createElement("span");
          s.textContent = lado ?? "—";
          if (lado !== null && l.ganador === lado) s.className = "gana";
          else if (l.ganador !== null) s.className = "pierde";
          li.append(s);
        }
        ul.append(li);
      }
      col.append(h, ul);
      return col;
    }),
  );
}

export interface DependenciasTorneo {
  /** Token de sesión de juego, o null si el jugador canceló. */
  sesion(): Promise<string | null>;
  modo(): string;
  /** Sala donde está jugando ahora, para no reconectar a la misma. */
  salaActual(): string | null;
  conectar(a: Asiento, rival: string): void;
  aviso(texto: string): void;
}

export function prepararTorneo(d: DependenciasTorneo): { abrir(): Promise<void> } {
  const dialogo = $<HTMLDialogElement>("dialogo-torneo");
  const barra = $("torneo-barra");
  const barraTexto = $("torneo-barra-texto");
  const lista = $("torneo-formatos");
  const cuadro = $("torneo-cuadro");
  const estadoEl = $("torneo-estado");
  const salir = $<HTMLButtonElement>("torneo-salir");
  let token: string | null = null;
  let temporizador = 0;
  let ultimo: EstadoTorneo = { estado: "nada" };

  const parar = () => {
    clearTimeout(temporizador);
    temporizador = 0;
  };

  const mostrar = (e: EstadoTorneo) => {
    ultimo = e;
    const t = msg().torneo;
    lista.hidden = e.estado !== "nada";
    salir.hidden = e.estado !== "inscripcion";
    cuadro.hidden = e.estado === "nada" || e.estado === "inscripcion";
    let texto: string;
    if (e.estado === "nada") texto = e.motivo ?? "";
    else if (e.estado === "inscripcion") texto = t.inscritos(e.inscritos, e.tamano);
    else {
      pintarCuadro(cuadro, e.cuadro);
      if (e.estado === "terminado")
        texto =
          e.puesto === 1
            ? t.campeon(numero(e.premio))
            : e.puesto === 2
              ? t.subcampeon(numero(e.premio))
              : t.terminado;
      else if (e.eliminado) texto = t.eliminado;
      else if (e.partida) texto = t.tuPartida(e.partida.rival);
      else texto = t.esperandoLlave;
    }
    estadoEl.textContent = texto;
    barra.hidden = e.estado === "nada";
    barraTexto.textContent = texto;
    if (e.estado === "jugando" && e.partida) {
      if (e.partida.sala !== d.salaActual()) {
        dialogo.close();
        d.conectar(
          { sala: e.partida.sala, jugador: e.partida.jugador, token: e.partida.token },
          e.partida.rival,
        );
      }
    }
  };

  const preguntar = async () => {
    temporizador = 0;
    if (!token) return;
    try {
      const e = await estadoTorneo(token);
      mostrar(e);
      if (e.estado === "inscripcion" || e.estado === "jugando")
        temporizador = window.setTimeout(() => void preguntar(), 2000);
    } catch (e) {
      d.aviso(e instanceof Error ? e.message : msg().torneo.noDisponible);
      temporizador = window.setTimeout(() => void preguntar(), 5000);
    }
  };

  const pintarFormatos = async () => {
    const t = msg().torneo;
    lista.replaceChildren();
    try {
      const r = await formatosTorneo(d.modo());
      if (!r.disponibles) {
        estadoEl.textContent = t.noDisponible;
        return;
      }
      lista.append(
        ...r.formatos.map((f) => {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "sala";
          const n = document.createElement("strong");
          n.textContent = t.formato(f.tamano, msg().sala.nombres[f.sala] ?? f.sala);
          const s = document.createElement("span");
          s.textContent = t.precio(
            numero(f.entrada),
            numero(f.premios[0]),
            numero(f.premios[1]),
            f.inscritos,
          );
          b.append(n, s);
          b.addEventListener("click", () => {
            if (!token) return;
            b.disabled = true;
            void inscribirTorneo(token, d.modo(), f.id)
              .then((e) => {
                mostrar(e);
                parar();
                void preguntar();
              })
              .catch((e: unknown) => {
                estadoEl.textContent = e instanceof Error ? e.message : t.noDisponible;
              })
              .finally(() => (b.disabled = false));
          });
          return b;
        }),
      );
    } catch {
      estadoEl.textContent = t.noDisponible;
    }
  };

  salir.addEventListener("click", () => {
    if (!token) return;
    void salirTorneo(token).then((e) => {
      parar();
      mostrar(e);
      void pintarFormatos();
    });
  });
  $("torneo-ver").addEventListener("click", () => {
    mostrar(ultimo);
    dialogo.showModal();
  });

  return {
    async abrir() {
      token ??= await d.sesion();
      if (!token) return;
      estadoEl.textContent = "";
      dialogo.showModal();
      parar();
      await preguntar();
      if (ultimo.estado === "nada" || ultimo.estado === "terminado") {
        mostrar({ estado: "nada" });
        await pintarFormatos();
      }
    },
  };
}
