import type {
  PlanIndexacionEdicion,
  ResultadoIndexacion
} from './indice-semantico';
import type { ClienteEmbeddings } from './openrouter-embeddings';

type OpcionesIndexadorLotes = {
  cliente: ClienteEmbeddings;
  tamanoLote?: number;
  desdeEdicionId?: number;
  maxTextosPorPeticion?: number;
};

type InformeIndexadorLotes = ResultadoIndexacion & { ediciones: number };

export type DependenciasIndexadorLotes = {
  listarEdicionIds(despuesDe: number, limite: number): Promise<number[]>;
  prepararIndexacionEdicion(
    edicionId: number,
    espacio: string
  ): Promise<PlanIndexacionEdicion | null>;
  ejecutarPlanesIndexacion(
    planes: PlanIndexacionEdicion[],
    cliente: ClienteEmbeddings,
    maxTextosPorPeticion?: number
  ): Promise<ResultadoIndexacion>;
};

const dependenciasPredeterminadas: DependenciasIndexadorLotes = {
  async listarEdicionIds(despuesDe, limite) {
    const [{ asc, gt }, { db }, { edicion }] = await Promise.all([
      import('drizzle-orm'),
      import('../db'),
      import('../db/schema')
    ]);
    const filas = await db.select({ id: edicion.id })
      .from(edicion)
      .where(gt(edicion.id, despuesDe))
      .orderBy(asc(edicion.id))
      .limit(limite);
    return filas.map(({ id }) => id);
  },
  async prepararIndexacionEdicion(...argumentos) {
    const { prepararIndexacionEdicion } = await import('./indice-semantico');
    return prepararIndexacionEdicion(...argumentos);
  },
  async ejecutarPlanesIndexacion(...argumentos) {
    const { ejecutarPlanesIndexacion } = await import('./indice-semantico');
    return ejecutarPlanesIndexacion(...argumentos);
  }
};

export function crearIndexadorEnLotes(dependencias: DependenciasIndexadorLotes) {
  return async function indexarEnLotes({
    cliente,
    tamanoLote = 64,
    desdeEdicionId = 0,
    maxTextosPorPeticion = 256
  }: OpcionesIndexadorLotes): Promise<InformeIndexadorLotes> {
    if (!Number.isInteger(tamanoLote) || tamanoLote <= 0) {
      throw new RangeError('tamanoLote must be a positive integer.');
    }
    if (!Number.isInteger(maxTextosPorPeticion)
      || maxTextosPorPeticion <= 0
      || maxTextosPorPeticion > 256) {
      throw new RangeError('maxTextosPorPeticion must be an integer between 1 and 256.');
    }
    const informe: InformeIndexadorLotes = {
      ediciones: 0,
      creados: 0,
      actualizados: 0,
      omitidos: 0,
      eliminados: 0
    };
    let ultimoId = desdeEdicionId;

    while (true) {
      const ids = await dependencias.listarEdicionIds(ultimoId, tamanoLote);
      if (ids.length === 0) return informe;
      const planes = (await Promise.all(ids.map((id) =>
        dependencias.prepararIndexacionEdicion(id, cliente.espacio))))
        .filter((plan): plan is PlanIndexacionEdicion => plan !== null);
      const resultado = await dependencias.ejecutarPlanesIndexacion(
        planes,
        cliente,
        maxTextosPorPeticion
      );

      informe.ediciones += ids.length;
      informe.creados += resultado.creados;
      informe.actualizados += resultado.actualizados;
      informe.omitidos += resultado.omitidos;
      informe.eliminados += resultado.eliminados;

      if (ids.length < tamanoLote) return informe;
      ultimoId = ids.at(-1)!;
    }
  };
}

const indexarConDependenciasPredeterminadas = crearIndexadorEnLotes(dependenciasPredeterminadas);

export async function indexarEnLotes(
  opciones: OpcionesIndexadorLotes
): Promise<InformeIndexadorLotes> {
  return indexarConDependenciasPredeterminadas(opciones);
}
