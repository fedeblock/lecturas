import { db } from '../db';
import { ejemplar, trabajoEnriquecimiento } from '../db/schema';
import { altaLibro, resolver, type LibroEntrante } from '../catalogo/resolver';
import { normalizarIsbn } from '../catalogo/normalizar';
import { buscarOpenLibraryPorIsbn } from './open-library';
import type { ResultadoEnriquecimiento } from './tipos';

export type BuscarMetadatosPorIsbn = (isbn13: string) => Promise<ResultadoEnriquecimiento | null>;

export type ResultadoEscaneo =
  | { estado: 'guardado'; enriquecido: boolean; edicionId: number; obraId: number }
  | { estado: 'revision'; enriquecido: boolean; edicionId?: undefined; obraId?: undefined };

function entradaMinima(isbn: string): LibroEntrante {
  return {
    titulo: `ISBN ${isbn}`,
    autores: [],
    idioma: 'spa',
    isbn,
    fuente: 'scan-sin-metadata'
  };
}

async function encolarEnriquecimiento(isbn13: string, ultimoError?: string) {
  await db.insert(trabajoEnriquecimiento).values({
    isbn13,
    ultimoError: ultimoError ?? null
  }).onConflictDoNothing();
}

/**
 * Da de alta una copia física a partir de un ISBN. No conoce HTTP ni cámara:
 * los dos quedan en capas superiores y la misma función sirve para reintentos.
 */
export async function registrarEscaneo(opciones: {
  isbn: string;
  propietarioId: number;
  buscar?: BuscarMetadatosPorIsbn;
}): Promise<ResultadoEscaneo> {
  const isbn = normalizarIsbn(opciones.isbn);
  if (!isbn) throw new Error('El código leído no es un ISBN válido.');

  let metadatos: ResultadoEnriquecimiento | null = null;
  let errorProveedor: string | undefined;
  try {
    metadatos = await (opciones.buscar ?? buscarOpenLibraryPorIsbn)(isbn);
  } catch (error) {
    errorProveedor = error instanceof Error ? error.message : 'No se pudo consultar el proveedor.';
  }

  // El ISBN leído tiene precedencia sobre el que devuelva el proveedor: es la
  // identidad que el usuario mostró y la que la cola volverá a consultar.
  const libro: LibroEntrante = metadatos
    ? { ...metadatos.libro, isbn }
    : entradaMinima(isbn);
  const resolucion = await resolver(libro);
  const alta = await altaLibro(libro, resolucion);
  if (!alta) return { estado: 'revision', enriquecido: metadatos !== null };

  await db.insert(ejemplar).values({
    edicionId: alta.edicionId,
    propietarioId: opciones.propietarioId,
    tipo: 'fisico'
  });

  if (!metadatos) await encolarEnriquecimiento(isbn, errorProveedor);

  return {
    estado: 'guardado',
    enriquecido: metadatos !== null,
    edicionId: alta.edicionId,
    obraId: alta.obraId
  };
}
