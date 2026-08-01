import { and, asc, eq } from 'drizzle-orm';
import { db } from '../db';
import {
  autor,
  edicion,
  edicionTag,
  fragmentoSemantico,
  goodreadsObra,
  obra,
  obraAutor,
  tag
} from '../db/schema';
import {
  construirFragmentos,
  type FragmentoPreparado,
  type TipoFragmento
} from './fragmentos-semanticos';
import type { ClienteEmbeddings } from './openrouter-embeddings';

export type ResultadoIndexacion = {
  creados: number;
  actualizados: number;
  omitidos: number;
  eliminados: number;
};

export type PlanIndexacionEdicion = {
  edicionId: number;
  espacio: string;
  sinCambios: FragmentoPreparado[];
  pendientes: FragmentoPreparado[];
  clavesObsoletas: Array<{
    tipo: TipoFragmento;
    indice: number;
    idioma: string;
  }>;
};

type FragmentoConVector = {
  plan: PlanIndexacionEdicion;
  fragmento: FragmentoPreparado;
  embedding: number[];
};

export type IndexacionPreparada = {
  planes: PlanIndexacionEdicion[];
  fragmentos: FragmentoConVector[];
};

export type EjecutorPersistenciaIndexacion = Pick<typeof db, 'delete' | 'insert' | 'update'>;

const claveFragmento = ({ tipo, indice, idioma }: Pick<FragmentoPreparado, 'tipo' | 'indice' | 'idioma'>) =>
  `${tipo}\0${indice}\0${idioma}`;

function autoresPreferidos(autoresTexto: string | null, autoresCanonicos: string[]): string[] {
  const autoresEdicion = [...new Set((autoresTexto ?? '')
    .split(',')
    .map((nombre) => nombre.trim())
    .filter(Boolean))];
  return autoresEdicion.length > 0 ? autoresEdicion : autoresCanonicos;
}

export async function prepararIndexacionEdicion(
  edicionId: number,
  espacio: string
): Promise<PlanIndexacionEdicion | null> {
  const [fila] = await db.select({
    obraId: edicion.obraId,
    titulo: edicion.titulo,
    autoresTexto: edicion.autoresTexto,
    idioma: edicion.idioma,
    isbn13: edicion.isbn13,
    editorial: edicion.editorial,
    anio: edicion.anio,
    paginas: edicion.paginas,
    sinopsis: edicion.sinopsis,
    generos: goodreadsObra.generos,
    serie: goodreadsObra.serieTitulo,
    serieNumero: obra.serieNum
  }).from(edicion)
    .innerJoin(obra, eq(obra.id, edicion.obraId))
    .leftJoin(goodreadsObra, eq(goodreadsObra.obraId, edicion.obraId))
    .where(eq(edicion.id, edicionId))
    .limit(1);
  if (!fila) return null;

  const [autores, tags, existentes] = await Promise.all([
    db.select({ nombre: autor.nombre }).from(obraAutor)
      .innerJoin(autor, eq(autor.id, obraAutor.autorId))
      .where(eq(obraAutor.obraId, fila.obraId))
      .orderBy(asc(obraAutor.orden), asc(autor.id)),
    db.select({ nombre: tag.nombre }).from(edicionTag)
      .innerJoin(tag, eq(tag.id, edicionTag.tagId))
      .where(eq(edicionTag.edicionId, edicionId))
      .orderBy(asc(tag.nombre)),
    db.select({
      tipo: fragmentoSemantico.tipo,
      indice: fragmentoSemantico.indice,
      idioma: fragmentoSemantico.idioma,
      huella: fragmentoSemantico.huella
    }).from(fragmentoSemantico).where(and(
      eq(fragmentoSemantico.edicionId, edicionId),
      eq(fragmentoSemantico.espacio, espacio)
    ))
  ]);

  const deseados = construirFragmentos({
    titulo: fila.titulo,
    autores: autoresPreferidos(fila.autoresTexto, autores.map(({ nombre }) => nombre)),
    idioma: fila.idioma,
    isbn13: fila.isbn13,
    editorial: fila.editorial,
    anio: fila.anio,
    paginas: fila.paginas,
    sinopsis: fila.sinopsis,
    tags: tags.map(({ nombre }) => nombre),
    generos: fila.generos ?? [],
    serie: fila.serie,
    serieNumero: fila.serieNumero
  });
  const existentesPorClave = new Map(existentes.map((fragmento) => [claveFragmento(fragmento), fragmento]));
  const clavesDeseadas = new Set(deseados.map(claveFragmento));

  return {
    edicionId,
    espacio,
    sinCambios: deseados.filter((fragmento) =>
      existentesPorClave.get(claveFragmento(fragmento))?.huella === fragmento.huella),
    pendientes: deseados.filter((fragmento) =>
      existentesPorClave.get(claveFragmento(fragmento))?.huella !== fragmento.huella),
    clavesObsoletas: existentes
      .filter((fragmento) => !clavesDeseadas.has(claveFragmento(fragmento)))
      .map(({ tipo, indice, idioma }) => ({ tipo, indice, idioma }))
  };
}

