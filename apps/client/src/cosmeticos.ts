/**
 * Cómo se ven los cosméticos equipados. Solo cambian el aspecto: ninguno da
 * ventaja en la mesa (la física es la misma para todos).
 */
import { COLORES } from "./marca.js";

export type Equipado = Partial<Record<"taco" | "pano" | "marco", string>>;

export interface Aspecto {
  readonly pano: string;
  /** Fuste y mango del taco. */
  readonly taco: { readonly fuste: string; readonly mango: string };
  /** Madera y filo del marco. */
  readonly marco: { readonly madera: string; readonly filo: string };
}

const PANOS: Record<string, string> = {
  pano_verde: COLORES.pano,
  pano_azul: "#0f4c5c",
  pano_vino: "#5e1a2a",
  pano_torneo: "#1d5fa8",
  pano_noche: "#16213a",
};

const TACOS: Record<string, Aspecto["taco"]> = {
  taco_roble: { fuste: "#c9a26a", mango: "#3a2416" },
  taco_laton: { fuste: "#d6b27a", mango: COLORES.laton },
  taco_ebano: { fuste: "#b48a58", mango: "#14100c" },
  taco_veterano: { fuste: "#c9a26a", mango: "#5a1a14" },
  taco_dorado: { fuste: "#e7c45a", mango: "#9c6b12" },
};

const MARCOS: Record<string, Aspecto["marco"]> = {
  marco_madera: { madera: "#2a1a10", filo: COLORES.laton },
  marco_bronce: { madera: "#3a2414", filo: "#b0703a" },
  marco_oro: { madera: "#24160c", filo: "#f0c04a" },
};

export function aspectoEquipado(e: Equipado): Aspecto {
  return {
    pano: PANOS[e.pano ?? ""] ?? PANOS.pano_verde!,
    taco: TACOS[e.taco ?? ""] ?? TACOS.taco_roble!,
    marco: MARCOS[e.marco ?? ""] ?? MARCOS.marco_madera!,
  };
}
