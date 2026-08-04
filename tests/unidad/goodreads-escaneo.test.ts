import { describe, expect, it } from 'vitest';
import { buscarGoodreadsPorIsbn } from '../../src/lib/server/enriquecimiento/goodreads-escaneo';
import type {
  ClienteGoodreads, DatosGoodreads, IdentidadGoodreads, RespuestaGoodreads
} from '../../src/lib/server/goodreads/cliente';

const ISBN = '9788466623414';
const PORTADA =
  'https://m.media-amazon.com/images/S/compressed.photo.goodreads.com/books/1311585513i/12134916.jpg';

const identidad: IdentidadGoodreads = {
  legacyId: '12134916', workId: '2439628',
  tituloDesnudo: 'El libro del día del juicio final', autor: 'Connie Willis',
  valoracion: 4.03, valoraciones: 66531, paginas: 784
};

const detalle: DatosGoodreads = {
  legacyId: '12134916', workId: '2439628',
  titulo: 'El libro del día del juicio final',
  isbn13: ISBN, autor: 'Connie Willis', idiomaNombre: 'Spanish; Castilian', portadaUrl: PORTADA,
  descripcion: 'A mediados del siglo XXI, Kivrin decide viajar en el tiempo.',
  generos: ['Science Fiction'], serieTitulo: 'Oxford Time Travel', seriePosicion: '1',
  paginas: 784, valoracion: 4.03, valoraciones: 66531, resenas: 7565, distribucion: null
};

/** Un cliente de mentira con las dos respuestas que se le quieran dar. */
function clienteCon(
  auto: RespuestaGoodreads<IdentidadGoodreads>,
  libro: RespuestaGoodreads<DatosGoodreads>,
  registro: { autocompletados: string[]; detalles: string[] } = { autocompletados: [], detalles: [] }
): ClienteGoodreads {
  return {
    async autocompletar(termino) { registro.autocompletados.push(termino); return auto; },
    async porLegacyId(legacyId) { registro.detalles.push(legacyId); return libro; }
  };
}

