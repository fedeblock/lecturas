import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { altaLibro } from '../../src/lib/server/catalogo/alta';
import { db } from '../../src/lib/server/db';
import { edicion, edicionTag, goodreadsObra, propuestaEnriquecimiento, tag } from '../../src/lib/server/db/schema';
import {
  generarPropuestaDerivada,
  generarPropuestaDerivadaConEstado,
  type ClienteDerivaciones
} from '../../src/lib/server/enriquecimiento/derivaciones';
import { guardarPropuesta } from '../../src/lib/server/enriquecimiento/propuestas';

async function escenario() {
  const sufijo = randomUUID();
  const titulo = `The Dispossessed ${sufijo}`;
  const creada = await altaLibro({
    titulo,
    autores: [`Ursula K. Le Guin ${sufijo}`],
    idioma: 'eng',
    fuente: 'test-derivaciones',
    sinopsis: 'An anarchist physicist returns to Urras.'
  }, { tipo: 'nuevo' });
  if (!creada) throw new Error('La edición aislada debería crearse.');

  const [etiqueta] = await db.insert(tag).values({ nombre: `Utopian fiction ${sufijo}` }).returning();
  await db.insert(edicionTag).values({ edicionId: creada.edicionId, tagId: etiqueta.id });
  await guardarPropuesta(creada.edicionId, {
    proveedor: 'google-books',
    claveExterna: `google-${sufijo}`,
    portadaUrl: null,
    propuesta: { sinopsis: 'A novel about two contrasting planets.', tags: ['Politics'] }
  });
  await db.insert(goodreadsObra).values({
    obraId: creada.obraId,
    edicionId: creada.edicionId,
    legacyId: `goodreads-${sufijo}`,
    via: 'titulo-autor',
    estado: 'ok',
    descripcion: 'A physicist crosses between Anarres and Urras.',
    generos: ['Science Fiction', 'Classics']
  });

  return { ...creada, titulo, sufijo };
}

describe('propuestas derivadas de enriquecimiento', () => {
  it('compone fuentes bibliográficas y persiste una propuesta pendiente sin alterar la edición', async () => {
    const creada = await escenario();
    const derivar = vi.fn<ClienteDerivaciones['derivar']>().mockResolvedValue({
      idiomaOrigen: 'eng',
      sinopsisEspanol: 'Un físico anarquista regresa a Urras.',
      resumenBreve: 'Un viaje entre dos mundos opuestos.',
      temas: [
        { nombre: 'Ciencia ficción', confianza: 0.93 },
        { nombre: 'Política', confianza: 0.65 },
        { nombre: 'Viajes', confianza: 0.649 }
      ],
      advertencias: []
    });

    const id = await generarPropuestaDerivada(creada.edicionId, { derivar });
    const repetida = await generarPropuestaDerivada(creada.edicionId, { derivar });

    expect(repetida).toBe(id);
    expect(derivar).toHaveBeenCalledTimes(1);
    expect(derivar).toHaveBeenCalledWith({
      titulo: creada.titulo,
      autores: [`Ursula K. Le Guin ${creada.sufijo}`],
      idioma: 'eng',
      sinopsis: [
        'An anarchist physicist returns to Urras.',
        'A novel about two contrasting planets.',
        'A physicist crosses between Anarres and Urras.'
      ],
      temas: [`Utopian fiction ${creada.sufijo}`, 'Politics', 'Science Fiction', 'Classics']
    });

    const [ficha] = await db.select().from(edicion).where(eq(edicion.id, creada.edicionId));
    expect(ficha.sinopsis).toBe('An anarchist physicist returns to Urras.');
    const propuestas = await db.select().from(propuestaEnriquecimiento)
      .where(eq(propuestaEnriquecimiento.edicionId, creada.edicionId));
    const propuesta = propuestas.find((fila) => fila.proveedor === 'gpt-oss');
    expect(propuesta).toMatchObject({
      id,
      estado: 'pendiente',
      proveedor: 'gpt-oss',
      propuesta: {
        sinopsis: 'Un físico anarquista regresa a Urras.',
        tags: ['Ciencia ficción', 'Política']
      }
    });
    expect(propuesta?.claveExterna).toMatch(/^derivacion=v1:sha256=[a-f0-9]{64}$/);
    expect(Object.keys(propuesta?.propuesta ?? {}).sort()).toEqual(['sinopsis', 'tags']);
  });

  it('una fuente modificada cambia la huella y habilita una nueva derivación', async () => {
    const creada = await escenario();
    const derivar = vi.fn<ClienteDerivaciones['derivar']>().mockResolvedValue({
      idiomaOrigen: 'eng', sinopsisEspanol: null, resumenBreve: 'Primer resumen.',
      temas: [], advertencias: []
    });
    const primero = await generarPropuestaDerivada(creada.edicionId, { derivar });
    const [externa] = await db.select().from(propuestaEnriquecimiento)
      .where(and(
        eq(propuestaEnriquecimiento.edicionId, creada.edicionId),
        eq(propuestaEnriquecimiento.proveedor, 'google-books')
      ));
    await db.update(propuestaEnriquecimiento)
      .set({ propuesta: { ...externa.propuesta, tags: ['Politics', 'Anarchism'] } })
      .where(eq(propuestaEnriquecimiento.id, externa.id));

    const segundo = await generarPropuestaDerivada(creada.edicionId, { derivar });

    expect(segundo).not.toBe(primero);
    expect(derivar).toHaveBeenCalledTimes(2);
    const propuestas = await db.select().from(propuestaEnriquecimiento)
      .where(eq(propuestaEnriquecimiento.edicionId, creada.edicionId));
    expect(propuestas.filter((fila) => fila.proveedor === 'gpt-oss')).toHaveLength(2);
  });

  it('informa si la propuesta derivada fue creada o ya existía sin repetir el modelo', async () => {
    const creada = await escenario();
    const derivar = vi.fn<ClienteDerivaciones['derivar']>().mockResolvedValue({
      idiomaOrigen: 'eng', sinopsisEspanol: null, resumenBreve: 'Resumen estable.',
      temas: [], advertencias: []
    });

    await expect(generarPropuestaDerivadaConEstado(creada.edicionId, { derivar }))
      .resolves.toMatchObject({ creada: true });
    await expect(generarPropuestaDerivadaConEstado(creada.edicionId, { derivar }))
      .resolves.toMatchObject({ creada: false });
    expect(derivar).toHaveBeenCalledTimes(1);
  });

  it('no deriva una edición inexistente', async () => {
    const derivar = vi.fn<ClienteDerivaciones['derivar']>();

    await expect(generarPropuestaDerivada(-987_654_321, { derivar })).resolves.toBeNull();
    expect(derivar).not.toHaveBeenCalled();
  });
});
