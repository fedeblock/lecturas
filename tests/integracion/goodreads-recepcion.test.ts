import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { autor, edicion, goodreadsObra, obra, obraAutor } from '../../src/lib/server/db/schema';
import type {
  ClienteGoodreads, DatosGoodreads, IdentidadGoodreads, RespuestaGoodreads
} from '../../src/lib/server/goodreads/cliente';
import {
  recepcionParaFicha, refrescarRecepcion
} from '../../src/lib/server/goodreads/recepcion';
import { limpiarTablas } from '../ayudas/db';

const IDENTIDAD: IdentidadGoodreads = {
  legacyId: '634003', workId: '1000030', tituloDesnudo: 'Conde cero',
  autor: 'William Gibson', valoracion: 4.02, valoraciones: 61428, paginas: 256
};

const DATOS: DatosGoodreads = {
  legacyId: '634003', workId: '1000030', titulo: 'Conde cero',
  isbn13: '9788445074707', autor: 'William Gibson', idiomaNombre: 'Spanish; Castilian',
  portadaUrl: 'https://m.media-amazon.com/images/S/compressed.photo.goodreads.com/books/1.jpg',
  descripcion: 'Una novela del Sprawl.',
  generos: ['Science Fiction', 'Cyberpunk'],
  serieTitulo: 'Sprawl', seriePosicion: '2', paginas: 256,
  valoracion: 4.02, valoraciones: 61428, resenas: 1520,
  distribucion: [1200, 3400, 9800, 21000, 26028]
};

/**
 * Todo lo que la ficha ve de una obra. `enlace` no está en la fila: se deriva
 * del `legacyId`, que es lo que hace que no exista una columna más donde quedar
 * desincronizado.
 */
const ESPERADA = {
  valoracion: 4.02, valoraciones: 61428, resenas: 1520,
  distribucion: [1200, 3400, 9800, 21000, 26028],
  generos: ['Science Fiction', 'Cyberpunk'],
  serieTitulo: 'Sprawl', seriePosicion: '2',
  paginas: 256,
  descripcion: 'Una novela del Sprawl.',
  enlace: 'https://www.goodreads.com/book/show/634003'
};

const VACIO = { estado: 'vacio' } as const;
const fallo = (motivo: string) => ({ estado: 'fallo', motivo }) as const;

function cliente(parcial: Partial<ClienteGoodreads> = {}): ClienteGoodreads {
  return {
    autocompletar: async (): Promise<RespuestaGoodreads<IdentidadGoodreads>> =>
      ({ estado: 'ok', datos: IDENTIDAD }),
    porLegacyId: async (): Promise<RespuestaGoodreads<DatosGoodreads>> =>
      ({ estado: 'ok', datos: DATOS }),
    ...parcial
  };
}

async function sembrarObra(opciones: {
  isbn13?: string | null; ediciones?: number; conAutor?: boolean; goodreadsId?: string;
} = {}) {
  const [o] = await db.insert(obra)
    .values({ tituloCanonico: 'Conde Cero', tituloNorm: 'conde cero' }).returning();

  if (opciones.conAutor !== false) {
    const [a] = await db.insert(autor)
      .values({ nombre: 'William Gibson', nombreNorm: 'william gibson' }).returning();
    await db.insert(obraAutor).values({ obraId: o.id, autorId: a.id, orden: 0 });
  }

  const cuantas = opciones.ediciones ?? 1;
  for (let i = 0; i < cuantas; i++) {
    await db.insert(edicion).values({
      obraId: o.id, titulo: 'Conde Cero', tituloNorm: 'conde cero', idioma: 'spa',
      isbn13: i === 0 ? (opciones.isbn13 ?? '9788445074022') : null,
      goodreadsId: i === 0 ? (opciones.goodreadsId ?? null) : null
    });
  }
  return o.id;
}

const filaDe = async (obraId: number) => (await db.select().from(goodreadsObra)
  .where(eq(goodreadsObra.obraId, obraId)).limit(1))[0];

