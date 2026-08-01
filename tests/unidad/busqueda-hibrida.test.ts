import { describe, expect, it, vi } from 'vitest';
import { buscarHibrida } from '../../src/lib/server/busqueda/hibrida';

const resultado = (edicionId: number) => ({ edicionId, obraId: edicionId, titulo: String(edicionId), idioma: 'spa', autores: '', anio: null, puntuacion: 1, tieneFisico: false, tieneDigital: true, tienePortada: false });

describe('buscarHibrida', () => {
  it('fusiona los IDs semánticos y conserva el extracto del mejor chunk', async () => {
    const resultados = await buscarHibrida('desierto', {
      buscarTexto: async () => [resultado(1), resultado(2)],
      buscarSemantica: async () => [
        { edicionId: 2, tipo: 'sinopsis', extracto: 'Arrakis es un desierto.', distancia: 0.02 },
        { edicionId: 3, tipo: 'temas', extracto: 'Ecología y poder.', distancia: 0.15 }
      ],
      buscarPorIds: async () => [resultado(2), resultado(3)]
    });

    expect(resultados.map((r) => r.edicionId)).toEqual([2, 1, 3]);
    expect(resultados.find((r) => r.edicionId === 2)?.extracto).toBe('Arrakis es un desierto.');
    expect(resultados.find((r) => r.edicionId === 3)?.extracto).toBe('Ecología y poder.');
    expect(resultados.find((r) => r.edicionId === 1)?.extracto).toBeUndefined();
  });

  it('vuelve a texto intacto si el proveedor semántico falla', async () => {
    const textual = [resultado(1)];
    const resultados = await buscarHibrida('desierto', {
      buscarTexto: async () => textual,
      buscarSemantica: async () => { throw new Error('sin crédito'); },
      buscarPorIds: async () => []
    });

    expect(resultados).toEqual(textual);
  });

  it('aplica los filtros simultáneos al ranking textual y a las tarjetas semánticas', async () => {
    const semanticId = 3;
    const filtros = { texto: 'memoria y laberintos', autor: 'Borges' };
    const buscarTexto = vi.fn().mockResolvedValue([resultado(1)]);
    const buscarSemantica = vi.fn().mockResolvedValue([
      { edicionId: semanticId, tipo: 'sinopsis', extracto: 'Un jardín de senderos.', distancia: 0.04 }
    ]);
    const buscarPorIds = vi.fn().mockResolvedValue([resultado(semanticId)]);

    await buscarHibrida('memoria y laberintos', {
      filtros,
      buscarTexto,
      buscarSemantica,
      buscarPorIds
    });

    expect(buscarTexto).toHaveBeenCalledWith('memoria y laberintos', { filtros });
    expect(buscarPorIds).toHaveBeenCalledWith([semanticId], filtros);
  });

  it('resuelve una consulta sólo estructurada sin generar embeddings', async () => {
    const filtros = { texto: '', autor: 'Borges' };
    const textual = [resultado(1)];
    const buscarTexto = vi.fn().mockResolvedValue(textual);
    const buscarSemantica = vi.fn().mockResolvedValue([]);

    const resultados = await buscarHibrida('', { filtros, buscarTexto, buscarSemantica });

    expect(resultados).toEqual(textual);
    expect(buscarTexto).toHaveBeenCalledWith('', { filtros });
    expect(buscarSemantica).not.toHaveBeenCalled();
  });
});
