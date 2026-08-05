import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario, obra, resena } from '../../src/lib/server/db/schema';
import { load } from '../../src/routes/perfil/[id]/+page.server';
import { codificarCursor } from '../../src/lib/server/actividad/cursor';
import type { Evento } from '../../src/lib/actividad-tipos';
import { limpiarTablas } from '../ayudas/db';

type Datos = { perfil: { nombre: string }; eventos: Evento[]; cursor: string | null };

const cargar = (id: string, url: string, u: unknown) =>
  (load as never as (e: unknown) => Promise<Datos>)(
    { params: { id }, url: new URL(url), locals: { usuario: u } }
  );

describe('/perfil/[id]', () => {
  beforeEach(limpiarTablas);

  async function contexto(cuantas = 3) {
    const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
    const [fede] = await db.insert(usuario).values({
      nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', localizacionId: casa!.id
    }).returning();
    for (let i = 0; i < cuantas; i++) {
      const [o] = await db.insert(obra)
        .values({ tituloCanonico: `Libro ${i}`, tituloNorm: `libro ${i}` }).returning();
      await db.insert(resena).values({
        usuarioId: fede!.id, obraId: o!.id, puntaje: 4, creada: new Date(Date.UTC(2026, 0, i + 1))
      });
    }
    return fede!;
  }

  it('trae el perfil y su actividad', async () => {
    const fede = await contexto();
    const d = await cargar(String(fede.id), 'http://x/perfil/1', fede);

    expect(d.perfil.nombre).toBe('Fede');
    expect(d.eventos).toHaveLength(3);
    // Tres eventos y el límite es 30: no hay página siguiente que ofrecer.
    expect(d.cursor).toBeNull();
  });

  it('el cursor de la URL trae la página siguiente', async () => {
    const fede = await contexto();
    const p1 = await cargar(String(fede.id), 'http://x/perfil/1', fede);

    // El cursor emitido desde el primer evento es lo que pondría «Cargar más».
    const cursor = codificarCursor(p1.eventos[0]!);
    const p2 = await cargar(String(fede.id), `http://x/perfil/1?cursor=${cursor}`, fede);

    expect(p2.eventos).toHaveLength(2);
    expect(p2.eventos.map((e) => e.titulo)).toEqual(['Libro 1', 'Libro 0']);
  });

  it('un cursor corrupto sirve la primera página en vez de fallar', async () => {
    const fede = await contexto();
    const d = await cargar(String(fede.id), 'http://x/perfil/1?cursor=basura', fede);
    expect(d.eventos).toHaveLength(3);
  });

  it('solo trae la actividad de ESA persona', async () => {
    const fede = await contexto();
    const [ana] = await db.insert(usuario).values({
      nombre: 'Ana', email: 'a@e.com', hashPassword: 'x', localizacionId: fede.localizacionId
    }).returning();
    const [otra] = await db.insert(obra)
      .values({ tituloCanonico: 'Solaris', tituloNorm: 'solaris' }).returning();
    await db.insert(resena).values({ usuarioId: ana!.id, obraId: otra!.id, puntaje: 5 });

    const d = await cargar(String(ana!.id), 'http://x/perfil/2', fede);
    expect(d.eventos.map((e) => e.titulo)).toEqual(['Solaris']);
  });

  it('un id que no existe da 404', async () => {
    const fede = await contexto();
    await expect(cargar('9999', 'http://x/perfil/9999', fede))
      .rejects.toMatchObject({ status: 404 });
  });

  it('un id con basura da 400', async () => {
    const fede = await contexto();
    await expect(cargar('abc', 'http://x/perfil/abc', fede))
      .rejects.toMatchObject({ status: 400 });
  });
});