describe('refrescarRecepcion', () => {
  beforeEach(limpiarTablas);

  it('guarda la recepción y la devuelve', async () => {
    const obraId = await sembrarObra();

    expect(await refrescarRecepcion(obraId, { cliente: cliente() })).toEqual(ESPERADA);

    const fila = await filaDe(obraId);
    expect(fila.estado).toBe('ok');
    expect(fila.via).toBe('isbn');
    expect(fila.legacyId).toBe('634003');
    expect(fila.resenas).toBe(1520);
    expect(fila.intentos).toBe(0);
  });

  it('una obra con tres ediciones hace un solo emparejamiento', async () => {
    const obraId = await sembrarObra({ ediciones: 3 });
    let autocompletados = 0;
    let datos = 0;

    await refrescarRecepcion(obraId, {
      cliente: cliente({
        autocompletar: async () => { autocompletados++; return { estado: 'ok', datos: IDENTIDAD }; },
        porLegacyId: async () => { datos++; return { estado: 'ok', datos: DATOS }; }
      })
    });

    expect(autocompletados).toBe(1);
    expect(datos).toBe(1);
  });

  it('un "vacio" del proveedor queda como sin-coincidencia, sin contar intentos', async () => {
    const obraId = await sembrarObra();

    expect(await refrescarRecepcion(obraId, {
      cliente: cliente({ autocompletar: async () => VACIO })
    })).toBeNull();

    const fila = await filaDe(obraId);
    expect(fila.estado).toBe('sin-coincidencia');
    expect(fila.intentos).toBe(0);
  });

  /**
   * El caso que motivó separar «vacio» de «fallo». Antes los dos terminaban en
   * sin-coincidencia, con SIETE días de frescura y sin reintento: un corte de
   * Cloudflare de cinco minutos dejaba sin bloque toda ficha que se abriera
   * durante ese rato, por una semana.
   */
  it('un "fallo" del proveedor queda como error, con backoff y no como sin-coincidencia', async () => {
    const obraId = await sembrarObra();

    await refrescarRecepcion(obraId, {
      cliente: cliente({ autocompletar: async () => fallo('Respuesta vacía (Cloudflare).') })
    });

    const fila = await filaDe(obraId);
    expect(fila.estado).toBe('error');
    expect(fila.intentos).toBe(1);
    expect(fila.ultimoError).toMatch(/Cloudflare/);
    expect(fila.proximoIntento.getTime()).toBeGreaterThan(fila.consultado.getTime());
  });

  it('un fallo del cliente que lanza queda como error con reintento creciente, sin propagar', async () => {
    const obraId = await sembrarObra();

    expect(await refrescarRecepcion(obraId, {
      cliente: cliente({ porLegacyId: async () => { throw new Error('ECONNRESET'); } })
    })).toBeNull();

    const primera = await filaDe(obraId);
    expect(primera.estado).toBe('error');
    expect(primera.ultimoError).toContain('ECONNRESET');

    await refrescarRecepcion(obraId, {
      cliente: cliente({ porLegacyId: async () => fallo('otra vez') })
    });

    const segunda = await filaDe(obraId);
    expect(segunda.intentos).toBeGreaterThan(0);
    expect(segunda.estado).toBe('error');
  });

  it('un refresco posterior con éxito limpia el error', async () => {
    const obraId = await sembrarObra();
    await refrescarRecepcion(obraId, {
      cliente: cliente({ porLegacyId: async () => fallo('caído') })
    });

    await refrescarRecepcion(obraId, { cliente: cliente() });

    const fila = await filaDe(obraId);
    expect(fila.estado).toBe('ok');
    expect(fila.intentos).toBe(0);
    expect(fila.ultimoError).toBeNull();
  });

  /**
   * La descripción se guarda SIN etiquetas.
   *
   * Goodreads solo ofrece la variante `stripped:true` en `__NEXT_DATA__`;
   * donde no está, el cliente cae en la que trae HTML —5 de las 11 filas de la
   * base de desarrollo entraron así—. La plantilla escapa, así que sin esto la
   * ficha muestra `<br/>` y `<i>` literales. Se limpia al guardar y no al
   * pintar para que la columna sirva igual en una exportación o en una pantalla
   * futura, que es la misma decisión que ya se tomó con Calibre.
   */
  it('guarda la descripción en texto plano aunque Goodreads la mande con HTML', async () => {
    const obraId = await sembrarObra();

    await refrescarRecepcion(obraId, {
      cliente: cliente({
        porLegacyId: async () => ({
          estado: 'ok',
          datos: {
            ...DATOS,
            descripcion: '<p>Una novela del <i>Sprawl</i>.</p><p>Y su secuela.</p>'
          }
        })
      })
    });

    expect((await filaDe(obraId)).descripcion)
      .toBe('Una novela del Sprawl.\nY su secuela.');
  });

  /**
   * Un fallo no borra el bloque. Los datos siguen en la fila —`guardarFallo`
   * hace un upsert parcial— y antes `aRecepcion` los escondía por filtrar por
   * `estado`, así que un tropiezo transitorio hacía desaparecer una valoración
   * perfectamente buena durante días.
   */
  it('tras un fallo sigue devolviendo lo último bueno que tenía la fila', async () => {
    const obraId = await sembrarObra();
    await refrescarRecepcion(obraId, { cliente: cliente() });

    const trasFallo = await refrescarRecepcion(obraId, {
      cliente: cliente({ autocompletar: async () => fallo('Cloudflare') })
    });

    expect(trasFallo).toEqual(ESPERADA);
    expect((await filaDe(obraId)).estado).toBe('error');
  });

  it('tras un sin-coincidencia también sigue devolviendo lo último bueno', async () => {
    const obraId = await sembrarObra();
    await refrescarRecepcion(obraId, { cliente: cliente() });

    const trasVacio = await refrescarRecepcion(obraId, {
      cliente: cliente({ autocompletar: async () => VACIO })
    });

    expect(trasVacio).toEqual(ESPERADA);
    expect((await filaDe(obraId)).estado).toBe('sin-coincidencia');
  });

  /**
   * El id de Goodreads de Calibre corta la cascada sin consultar nada: si está
   * mal, la obra se quedaba sin bloque para siempre reintentando el mismo id
   * condenado, con el ISBN de la edición sin probar nunca.
   */
  it('si el id de Goodreads de Calibre no existe, reintenta con el ISBN', async () => {
    const obraId = await sembrarObra({ goodreadsId: '999999999', isbn13: '9788445074022' });
    const pedidos: string[] = [];

    const r = await refrescarRecepcion(obraId, {
      cliente: cliente({
        autocompletar: async (t) => { pedidos.push(t); return { estado: 'ok', datos: IDENTIDAD }; },
        porLegacyId: async (id) =>
          id === '999999999' ? VACIO : { estado: 'ok', datos: DATOS }
      })
    });

    expect(r).toEqual(ESPERADA);
    const fila = await filaDe(obraId);
    expect(fila.via).toBe('isbn');
    expect(fila.legacyId).toBe('634003');
    expect(pedidos).toEqual(['9788445074022']);
  });

  it('si el id de Calibre falla por red, NO reintenta la cascada: es un error', async () => {
    const obraId = await sembrarObra({ goodreadsId: '999999999', isbn13: '9788445074022' });
    let autocompletados = 0;

    await refrescarRecepcion(obraId, {
      cliente: cliente({
        autocompletar: async () => { autocompletados++; return { estado: 'ok', datos: IDENTIDAD }; },
        porLegacyId: async () => fallo('Cloudflare')
      })
    });

    expect(autocompletados).toBe(0);
    expect((await filaDe(obraId)).estado).toBe('error');
  });

  it('cero valoraciones se guarda como valoracion null', async () => {
    const obraId = await sembrarObra();

    await refrescarRecepcion(obraId, {
      cliente: cliente({
        porLegacyId: async () => ({ estado: 'ok', datos: { ...DATOS, valoracion: null, valoraciones: 0 } })
      })
    });

    const fila = await filaDe(obraId);
    expect(fila.valoracion).toBeNull();
    expect(fila.valoraciones).toBe(0);
  });

  it('NUNCA toca la edición, ni su columna de búsqueda', async () => {
    const obraId = await sembrarObra();
    const [antes] = await db.select().from(edicion).where(eq(edicion.obraId, obraId)).limit(1);

    await refrescarRecepcion(obraId, { cliente: cliente() });

    const [despues] = await db.select().from(edicion).where(eq(edicion.obraId, obraId)).limit(1);
    expect(despues).toEqual(antes);
  });
});

