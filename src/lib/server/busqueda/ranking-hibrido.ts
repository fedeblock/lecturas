export type ResultadoRrf = { id: number; puntuacion: number };

/** Reciprocal Rank Fusion: combina rankings sin comparar escalas incompatibles. */
export function fusionarRrf(texto: number[], semantico: number[], k = 60): ResultadoRrf[] {
  const puntuaciones = new Map<number, number>();
  for (const ranking of [texto, semantico]) {
    ranking.forEach((id, indice) => {
      puntuaciones.set(id, (puntuaciones.get(id) ?? 0) + 1 / (k + indice + 1));
    });
  }
  return [...puntuaciones.entries()]
    .map(([id, puntuacion]) => ({ id, puntuacion }))
    .sort((a, b) => b.puntuacion - a.puntuacion || a.id - b.id);
}
