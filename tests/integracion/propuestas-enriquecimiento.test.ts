import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import {
  edicion,
  edicionTag,
  fragmentoSemantico,
  trabajoIndexacionSemantica
} from '../../src/lib/server/db/schema';
import { altaLibro } from '../../src/lib/server/catalogo/alta';
import { indexarEdicion } from '../../src/lib/server/busqueda/indice-semantico';
import type { ClienteEmbeddings } from '../../src/lib/server/busqueda/openrouter-embeddings';
import { encolarIndexacionSemantica } from '../../src/lib/server/busqueda/cola-indexacion';
import {
  aplicarCamposPropuesta,
  guardarPropuesta,
  propuestasDeEdicion,
  rechazarPropuesta
} from '../../src/lib/server/enriquecimiento/propuestas';

const ESPACIO = 'openai/text-embedding-3-small:dimensions=1024:chunks=v1';

function clienteEmbeddings() {
  const llamadas: string[][] = [];
  const cliente: ClienteEmbeddings = {
    modelo: 'openai/text-embedding-3-small',
    espacio: ESPACIO,
    dimensiones: 1024,
    async embed(textos) {
      llamadas.push([...textos]);
      return textos.map(() => Array(1024).fill(0.15));
    }
  };
  return { cliente, llamadas };
}