describe('buscarGoodreadsPorIsbn', () => {
  it('convierte un libro de Goodreads a la entrada del catálogo', async () => {
    const resultado = await buscarGoodreadsPorIsbn(ISBN,
      clienteCon({ estado: 'ok', datos: identidad }, { estado: 'ok', datos: detalle }));

    expect(resultado).toEqual({
      libro: {
        titulo: 'El libro del día del juicio final',
        autores: ['Connie Willis'],
        idioma: 'spa',
        isbn: ISBN,
        editorial: null,
        anio: null,
        paginas: null,
        // La descripción de Goodreads NO se copia a la edición: vive solo en el
        // bloque atribuido «En Goodreads» de la ficha.
        sinopsis: null,
        fuente: 'goodreads'
      },
      portadaUrl: PORTADA
    });
  });

  /**
   * El idioma sale de lo que dice Goodreads, no de una constante.
   *
   * Antes se fijaba `spa` para todo libro. Como `resolver` empareja ediciones
   * por (título, autor, IDIOMA) y `normalizarTitulo` pliega los acentos,
   * escanear un «Dracula» inglés con un «Drácula» español ya en el catálogo
   * coincidía en los tres campos: el ejemplar inglés se archivaba como copia de
   * la edición española y `altaLibro` descartaba su ISBN en silencio. El nombre
   * del idioma ya venía en la respuesta y se tiraba.
   */
  it('lee el idioma que publica Goodreads en vez de suponer español', async () => {
    const enIngles = await buscarGoodreadsPorIsbn(ISBN, clienteCon(
      { estado: 'ok', datos: identidad },
      { estado: 'ok', datos: { ...detalle, idiomaNombre: 'English' } }
    ));
    const enEspanol = await buscarGoodreadsPorIsbn(ISBN,
      clienteCon({ estado: 'ok', datos: identidad }, { estado: 'ok', datos: detalle }));

    expect(enIngles?.libro.idioma).toBe('eng');
    expect(enEspanol?.libro.idioma).toBe('spa');
  });

  it('declara «und» cuando Goodreads no dice el idioma o no lo conocemos', async () => {
    const sinIdioma = await buscarGoodreadsPorIsbn(ISBN, clienteCon(
      { estado: 'ok', datos: identidad },
      { estado: 'ok', datos: { ...detalle, idiomaNombre: null } }
    ));
    const raro = await buscarGoodreadsPorIsbn(ISBN, clienteCon(
      { estado: 'ok', datos: identidad },
      { estado: 'ok', datos: { ...detalle, idiomaNombre: 'Klingon' } }
    ));

    // `und` es un código ISO 639-2 de verdad y pasa la validación de la
    // confirmación; inventar `spa` es lo que fundía ediciones ajenas.
    expect(sinIdioma?.libro.idioma).toBe('und');
    expect(raro?.libro.idioma).toBe('und');
    expect(/^[a-z]{3}$/.test(sinIdioma!.libro.idioma)).toBe(true);
  });

  it('busca por el ISBN normalizado y pide el detalle del legacyId que le contestan', async () => {
    const registro = { autocompletados: [] as string[], detalles: [] as string[] };
    await buscarGoodreadsPorIsbn('978-84-666-2341-4',
      clienteCon({ estado: 'ok', datos: identidad }, { estado: 'ok', datos: detalle }, registro));

    expect(registro.autocompletados).toEqual([ISBN]);
    expect(registro.detalles).toEqual(['12134916']);
  });

  // `autocompletar` es una búsqueda de texto: pedirle un ISBN no garantiza que
  // conteste ese libro. Sin esto, un ISBN que Goodreads no conoce daría de alta
  // una edición con el título de OTRO libro.
  it('rechaza un detalle cuyo ISBN-13 no es el que se escaneó', async () => {
    const otro = { ...detalle, isbn13: '9780441172719' };
    const sinIsbn = { ...detalle, isbn13: null };

    expect(await buscarGoodreadsPorIsbn(ISBN,
      clienteCon({ estado: 'ok', datos: identidad }, { estado: 'ok', datos: otro }))).toBeNull();
    expect(await buscarGoodreadsPorIsbn(ISBN,
      clienteCon({ estado: 'ok', datos: identidad }, { estado: 'ok', datos: sinIsbn }))).toBeNull();
  });

  // Se comparan ISBN NORMALIZADOS, no cadenas: Goodreads publica el suyo con
  // guiones según la edición.
  it('acepta un detalle cuyo ISBN-13 viene con guiones', async () => {
    const conGuiones = { ...detalle, isbn13: '978-84-666-2341-4' };
    const resultado = await buscarGoodreadsPorIsbn(ISBN,
      clienteCon({ estado: 'ok', datos: identidad }, { estado: 'ok', datos: conGuiones }));

    expect(resultado?.libro.isbn).toBe(ISBN);
  });

  /**
   * Al revés que en `emparejarObra`, donde un `fallo` corta a propósito.
   * Escaneando, «Goodreads no contesta» y «Goodreads no lo tiene» llevan al
   * mismo sitio: la edición mínima con su ISBN y su trabajo en la cola.
   */
  it('trata un fallo del servicio como ausencia, no como error', async () => {
    const fallaAuto = await buscarGoodreadsPorIsbn(ISBN,
      clienteCon({ estado: 'fallo', motivo: 'HTTP 503.' }, { estado: 'ok', datos: detalle }));
    const vacioAuto = await buscarGoodreadsPorIsbn(ISBN,
      clienteCon({ estado: 'vacio' }, { estado: 'ok', datos: detalle }));
    const fallaDetalle = await buscarGoodreadsPorIsbn(ISBN,
      clienteCon({ estado: 'ok', datos: identidad }, { estado: 'fallo', motivo: 'Cloudflare.' }));
    const vacioDetalle = await buscarGoodreadsPorIsbn(ISBN,
      clienteCon({ estado: 'ok', datos: identidad }, { estado: 'vacio' }));

    for (const r of [fallaAuto, vacioAuto, fallaDetalle, vacioDetalle]) expect(r).toBeNull();
  });

  it('no pide el detalle si el autocompletado no encontró nada', async () => {
    const registro = { autocompletados: [] as string[], detalles: [] as string[] };
    await buscarGoodreadsPorIsbn(ISBN, clienteCon({ estado: 'vacio' }, { estado: 'vacio' }, registro));

    expect(registro.detalles).toEqual([]);
  });

  it('devuelve null sin consultar a Goodreads si el ISBN no es válido', async () => {
    const registro = { autocompletados: [] as string[], detalles: [] as string[] };
    const resultado = await buscarGoodreadsPorIsbn('9788499180305',
      clienteCon({ estado: 'ok', datos: identidad }, { estado: 'ok', datos: detalle }, registro));

    expect(resultado).toBeNull();
    expect(registro.autocompletados).toEqual([]);
  });

  it('usa el autor del autocompletado cuando el detalle no lo trae', async () => {
    const resultado = await buscarGoodreadsPorIsbn(ISBN,
      clienteCon({ estado: 'ok', datos: identidad }, { estado: 'ok', datos: { ...detalle, autor: null } }));

    expect(resultado?.libro.autores).toEqual(['Connie Willis']);
  });

  it('deja los autores vacíos si no hay autor por ninguna vía', async () => {
    const resultado = await buscarGoodreadsPorIsbn(ISBN, clienteCon(
      { estado: 'ok', datos: { ...identidad, autor: null } },
      { estado: 'ok', datos: { ...detalle, autor: null } }
    ));

    expect(resultado?.libro.autores).toEqual([]);
  });

  it('descarta una portada de un host que el catálogo no descarga', async () => {
    const resultado = await buscarGoodreadsPorIsbn(ISBN, clienteCon(
      { estado: 'ok', datos: identidad },
      { estado: 'ok', datos: { ...detalle, portadaUrl: 'https://cdn.ajeno.test/p.jpg' } }
    ));

    expect(resultado?.libro.titulo).toBe('El libro del día del juicio final');
    expect(resultado?.portadaUrl).toBeNull();
  });

  it('descarta un detalle sin título', async () => {
    const resultado = await buscarGoodreadsPorIsbn(ISBN, clienteCon(
      { estado: 'ok', datos: identidad },
      { estado: 'ok', datos: { ...detalle, titulo: '   ' } }
    ));

    expect(resultado).toBeNull();
  });

  /**
   * `GOODREADS_DESACTIVADO` apaga TODA salida a Goodreads, no solo el refresco
   * del bloque de la ficha: es el mismo endpoint detrás del mismo Cloudflare.
   */
  it('con GOODREADS_DESACTIVADO no consulta ni una vez', async () => {
    const previo = process.env.GOODREADS_DESACTIVADO;
    process.env.GOODREADS_DESACTIVADO = '1';
    try {
      const registro = { autocompletados: [] as string[], detalles: [] as string[] };
      const resultado = await buscarGoodreadsPorIsbn(ISBN,
        clienteCon({ estado: 'ok', datos: identidad }, { estado: 'ok', datos: detalle }, registro));

      expect(resultado).toBeNull();
      expect(registro.autocompletados).toEqual([]);
      expect(registro.detalles).toEqual([]);
    } finally {
      // `= previo` con `previo` sin definir dejaría la cadena «undefined», que
      // no es '1' pero sí contamina al resto de la suite.
      if (previo === undefined) delete process.env.GOODREADS_DESACTIVADO;
      else process.env.GOODREADS_DESACTIVADO = previo;
    }
  });
});
