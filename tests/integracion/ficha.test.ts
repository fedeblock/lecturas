import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../../src/lib/server/db';
import { obra, edicion } from '../../src/lib/server/db/schema';
import { obtenerFicha } from '../../src/lib/server/catalogo/ficha';
import { limpiarTablas } from '../ayudas/db';

describe('obtenerFicha', () => {
  beforeEach(limpiarTablas);

  // La ficha no expone `portadaRuta`: es una ruta del sistema de ficheros del
  // servidor y no tiene por qué salir al cliente. Lo que la página necesita
  // saber es solo si hay portada, para no emitir un <img> hacia un 404.
  it('dice si la edición tiene portada, sin filtrar la ruta', async () => {
    const [o] = await db.insert(obra)
      .values({ tituloCanonico: 'Dune', tituloNorm: 'dune' }).returning();
    await db.insert(edicion).values({
      obraId: o.id, titulo: 'Con tapa', tituloNorm: 'con tapa', idioma: 'spa',
      portadaRuta: 'Frank Herbert/Dune (1)/cover.jpg'
    });
    await db.insert(edicion).values({
      obraId: o.id, titulo: 'Sin tapa', tituloNorm: 'sin tapa', idioma: 'eng'
    });

    const ficha = await obtenerFicha(o.id);
    const con = ficha!.ediciones.find((e) => e.titulo === 'Con tapa')!;
    const sin = ficha!.ediciones.find((e) => e.titulo === 'Sin tapa')!;

    expect(con.tienePortada).toBe(true);
    expect(sin.tienePortada).toBe(false);
    expect(con).not.toHaveProperty('portadaRuta');
  });
});