describe('propuestas de enriquecimiento', () => {
  it('guarda una propuesta sin alterar la edición y aplica únicamente los campos aprobados', async () => {
    const sufijo = randomUUID();
    const creada = await altaLibro({
      titulo: `Dune ${sufijo}`, autores: [`Frank Herbert ${sufijo}`], idioma: 'eng', fuente: 'calibre', editorial: null
    }, { tipo: 'nuevo' });
    if (!creada) throw new Error('La edición inicial debería crearse.');

    const propuesta = await guardarPropuesta(creada.edicionId, {
      proveedor: 'bne', claveExterna: null, portadaUrl: null,
      propuesta: { editorial: 'Ace', anio: 1990, tags: ['Ciencia ficción'] }
    });
    await guardarPropuesta(creada.edicionId, {
      proveedor: 'bne', claveExterna: null, portadaUrl: null,
      propuesta: { editorial: 'Ace', anio: 1990, tags: ['Ciencia ficción'] }
    });
    expect(await propuestasDeEdicion(creada.edicionId)).toHaveLength(1);
    const [antes] = await db.select().from(edicion).where(eq(edicion.id, creada.edicionId));
    expect(antes).toMatchObject({ editorial: null, anio: null });

    await aplicarCamposPropuesta(propuesta.id, ['editorial']);
    const [despues] = await db.select().from(edicion).where(eq(edicion.id, creada.edicionId));
    expect(despues).toMatchObject({ editorial: 'Ace', anio: null });
    expect(await propuestasDeEdicion(creada.edicionId)).toMatchObject([
      { estado: 'pendiente', propuesta: { anio: 1990, tags: ['Ciencia ficción'] } }
    ]);
  });

  it('reindexa sólo después de aceptar una sinopsis propuesta', async () => {
    const sufijo = randomUUID();
    const creada = await altaLibro({
      titulo: `La mano izquierda de la oscuridad ${sufijo}`,
      autores: [`Ursula K. Le Guin ${sufijo}`],
      idioma: 'spa',
      fuente: 'test-propuestas',
      sinopsis: 'Sinopsis canónica inicial.'
    }, { tipo: 'nuevo' });
    if (!creada) throw new Error('La edición inicial debería crearse.');
    const propuesta = await guardarPropuesta(creada.edicionId, {
      proveedor: 'google-books',
      claveExterna: `google-${sufijo}`,
      portadaUrl: null,
      propuesta: { sinopsis: 'Nueva sinopsis revisada.' }
    });
    const { cliente, llamadas } = clienteEmbeddings();
    await indexarEdicion(creada.edicionId, cliente);
    llamadas.length = 0;

    await expect(indexarEdicion(creada.edicionId, cliente)).resolves.toMatchObject({
      actualizados: 0
    });
    expect(llamadas).toHaveLength(0);
    const [antes] = await db.select({ texto: fragmentoSemantico.texto })
      .from(fragmentoSemantico)
      .where(and(
        eq(fragmentoSemantico.edicionId, creada.edicionId),
        eq(fragmentoSemantico.tipo, 'sinopsis')
      ));
    expect(antes.texto).toContain('Sinopsis canónica inicial.');

    await aplicarCamposPropuesta(propuesta.id, ['sinopsis']);
    expect(llamadas).toHaveLength(0);
    await expect(indexarEdicion(creada.edicionId, cliente)).resolves.toMatchObject({
      actualizados: 1
    });
    expect(llamadas).toHaveLength(1);
    expect(llamadas[0]).toHaveLength(1);
    expect(llamadas[0][0]).toContain('Sinopsis: Nueva sinopsis revisada.');
  });

  it('marca como suyo un tag que ya existía, para que Calibre no se lo lleve', async () => {
    /*
      Antes esto era un `onConflictDoNothing`: sobre un tag que Calibre ya había
      puesto, la afirmación del enriquecimiento se descartaba en silencio y el
      vínculo quedaba solo con `de_calibre`. La reconciliación del sync lo
      borraría en cuanto Calibre lo quitase, tirando a la basura una aprobación
      humana.
    */
    const sufijo = randomUUID();
    const compartido = `Tema compartido ${sufijo}`;
    const creada = await altaLibro({
      titulo: `Propuesta tag existente ${sufijo}`,
      autores: [`Autora tags ${sufijo}`],
      idioma: 'spa',
      fuente: 'calibre',
      tags: [compartido]
    }, { tipo: 'nuevo' });
    if (!creada) throw new Error('La edición inicial debería crearse.');
    const propuesta = await guardarPropuesta(creada.edicionId, {
      proveedor: 'bne',
      claveExterna: `bne-tags-${sufijo}`,
      portadaUrl: null,
      propuesta: { tags: [compartido] }
    });

    await aplicarCamposPropuesta(propuesta.id, ['tags']);

    const [vinculo] = await db.select({
      deCalibre: edicionTag.deCalibre, deEnriquecimiento: edicionTag.deEnriquecimiento
    }).from(edicionTag).where(eq(edicionTag.edicionId, creada.edicionId));
    expect(vinculo).toEqual({ deCalibre: true, deEnriquecimiento: true });
  });

  it('encola la edición al aceptar un campo canónico de una propuesta', async () => {
    const sufijo = randomUUID();
    const creada = await altaLibro({
      titulo: `Propuesta incremental ${sufijo}`,
      autores: [`Autora incremental ${sufijo}`],
      idioma: 'spa',
      fuente: 'test-propuestas-indexacion',
      editorial: 'Editorial inicial'
    }, { tipo: 'nuevo' });
    if (!creada) throw new Error('La edición inicial debería crearse.');
    const propuesta = await guardarPropuesta(creada.edicionId, {
      proveedor: 'bne',
      claveExterna: `bne-indexacion-${sufijo}`,
      portadaUrl: null,
      propuesta: { editorial: 'Editorial aceptada' }
    });
    await encolarIndexacionSemantica([creada.edicionId]);
    await db.delete(trabajoIndexacionSemantica)
      .where(eq(trabajoIndexacionSemantica.edicionId, creada.edicionId));

    await aplicarCamposPropuesta(propuesta.id, ['editorial']);

    const [ficha] = await db.select().from(edicion).where(eq(edicion.id, creada.edicionId));
    expect(ficha.editorial).toBe('Editorial aceptada');
    expect(await db.select().from(trabajoIndexacionSemantica)
      .where(eq(trabajoIndexacionSemantica.edicionId, creada.edicionId))).toHaveLength(1);
  });

  it('no resucita campos aceptados y cierra la propuesta aunque sólo queden autores informativos', async () => {
    const sufijo = randomUUID();
    const creada = await altaLibro({
      titulo: `Solaris ${sufijo}`,
      autores: [`Stanislaw Lem ${sufijo}`],
      idioma: 'spa',
      fuente: 'test-propuestas-parciales'
    }, { tipo: 'nuevo' });
    if (!creada) throw new Error('La edición inicial debería crearse.');

    const propuesta = await guardarPropuesta(creada.edicionId, {
      proveedor: 'google-books', claveExterna: `google-parcial-${sufijo}`, portadaUrl: null,
      propuesta: { editorial: 'Minotauro', anio: 1977, autores: ['Stanisław Lem'] }
    });
    await aplicarCamposPropuesta(propuesta.id, ['editorial']);
    await guardarPropuesta(creada.edicionId, {
      proveedor: 'google-books', claveExterna: `google-parcial-${sufijo}`, portadaUrl: null,
      propuesta: { editorial: 'Editorial remota nueva', anio: 1977, autores: ['Stanisław Lem'] }
    });

    const [actualizada] = await propuestasDeEdicion(creada.edicionId);
    expect(actualizada).toMatchObject({
      estado: 'pendiente',
      camposAplicados: { editorial: 'Minotauro' }
    });
    expect(actualizada.propuesta).toEqual({ anio: 1977, autores: ['Stanisław Lem'] });

    await aplicarCamposPropuesta(propuesta.id, ['anio']);
    expect(await propuestasDeEdicion(creada.edicionId)).toMatchObject([{
      estado: 'aplicada',
      propuesta: { autores: ['Stanisław Lem'] },
      camposAplicados: { editorial: 'Minotauro', anio: 1977 }
    }]);
    const [ficha] = await db.select().from(edicion).where(eq(edicion.id, creada.edicionId));
    expect(ficha).toMatchObject({ editorial: 'Minotauro', anio: 1977 });
  });

  it('permite rechazar una propuesta que no aporta campos aplicables', async () => {
    const sufijo = randomUUID();
    const creada = await altaLibro({
      titulo: `Autores ${sufijo}`,
      autores: [`Autor original ${sufijo}`],
      idioma: 'spa',
      fuente: 'test-propuestas-rechazo'
    }, { tipo: 'nuevo' });
    if (!creada) throw new Error('La edición inicial debería crearse.');
    const propuesta = await guardarPropuesta(creada.edicionId, {
      proveedor: 'wikidata', claveExterna: `wikidata-${sufijo}`, portadaUrl: null,
      propuesta: { autores: ['Autor sugerido'] }
    });

    await rechazarPropuesta(propuesta.id);

    expect(await propuestasDeEdicion(creada.edicionId)).toMatchObject([{
      id: propuesta.id,
      estado: 'rechazada'
    }]);
  });
});
