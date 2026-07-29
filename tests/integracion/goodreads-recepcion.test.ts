import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { autor, edicion, goodreadsObra, obra, obraAutor } from '../../src/lib/server/db/schema';
import type { ClienteGoodreads, DatosGoodreads, IdentidadGoodreads } from '../../src/lib/server/goodreads/cliente';
import { recepcionParaFicha, refrescarRecepcion } from '../../src/lib/server/goodreads/recepcion';
import { limpiarTablas } from '../ayudas/db';

const IDENTIDAD: IdentidadGoodreads = {
  legacyId: '634003', workId: '1000030', tituloDesnudo: 'Conde cero',
  autor: 'William Gibson', valoracion: 4.02, valoraciones: 61428, paginas: 256
};

const DATOS: DatosGoodreads = {
  legacyId: '634003', workId: '1000030', titulo: 'Conde cero',
  descripcion: 'Una novela del Sprawl.',
  generos: ['Science Fiction', 'Cyberpunk'],
  serieTitulo: 'Sprawl', seriePosicion: '2', paginas: 256,
  valoracion: 4.02, valoraciones: 61428, resenas: 1520
};

const ESPERADA = {
  valoracion: 4.02, valoraciones: 61428,
  generos: ['Science Fiction', 'Cyberpunk'],
  serieTitulo: 'Sprawl', seriePosicion: '2'
};

function cliente(parcial: Partial<ClienteGoodreads> = {}): ClienteGoodreads {
  return {
    autocompletar: async () => IDENTIDAD,
    porLegacyId: async () => DATOS,
    ...parcial
  };
}

async function sembrarObra(opciones: {
  isbn13?: string | null; ediciones?: number; conAutor?: boolean;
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
      isbn13: i === 0 ? (opciones.isbn13 ?? '9788445074022') : null
    });
  }
  return o.id;
}

