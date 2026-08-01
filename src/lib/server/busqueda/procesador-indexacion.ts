import {
  confirmarTrabajosIndexacion,
  reclamarTrabajosIndexacion,
  reintentarTrabajosIndexacion,
  type TrabajoReclamado
} from './cola-indexacion';
import {
  filtrarIndexacionPreparada,
  generarEmbeddingsPlanesIndexacion,
  persistirIndexacionPreparada,
  prepararIndexacionEdicion,
  type PlanIndexacionEdicion,
  type ResultadoIndexacion
} from './indice-semantico';
import type { ClienteEmbeddings } from './openrouter-embeddings';

export type InformeIndexacionPendiente = ResultadoIndexacion & {
  reclamados: number;
  completados: number;
  reintentados: number;
};

type ResultadoEjecucionTrabajos = ResultadoIndexacion & {
  completados: number;
};

export type DependenciasProcesadorIndexacion = {
  reclamar(opciones: { limite?: number; leaseMs?: number }): Promise<TrabajoReclamado[]>;
  preparar(edicionId: number, espacio: string): Promise<PlanIndexacionEdicion | null>;
  ejecutar(
    planes: PlanIndexacionEdicion[],
    trabajos: TrabajoReclamado[],
    cliente: ClienteEmbeddings,
    maxTextosPorPeticion?: number
  ): Promise<ResultadoEjecucionTrabajos>;
  reintentar(trabajos: TrabajoReclamado[], error: unknown): Promise<number>;
};

type OpcionesProcesadorIndexacion = {
  cliente: ClienteEmbeddings;
  limite?: number;
  leaseMs?: number;
  maxTextosPorPeticion?: number;
};

const resultadoVacio = (): ResultadoIndexacion => ({
  creados: 0,
  actualizados: 0,
  omitidos: 0,
  eliminados: 0
});

export async function ejecutarTrabajosIndexacion(
  planes: PlanIndexacionEdicion[],
  trabajos: TrabajoReclamado[],
  cliente: ClienteEmbeddings,
  maxTextosPorPeticion?: number
): Promise<ResultadoEjecucionTrabajos> {
  const preparacion = await generarEmbeddingsPlanesIndexacion(
    planes,
    cliente,
    maxTextosPorPeticion
  );
  const { completados, resultado } = await confirmarTrabajosIndexacion(
    trabajos,
    async (tx, trabajosVigentes) => {
      const edicionIdsVigentes = new Set(trabajosVigentes.map(({ edicionId }) => edicionId));
      return persistirIndexacionPreparada(
        filtrarIndexacionPreparada(preparacion, edicionIdsVigentes),
        cliente,
        tx
      );
    }
  );
  return { ...resultado, completados };
}

export function crearProcesadorIndexacion(dependencias: DependenciasProcesadorIndexacion) {
  return async function procesarIndexacionPendiente(
    opciones: OpcionesProcesadorIndexacion
  ): Promise<InformeIndexacionPendiente> {
    const trabajos = await dependencias.reclamar({
      limite: opciones.limite,
      leaseMs: opciones.leaseMs
    });
    if (trabajos.length === 0) {
      return {
        reclamados: 0,
        completados: 0,
        reintentados: 0,
        ...resultadoVacio()
      };
    }

    try {
      const preparados = await Promise.all(trabajos.map(({ edicionId }) =>
        dependencias.preparar(edicionId, opciones.cliente.espacio)));
      const planes = preparados.filter((plan): plan is PlanIndexacionEdicion => plan !== null);
      const { completados, ...resultado } = await dependencias.ejecutar(
        planes,
        trabajos,
        opciones.cliente,
        opciones.maxTextosPorPeticion
      );
      return {
        reclamados: trabajos.length,
        completados,
        reintentados: 0,
        ...resultado
      };
    } catch (error) {
      const reintentados = await dependencias.reintentar(trabajos, error);
      return {
        reclamados: trabajos.length,
        completados: 0,
        reintentados,
        ...resultadoVacio()
      };
    }
  };
}

const procesarConDependenciasPredeterminadas = crearProcesadorIndexacion({
  reclamar: reclamarTrabajosIndexacion,
  preparar: prepararIndexacionEdicion,
  ejecutar: ejecutarTrabajosIndexacion,
  reintentar: reintentarTrabajosIndexacion
});

export async function procesarIndexacionPendiente(
  opciones: OpcionesProcesadorIndexacion
): Promise<InformeIndexacionPendiente> {
  return procesarConDependenciasPredeterminadas(opciones);
}
