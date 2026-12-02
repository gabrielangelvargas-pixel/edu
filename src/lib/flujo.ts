export const procesos = {
  trefilado_laminado: "Trefilado/Laminado",
  maquinacion: "Maquinación",
  soldadura: "Soldadura",
  matrizado: "Matrizado",
  corte: "Corte",
  armado: "Armado",
} as const;

export type Proceso = keyof typeof procesos;

export function recorrido(sublote: boolean, requiereMatrizado: boolean): Proceso[] {
  if (!sublote) return ["trefilado_laminado"];
  return requiereMatrizado
    ? ["maquinacion", "soldadura", "matrizado", "corte", "armado"]
    : ["maquinacion", "soldadura", "corte", "armado"];
}