export async function generarEmbeddingsPlanesIndexacion(
  planes: PlanIndexacionEdicion[],
  cliente: ClienteEmbeddings,
  maxTextosPorPeticion = 256
): Promise<IndexacionPreparada> {
  if (planes.some((plan) => plan.espacio !== cliente.espacio)) {
    throw new Error('El espacio de todos los planes debe coincidir con el del cliente.');
  }
  const pendientes = planes.flatMap((plan) =>
    plan.pendientes.map((fragmento) => ({ plan, fragmento })));
  const fragmentos: FragmentoConVector[] = [];

  for (let inicio = 0; inicio < pendientes.length; inicio += maxTextosPorPeticion) {
    const grupo = pendientes.slice(inicio, inicio + maxTextosPorPeticion);
    const embeddings = await cliente.embed(grupo.map(({ fragmento }) => fragmento.texto), 'search_document');
    if (embeddings.length !== grupo.length || embeddings.some((vector) => vector.length !== cliente.dimensiones)) {
      throw new Error(`El modelo de embeddings debe devolver ${cliente.dimensiones} dimensiones por texto.`);
    }
    fragmentos.push(...grupo.map((pendiente, indice) => ({
      ...pendiente,
      embedding: embeddings[indice]
    })));
  }

  return { planes, fragmentos };
}

export function filtrarIndexacionPreparada(
  preparacion: IndexacionPreparada,
  edicionIds: ReadonlySet<number>
): IndexacionPreparada {
  const planes = preparacion.planes.filter(({ edicionId }) => edicionIds.has(edicionId));
  const planesVigentes = new Set(planes);
  return {
    planes,
    fragmentos: preparacion.fragmentos.filter(({ plan }) => planesVigentes.has(plan))
  };
}

export async function persistirIndexacionPreparada(
  preparacion: IndexacionPreparada,
  cliente: ClienteEmbeddings,
  ejecutor: EjecutorPersistenciaIndexacion
): Promise<ResultadoIndexacion> {
  const { planes, fragmentos } = preparacion;

  const resultado: ResultadoIndexacion = {
    creados: 0,
    actualizados: 0,
    omitidos: planes.reduce((total, plan) => total + plan.sinCambios.length, 0),
    eliminados: 0
  };

  for (const { plan, fragmento, embedding } of fragmentos) {
    const clave = and(
      eq(fragmentoSemantico.edicionId, plan.edicionId),
      eq(fragmentoSemantico.espacio, plan.espacio),
      eq(fragmentoSemantico.tipo, fragmento.tipo),
      eq(fragmentoSemantico.indice, fragmento.indice),
      eq(fragmentoSemantico.idioma, fragmento.idioma)
    );
    const actualizados = await ejecutor.update(fragmentoSemantico).set({
      texto: fragmento.texto,
      huella: fragmento.huella,
      modeloGeneracion: cliente.modelo,
      embedding,
      actualizado: new Date()
    }).where(clave).returning({ id: fragmentoSemantico.id });

    if (actualizados.length) {
      resultado.actualizados += actualizados.length;
    } else {
      await ejecutor.insert(fragmentoSemantico).values({
        edicionId: plan.edicionId,
        tipo: fragmento.tipo,
        indice: fragmento.indice,
        idioma: fragmento.idioma,
        texto: fragmento.texto,
        huella: fragmento.huella,
        espacio: plan.espacio,
        modeloGeneracion: cliente.modelo,
        embedding
      });
      resultado.creados++;
    }
  }

  for (const plan of planes) {
    for (const obsoleto of plan.clavesObsoletas) {
      const eliminados = await ejecutor.delete(fragmentoSemantico).where(and(
        eq(fragmentoSemantico.edicionId, plan.edicionId),
        eq(fragmentoSemantico.espacio, plan.espacio),
        eq(fragmentoSemantico.tipo, obsoleto.tipo),
        eq(fragmentoSemantico.indice, obsoleto.indice),
        eq(fragmentoSemantico.idioma, obsoleto.idioma)
      )).returning({ id: fragmentoSemantico.id });
      resultado.eliminados += eliminados.length;
    }
  }

  return resultado;
}

export async function ejecutarPlanesIndexacion(
  planes: PlanIndexacionEdicion[],
  cliente: ClienteEmbeddings,
  maxTextosPorPeticion = 256
): Promise<ResultadoIndexacion> {
  const preparacion = await generarEmbeddingsPlanesIndexacion(
    planes,
    cliente,
    maxTextosPorPeticion
  );
  return db.transaction((tx) => persistirIndexacionPreparada(preparacion, cliente, tx));
}

export async function indexarEdicion(
  edicionId: number,
  cliente: ClienteEmbeddings
): Promise<ResultadoIndexacion> {
  const plan = await prepararIndexacionEdicion(edicionId, cliente.espacio);
  if (!plan) return { creados: 0, actualizados: 0, omitidos: 0, eliminados: 0 };
  return ejecutarPlanesIndexacion([plan], cliente);
}
