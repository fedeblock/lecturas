import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { edicion, ejemplar, localizacion, trabajoEnriquecimiento, sitio, usuario } from '../../src/lib/server/db/schema';
import { actualizarEjemplarEscaneado, borrarEjemplarEscaneado } from '../../src/lib/server/ejemplares/escaneo';
import { registrarEscaneo } from '../../src/lib/server/enriquecimiento/ingesta';
import { procesarTrabajosEnriquecimiento } from '../../src/lib/server/enriquecimiento/trabajos';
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