describe('recepcionParaFicha', () => {
  beforeEach(limpiarTablas);

  /**
   * `load` no consulta Goodreads NUNCA: solo lee la caché y avisa si hace
   * falta refrescar. `data-sveltekit-preload-data="hover"` ejecuta el `load`
   * de cada tarjeta al pasar el mouse por una grilla, así que con la consulta
   * acá un barrido de mouse lanzaba decenas de peticiones a un tercero.
   */
  it('sin caché no consulta nada y pide refresco', async () => {
    const obraId = await sembrarObra();

    const { recepcion, necesitaRefresco } = await recepcionParaFicha(obraId);

    expect(recepcion).toBeNull();
    expect(necesitaRefresco).toBe(true);
    // Y no dejó fila: no hubo consulta.
    expect(await db.select().from(goodreadsObra)).toHaveLength(0);
  });

  it('con caché fresca devuelve los datos y no pide refresco', async () => {
    const obraId = await sembrarObra();
    await refrescarRecepcion(obraId, { cliente: cliente() });

    const { recepcion, necesitaRefresco } = await recepcionParaFicha(obraId);

    expect(recepcion).toEqual(ESPERADA);
    expect(necesitaRefresco).toBe(false);
  });

  /**
   * Stale-while-revalidate: una fila vencida se muestra igual mientras se
   * revalida. Antes se descartaba y la ficha quedaba sin bloque hasta que el
   * refresco terminara — o para siempre, si Goodreads no contestaba.
   */
  it('una caché vencida se sigue mostrando, y pide refresco', async () => {
    const obraId = await sembrarObra();
    await refrescarRecepcion(obraId, { cliente: cliente() });

    const dentroDe31Dias = new Date(Date.now() + 31 * 24 * 60 * 60 * 1000);
    const { recepcion, necesitaRefresco } = await recepcionParaFicha(obraId, { ahora: dentroDe31Dias });

    expect(recepcion).toEqual(ESPERADA);
    expect(necesitaRefresco).toBe(true);
  });

  it('un sin-coincidencia sin datos previos no muestra bloque ni pide refresco', async () => {
    const obraId = await sembrarObra();
    await refrescarRecepcion(obraId, { cliente: cliente({ autocompletar: async () => VACIO }) });

    const { recepcion, necesitaRefresco } = await recepcionParaFicha(obraId);

    expect(recepcion).toBeNull();
    expect(necesitaRefresco).toBe(false);
  });

  it('con GOODREADS_DESACTIVADO no pide refresco pero sirve lo cacheado', async () => {
    const obraId = await sembrarObra();
    await refrescarRecepcion(obraId, { cliente: cliente() });

    const { recepcion, necesitaRefresco } = await recepcionParaFicha(obraId, { desactivado: true });

    expect(recepcion).toEqual(ESPERADA);
    expect(necesitaRefresco).toBe(false);
  });

  /**
   * El motivo documentado para poner GOODREADS_DESACTIVADO es que rote la
   * clave. Antes, al día 31 la fila vencía, se descartaba y la biblioteca
   * entera perdía el bloque obra por obra, sin ningún error a la vista.
   */
  it('con GOODREADS_DESACTIVADO sirve lo cacheado aunque esté vencido', async () => {
    const obraId = await sembrarObra();
    await refrescarRecepcion(obraId, { cliente: cliente() });

    const dentroDe31Dias = new Date(Date.now() + 31 * 24 * 60 * 60 * 1000);
    const { recepcion, necesitaRefresco } = await recepcionParaFicha(obraId, {
      desactivado: true, ahora: dentroDe31Dias
    });

    expect(recepcion).toEqual(ESPERADA);
    expect(necesitaRefresco).toBe(false);
  });

  it('borrar la obra borra su recepción', async () => {
    const obraId = await sembrarObra();
    await refrescarRecepcion(obraId, { cliente: cliente() });

    await db.delete(obra).where(eq(obra.id, obraId));

    expect(await db.select().from(goodreadsObra)).toHaveLength(0);
  });
});

describe('refrescarUnaVez', () => {
  beforeEach(limpiarTablas);

  it('dos llamadas simultáneas comparten un solo refresco', async () => {
    const { refrescarUnaVez } = await import('../../src/lib/server/goodreads/recepcion');
    const obraId = await sembrarObra();
    let consultas = 0;

    const espia = cliente({
      autocompletar: async () => {
        consultas++;
        await new Promise((r) => setTimeout(r, 20));
        return { estado: 'ok', datos: IDENTIDAD };
      }
    });

    await Promise.all([
      refrescarUnaVez(obraId, { cliente: espia }),
      refrescarUnaVez(obraId, { cliente: espia })
    ]);

    expect(consultas).toBe(1);
  });

  it('con GOODREADS_DESACTIVADO no consulta ni escribe', async () => {
    const { refrescarUnaVez } = await import('../../src/lib/server/goodreads/recepcion');
    const obraId = await sembrarObra();

    const r = await refrescarUnaVez(obraId, {
      desactivado: true,
      cliente: cliente({
        autocompletar: async () => { throw new Error('no debería consultarse'); }
      })
    });

    expect(r).toBeNull();
    expect(await db.select().from(goodreadsObra)).toHaveLength(0);
  });
});
