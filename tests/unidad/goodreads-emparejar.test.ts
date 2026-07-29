import { describe, expect, it } from 'vitest';
import type { ClienteGoodreads, DatosGoodreads, IdentidadGoodreads } from '../../src/lib/server/goodreads/cliente';
import {
  coincideConConfianza, edicionDeReferencia, emparejarObra,
  type EdicionParaEmparejar
} from '../../src/lib/server/goodreads/emparejar';

function edicionBase(parcial: Partial<EdicionParaEmparejar> = {}): EdicionParaEmparejar {
  return {
    id: 1, titulo: 'Conde Cero', isbn13: null, asin: null,
    goodreadsId: null, autores: ['William Gibson'], ...parcial
  };
}

function identidad(parcial: Partial<IdentidadGoodreads> = {}): IdentidadGoodreads {
  return {
    legacyId: '634003', workId: '1000030', tituloDesnudo: 'Conde cero',
    autor: 'William Gibson', valoracion: 4.02, valoraciones: 61428,
    paginas: 256, ...parcial
  };
}

/** Un cliente que registra qué términos se le pidieron, en orden. */
function clienteEspia(respuestas: Record<string, IdentidadGoodreads | null>) {
  const pedidos: string[] = [];
  const cliente: ClienteGoodreads = {
    async autocompletar(termino) {
      pedidos.push(termino);
      return respuestas[termino] ?? null;
    },
    async porLegacyId(): Promise<DatosGoodreads | null> {
      throw new Error('emparejarObra no debe pedir datos completos');
    }
  };
  return { cliente, pedidos };
}

describe('edicionDeReferencia', () => {
  it('prefiere el id de Goodreads, después ISBN, después ASIN', () => {
    const ediciones = [
      edicionBase({ id: 3, asin: 'B009UXLBB0' }),
      edicionBase({ id: 4, goodreadsId: '19453357' }),
      edicionBase({ id: 5, isbn13: '9788445074022' })
    ];
    expect(edicionDeReferencia(ediciones)?.id).toBe(4);
  });

  it('a igualdad de identificador gana el id más bajo', () => {
    const ediciones = [
      edicionBase({ id: 9, isbn13: '9788445074022' }),
      edicionBase({ id: 2, isbn13: '9780451490988' })
    ];
    expect(edicionDeReferencia(ediciones)?.id).toBe(2);
  });

  it('devuelve la primera aunque ninguna tenga identificador', () => {
    expect(edicionDeReferencia([edicionBase({ id: 7 })])?.id).toBe(7);
  });

  it('devuelve null sin ediciones', () => {
    expect(edicionDeReferencia([])).toBeNull();
  });
});

describe('coincideConConfianza', () => {
  it('acepta las diferencias de mayúsculas y artículos que ya normaliza el catálogo', () => {
    expect(coincideConConfianza(
      { titulo: 'Conde Cero', autores: ['William Gibson'] },
      { tituloDesnudo: 'Conde cero', autor: 'William Gibson' }
    )).toBe(true);

    expect(coincideConConfianza(
      { titulo: 'El libro de los muertos', autores: ['Douglas Preston', 'Lincoln Child'] },
      { tituloDesnudo: 'El Libro de los Muertos', autor: 'Douglas Preston' }
    )).toBe(true);
  });

  it('acepta el paréntesis final que Goodreads a veces trae y a veces no', () => {
    expect(coincideConConfianza(
      { titulo: 'The Elements of Style (Annotated)', autores: ['William Strunk'] },
      { tituloDesnudo: 'The Elements of Style', autor: 'William Strunk' }
    )).toBe(true);

    expect(coincideConConfianza(
      { titulo: 'Cuentos', autores: ['Wang Meng'] },
      { tituloDesnudo: 'Cuentos (Estudios De Asia Y Africa)', autor: 'Wang Meng' }
    )).toBe(true);
  });

  it('acepta cuando coincide cualquiera de los autores locales, no solo el primero', () => {
    expect(coincideConConfianza(
      { titulo: 'El libro del día del juicio final', autores: ['Connie Willis', 'Rafael Marin Trechera'] },
      { tituloDesnudo: 'El libro del día del juicio final', autor: 'Rafael Marín Trechera' }
    )).toBe(true);
  });

  it('rechaza el autor mal escrito en los datos locales', () => {
    // Caso real: la biblioteca tiene «Stanislav Lem» y Goodreads «Stanisław Lem».
    expect(coincideConConfianza(
      { titulo: 'El Invencible', autores: ['Stanislav Lem'] },
      { tituloDesnudo: 'El invencible', autor: 'Stanislaw Lem' }
    )).toBe(false);
  });

  it('rechaza un título distinto aunque el autor coincida', () => {
    expect(coincideConConfianza(
      { titulo: 'Los nombres', autores: ['Don DeLillo'] },
      { tituloDesnudo: 'Los nombres propios', autor: 'Don DeLillo' }
    )).toBe(false);
  });

  it('rechaza cuando Goodreads no devuelve autor', () => {
    expect(coincideConConfianza(
      { titulo: 'Conde Cero', autores: ['William Gibson'] },
      { tituloDesnudo: 'Conde cero', autor: null }
    )).toBe(false);
  });

  it('rechaza cuando la edición local no tiene autores', () => {
    expect(coincideConConfianza(
      { titulo: 'Conde Cero', autores: [] },
      { tituloDesnudo: 'Conde cero', autor: 'William Gibson' }
    )).toBe(false);
  });
});

