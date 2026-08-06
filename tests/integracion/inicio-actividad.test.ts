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
    // Con TRES cuentas activas: el tope de 2 por persona deja sitio para las
    // cinco. Con una sola no llegaría — ver la prueba de abajo, que es la
    // contrapartida deliberada del tope.
    const fede = await conResenas(3);
    for (const [n, nombre] of [['a', 'Ana'], ['b', 'Bruno']] as const) {
      const [otra] = await db.insert(usuario).values({
        nombre, email: `${n}@e.com`, hashPassword: 'x', localizacionId: fede.localizacionId
      }).returning();
      for (let i = 0; i < 3; i++) {
        const [o] = await db.insert(obra)
          .values({ tituloCanonico: `${nombre} ${i}`, tituloNorm: `${nombre} ${i}` }).returning();
        await db.insert(resena).values({
          usuarioId: otra!.id, obraId: o!.id, puntaje: 4,
          creada: new Date(Date.UTC(2025, 5, i + 1))
        });
      }
    }

    const datos = await cargar(fede);

    expect(datos.actividad).toHaveLength(5);
    // Lo más nuevo primero: las de Fede son de 2026 y las otras de 2025.
    expect(datos.actividad[0]!.titulo).toBe('Libro 2');
    const fechas = datos.actividad.map((e) => e.fecha.getTime());
    expect([...fechas].sort((x, y) => y - x)).toEqual(fechas);
  });

  it('con una sola cuenta activa el bloque se queda en el tope, y está bien', async () => {
    // La contrapartida del tope, escrita para que no sorprenda: si nadie más hizo
    // nada, el bloque muestra dos renglones y no cinco. Es preferible a cinco
    // renglones con el mismo nombre, que es lo que el bloque NO quiere decir.
    const fede = await conResenas(7);
    expect((await cargar(fede)).actividad).toHaveLength(2);
  });

  it('una sola persona no se come el bloque entero', async () => {
    /*
      El muro trae a todas las cuentas desde el principio, pero eso no bastaba:
      quien hizo cuatro cosas seguidas ocupaba los cinco renglones y el bloque
      PARECÍA su propia actividad. Medido en producción: 15 de los últimos 40
      hechos eran de una cuenta y 4 de otra.

      El tope es de presentación, no un filtro: la actividad entera de cada uno
      sigue estando en su perfil, a un clic de su nombre.
    */
    const fede = await conResenas(7);
    const [ana] = await db.insert(usuario).values({
      nombre: 'Ana', email: 'a@e.com', hashPassword: 'x',
      localizacionId: fede.localizacionId
    }).returning();
    const [o] = await db.insert(obra)
      .values({ tituloCanonico: 'Solaris', tituloNorm: 'solaris' }).returning();
    await db.insert(resena).values({
      usuarioId: ana!.id, obraId: o!.id, puntaje: 5,
      creada: new Date(Date.UTC(2025, 0, 1))
    });

    const { actividad: muro } = await cargar(fede);

    // Fede tiene siete reseñas más nuevas que la única de Ana. Sin tope, las
    // cinco serían suyas y Ana no aparecería nunca.
    expect(muro.filter((e) => e.actorId === fede.id)).toHaveLength(2);
    expect(muro.some((e) => e.actorId === ana!.id), 'Ana tiene que asomar').toBe(true);
  });

  it('sin nada que contar devuelve una lista vacía, y la pantalla se esconde', async () => {
    const fede = await conResenas(0);
    expect((await cargar(fede)).actividad).toEqual([]);
  });
});
