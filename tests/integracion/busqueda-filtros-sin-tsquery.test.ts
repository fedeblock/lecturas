import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { autor, edicion, obra, obraAutor } from '../../src/lib/server/db/schema';

let obraId: number | undefined;
let autorId: number | undefined;
let cerrarCliente: (() => Promise<void>) | undefined;

afterEach(async () => {
  const { db } = await import('../../src/lib/server/db');
  if (obraId !== undefined) await db.delete(obra).where(eq(obra.id, obraId));
  if (autorId !== undefined) await db.delete(autor).where(eq(autor.id, autorId));
  obraId = undefined;
  autorId = undefined;
  await cerrarCliente?.();
  cerrarCliente = undefined;
  vi.restoreAllMocks();
});

describe('búsqueda exclusivamente estructurada', () => {
  it('filtra sin construir una consulta textual vacía en PostgreSQL', async () => {
    const avisos: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((valor: unknown) => {
      if (valor && typeof valor === 'object' && 'message' in valor) {
        avisos.push(String(valor.message));
      }
    });

    // El cliente postgres.js conserva la función de `onnotice` al crearse.
    // Importarlo después del spy permite observar el comportamiento real del
    // motor sin inspeccionar ni acoplar la prueba al texto SQL generado.
    vi.resetModules();
    const { db, cliente } = await import('../../src/lib/server/db');
    cerrarCliente = () => cliente.end();
    const { buscarTexto } = await import('../../src/lib/server/busqueda/texto');
    const sufijo = randomUUID();
    const nombreAutor = `Autora filtro ${sufijo}`;

    const [libro] = await db.insert(obra).values({
      tituloCanonico: `Libro filtro ${sufijo}`,
      tituloNorm: `libro filtro ${sufijo}`
    }).returning({ id: obra.id });
    obraId = libro.id;
    const [escritora] = await db.insert(autor).values({
      nombre: nombreAutor,
      nombreNorm: nombreAutor.toLowerCase()
    }).returning({ id: autor.id });
    autorId = escritora.id;
    await db.insert(obraAutor).values({ obraId: libro.id, autorId: escritora.id });
    await db.insert(edicion).values({
      obraId: libro.id,
      titulo: `Libro filtro ${sufijo}`,
      tituloNorm: `libro filtro ${sufijo}`,
      autoresTexto: nombreAutor
    });

    const resultados = await buscarTexto('', {
      filtros: { texto: '', autor: nombreAutor }
    });

    expect(resultados.map(({ titulo }) => titulo)).toEqual([`Libro filtro ${sufijo}`]);
    expect(avisos.filter((mensaje) => mensaje.includes("text-search query doesn't contain lexemes")))
      .toEqual([]);
  });
});