describe('emparejarObra', () => {
  it('usa el id de Goodreads de Calibre sin salir a la red', async () => {
    const { cliente, pedidos } = clienteEspia({});

    expect(await emparejarObra([edicionBase({ goodreadsId: '19453357' })], cliente)).toEqual({
      edicionId: 1, legacyId: '19453357', workId: null, via: 'calibre'
    });
    expect(pedidos).toEqual([]);
  });

  it('empareja por ISBN', async () => {
    const { cliente, pedidos } = clienteEspia({ '9788445074022': identidad() });

    expect(await emparejarObra([edicionBase({ isbn13: '9788445074022' })], cliente)).toEqual({
      edicionId: 1, legacyId: '634003', workId: '1000030', via: 'isbn'
    });
    expect(pedidos).toEqual(['9788445074022']);
  });

  it('cae al ASIN cuando el ISBN no da resultado, y no exige confianza en ninguno de los dos', async () => {
    const { cliente, pedidos } = clienteEspia({
      '9788445074022': null,
      // Un identificador duro identifica la edición: el título puede diferir
      // sin que eso sea un emparejamiento dudoso.
      B009UXLBB0: identidad({ legacyId: '19453357', tituloDesnudo: 'El barón rampante', autor: 'Italo Calvino' })
    });

    expect(await emparejarObra(
      [edicionBase({ isbn13: '9788445074022', asin: 'B009UXLBB0' })], cliente
    )).toEqual({ edicionId: 1, legacyId: '19453357', workId: '1000030', via: 'asin' });
    expect(pedidos).toEqual(['9788445074022', 'B009UXLBB0']);
  });

  it('cae a título + primer autor y pide confianza', async () => {
    const { cliente, pedidos } = clienteEspia({ 'Conde Cero William Gibson': identidad() });

    expect(await emparejarObra([edicionBase()], cliente)).toEqual({
      edicionId: 1, legacyId: '634003', workId: '1000030', via: 'titulo-autor'
    });
    expect(pedidos).toEqual(['Conde Cero William Gibson']);
  });

  it('descarta el emparejamiento por título cuando no hay confianza', async () => {
    const { cliente } = clienteEspia({
      'Los nombres Don DeLillo': identidad({ tituloDesnudo: 'Los nombres propios', autor: 'Don DeLillo' })
    });

    expect(await emparejarObra(
      [edicionBase({ titulo: 'Los nombres', autores: ['Don DeLillo'] })], cliente
    )).toBeNull();
  });

  it('devuelve null cuando la edición no tiene ni identificadores ni autores', async () => {
    const { cliente, pedidos } = clienteEspia({});
    expect(await emparejarObra([edicionBase({ autores: [] })], cliente)).toBeNull();
    expect(pedidos).toEqual([]);
  });

  it('empareja una sola vez para una obra con tres ediciones', async () => {
    const { cliente, pedidos } = clienteEspia({ '9788445074022': identidad() });

    const emparejamiento = await emparejarObra([
      edicionBase({ id: 1 }),
      edicionBase({ id: 2, isbn13: '9788445074022' }),
      edicionBase({ id: 3 })
    ], cliente);

    expect(emparejamiento?.edicionId).toBe(2);
    expect(pedidos).toEqual(['9788445074022']);
  });
});
