import { describe, expect, it } from 'vitest';
import {
  crearProcesadorDerivaciones,
  type DependenciasProcesadorDerivaciones
} from '../../src/lib/server/enriquecimiento/procesador-derivaciones';
import type { ClienteDerivaciones } from '../../src/lib/server/enriquecimiento/derivaciones';

const cliente: ClienteDerivaciones = {
  async derivar() {
    throw new Error('La unidad no debe llamar a OpenRouter.');
  }
};

describe('proceso secuencial de derivaciones', () => {
  it('recorre todas las páginas por ID sin atascarse en las primeras 25 ediciones', async () => {
    const ids = Array.from({ length: 57 }, (_, indice) => indice + 1);
    const consultas: Array<{ despuesDe: number; limite: number }> = [];
    const procesados: number[] = [];
    let activas = 0;
    let maxActivas = 0;
    const dependencias: DependenciasProcesadorDerivaciones = {
      async listarEdicionesCandidatas(despuesDe, limite) {
        consultas.push({ despuesDe, limite });
        return ids.filter((id) => id > despuesDe).slice(0, limite);
      },
      async generar(edicionId) {
        activas++;
        maxActivas = Math.max(maxActivas, activas);
        await Promise.resolve();
        procesados.push(edicionId);
        activas--;
        return { propuestaId: edicionId + 100, creada: edicionId % 2 === 1 };
      }
    };

    const procesar = crearProcesadorDerivaciones(dependencias);

    await expect(procesar({ cliente })).resolves.toEqual({
      procesadas: 57,
      propuestas: 29,
      sinCambios: 28,
      errores: 0
    });
    expect(procesados).toEqual(ids);
    expect(maxActivas).toBe(1);
    expect(consultas).toEqual([
      { despuesDe: 0, limite: 25 },
      { despuesDe: 25, limite: 25 },
      { despuesDe: 50, limite: 25 }
    ]);
  });

  it('continúa con la edición siguiente cuando una derivación falla', async () => {
    const errores: Array<{ edicionId: number; error: unknown }> = [];
    const dependencias: DependenciasProcesadorDerivaciones = {
      async listarEdicionesCandidatas(despuesDe) {
        return despuesDe === 0 ? [4, 7, 9] : [];
      },
      async generar(edicionId) {
        if (edicionId === 7) throw new Error('fallo controlado');
        return edicionId === 4 ? { propuestaId: 40, creada: true } : null;
      },
      informarError(edicionId, error) {
        errores.push({ edicionId, error });
      }
    };

    const procesar = crearProcesadorDerivaciones(dependencias);

    await expect(procesar({ cliente, tamanoPagina: 3 })).resolves.toEqual({
      procesadas: 3,
      propuestas: 1,
      sinCambios: 1,
      errores: 1
    });
    expect(errores).toHaveLength(1);
    expect(errores[0]).toMatchObject({ edicionId: 7 });
  });

  it.each([0, -1, 1.5])('rechaza tamaño de página inválido %s antes de consultar', async (tamanoPagina) => {
    let consultas = 0;
    const procesar = crearProcesadorDerivaciones({
      async listarEdicionesCandidatas() {
        consultas++;
        return [];
      },
      async generar() {
        throw new Error('No debería generar propuestas.');
      }
    });

    await expect(procesar({ cliente, tamanoPagina })).rejects.toThrow(RangeError);
    expect(consultas).toBe(0);
  });

  it('rechaza una página que no avanza el cursor para evitar un bucle', async () => {
    const procesar = crearProcesadorDerivaciones({
      async listarEdicionesCandidatas() {
        return [8, 7];
      },
      async generar() {
        throw new Error('No debería generar propuestas.');
      }
    });

    await expect(procesar({ cliente })).rejects.toThrow(
      'Las ediciones candidatas deben venir ordenadas por ID y avanzar el cursor.'
    );
  });
});
