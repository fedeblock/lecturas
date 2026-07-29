import { db } from '../db';
import { edicion, ejemplar, trabajoEnriquecimiento, usuario } from '../db/schema';
import { eq } from 'drizzle-orm';
import { altaLibro, resolver, type LibroEntrante } from '../catalogo/resolver';
import { normalizarIsbn } from '../catalogo/normalizar';
import { esUbicacionDelHogar } from '../ejemplares/ubicaciones';
import { buscarMetadatosPorIsbn } from './buscar';
import { guardarPortadaExterna } from './portadas';
import type { ResultadoEnriquecimiento } from './tipos';

export type BuscarMetadatosPorIsbn = (isbn13: string) => Promise<ResultadoEnriquecimiento | null>;
export type GuardarPortada = (url: string) => Promise<string | null>;

export type ResultadoEscaneo =
  | { estado: 'guardado'; enriquecido: boolean; edicionId: number; obraId: number; ejemplarId: number; creado: Date }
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
  ubicacionId?: number | null;
  notaEjemplar?: string | null;
  buscar?: BuscarMetadatosPorIsbn;
  guardarPortada?: GuardarPortada;
}): Promise<ResultadoEscaneo> {
  const isbn = normalizarIsbn(opciones.isbn);
  if (!isbn) throw new Error('El código leído no es un ISBN válido.');

  let metadatos: ResultadoEnriquecimiento | null = null;
  let errorProveedor: string | undefined;
  try {
    metadatos = await (opciones.buscar ?? buscarMetadatosPorIsbn)(isbn);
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

  if (opciones.ubicacionId !== undefined && opciones.ubicacionId !== null) {
    const [propietario] = await db.select({ hogarId: usuario.hogarId }).from(usuario)
      .where(eq(usuario.id, opciones.propietarioId)).limit(1);
    if (!propietario || !(await esUbicacionDelHogar(propietario.hogarId, opciones.ubicacionId))) {
      throw new Error('Esa ubicación no es de tu casa.');
    }
  }

  const [copia] = await db.insert(ejemplar).values({
    edicionId: alta.edicionId,
    propietarioId: opciones.propietarioId,
    tipo: 'fisico',
    ubicacionId: opciones.ubicacionId ?? null,
    notaEjemplar: opciones.notaEjemplar?.trim() || null
  }).returning();

  if (metadatos?.portadaUrl) {
    const guardar = opciones.guardarPortada
      ?? ((url: string) => guardarPortadaExterna({
        url,
        directorio: process.env.PORTADAS_EXTERNAS_CACHE_PATH ?? '.cache/portadas-externas'
      }));
    let portadaExternaRuta: string | null = null;
    try {
      portadaExternaRuta = await guardar(metadatos.portadaUrl);
    } catch {
      // El ejemplar ya es válido sin portada: una red inestable no debe hacer
      // que la interfaz comunique un fallo ni invite a duplicarlo.
    }
    if (portadaExternaRuta) {
      await db.update(edicion)
        .set({ portadaExternaRuta, actualizado: new Date() })
        .where(eq(edicion.id, alta.edicionId));
    }
  }

  if (!metadatos) await encolarEnriquecimiento(isbn, errorProveedor);

  return {
    estado: 'guardado',
    enriquecido: metadatos !== null,
    edicionId: alta.edicionId,
    obraId: alta.obraId,
    ejemplarId: copia.id,
    creado: copia.creado
  };
}
