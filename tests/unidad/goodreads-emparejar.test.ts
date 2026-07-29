import { describe, expect, it } from 'vitest';
import type {
  ClienteGoodreads, DatosGoodreads, IdentidadGoodreads, RespuestaGoodreads
} from '../../src/lib/server/goodreads/cliente';
import {
  asinUtil, coincideConConfianza, edicionDeReferencia, emparejarObra, idGoodreadsUtil,
  type EdicionParaEmparejar, type Emparejamiento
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

const ok = (datos: IdentidadGoodreads): RespuestaGoodreads<IdentidadGoodreads> =>
  ({ estado: 'ok', datos });
const VACIO = { estado: 'vacio' } as const;
const FALLO = { estado: 'fallo', motivo: 'Respuesta vacía (Cloudflare).' } as const;

/** Un cliente que registra qué términos se le pidieron, en orden. */
function clienteEspia(respuestas: Record<string, RespuestaGoodreads<IdentidadGoodreads>>) {
  const pedidos: string[] = [];
  const cliente: ClienteGoodreads = {
    async autocompletar(termino) {
      pedidos.push(termino);
      return respuestas[termino] ?? VACIO;
    },
    async porLegacyId(): Promise<RespuestaGoodreads<DatosGoodreads>> {
      throw new Error('emparejarObra no debe pedir datos completos');
    }
  };
  return { cliente, pedidos };
}

/** El emparejamiento de una respuesta que tiene que haber salido bien. */
function emp(r: RespuestaGoodreads<Emparejamiento>): Emparejamiento {
  if (r.estado !== 'ok') throw new Error(`se esperaba ok, llegó ${r.estado}`);
  return r.datos;
}

describe('idGoodreadsUtil', () => {
  it('acepta un entero y recorta espacios', () => {
    expect(idGoodreadsUtil(' 19453357 ')).toBe('19453357');
  });

  it('rechaza lo que no es un entero', () => {
    // Los 13 ids de Goodreads de la biblioteca se escribieron a mano: son los
    // más propensos a traer una URL, un slug o un espacio de más.
    for (const malo of [null, '', 'https://goodreads.com/book/show/123', '123-el-titulo', 'abc']) {
      expect(idGoodreadsUtil(malo)).toBeNull();
    }
  });
});

describe('asinUtil', () => {
  it('acepta un ASIN de diez alfanuméricos y lo pasa a mayúsculas', () => {
    expect(asinUtil('b009uxlbb0')).toBe('B009UXLBB0');
  });

  it('rechaza el UUID que mobi-asin guarda como GUID de Kindle', () => {
    // 29 de los 151 identificadores sin ISBN de la biblioteca real tienen esta
    // forma. Sin filtro se le pasaban al autocompletado y su primer resultado
    // se aceptaba como emparejamiento bueno, sin guardia de confianza.
    expect(asinUtil('0a1a3330-0c06-4d3d-bb0f-f63cf99104f4')).toBeNull();
  });

  it('rechaza lo que Calibre guarda de más en esos mismos campos', () => {
    for (const malo of [
      null, '', 'B00', 'B009UXLBB0X',
      'https://amazon.es/dp/B009UXLBB0',
      'lo compré en 2012'
    ]) {
      expect(asinUtil(malo)).toBeNull();
    }
  });

  it('acepta diez dígitos: para un libro impreso el ASIN es el ISBN-10', () => {
    // Y el autocompletado los resuelve igual que un ISBN, así que descartarlos
    // habría perdido dos libros de la biblioteca a cambio de nada.
    expect(asinUtil('8445074022')).toBe('8445074022');
  });
});

describe('edicionDeReferencia', () => {
  it('prefiere el id de Goodreads, después ISBN, después ASIN', () => {
    const ediciones = [
      edicionBase({ id: 3, asin: 'B009UXLBB0' }),
      edicionBase({ id: 4, goodreadsId: '19453357' }),
      edicionBase({ id: 5, isbn13: '9788445074022' })
    ];
    expect(edicionDeReferencia(ediciones)?.id).toBe(4);
  });

  it('no cuenta como fuerza un identificador malformado', () => {
    const ediciones = [
      edicionBase({ id: 3, goodreadsId: 'no-es-un-id' }),
      edicionBase({ id: 5, isbn13: '9788445074022' })
    ];
    expect(edicionDeReferencia(ediciones)?.id).toBe(5);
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

    expect(emp(await emparejarObra([edicionBase({ goodreadsId: '19453357' })], cliente))).toEqual({
      edicionId: 1, legacyId: '19453357', workId: null, via: 'calibre'
    });
    expect(pedidos).toEqual([]);
  });

  it('ignora un id de Goodreads malformado y sigue con el ISBN', async () => {
    const { cliente, pedidos } = clienteEspia({ '9788445074022': ok(identidad()) });

    expect(emp(await emparejarObra(
      [edicionBase({ goodreadsId: 'https://goodreads.com/book/show/1', isbn13: '9788445074022' })],
      cliente
    )).via).toBe('isbn');
    expect(pedidos).toEqual(['9788445074022']);
  });

  it('con saltarCalibre ignora el id local y usa el ISBN', async () => {
    const { cliente, pedidos } = clienteEspia({ '9788445074022': ok(identidad()) });

    const r = emp(await emparejarObra(
      [edicionBase({ goodreadsId: '19453357', isbn13: '9788445074022' })],
      cliente, { saltarCalibre: true }
    ));

    expect(r).toEqual({ edicionId: 1, legacyId: '634003', workId: '1000030', via: 'isbn' });
    expect(pedidos).toEqual(['9788445074022']);
  });

  it('empareja por ISBN', async () => {
    const { cliente, pedidos } = clienteEspia({ '9788445074022': ok(identidad()) });

    expect(emp(await emparejarObra([edicionBase({ isbn13: '9788445074022' })], cliente))).toEqual({
      edicionId: 1, legacyId: '634003', workId: '1000030', via: 'isbn'
    });
    expect(pedidos).toEqual(['9788445074022']);
  });

  it('cae al ASIN cuando el ISBN no da resultado, y no exige confianza en ninguno de los dos', async () => {
    const { cliente, pedidos } = clienteEspia({
      '9788445074022': VACIO,
      // Un identificador duro identifica la edición: el título puede diferir
      // sin que eso sea un emparejamiento dudoso.
      B009UXLBB0: ok(identidad({ legacyId: '19453357', tituloDesnudo: 'El barón rampante', autor: 'Italo Calvino' }))
    });

    expect(emp(await emparejarObra(
      [edicionBase({ isbn13: '9788445074022', asin: 'B009UXLBB0' })], cliente
    ))).toEqual({ edicionId: 1, legacyId: '19453357', workId: '1000030', via: 'asin' });
    expect(pedidos).toEqual(['9788445074022', 'B009UXLBB0']);
  });

  it('no consulta un ASIN que no tiene forma de ASIN', async () => {
    const { cliente, pedidos } = clienteEspia({
      'Conde Cero William Gibson': ok(identidad())
    });

    // El valor basura no se pide, y la cascada pasa directo a título+autor.
    expect(emp(await emparejarObra(
      [edicionBase({ asin: 'lo compré en 2012' })], cliente
    )).via).toBe('titulo-autor');
    expect(pedidos).toEqual(['Conde Cero William Gibson']);
  });

  it('cae a título + primer autor y pide confianza', async () => {
    const { cliente, pedidos } = clienteEspia({ 'Conde Cero William Gibson': ok(identidad()) });

    expect(emp(await emparejarObra([edicionBase()], cliente))).toEqual({
      edicionId: 1, legacyId: '634003', workId: '1000030', via: 'titulo-autor'
    });
    expect(pedidos).toEqual(['Conde Cero William Gibson']);
  });

  it('descarta el emparejamiento por título cuando no hay confianza', async () => {
    const { cliente } = clienteEspia({
      'Los nombres Don DeLillo': ok(identidad({ tituloDesnudo: 'Los nombres propios', autor: 'Don DeLillo' }))
    });

    expect(await emparejarObra(
      [edicionBase({ titulo: 'Los nombres', autores: ['Don DeLillo'] })], cliente
    )).toEqual(VACIO);
  });

  it('un fallo de red corta la cascada y se propaga como fallo', async () => {
    // Seguir con el término siguiente convertiría «Goodreads no contesta» en
    // «este libro no está», que es la confusión que cuesta siete días de
    // frescura equivocada.
    const { cliente, pedidos } = clienteEspia({ '9788445074022': FALLO });

    const r = await emparejarObra(
      [edicionBase({ isbn13: '9788445074022', asin: 'B009UXLBB0' })], cliente
    );

    expect(r.estado).toBe('fallo');
    expect(pedidos).toEqual(['9788445074022']);
  });

  it('un fallo en el paso de título+autor también se propaga', async () => {
    const { cliente } = clienteEspia({ 'Conde Cero William Gibson': FALLO });
    expect((await emparejarObra([edicionBase()], cliente)).estado).toBe('fallo');
  });

  it('devuelve vacio cuando la edición no tiene ni identificadores ni autores', async () => {
    const { cliente, pedidos } = clienteEspia({});
    expect(await emparejarObra([edicionBase({ autores: [] })], cliente)).toEqual(VACIO);
    expect(pedidos).toEqual([]);
  });

  it('empareja una sola vez para una obra con tres ediciones', async () => {
    const { cliente, pedidos } = clienteEspia({ '9788445074022': ok(identidad()) });

    const r = emp(await emparejarObra([
      edicionBase({ id: 1 }),
      edicionBase({ id: 2, isbn13: '9788445074022' }),
      edicionBase({ id: 3 })
    ], cliente));

    expect(r.edicionId).toBe(2);
    expect(pedidos).toEqual(['9788445074022']);
  });
});