describe('refrescarRecepcion', () => {
  beforeEach(limpiarTablas);

  it('guarda la recepción y la devuelve', async () => {
    const obraId = await sembrarObra();

    expect(await refrescarRecepcion(obraId, { cliente: cliente() })).toEqual(ESPERADA);

    const [fila] = await db.select().from(goodreadsObra)
      .where(eq(goodreadsObra.obraId, obraId)).limit(1);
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
        autocompletar: async () => { autocompletados++; return IDENTIDAD; },
        porLegacyId: async () => { datos++; return DATOS; }
      })
    });

    expect(autocompletados).toBe(1);
    expect(datos).toBe(1);
  });

  it('guarda sin-coincidencia y no lo trata como error', async () => {
    const obraId = await sembrarObra();

    expect(await refrescarRecepcion(obraId, {
      cliente: cliente({ autocompletar: async () => null })
    })).toBeNull();

    const [fila] = await db.select().from(goodreadsObra)
      .where(eq(goodreadsObra.obraId, obraId)).limit(1);
    expect(fila.estado).toBe('sin-coincidencia');
    expect(fila.intentos).toBe(0);
  });

  it('un fallo del cliente queda como error con reintento creciente, sin lanzar', async () => {
    const obraId = await sembrarObra();

    expect(await refrescarRecepcion(obraId, {
      cliente: cliente({ porLegacyId: async () => { throw new Error('ECONNRESET'); } })
    })).toBeNull();

    const [primera] = await db.select().from(goodreadsObra)
      .where(eq(goodreadsObra.obraId, obraId)).limit(1);
    expect(primera.estado).toBe('error');
    expect(primera.intentos).toBe(1);
    expect(primera.ultimoError).toContain('ECONNRESET');

    await refrescarRecepcion(obraId, {
      cliente: cliente({ porLegacyId: async () => { throw new Error('otra vez'); } })
    });

    const [segunda] = await db.select().from(goodreadsObra)
      .where(eq(goodreadsObra.obraId, obraId)).limit(1);
    expect(segunda.intentos).toBe(2);
    expect(segunda.proximoIntento.getTime()).toBeGreaterThan(primera.proximoIntento.getTime());
  });

  it('un refresco posterior con éxito limpia el error', async () => {
    const obraId = await sembrarObra();
    await refrescarRecepcion(obraId, {
      cliente: cliente({ porLegacyId: async () => null })
    });

    await refrescarRecepcion(obraId, { cliente: cliente() });

    const [fila] = await db.select().from(goodreadsObra)
      .where(eq(goodreadsObra.obraId, obraId)).limit(1);
    expect(fila.estado).toBe('ok');
    expect(fila.intentos).toBe(0);
    expect(fila.ultimoError).toBeNull();
  });

  it('cero valoraciones se guarda como valoracion null', async () => {
    const obraId = await sembrarObra();

    await refrescarRecepcion(obraId, {
      cliente: cliente({
        porLegacyId: async () => ({ ...DATOS, valoracion: null, valoraciones: 0 })
      })
    });

    const [fila] = await db.select().from(goodreadsObra)
      .where(eq(goodreadsObra.obraId, obraId)).limit(1);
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

  it('sin caché devuelve la promesa del refresco y no datos', async () => {
    const obraId = await sembrarObra();

    const { recepcion, refresco } = await recepcionParaFicha(obraId, { cliente: cliente() });

    expect(recepcion).toBeNull();
    expect(refresco).not.toBeNull();
    expect(await refresco).toEqual(ESPERADA);
  });

  it('con caché fresca no sale a la red', async () => {
    const obraId = await sembrarObra();
    await refrescarRecepcion(obraId, { cliente: cliente() });

    const { recepcion, refresco } = await recepcionParaFicha(obraId, {
      cliente: cliente({
        autocompletar: async () => { throw new Error('no debería consultarse'); }
      })
    });

    expect(refresco).toBeNull();
    expect(recepcion?.valoraciones).toBe(61428);
  });

  it('una caché de más de 30 días se refresca', async () => {
    const obraId = await sembrarObra();
    await refrescarRecepcion(obraId, { cliente: cliente() });

    const dentroDe31Dias = new Date(Date.now() + 31 * 24 * 60 * 60 * 1000);
    const { refresco } = await recepcionParaFicha(obraId, {
      cliente: cliente(), ahora: dentroDe31Dias
    });

    expect(refresco).not.toBeNull();
    await refresco;
  });

  it('un sin-coincidencia fresco no muestra bloque ni reconsulta', async () => {
    const obraId = await sembrarObra();
    await refrescarRecepcion(obraId, { cliente: cliente({ autocompletar: async () => null }) });

    const { recepcion, refresco } = await recepcionParaFicha(obraId, { cliente: cliente() });

    expect(recepcion).toBeNull();
    expect(refresco).toBeNull();
  });

  it('dos llamadas simultáneas comparten un solo refresco', async () => {
    const obraId = await sembrarObra();
    let consultas = 0;

    const espia = cliente({
      autocompletar: async () => {
        consultas++;
        await new Promise((r) => setTimeout(r, 20));
        return IDENTIDAD;
      }
    });

    const [a, b] = await Promise.all([
      recepcionParaFicha(obraId, { cliente: espia }),
      recepcionParaFicha(obraId, { cliente: espia })
    ]);
    await Promise.all([a.refresco, b.refresco]);

    expect(consultas).toBe(1);
  });

  it('con GOODREADS_DESACTIVADO sirve solo la caché y no consulta nada', async () => {
    const obraId = await sembrarObra();

    const { recepcion, refresco } = await recepcionParaFicha(obraId, {
      desactivado: true,
      cliente: cliente({
        autocompletar: async () => { throw new Error('no debería consultarse'); }
      })
    });

    expect(recepcion).toBeNull();
    expect(refresco).toBeNull();
    // Y tampoco deja fila: no hubo consulta que registrar.
    expect(await db.select().from(goodreadsObra)).toHaveLength(0);
  });

  it('con GOODREADS_DESACTIVADO igual devuelve lo que ya está cacheado', async () => {
    const obraId = await sembrarObra();
    await refrescarRecepcion(obraId, { cliente: cliente() });

    const { recepcion } = await recepcionParaFicha(obraId, { desactivado: true });

    expect(recepcion?.valoraciones).toBe(61428);
  });

  it('borrar la obra borra su recepción', async () => {
    const obraId = await sembrarObra();
    await refrescarRecepcion(obraId, { cliente: cliente() });

    await db.delete(obra).where(eq(obra.id, obraId));

    expect(await db.select().from(goodreadsObra)).toHaveLength(0);
  });
});
