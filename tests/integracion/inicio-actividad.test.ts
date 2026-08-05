import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario, obra, resena } from '../../src/lib/server/db/schema';
import { load } from '../../src/routes/+page.server';
import type { Evento } from '../../src/lib/actividad-tipos';
import { limpiarTablas } from '../ayudas/db';

type Datos = { actividad: Evento[] };
const cargar = (u: unknown) =>
  (load as never as (e: unknown) => Promise<Datos>)({ locals: { usuario: u } });

describe('el inicio trae el muro', () => {
  beforeEach(limpiarTablas);

  async function conResenas(cuantas: number) {
    const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
    const [fede] = await db.insert(usuario).values({
      nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', localizacionId: casa!.id
    }).returning();

    for (let i = 0; i < cuantas; i++) {
      const [o] = await db.insert(obra)
        .values({ tituloCanonico: `Libro ${i}`, tituloNorm: `libro ${i}` }).returning();
      await db.insert(resena).values({
        usuarioId: fede!.id, obraId: o!.id, puntaje: 4,
        creada: new Date(Date.UTC(2026, 0, i + 1))
      });
    }
    return fede!;
  }

  it('devuelve como mucho 5 eventos, del más nuevo al más viejo', async () => {
    const fede = await conResenas(7);
    const datos = await cargar(fede);

    expect(datos.actividad).toHaveLength(5);
    expect(datos.actividad[0]!.titulo).toBe('Libro 6');
  });

  it('sin nada que contar devuelve una lista vacía, y la pantalla se esconde', async () => {
    const fede = await conResenas(0);
    expect((await cargar(fede)).actividad).toEqual([]);
  });
});
