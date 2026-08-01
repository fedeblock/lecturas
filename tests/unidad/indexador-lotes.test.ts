import { describe, expect, it } from 'vitest';
import {
  crearIndexadorEnLotes,
  type DependenciasIndexadorLotes
} from '../../src/lib/server/busqueda/indexador-lotes';
import type { ClienteEmbeddings } from '../../src/lib/server/busqueda/openrouter-embeddings';

const cliente: ClienteEmbeddings = {
  modelo: 'modelo-batch',
  espacio: 'espacio-prueba',
  dimensiones: 3,
  async embed() {
    throw new Error('La unidad no debe generar embeddings reales.');
  }
};

const planVacio = (edicionId: number) => ({
  edicionId,
  espacio: cliente.espacio,
  sinCambios: [],
  pendientes: [],
  clavesObsoletas: []
});

describe('indexador semántico por lotes', () => {
  it('pagina cinco ediciones por ID estable sin repetir ni omitir filas', async () => {
    const ids = [1, 2, 3, 4, 5];
    const consultas: Array<{ despuesDe: number; limite: number }> = [];
    const procesados: number[][] = [];
    const dependencias: DependenciasIndexadorLotes = {
      async listarEdicionIds(despuesDe, limite) {
        consultas.push({ despuesDe, limite });
        return ids.filter((id) => id > despuesDe).slice(0, limite);
      },
      prepararIndexacionEdicion: async (id) => planVacio(id),
      async ejecutarPlanesIndexacion(planes) {
        procesados.push(planes.map(({ edicionId }) => edicionId));
        const cantidad = planes.length;
        return {
          creados: cantidad,
          actualizados: cantidad * 2,
          omitidos: cantidad * 3,
          eliminados: cantidad * 4
        };
      }
    };
    const indexarEnLotes = crearIndexadorEnLotes(dependencias);

    await expect(indexarEnLotes({ cliente, tamanoLote: 2 })).resolves.toEqual({
      ediciones: 5,
      creados: 5,
      actualizados: 10,
      omitidos: 15,
      eliminados: 20
    });
    expect(procesados).toEqual([[1, 2], [3, 4], [5]]);
    expect(consultas).toEqual([
      { despuesDe: 0, limite: 2 },
      { despuesDe: 2, limite: 2 },
      { despuesDe: 4, limite: 2 }
    ]);
  });

  it('usa lotes de 64 y peticiones de 256 sin ejecutar una página vacía', async () => {
    const ids = Array.from({ length: 64 }, (_, indice) => indice + 1);
    const consultas: Array<{ despuesDe: number; limite: number }> = [];
    const ejecuciones: Array<{ ids: number[]; maxTextos: number | undefined }> = [];
    const indexarEnLotes = crearIndexadorEnLotes({
      async listarEdicionIds(despuesDe, limite) {
        consultas.push({ despuesDe, limite });
        return ids.filter((id) => id > despuesDe).slice(0, limite);
      },
      prepararIndexacionEdicion: async (id) => planVacio(id),
      async ejecutarPlanesIndexacion(planes, _cliente, maxTextos) {
        ejecuciones.push({
          ids: planes.map(({ edicionId }) => edicionId),
          maxTextos
        });
        return { creados: 0, actualizados: 0, omitidos: 0, eliminados: 0 };
      }
    });

    await expect(indexarEnLotes({ cliente })).resolves.toMatchObject({ ediciones: 64 });
    expect(consultas).toEqual([
      { despuesDe: 0, limite: 64 },
      { despuesDe: 64, limite: 64 }
    ]);
    expect(ejecuciones).toEqual([{ ids, maxTextos: 256 }]);
  });

  it.each([
    ['un lote vacío', { tamanoLote: 0 }],
    ['un lote fraccionario', { tamanoLote: 1.5 }],
    ['una petición vacía', { maxTextosPorPeticion: 0 }],
    ['una petición mayor a 256', { maxTextosPorPeticion: 257 }]
  ])('rechaza %s antes de consultar ediciones', async (_caso, opciones) => {
    let consultas = 0;
    const indexarEnLotes = crearIndexadorEnLotes({
      async listarEdicionIds() {
        consultas++;
        return [];
      },
      async prepararIndexacionEdicion() {
        throw new Error('No debería preparar planes.');
      },
      async ejecutarPlanesIndexacion() {
        throw new Error('No debería ejecutar planes.');
      }
    });

    await expect(indexarEnLotes({ cliente, ...opciones })).rejects.toThrow(RangeError);
    expect(consultas).toBe(0);
  });
});
