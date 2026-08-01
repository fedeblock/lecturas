import { describe, expect, it } from 'vitest';
import {
  crearProcesadorIndexacion,
  type DependenciasProcesadorIndexacion
} from '../../src/lib/server/busqueda/procesador-indexacion';
import type { TrabajoReclamado } from '../../src/lib/server/busqueda/cola-indexacion';
import type {
  PlanIndexacionEdicion,
  ResultadoIndexacion
} from '../../src/lib/server/busqueda/indice-semantico';
import type { ClienteEmbeddings } from '../../src/lib/server/busqueda/openrouter-embeddings';

const cliente: ClienteEmbeddings = {
  modelo: 'openai/text-embedding-3-small',
  espacio: 'openai/text-embedding-3-small:dimensions=1024:chunks=v1',
  dimensiones: 1024,
  async embed() {
    throw new Error('La unidad no debe llamar a OpenRouter.');
  }
};

const trabajos: TrabajoReclamado[] = [
  { edicionId: 11, version: 2, tokenReclamacion: 'lease-edicion-11' },
  { edicionId: 22, version: 3, tokenReclamacion: 'lease-edicion-22' }
];

function plan(edicionId: number): PlanIndexacionEdicion {
  return {
    edicionId,
    espacio: cliente.espacio,
    sinCambios: [],
    pendientes: [],
    clavesObsoletas: []
  };
}

function dependenciasBase(
  reemplazos: Partial<DependenciasProcesadorIndexacion> = {}
): DependenciasProcesadorIndexacion {
  return {
    async reclamar() {
      return [];
    },
    async preparar() {
      throw new Error('No debería preparar ediciones.');
    },
    async ejecutar() {
      throw new Error('No debería ejecutar planes.');
    },
    async completar() {
      throw new Error('No debería completar trabajos.');
    },
    async reintentar() {
      throw new Error('No debería reintentar trabajos.');
    },
    ...reemplazos
  };
}

const resultadoVacio: ResultadoIndexacion = {
  creados: 0,
  actualizados: 0,
  omitidos: 0,
  eliminados: 0
};

describe('worker incremental de indexación semántica', () => {
  it('devuelve un informe vacío sin preparar ni generar embeddings cuando la cola está vacía', async () => {
    const reclamos: Array<{ limite?: number; leaseMs?: number }> = [];
    const procesar = crearProcesadorIndexacion(dependenciasBase({
      async reclamar(opciones) {
        reclamos.push(opciones);
        return [];
      }
    }));

    await expect(procesar({ cliente, limite: 7, leaseMs: 12_000 })).resolves.toEqual({
      reclamados: 0,
      completados: 0,
      reintentados: 0,
      ...resultadoVacio
    });
    expect(reclamos).toEqual([{ limite: 7, leaseMs: 12_000 }]);
  });

  it('prepara dos ediciones, ejecuta ambos planes juntos y completa sus leases', async () => {
    const preparaciones: Array<{ edicionId: number; espacio: string }> = [];
    const ejecuciones: Array<{
      planes: PlanIndexacionEdicion[];
      maxTextosPorPeticion: number | undefined;
    }> = [];
    const completados: TrabajoReclamado[][] = [];
    const planes = trabajos.map(({ edicionId }) => plan(edicionId));
    const procesar = crearProcesadorIndexacion(dependenciasBase({
      async reclamar() {
        return trabajos;
      },
      async preparar(edicionId, espacio) {
        preparaciones.push({ edicionId, espacio });
        return planes.find((actual) => actual.edicionId === edicionId) ?? null;
      },
      async ejecutar(recibidos, _cliente, maxTextosPorPeticion) {
        ejecuciones.push({ planes: recibidos, maxTextosPorPeticion });
        return { creados: 3, actualizados: 4, omitidos: 5, eliminados: 6 };
      },
      async completar(recibidos) {
        completados.push(recibidos);
        return recibidos.length;
      }
    }));

    await expect(procesar({ cliente, maxTextosPorPeticion: 40 })).resolves.toEqual({
      reclamados: 2,
      completados: 2,
      reintentados: 0,
      creados: 3,
      actualizados: 4,
      omitidos: 5,
      eliminados: 6
    });
    expect(preparaciones).toEqual([
      { edicionId: 11, espacio: cliente.espacio },
      { edicionId: 22, espacio: cliente.espacio }
    ]);
    expect(ejecuciones).toEqual([{
      planes,
      maxTextosPorPeticion: 40
    }]);
    expect(completados).toEqual([trabajos]);
  });

  it('completa el trabajo de una edición desaparecida sin ejecutar planes', async () => {
    const completados: TrabajoReclamado[][] = [];
    const [desaparecido] = trabajos;
    const procesar = crearProcesadorIndexacion(dependenciasBase({
      async reclamar() {
        return [desaparecido];
      },
      async preparar() {
        return null;
      },
      async completar(recibidos) {
        completados.push(recibidos);
        return 1;
      }
    }));

    await expect(procesar({ cliente })).resolves.toEqual({
      reclamados: 1,
      completados: 1,
      reintentados: 0,
      ...resultadoVacio
    });
    expect(completados).toEqual([[desaparecido]]);
  });

  it('reintenta cada lease reclamado cuando falla el proveedor', async () => {
    const fallo = new Error('OpenRouter no disponible');
    const reintentos: Array<{ trabajos: TrabajoReclamado[]; error: unknown }> = [];
    const procesar = crearProcesadorIndexacion(dependenciasBase({
      async reclamar() {
        return trabajos;
      },
      async preparar(edicionId) {
        return plan(edicionId);
      },
      async ejecutar() {
        throw fallo;
      },
      async reintentar(recibidos, error) {
        reintentos.push({ trabajos: recibidos, error });
        return recibidos.length;
      }
    }));

    await expect(procesar({ cliente })).resolves.toEqual({
      reclamados: 2,
      completados: 0,
      reintentados: 2,
      ...resultadoVacio
    });
    expect(reintentos).toEqual([{ trabajos, error: fallo }]);
  });
});
