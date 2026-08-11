import { db } from '../db';
import { m } from '$lib/paraglide/messages.js';
import { edicion, ejemplar, trabajoEnriquecimiento, usuario } from '../db/schema';
import { eq } from 'drizzle-orm';
import { altaLibro, resolver, type LibroEntrante } from '../catalogo/resolver';
import { normalizarIsbn } from '../catalogo/normalizar';
import { esSitioDeLocalizacion } from '../ejemplares/sitios';
import { buscarMetadatosPorIsbn } from './buscar';
import { guardarPortadaExterna } from './portadas';
import type { ResultadoEnriquecimiento } from './tipos';

export type BuscarMetadatosPorIsbn = (isbn13: string) => Promise<ResultadoEnriquecimiento | null>;
export type GuardarPortada = (url: string) => Promise<string | null>;

export type ResultadoEscaneo =
  | {
      estado: 'guardado'; enriquecido: boolean; edicionId: number; obraId: number;
      ejemplarId: number; creado: Date;
      /** Con qué nombre quedó: el del proveedor, el provisional, o «ISBN 978…». */
      titulo: string;
    }
  | { estado: 'revision'; enriquecido: boolean; edicionId?: undefined; obraId?: undefined };

/**
 * La ficha de un libro del que no se sabe nada más que su ISBN.
 *
 * `tituloProvisional` es lo que quien escanea escribió con el libro EN LA MANO. Sin
 * él el título es «ISBN 9788499180304», y una sesión de veinte libros sin datos es
 * una lista de veinte números donde no se puede saber cuál es cuál — que es
 * exactamente lo que se vio usándolo.
 *
 * Sigue siendo `scan-sin-metadata`: el nombre es un PROVISIONAL hasta que un
 * proveedor conteste, y cuando conteste lo reemplaza junto con los autores, el año y
 * la sinopsis, que son datos que nadie va a teclear. Lo que NO se pisa es un título
 * escrito desde la ficha del libro: eso pasa la edición a `manual` y el
 * enriquecimiento la deja en paz.
 */
function entradaMinima(isbn: string, tituloProvisional?: string | null): LibroEntrante {
  const puesto = tituloProvisional?.trim();
  return {
    titulo: puesto || `ISBN ${isbn}`,
    autores: [],
    idioma: 'spa',
    isbn,
    fuente: 'scan-sin-metadata'
  };
}

/** El título con el que este ISBN ya está en el catálogo, si está. */
async function tituloEnCatalogo(isbn13: string): Promise<string | null> {
  const [fila] = await db.select({ titulo: edicion.titulo })
    .from(edicion).where(eq(edicion.isbn13, isbn13)).limit(1);
  return fila?.titulo ?? null;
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
  sitioId?: number | null;
  notaEjemplar?: string | null;
  /**
   * Cómo llamarlo si ningún proveedor lo conoce. Se ignora cuando el proveedor sí
   * contesta —sus datos son mejores— y cuando el ISBN YA ESTÁ en el catálogo, por
   * lo que explica el comentario de más abajo.
   */
  tituloProvisional?: string | null;
  buscar?: BuscarMetadatosPorIsbn;
  guardarPortada?: GuardarPortada;
}): Promise<ResultadoEscaneo> {
  const isbn = normalizarIsbn(opciones.isbn);
  if (!isbn) throw new Error(m.dom_isbn_invalido());

  let metadatos: ResultadoEnriquecimiento | null = null;
  let errorProveedor: string | undefined;
  try {
    metadatos = await (opciones.buscar ?? buscarMetadatosPorIsbn)(isbn);
  } catch (error) {
    errorProveedor = error instanceof Error ? error.message : 'No se pudo consultar el proveedor.';
  }

  // El ISBN leído tiene precedencia sobre el que devuelva el proveedor: es la
  // identidad que el usuario mostró y la que la cola volverá a consultar.
  // Si el ISBN ya está en el catálogo, se usa EL TÍTULO QUE YA TIENE.
  //
  // No es un detalle: `resolver` identifica la edición por ISBN y, si lo encuentra,
  // compara el título normalizado. Si no coincide devuelve `revisar` —«ISBN ya existe
  // con otro título»— y el libro va a la cola en vez de sumar una segunda copia.
  //
  // O sea que hoy, escanear un libro que ya está y del que el proveedor no conteste
  // NO agrega la copia: manda a revisión, porque `entradaMinima` lo llama
  // «ISBN 978…» y en el catálogo se llama «Dune». Con un título provisional escrito a
  // mano pasaría lo mismo y por la misma razón. Reusar el título existente hace que
  // el resolvedor lo reconozca y la copia entre donde tiene que entrar.
  const yaEnCatalogo = await tituloEnCatalogo(isbn);
  const libro: LibroEntrante = metadatos
    ? { ...metadatos.libro, isbn }
    : entradaMinima(isbn, yaEnCatalogo ?? opciones.tituloProvisional);
  const resolucion = await resolver(libro);
  const alta = await altaLibro(libro, resolucion);
  if (!alta) return { estado: 'revision', enriquecido: metadatos !== null };

  if (opciones.sitioId !== undefined && opciones.sitioId !== null) {
    const [propietario] = await db.select({ localizacionId: usuario.localizacionId }).from(usuario)
      .where(eq(usuario.id, opciones.propietarioId)).limit(1);
    if (!propietario || !(await esSitioDeLocalizacion(propietario.localizacionId, opciones.sitioId))) {
      throw new Error(m.dom_sitio_ajeno());
    }
  }

  const [copia] = await db.insert(ejemplar).values({
    edicionId: alta.edicionId,
    propietarioId: opciones.propietarioId,
    tipo: 'fisico',
    sitioId: opciones.sitioId ?? null,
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
    titulo: libro.titulo,
    creado: copia.creado
  };
}
