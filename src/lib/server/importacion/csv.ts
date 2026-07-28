import { parse } from 'csv-parse/sync';

export type FilaCsv = Record<string, string>;

/** Elige el delimitador más frecuente en la primera línea. */
function detectarDelimitador(contenido: string): string {
  const primera = contenido.split(/\r?\n/)[0] ?? '';
  const candidatos = [',', ';', '\t', '|'];
  return candidatos.reduce((mejor, c) =>
    primera.split(c).length > primera.split(mejor).length ? c : mejor, ',');
}

export function parsearCsv(contenido: string): { cabeceras: string[]; filas: FilaCsv[] } {
  const limpio = contenido.replace(/^﻿/, '');
  const filas = parse(limpio, {
    columns: true,
    skip_empty_lines: true,
    relax_column_count: true,
    trim: true,
    delimiter: detectarDelimitador(limpio)
  }) as FilaCsv[];

  const cabeceras = filas.length > 0 ? Object.keys(filas[0]) : [];
  return { cabeceras, filas };
}
