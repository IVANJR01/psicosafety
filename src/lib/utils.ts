import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Ordem de listas e dropdowns em pt-BR: acentos no lugar certo ("Ética" junto
 * do "E") e números pela grandeza ("GES 2" antes de "GES 10"). O `.sort()`
 * sem argumento compara código de caractere e erra os dois.
 */
export function ordemPtBr(a: string, b: string): number {
  return a.localeCompare(b, "pt-BR", { numeric: true, sensitivity: "base" });
}
