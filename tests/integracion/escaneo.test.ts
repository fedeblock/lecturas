import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { edicion, ejemplar, localizacion, trabajoEnriquecimiento, sitio, usuario } from '../../src/lib/server/db/schema';
import { actualizarEjemplarEscaneado, borrarEjemplarEscaneado } from '../../src/lib/server/ejemplares/escaneo';
import { registrarEscaneo } from '../../src/lib/server/enriquecimiento/ingesta';
import {
  procesarTrabajosEnriquecimiento, pendientesDeEnriquecer, vaciarColaEnriquecimiento,
  enriquecerEdicion
} from '../../src/lib/server/enriquecimiento/trabajos';
import { altaLibro } from '../../src/lib/server/catalogo/alta';
import type { ResultadoEnriquecimiento } from '../../src/lib/server/enriquecimiento/tipos';
import { limpiarTablas } from '../ayudas/db';

async function crearPropietario() {
  const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
  const [persona] = await db.insert(usuario).values({
    nombre: 'Fede', email: 'fede@ejemplo.com', hashPassword: 'x', localizacionId: casa.id
  }).returning();
  return persona;
}

const dune: ResultadoEnriquecimiento = {
  libro: {
    titulo: 'Dune', autores: ['Frank Herbert'], idioma: 'eng', isbn: '9780441172719',
    editorial: 'Ace', anio: 1990, paginas: 412, sinopsis: 'Arrakis.', fuente: 'open-library'
  },
  portadaUrl: null
};

describe('registrarEscaneo', () => {
  beforeEach(limpiarTablas);

  it('crea un ejemplar físico desde la ficha normalizada del proveedor', async () => {
    const propietarioId = (await crearPropietario()).id;
    const resultado = await registrarEscaneo({
      isbn: '9780441172719', propietarioId, buscar: async () => dune
    });

    expect(resultado).toMatchObject({ estado: 'guardado', enriquecido: true });
    const [guardada] = await db.select().from(edicion).where(eq(edicion.id, resultado.edicionId!));
    const [copia] = await db.select().from(ejemplar).where(eq(ejemplar.edicionId, guardada.id));
    expect(guardada).toMatchObject({ titulo: 'Dune', isbn13: '9780441172719', fuenteMetadatos: 'open-library' });
    expect(copia).toMatchObject({ tipo: 'fisico', propietarioId, sitioId: null });
    expect(await db.select().from(trabajoEnriquecimiento)).toHaveLength(0);
  });

  it('completa el ISBN de una edición existente que todavía no lo tenía', async () => {
    const propietarioId = (await crearPropietario()).id;
    const inicial = await altaLibro({ ...dune.libro, isbn: null, fuente: 'calibre' }, { tipo: 'nuevo' });
    if (!inicial) throw new Error('La edición inicial debería crearse.');

    await registrarEscaneo({ isbn: '9780441172719', propietarioId, buscar: async () => dune });

    const [actual] = await db.select().from(edicion).where(eq(edicion.id, inicial.edicionId));
    expect(actual.isbn13).toBe('9780441172719');
  });

  it('guarda una edición mínima y un único trabajo pendiente si ningún proveedor responde', async () => {
    const propietarioId = (await crearPropietario()).id;
    await registrarEscaneo({ isbn: '9788499180304', propietarioId, buscar: async () => null });
    await registrarEscaneo({ isbn: '9788499180304', propietarioId, buscar: async () => null });

    const ediciones = await db.select().from(edicion).where(eq(edicion.isbn13, '9788499180304'));
    const trabajos = await db.select().from(trabajoEnriquecimiento)
      .where(eq(trabajoEnriquecimiento.isbn13, '9788499180304'));
    const copias = await db.select().from(ejemplar).where(eq(ejemplar.edicionId, ediciones[0].id));

    expect(ediciones).toHaveLength(1);
    expect(ediciones[0]).toMatchObject({ titulo: 'ISBN 9788499180304', fuenteMetadatos: 'scan-sin-metadata' });
    expect(trabajos).toHaveLength(1);
    expect(trabajos[0]).toMatchObject({ estado: 'pendiente', intentos: 0 });
    expect(copias).toHaveLength(2);
  });

  it('guarda la portada descargada fuera de la ruta de Calibre', async () => {
    const propietarioId = (await crearPropietario()).id;
    const resultado = await registrarEscaneo({
      isbn: '9780441172719', propietarioId,
      buscar: async () => ({ ...dune, portadaUrl: 'https://covers.openlibrary.org/b/id/999-L.jpg' }),
      guardarPortada: async () => 'b'.repeat(64) + '.webp'
    });

    const [guardada] = await db.select().from(edicion).where(eq(edicion.id, resultado.edicionId!));
    expect(guardada.portadaRuta).toBeNull();
    expect(guardada.portadaExternaRuta).toBe('b'.repeat(64) + '.webp');
  });

  it('completa una ficha mínima pendiente cuando el proveedor responde más tarde', async () => {
    const propietarioId = (await crearPropietario()).id;
    await registrarEscaneo({ isbn: '9788499180304', propietarioId, buscar: async () => null });
    const ficha = {
      libro: {
        titulo: 'El libro del cementerio', autores: ['Neil Gaiman'], idioma: 'spa', isbn: '9788499180304',
        editorial: 'Roca', anio: 2010, paginas: 288, sinopsis: null, fuente: 'open-library'
      },
      portadaUrl: null
    } satisfies ResultadoEnriquecimiento;

    const resultado = await procesarTrabajosEnriquecimiento({ buscar: async () => ficha });
    const [guardada] = await db.select().from(edicion).where(eq(edicion.isbn13, '9788499180304'));
    const [trabajo] = await db.select().from(trabajoEnriquecimiento).where(eq(trabajoEnriquecimiento.isbn13, '9788499180304'));

    expect(resultado).toMatchObject({ completados: 1, reintentados: 0 });
    expect(guardada).toMatchObject({ titulo: 'El libro del cementerio', fuenteMetadatos: 'open-library' });
    expect(trabajo.estado).toBe('completado');
  });

  it('ubica, anota y borra el ejemplar físico recién escaneado', async () => {
    const persona = await crearPropietario();
    const [estante] = await db.insert(sitio).values({ localizacionId: persona.localizacionId, nombre: 'Living', orden: 0 }).returning();
    const resultado = await registrarEscaneo({
      isbn: '9780441172719', propietarioId: persona.id, sitioId: estante.id, buscar: async () => dune
    });

    expect(resultado).toMatchObject({ estado: 'guardado', ejemplarId: expect.any(Number) });
    if (resultado.estado !== 'guardado') throw new Error('El ISBN de prueba no debería requerir revisión.');
    await actualizarEjemplarEscaneado(persona, resultado.ejemplarId!, estante.id, 'Segunda copia');
    const [actual] = await db.select().from(ejemplar).where(eq(ejemplar.id, resultado.ejemplarId!));
    expect(actual).toMatchObject({ sitioId: estante.id, notaEjemplar: 'Segunda copia' });

    await borrarEjemplarEscaneado(persona, resultado.ejemplarId!);
    expect(await db.select().from(ejemplar).where(eq(ejemplar.id, resultado.ejemplarId!))).toHaveLength(0);
  });
});

