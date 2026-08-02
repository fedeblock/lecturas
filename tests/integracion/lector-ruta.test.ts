import { describe, it, expect, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario, obra, edicion, ejemplar, lectura } from '../../src/lib/server/db/schema';
import { load, actions } from '../../src/routes/leer/[ejemplarId]/+page.server';
import { guardarPosicion } from '../../src/lib/server/lecturas/posicion';
import { marcarEstado } from '../../src/lib/server/lecturas';
import { limpiarTablas } from '../ayudas/db';

// El `load` de una ruta se llama con mucho más de lo que usa. Se le pasa lo
// que mira —`params`, `locals` y `url`— y se lo fuerza al tipo del framework,
// que es lo mismo que hace SvelteKit al invocarlo.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const cargar = (ejemplarId: number, usuarioId: number | null, query = '') =>
  (load as any)({
    params: { ejemplarId: String(ejemplarId) },
    locals: { usuario: usuarioId === null ? null : { id: usuarioId, rol: 'miembro' } },
    url: new URL(`http://x/leer/${ejemplarId}${query}`)
  });

/** Igual que `cargar`, para las acciones. Ninguna de las dos lee el cuerpo. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const accion = (cual: 'leyendo' | 'releer', ejemplarId: number, usuarioId: number | null) =>
  (actions[cual] as any)({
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
      estadoLectura: null
    });
  });

  // El marcador de una tarjeta enlaza con `?ver=marcas` para que el riel abra
  // donde se lo fue a buscar.
  it('reconoce el ?ver=marcas con el que llega el marcador de una tarjeta', async () => {
    const { fede, ed } = await contexto();
    const ej = await digital(ed.id, fede.id, [{ formato: 'EPUB', bytes: 100 }], 1);

    expect((await cargar(ej.id, fede.id)).verMarcas).toBe(false);
    expect((await cargar(ej.id, fede.id, '?ver=marcas')).verMarcas).toBe(true);
    // Cualquier otro valor no abre nada: es una intención concreta, no un
    // interruptor genérico.
    expect((await cargar(ej.id, fede.id, '?ver=otracosa')).verMarcas).toBe(false);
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

    expect((await cargar(ej.id, fede.id)).estadoLectura).toBeNull();
    await marcarEstado(fede.id, ed.id, 'leyendo');
    expect((await cargar(ej.id, fede.id)).estadoLectura).toBe('leyendo');
  });

  it('devuelve el estado y no un booleano: sobre un terminado el botón dice «Releer»', async () => {
    // El lector necesita distinguir tres casos, no dos: leyendo (no ofrece nada),
    // cerrado (ofrece releer) y sin empezar (ofrece marcar como leyendo). Con el
    // booleano de antes, el botón llamaba a `marcarEstado` a ciegas sobre un libro
    // terminado y bifurcaba la lectura sin que nadie lo pidiera.
    const { fede, ed } = await contexto();
    const ej = await digital(ed.id, fede.id, [{ formato: 'EPUB', bytes: 100 }], 1);
    await marcarEstado(fede.id, ed.id, 'terminado');

    expect((await cargar(ej.id, fede.id)).estadoLectura).toBe('terminado');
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

  /**
   * Las dos acciones del lector, que antes eran una sola y llamaban a
   * `marcarEstado` a ciegas. Esa era la tercera puerta al duplicado de lecturas:
   * abrir un libro terminado y apretar el botón bifurcaba una vuelta nueva.
   */
  describe('las acciones', () => {
    it('«leyendo» corrige la lectura terminada en vez de bifurcarla', async () => {
      const { fede, ed } = await contexto();
      const ej = await digital(ed.id, fede.id, [{ formato: 'EPUB', bytes: 100 }], 1);
      await marcarEstado(fede.id, ed.id, 'terminado');

      await accion('leyendo', ej.id, fede.id);

      const suyas = await db.select().from(lectura).where(eq(lectura.usuarioId, fede.id));
      expect(suyas).toHaveLength(1);
      expect(suyas[0].estado).toBe('leyendo');
    });

    it('«releer» sí empieza una vuelta nueva y guarda la anterior', async () => {
      const { fede, ed } = await contexto();
      const ej = await digital(ed.id, fede.id, [{ formato: 'EPUB', bytes: 100 }], 1);
      const primera = await marcarEstado(fede.id, ed.id, 'terminado');

      await accion('releer', ej.id, fede.id);

      const suyas = await db.select().from(lectura).where(eq(lectura.usuarioId, fede.id));
      expect(suyas).toHaveLength(2);
      expect(suyas.find((l) => l.id === primera.id)!.estado).toBe('terminado');
    });

    it('«releer» sobre un libro que nunca se leyó no crea nada', async () => {
      const { fede, ed } = await contexto();
      const ej = await digital(ed.id, fede.id, [{ formato: 'EPUB', bytes: 100 }], 1);

      const r = await accion('releer', ej.id, fede.id);

      expect(r.status).toBe(400);
      expect(await db.select().from(lectura)).toHaveLength(0);
    });

    it('se niegan a quien no inició sesión', async () => {
      const { fede, ed } = await contexto();
      const ej = await digital(ed.id, fede.id, [{ formato: 'EPUB', bytes: 100 }], 1);

      expect((await accion('leyendo', ej.id, null)).status).toBe(401);
      expect((await accion('releer', ej.id, null)).status).toBe(401);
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
