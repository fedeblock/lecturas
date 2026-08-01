import { createHash } from 'node:crypto';
import { and, asc, eq, ne } from 'drizzle-orm';
import { db } from '../db';
import {
  autor, edicion, edicionTag, goodreadsObra, obraAutor, propuestaEnriquecimiento, tag
} from '../db/schema';
import { guardarPropuesta } from './propuestas';
import type {
  ClienteDerivaciones, DerivacionBibliografica, EntradaDerivacion
} from './gpt-oss';

export type { ClienteDerivaciones, DerivacionBibliografica } from './gpt-oss';

export type ResultadoPropuestaDerivada = {
  propuestaId: number;
  creada: boolean;
};

const VERSION_DERIVACION = 'derivacion=v1';
const CONFIANZA_MINIMA = 0.65;

function unicos(valores: Array<string | null | undefined>) {
  return [...new Set(valores.map((valor) => valor?.trim()).filter((valor): valor is string => Boolean(valor)))];
}

function claveDerivacion(entrada: EntradaDerivacion) {
  const hash = createHash('sha256').update(JSON.stringify(entrada)).digest('hex');
  return `${VERSION_DERIVACION}:sha256=${hash}`;
}

function propuestaDe(derivacion: DerivacionBibliografica) {
  const sinopsis = derivacion.sinopsisEspanol?.trim() || derivacion.resumenBreve?.trim();
  const tags = unicos(derivacion.temas
    .filter((tema) => tema.confianza >= CONFIANZA_MINIMA)
    .map((tema) => tema.nombre));
  return {
    ...(sinopsis ? { sinopsis } : {}),
    tags
  };
}

/**
 * Compone únicamente metadatos bibliográficos y guarda la salida para revisión.
 * La ficha canónica no se modifica en este camino.
 */
export async function generarPropuestaDerivadaConEstado(
  edicionId: number,
  cliente: ClienteDerivaciones
): Promise<ResultadoPropuestaDerivada | null> {
  const [ficha] = await db.select({
    obraId: edicion.obraId,
    titulo: edicion.titulo,
    idioma: edicion.idioma,
    sinopsis: edicion.sinopsis
  }).from(edicion).where(eq(edicion.id, edicionId)).limit(1);
  if (!ficha) return null;

  const [autores, etiquetas, propuestas, goodreads] = await Promise.all([
    db.select({ nombre: autor.nombre })
      .from(obraAutor)
      .innerJoin(autor, eq(autor.id, obraAutor.autorId))
      .where(eq(obraAutor.obraId, ficha.obraId))
      .orderBy(asc(obraAutor.orden), asc(autor.id)),
    db.select({ nombre: tag.nombre })
      .from(edicionTag)
      .innerJoin(tag, eq(tag.id, edicionTag.tagId))
      .where(eq(edicionTag.edicionId, edicionId))
      .orderBy(asc(tag.id)),
    db.select({ propuesta: propuestaEnriquecimiento.propuesta })
      .from(propuestaEnriquecimiento)
      .where(and(
        eq(propuestaEnriquecimiento.edicionId, edicionId),
        eq(propuestaEnriquecimiento.estado, 'pendiente'),
        ne(propuestaEnriquecimiento.proveedor, 'gpt-oss')
      ))
      .orderBy(asc(propuestaEnriquecimiento.id)),
    db.select({
      descripcion: goodreadsObra.descripcion,
      generos: goodreadsObra.generos
    }).from(goodreadsObra).where(eq(goodreadsObra.obraId, ficha.obraId)).limit(1)
  ]);

  const entrada: EntradaDerivacion = {
    titulo: ficha.titulo,
    autores: unicos(autores.map((fila) => fila.nombre)),
    idioma: ficha.idioma,
    sinopsis: unicos([
      ficha.sinopsis,
      ...propuestas.map((fila) => fila.propuesta.sinopsis),
      goodreads[0]?.descripcion
    ]),
    temas: unicos([
      ...etiquetas.map((fila) => fila.nombre),
      ...propuestas.flatMap((fila) => fila.propuesta.tags ?? []),
      ...(goodreads[0]?.generos ?? [])
    ])
  };
  const claveExterna = claveDerivacion(entrada);
  const [existente] = await db.select({ id: propuestaEnriquecimiento.id })
    .from(propuestaEnriquecimiento)
    .where(and(
      eq(propuestaEnriquecimiento.edicionId, edicionId),
      eq(propuestaEnriquecimiento.proveedor, 'gpt-oss'),
      eq(propuestaEnriquecimiento.claveExterna, claveExterna)
    )).limit(1);
  if (existente) return { propuestaId: existente.id, creada: false };

  const derivacion = await cliente.derivar(entrada);
  const guardada = await guardarPropuesta(edicionId, {
    proveedor: 'gpt-oss',
    claveExterna,
    portadaUrl: null,
    propuesta: propuestaDe(derivacion)
  });
  return { propuestaId: guardada.id, creada: true };
}

export async function generarPropuestaDerivada(
  edicionId: number,
  cliente: ClienteDerivaciones
): Promise<number | null> {
  return (await generarPropuestaDerivadaConEstado(edicionId, cliente))?.propuestaId ?? null;
}