describe('las tres puertas del enriquecimiento', () => {
  beforeEach(limpiarTablas);

  /**
   * El worker estaba escrito y NADA lo corría en producción: ni cron ni servicio.
   * La cola tenía quien la llenara —un ISBN que ningún proveedor conoce— y nadie que
   * la vaciara. Ahora hay tres puertas, y lo que estas pruebas fijan es que las tres
   * llamen al mismo camino: si una se desviara, un libro quedaría enriquecido de una
   * manera desde la ficha y de otra desde el cron.
   */
  const fichaDe = (isbn: string, titulo: string): ResultadoEnriquecimiento => ({
    libro: {
      titulo, autores: ['Alguien'], idioma: 'spa', isbn,
      editorial: 'Editorial', anio: 2020, paginas: 100, sinopsis: null, fuente: 'open-library'
    },
    portadaUrl: null
  });

  async function escanearSinDatos(isbn: string) {
    const propietarioId = (await crearPropietario()).id;
    await registrarEscaneo({ isbn, propietarioId, buscar: async () => null });
    return propietarioId;
  }

  it('pendientesDeEnriquecer es el «hay algo sucio» del cron', async () => {
    expect(await pendientesDeEnriquecer()).toBe(0);
    await escanearSinDatos('9788499180304');
    expect(await pendientesDeEnriquecer()).toBe(1);
  });

  it('vaciar la cola la vacía DE VERDAD, no de a 25', async () => {
    // Era el defecto: `procesarTrabajosEnriquecimiento` hace 25 y para, así que una
    // sesión de escaneo de trescientos tardaba doce noches en resolverse. Con un
    // límite de 2 por tanda, tres trabajos necesitan dos tandas.
    const propietarioId = (await crearPropietario()).id;
    // Los tres con dígito de control válido: `registrarEscaneo` rechaza un ISBN mal
    // formado antes de encolar nada, así que uno inventado hace fallar la prueba por
    // el motivo equivocado.
    const isbns = ['9788499180304', '9780441172719', '9788478884452'];
    for (const isbn of isbns) {
      await registrarEscaneo({ isbn, propietarioId, buscar: async () => null });
    }
    expect(await pendientesDeEnriquecer()).toBe(3);

    const r = await vaciarColaEnriquecimiento({
      porTanda: 2,
      pausaMs: 0,
      buscar: async (isbn: string) => fichaDe(isbn, `Título de ${isbn}`)
    });

    expect(r.completados).toBe(3);
    expect(r.tandas).toBe(2);
    expect(r.quedaronPendientes).toBe(0);
    expect(await pendientesDeEnriquecer()).toBe(0);
  });

  it('con la cola vacía no hace ni una tanda', async () => {
    // Es lo que permite que el cron corra todas las noches sin condición en el
    // crontab: una consulta y vuelve.
    let consultas = 0;
    const r = await vaciarColaEnriquecimiento({
      pausaMs: 0,
      buscar: async (isbn: string) => { consultas++; return fichaDe(isbn, 'No debería'); }
    });

    expect(r.tandas).toBe(0);
    expect(consultas).toBe(0);
  });

  it('corta si una tanda no completa nada, en vez de girar toda la noche', async () => {
    // Un proveedor caído reencola todo para más tarde. Insistir esta noche no va a
    // cambiar nada, así que se corta y se dice cuántos quedaron.
    await escanearSinDatos('9788499180304');
    const r = await vaciarColaEnriquecimiento({ pausaMs: 0, buscar: async () => null });

    expect(r.completados).toBe(0);
    expect(r.tandas).toBe(1);
    // Reencolado a futuro: ya no está «vencido», así que no queda pendiente AHORA.
    expect(r.quedaronPendientes).toBe(0);
    const [trabajo] = await db.select().from(trabajoEnriquecimiento);
    expect(trabajo.estado).toBe('pendiente');
    expect(trabajo.intentos).toBe(1);
  });

  it('desde la ficha se enriquece UNA edición, con el mismo resultado que el cron', async () => {
    await escanearSinDatos('9788499180304');
    const [antes] = await db.select().from(edicion).where(eq(edicion.isbn13, '9788499180304'));
    expect(antes.fuenteMetadatos).toBe('scan-sin-metadata');

    const r = await enriquecerEdicion(antes.id, {
      buscar: async (isbn: string) => fichaDe(isbn, 'El libro del cementerio')
    });

    expect(r.estado).toBe('enriquecida');
    const [despues] = await db.select().from(edicion).where(eq(edicion.id, antes.id));
    expect(despues).toMatchObject({
      titulo: 'El libro del cementerio', fuenteMetadatos: 'open-library'
    });
    const [trabajo] = await db.select().from(trabajoEnriquecimiento);
    expect(trabajo.estado).toBe('completado');
  });

  it('desde la ficha se puede insistir aunque el trabajo esté esperando su turno', async () => {
    // Un trabajo reintentado queda con `proximo_intento` a horas. Quien aprieta el
    // botón está pidiendo AHORA, así que el trabajo se reabre en vez de ignorarse.
    await escanearSinDatos('9788499180304');
    await vaciarColaEnriquecimiento({ pausaMs: 0, buscar: async () => null });

    const [trabajo] = await db.select().from(trabajoEnriquecimiento);
    expect(trabajo.proximoIntento.getTime()).toBeGreaterThan(Date.now());
    expect(await pendientesDeEnriquecer()).toBe(0);

    const [ed] = await db.select().from(edicion).where(eq(edicion.isbn13, '9788499180304'));
    const r = await enriquecerEdicion(ed.id, {
      buscar: async (isbn: string) => fichaDe(isbn, 'Ahora sí')
    });
    expect(r.estado).toBe('enriquecida');
  });

  it('una ficha que ya tiene datos no se toca', async () => {
    // La guarda es del worker y vale para las tres puertas: enriquecer una edición
    // completa pisaría datos buenos con los de un proveedor.
    const propietarioId = (await crearPropietario()).id;
    await registrarEscaneo({ isbn: '9780441172719', propietarioId, buscar: async () => dune });
    const [completa] = await db.select().from(edicion).where(eq(edicion.isbn13, '9780441172719'));

    const r = await enriquecerEdicion(completa.id, {
      buscar: async (isbn: string) => fichaDe(isbn, 'No debería pisar')
    });
    expect(r).toMatchObject({ estado: 'no-aplica' });

    const [sinTocar] = await db.select().from(edicion).where(eq(edicion.id, completa.id));
    expect(sinTocar.titulo).toBe('Dune');
  });

  it('sin datos del proveedor, la ficha lo dice y no revienta', async () => {
    await escanearSinDatos('9788499180304');
    const [ed] = await db.select().from(edicion).where(eq(edicion.isbn13, '9788499180304'));
    expect(await enriquecerEdicion(ed.id, { buscar: async () => null }))
      .toMatchObject({ estado: 'sin-datos' });
  });

  it('una edición que no existe no revienta', async () => {
    expect(await enriquecerEdicion(999_999)).toMatchObject({ estado: 'no-aplica' });
  });
});
