import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { altaLibro } from '../../src/lib/server/catalogo/alta';
import { guardarPropuesta } from '../../src/lib/server/enriquecimiento/propuestas';
import { listarEdicionesCandidatas } from '../../src/lib/server/enriquecimiento/procesador-derivaciones';

async function crearEdicion(sinopsis?: string) {
  const sufijo = randomUUID();
  const creada = await altaLibro({
    titulo: `Candidata ${sufijo}`,
    autores: [`Autora ${sufijo}`],
    idioma: 'spa',
    fuente: 'test-candidatas-derivaciones',
    sinopsis
  }, { tipo: 'nuevo' });
  if (!creada) throw new Error('El fixture debería crear una edición aislada.');
  return { ...creada, sufijo };
}

describe('selección persistida de candidatas a derivación', () => {
  it('deduplica propuestas externas, excluye gpt-oss y espacios, y pagina por ID', async () => {
    const conExternas = await crearEdicion();
    await guardarPropuesta(conExternas.edicionId, {
      proveedor: 'google-books',
      claveExterna: `google-${conExternas.sufijo}`,
      portadaUrl: null,
      propuesta: { tags: ['Ensayo'] }
    });
    await guardarPropuesta(conExternas.edicionId, {
      proveedor: 'wikidata',
      claveExterna: `wikidata-${conExternas.sufijo}`,
      portadaUrl: null,
      propuesta: { sinopsis: 'Sinopsis externa.' }
    });

    const soloGptOss = await crearEdicion();
    await guardarPropuesta(soloGptOss.edicionId, {
      proveedor: 'gpt-oss',
      claveExterna: `derivacion=v1:sha256=${soloGptOss.sufijo.replaceAll('-', '0')}`,
      portadaUrl: null,
      propuesta: { tags: ['Tema derivado'] }
    });

    const sinopsisEnBlanco = await crearEdicion('   \n\t  ');
    const conSinopsis = await crearEdicion('Una sinopsis canónica no vacía.');

    const primeraPagina = await listarEdicionesCandidatas(conExternas.edicionId - 1, 1);
    const segundaPagina = await listarEdicionesCandidatas(conExternas.edicionId, 10);
    const despuesDeFixtures = await listarEdicionesCandidatas(conSinopsis.edicionId, 10);

    expect(primeraPagina).toEqual([conExternas.edicionId]);
    expect(segundaPagina).toEqual([conSinopsis.edicionId]);
    expect(segundaPagina).not.toContain(soloGptOss.edicionId);
    expect(segundaPagina).not.toContain(sinopsisEnBlanco.edicionId);
    expect(despuesDeFixtures).toEqual([]);
  });
});
