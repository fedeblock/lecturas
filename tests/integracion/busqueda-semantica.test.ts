import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { db } from '../../src/lib/server/db';
import {
  edicion,
  fragmentoSemantico,
  obra
} from '../../src/lib/server/db/schema';
import { buscarSemantica } from '../../src/lib/server/busqueda/semantica';
import type { TipoFragmento } from '../../src/lib/server/busqueda/fragmentos-semanticos';
import type { ClienteEmbeddings } from '../../src/lib/server/busqueda/openrouter-embeddings';

const vector = (primero: number, segundo: number) => [primero, segundo, ...Array(1022).fill(0)];

async function crearEdicion(titulo: string, sufijo: string) {
  const [libro] = await db.insert(obra).values({
    tituloCanonico: titulo,
    tituloNorm: `${titulo.toLowerCase()} ${sufijo}`
  }).returning();
  const [publicacion] = await db.insert(edicion).values({
    obraId: libro.id,
    titulo,
    tituloNorm: `${titulo.toLowerCase()} ${sufijo}`,
    idioma: 'spa'
  }).returning();
  return publicacion.id;
}

function crearCliente(espacio: string, llamadas: string[][] = []): ClienteEmbeddings {
  return {
    modelo: 'modelo-consulta-test',
    espacio,
    dimensiones: 1024,
    async embed(textos, tipo) {
      llamadas.push([...textos]);
      expect(tipo).toBe('search_query');
      return textos.map(() => vector(1, 0));
    }
  };
}

async function insertarFragmento(opciones: {
  edicionId: number;
  tipo: TipoFragmento;
  indice?: number;
  texto: string;
  espacio: string;
  embedding: number[];
  sufijo: string;
}) {
  await db.insert(fragmentoSemantico).values({
    edicionId: opciones.edicionId,
    tipo: opciones.tipo,
    indice: opciones.indice ?? 0,
    idioma: 'spa',
    texto: opciones.texto,
    huella: `${opciones.tipo}-${opciones.indice ?? 0}-${opciones.sufijo}`,
    espacio: opciones.espacio,
    modeloGeneracion: 'modelo-documento-test',
    embedding: opciones.embedding
  });
}

describe('buscarSemantica', () => {
  it('agrupa por edición, ordena por el mejor chunk y conserva su evidencia', async () => {
    const sufijo = randomUUID();
    const espacio = `espacio-busqueda-${sufijo}`;
    const duneId = await crearEdicion('Dune', sufijo);
    const poesiaId = await crearEdicion('Poemas', sufijo);

    await insertarFragmento({
      edicionId: duneId,
      tipo: 'identidad',
      texto: 'Dune, de Frank Herbert.',
      espacio,
      embedding: vector(0, 1),
      sufijo
    });
    await insertarFragmento({
      edicionId: duneId,
      tipo: 'sinopsis',
      indice: 0,
      texto: 'El desierto de Arrakis y la especia.',
      espacio,
      embedding: vector(0.98, 0.02),
      sufijo
    });
    await insertarFragmento({
      edicionId: duneId,
      tipo: 'sinopsis',
      indice: 1,
      texto: 'Las casas disputan el poder imperial.',
      espacio,
      embedding: vector(0.8, 0.2),
      sufijo
    });
    await insertarFragmento({
      edicionId: poesiaId,
      tipo: 'temas',
      texto: 'Poesía del desierto.',
      espacio,
      embedding: vector(0.9, 0.1),
      sufijo
    });

    const resultados = await buscarSemantica('novela en el desierto', crearCliente(espacio));

    expect(resultados).toHaveLength(2);
    expect(resultados.map(({ edicionId }) => edicionId)).toEqual([duneId, poesiaId]);
    expect(resultados[0]).toMatchObject({
      edicionId: duneId,
      tipo: 'sinopsis',
      extracto: 'El desierto de Arrakis y la especia.'
    });
    expect(resultados[0].distancia).toBeLessThan(resultados[1].distancia);
  });

  it('sólo considera fragmentos del espacio del cliente', async () => {
    /*
      Esta prueba comprobaba además que la búsqueda ignoraba el almacén heredado
      `documento_semantico`: insertaba ahí un documento con coincidencia perfecta
      y verificaba que no salía. Esa mitad se quitó con la migración `0034`, que
      borró la tabla — lo que afirmaba pasó a ser imposible de violar, y una
      prueba que no puede fallar no protege nada.

      Lo que sigue vivo es el espacio: dos fragmentos igual de buenos, uno del
      espacio del cliente y otro de otro, y solo vuelve el primero.
    */
    const sufijo = randomUUID();
    const espacio = `espacio-activo-${sufijo}`;
    const otroEspacio = `espacio-ajeno-${sufijo}`;
    const activoId = await crearEdicion('Catálogo activo', sufijo);
    const ajenoId = await crearEdicion('Catálogo ajeno', sufijo);

    await insertarFragmento({
      edicionId: activoId,
      tipo: 'editorial',
      texto: 'La coincidencia del espacio activo.',
      espacio,
      embedding: vector(0.7, 0.3),
      sufijo
    });
    await insertarFragmento({
      edicionId: ajenoId,
      tipo: 'temas',
      texto: 'Coincidencia perfecta pero de otro espacio.',
      espacio: otroEspacio,
      embedding: vector(1, 0),
      sufijo
    });
    const resultados = await buscarSemantica('consulta', crearCliente(espacio));

    expect(resultados).toEqual([expect.objectContaining({
      edicionId: activoId,
      tipo: 'editorial',
      extracto: 'La coincidencia del espacio activo.'
    })]);
  });

  it('una consulta vacía no llama al cliente', async () => {
    const llamadas: string[][] = [];

    await expect(buscarSemantica('   ', crearCliente(`espacio-${randomUUID()}`, llamadas)))
      .resolves.toEqual([]);
    expect(llamadas).toHaveLength(0);
  });
});
