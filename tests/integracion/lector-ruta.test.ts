import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario, obra, edicion, ejemplar } from '../../src/lib/server/db/schema';
import { load } from '../../src/routes/leer/[ejemplarId]/+page.server';
import { guardarPosicion } from '../../src/lib/server/lecturas/posicion';
import { marcarEstado } from '../../src/lib/server/lecturas';
import { limpiarTablas } from '../ayudas/db';

// El `load` de una ruta se llama con mucho más de lo que usa. Se le pasa lo
// que mira —`params` y `locals`— y se lo fuerza al tipo del framework, que es
// lo mismo que hace SvelteKit al invocarlo.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const cargar = (ejemplarId: number, usuarioId: number | null) =>
  (load as any)({
    params: { ejemplarId: String(ejemplarId) },
    locals: { usuario: usuarioId === null ? null : { id: usuarioId, rol: 'miembro' } }
  });

async function contexto() {
  const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
  const [fede] = await db.insert(usuario).values({
    nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', localizacionId: casa.id
  }).returning();
  const [o] = await db.insert(obra).values({ tituloCanonico: 'Dune', tituloNorm: 'dune' }).returning();
  const [ed] = await db.insert(edicion).values({
    obraId: o.id, titulo: 'Dune', tituloNorm: 'dune', idioma: 'spa', autoresTexto: 'Frank Herbert'
  }).returning();
  return { fede, obra: o, ed };
}

async function digital(edicionId: number, propietarioId: number, formatos: { formato: string; bytes: number | null }[], calibreBookId: number) {
  const [ej] = await db.insert(ejemplar).values({
    edicionId, propietarioId, tipo: 'digital', calibreBookId, formatos
  }).returning();
  return ej;
}

describe('load de /leer/[ejemplarId]', () => {
  beforeEach(limpiarTablas);

  it('elige el formato y devuelve lo que el lector necesita', async () => {
    const { fede, obra: o, ed } = await contexto();
    const ej = await digital(ed.id, fede.id, [{ formato: 'EPUB', bytes: 461373 }], 1);

    const datos = await cargar(ej.id, fede.id);

    expect(datos).toMatchObject({
      ejemplarId: ej.id,
      edicionId: ed.id,
      obraId: o.id,
      titulo: 'Dune',
      autores: 'Frank Herbert',
      formato: 'EPUB',
      formatoUrl: 'epub',
      bytes: 461373,
      posicion: null,
      yaLeyendo: false
    });
  });

  it('devuelve la posición guardada de quien pide, no la de otro', async () => {
    const { fede, ed } = await contexto();
    const ej = await digital(ed.id, fede.id, [{ formato: 'EPUB', bytes: 100 }], 1);
    await guardarPosicion(fede.id, ed.id, 'EPUB', { cfi: 'epubcfi(/6/4)', fraccion: 37 });

    const datos = await cargar(ej.id, fede.id);
    expect(datos.posicion).toEqual({ cfi: 'epubcfi(/6/4)', fraccion: 37 });
  });

  it('avisa si ya hay una lectura abierta en «leyendo»', async () => {
    const { fede, ed } = await contexto();
    const ej = await digital(ed.id, fede.id, [{ formato: 'EPUB', bytes: 100 }], 1);

    expect((await cargar(ej.id, fede.id)).yaLeyendo).toBe(false);
    await marcarEstado(fede.id, ed.id, 'leyendo');
    expect((await cargar(ej.id, fede.id)).yaLeyendo).toBe(true);
  });

  it('una lectura terminada no cuenta como «leyendo»', async () => {
    const { fede, ed } = await contexto();
    const ej = await digital(ed.id, fede.id, [{ formato: 'EPUB', bytes: 100 }], 1);
    await marcarEstado(fede.id, ed.id, 'terminado');

    expect((await cargar(ej.id, fede.id)).yaLeyendo).toBe(false);
  });

  describe('se niega', () => {
    it('a quien no inició sesión', async () => {
      const { fede, ed } = await contexto();
      const ej = await digital(ed.id, fede.id, [{ formato: 'EPUB', bytes: 100 }], 1);

      await expect(cargar(ej.id, null)).rejects.toMatchObject({ status: 401 });
    });

    it('con un ejemplar físico, que no tiene fichero', async () => {
      const { fede, ed } = await contexto();
      const [ej] = await db.insert(ejemplar).values({
        edicionId: ed.id, propietarioId: fede.id, tipo: 'fisico'
      }).returning();

      await expect(cargar(ej.id, fede.id)).rejects.toMatchObject({ status: 404 });
    });

    // Llega acá solo escribiendo la URL a mano: la ficha no ofrece el enlace.
    it('con un ejemplar que solo tiene PDF', async () => {
      const { fede, ed } = await contexto();
      const ej = await digital(ed.id, fede.id, [{ formato: 'PDF', bytes: 12000000 }], 1);

      await expect(cargar(ej.id, fede.id)).rejects.toMatchObject({ status: 404 });
    });

    it('con un ejemplar que no existe', async () => {
      const { fede } = await contexto();
      await expect(cargar(999999, fede.id)).rejects.toMatchObject({ status: 404 });
    });

    it('con un id que no es un entero positivo', async () => {
      const { fede } = await contexto();
      await expect(cargar(0, fede.id)).rejects.toMatchObject({ status: 400 });
      await expect(cargar(-3, fede.id)).rejects.toMatchObject({ status: 400 });
    });
  });

  // El PDF se saltea, pero el ejemplar sigue siendo legible por el otro.
  it('con PDF y EPUB juntos, abre el EPUB', async () => {
    const { fede, ed } = await contexto();
    const ej = await digital(ed.id, fede.id, [
      { formato: 'PDF', bytes: 12000000 },
      { formato: 'EPUB', bytes: 400000 }
    ], 1);

    const datos = await cargar(ej.id, fede.id);
    expect(datos.formato).toBe('EPUB');
    expect(datos.bytes).toBe(400000);
  });
});
