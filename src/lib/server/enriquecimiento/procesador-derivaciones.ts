import type { ClienteDerivaciones } from './gpt-oss';
import type { ResultadoPropuestaDerivada } from './derivaciones';

export type InformeDerivaciones = {
  procesadas: number;
  propuestas: number;
  sinCambios: number;
  errores: number;
};

export type DependenciasProcesadorDerivaciones = {
  listarEdicionesCandidatas(despuesDe: number, limite: number): Promise<number[]>;
  generar(
    edicionId: number,
    cliente: ClienteDerivaciones
  ): Promise<ResultadoPropuestaDerivada | null>;
  informarError?(edicionId: number, error: unknown): void;
};

export async function listarEdicionesCandidatas(despuesDe: number, limite: number): Promise<number[]> {
  const [{ and, asc, eq, gt, isNotNull, ne, or, sql }, { db }, esquema] = await Promise.all([
    import('drizzle-orm'),
    import('../db'),
    import('../db/schema')
  ]);
  const { edicion, propuestaEnriquecimiento } = esquema;
  const filas = await db.selectDistinct({ id: edicion.id })
    .from(edicion)
    .leftJoin(propuestaEnriquecimiento, and(
      eq(propuestaEnriquecimiento.edicionId, edicion.id),
      eq(propuestaEnriquecimiento.estado, 'pendiente'),
      ne(propuestaEnriquecimiento.proveedor, 'gpt-oss')
    ))
    .where(and(
      gt(edicion.id, despuesDe),
      or(
        isNotNull(propuestaEnriquecimiento.id),
        sql`length(btrim(coalesce(${edicion.sinopsis}, ''), ${' \n\r\t'})) > 0`
      )
    ))
    .orderBy(asc(edicion.id))
    .limit(limite);
  return filas.map(({ id }) => id);
}

const dependenciasPredeterminadas: DependenciasProcesadorDerivaciones = {
  listarEdicionesCandidatas,
  async generar(...argumentos) {
    const { generarPropuestaDerivadaConEstado } = await import('./derivaciones');
    return generarPropuestaDerivadaConEstado(...argumentos);
  },
  informarError(edicionId, error) {
    const detalle = error instanceof Error ? error.message : String(error);
    console.error(`No se pudo derivar la edición ${edicionId}: ${detalle}`);
  }
};

export function crearProcesadorDerivaciones(dependencias: DependenciasProcesadorDerivaciones) {
  return async function procesarDerivaciones(opciones: {
    cliente: ClienteDerivaciones;
    tamanoPagina?: number;
    desdeEdicionId?: number;
  }): Promise<InformeDerivaciones> {
    const { cliente, tamanoPagina = 25, desdeEdicionId = 0 } = opciones;
    if (!Number.isInteger(tamanoPagina) || tamanoPagina <= 0) {
      throw new RangeError('tamanoPagina debe ser un entero positivo.');
    }

    const informe: InformeDerivaciones = {
      procesadas: 0,
      propuestas: 0,
      sinCambios: 0,
      errores: 0
    };
    let ultimoId = desdeEdicionId;

    while (true) {
      const ids = await dependencias.listarEdicionesCandidatas(ultimoId, tamanoPagina);
      if (ids.length === 0) return informe;
      if (ids.some((id, indice) => id <= ultimoId || (indice > 0 && id <= ids[indice - 1]))) {
        throw new Error('Las ediciones candidatas deben venir ordenadas por ID y avanzar el cursor.');
      }

      for (const edicionId of ids) {
        informe.procesadas++;
        try {
          const resultado = await dependencias.generar(edicionId, cliente);
          if (resultado?.creada) informe.propuestas++;
          else informe.sinCambios++;
        } catch (error) {
          informe.errores++;
          dependencias.informarError?.(edicionId, error);
        }
      }

      ultimoId = ids.at(-1)!;
      if (ids.length < tamanoPagina) return informe;
    }
  };
}

const procesarConDependenciasPredeterminadas = crearProcesadorDerivaciones(dependenciasPredeterminadas);

export async function procesarDerivaciones(opciones: {
  cliente: ClienteDerivaciones;
  tamanoPagina?: number;
  desdeEdicionId?: number;
}): Promise<InformeDerivaciones> {
  return procesarConDependenciasPredeterminadas(opciones);
}
