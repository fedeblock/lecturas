import { describe, it, expect, beforeEach } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario, sitio, obra, edicion, ejemplar, prestamo } from '../../src/lib/server/db/schema';
import {
  moverEjemplar, asignarSitioEnBloque, crearSitio, renombrarSitio, borrarSitio,
  sitiosConConteo, sitiosDeLocalizacion, sitiosAgrupados
} from '../../src/lib/server/ejemplares/sitios';
import {
  prestar, devolver, traspasar, borrarPrestamo,
  prestamosAbiertos, prestamosDevueltos, historialDeEjemplar
} from '../../src/lib/server/ejemplares/prestamos';
import type { Usuario } from '../../src/lib/server/auth/session';
import { darDeBajaEjemplar } from '../../src/lib/server/ejemplares/bajas';
import { limpiarTablas } from '../ayudas/db';

async function contexto() {
  const [casaF] = await db.insert(localizacion).values({ nombre: 'Casa de Fede' }).returning();
  const [casaA] = await db.insert(localizacion).values({ nombre: 'Casa de Ana' }).returning();
  const [fede] = await db.insert(usuario).values({
    nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', localizacionId: casaF.id
  }).returning();
  const [ana] = await db.insert(usuario).values({
    nombre: 'Ana', email: 'a@e.com', hashPassword: 'x', localizacionId: casaA.id
  }).returning();
  const [admin] = await db.insert(usuario).values({
    nombre: 'Admin', email: 'ad@e.com', hashPassword: 'x', rol: 'admin', localizacionId: casaF.id
  }).returning();
  const [living] = await db.insert(sitio).values({ localizacionId: casaF.id, nombre: 'Living' }).returning();
  const [altillo] = await db.insert(sitio).values({ localizacionId: casaF.id, nombre: 'Altillo' }).returning();
  // Un sitio en la OTRA localización: es lo que hace comprobable que un libro pueda
  // mudarse de casa. Sin él, «mover a cualquier lugar» no se puede distinguir de
  // «mover dentro de la tuya».
  const [oficina] = await db.insert(sitio).values({ localizacionId: casaA.id, nombre: 'Oficina' }).returning();
  const [o] = await db.insert(obra).values({ tituloCanonico: 'Dune', tituloNorm: 'dune' }).returning();
  const [ed] = await db.insert(edicion).values({
    obraId: o.id, titulo: 'Dune', tituloNorm: 'dune', idioma: 'spa'
  }).returning();
  const [ej] = await db.insert(ejemplar).values({
    edicionId: ed.id, propietarioId: fede.id, tipo: 'fisico', sitioId: living.id
  }).returning();
  return { fede, ana, admin, casaF, casaA, living, altillo, oficina, ed, ej };
}

describe('sitios', () => {
  beforeEach(limpiarTablas);

  it('el propietario mueve su ejemplar', async () => {
    const { fede, altillo, ej } = await contexto();
    await moverEjemplar(fede, ej.id, altillo.id);
    const [tras] = await db.select().from(ejemplar).where(eq(ejemplar.id, ej.id));
    expect(tras.sitioId).toBe(altillo.id);
  });

  it('otro usuario NO puede mover un ejemplar ajeno', async () => {
    const { ana, altillo, ej } = await contexto();
    await expect(moverEjemplar(ana, ej.id, altillo.id)).rejects.toThrow();
  });

  it('un administrador sí puede', async () => {
    const { admin, altillo, ej } = await contexto();
    await expect(moverEjemplar(admin, ej.id, altillo.id)).resolves.toBeUndefined();
  });

  it('asigna sitio en bloque solo a los ejemplares propios', async () => {
    const { fede, ana, altillo, ed } = await contexto();
    const [propio] = await db.insert(ejemplar).values({
      edicionId: ed.id, propietarioId: fede.id, tipo: 'fisico'
    }).returning();
    const [ajeno] = await db.insert(ejemplar).values({
      edicionId: ed.id, propietarioId: ana.id, tipo: 'fisico'
    }).returning();

    const movidos = await asignarSitioEnBloque(fede, [propio.id, ajeno.id], altillo.id);
    expect(movidos).toBe(1);

    const [sinTocar] = await db.select().from(ejemplar).where(eq(ejemplar.id, ajeno.id));
    expect(sinTocar.sitioId).toBeNull();
  });

  it('rechaza mover un ejemplar digital', async () => {
    const { fede, altillo, ed } = await contexto();
    const [digital] = await db.insert(ejemplar).values({
      edicionId: ed.id, propietarioId: fede.id, tipo: 'digital', calibreBookId: 1
    }).returning();
    await expect(moverEjemplar(fede, digital.id, altillo.id)).rejects.toThrow();
  });
});

describe('un libro se mueve a cualquier lugar, no solo dentro de su localización', () => {
  beforeEach(limpiarTablas);

  // Alguien se lleva un libro a la oficina y ahí se queda. Antes no se podía decir:
  // el desplegable de «Mover» solo ofrecía los sitios de la localización de la
  // cuenta. El modelo nunca lo impidió —`moverEjemplar` jamás miró la localización—
  // así que lo que se arregla es lo que se OFRECE, y esto lo fija.
  it('el propietario lleva su libro a un sitio de otra localización', async () => {
    const { fede, oficina, ej } = await contexto();
    await moverEjemplar(fede, ej.id, oficina.id);

    const [tras] = await db.select().from(ejemplar).where(eq(ejemplar.id, ej.id));
    expect(tras.sitioId).toBe(oficina.id);
  });

  it('el desplegable ofrece los sitios de TODAS las localizaciones, agrupados', async () => {
    const { casaF, casaA } = await contexto();
    const todos = await sitiosAgrupados();

    expect(todos.map((s) => s.nombre).sort()).toEqual(['Altillo', 'Living', 'Oficina']);
    expect(new Set(todos.map((s) => s.localizacionId))).toEqual(new Set([casaF.id, casaA.id]));
    // Cada uno trae el nombre de su localización: es el rótulo del `<optgroup>`.
    expect(todos.find((s) => s.nombre === 'Oficina')!.localizacionNombre).toBe('Casa de Ana');
  });

  it('las filas vienen juntas por localización, para no abrir dos veces el mismo grupo', async () => {
    await contexto();
    const localizaciones = (await sitiosAgrupados()).map((s) => s.localizacionId);

    // Ningún id reaparece después de haber cambiado a otro. Es la propiedad de la
    // que depende el agrupado de la plantilla, que recorre la lista una sola vez.
    const bloques: number[] = [];
    for (const id of localizaciones) if (bloques.at(-1) !== id) bloques.push(id);
    expect(bloques.length).toBe(new Set(bloques).size);
  });

  it('un sitio inventado no se acepta: el error lo da la aplicación, no la clave foránea', async () => {
    const { fede, ej } = await contexto();
    await expect(moverEjemplar(fede, ej.id, 999_999)).rejects.toThrow('No existe ese sitio');
  });

  it('vaciar un estante también puede mandar los libros a otra localización', async () => {
    // Vaciar ES mover, así que vale lo mismo. Antes decía «Ese sitio no existe en
    // esta localización» y obligaba a dejar los libros sin sitio.
    const { fede, living, oficina, ej } = await contexto();
    const resultado = await borrarSitio(fede, living.id, { moverA: oficina.id });

    expect(resultado).toEqual({ movidos: 1, aSitio: oficina.id });
    const [tras] = await db.select().from(ejemplar).where(eq(ejemplar.id, ej.id));
    expect(tras.sitioId).toBe(oficina.id);
  });
});

describe('alta y renombrado de sitios', () => {
  beforeEach(limpiarTablas);

  it('crea un sitio en la localización de quien la crea', async () => {
    const { fede } = await contexto();
    const creada = await crearSitio(fede, '  Cocina,   estante 1 ');
    // El nombre se normaliza: sin espacios al borde ni repetidos adentro.
    expect(creada.nombre).toBe('Cocina, estante 1');
    expect(creada.localizacionId).toBe(fede.localizacionId);
  });

  it('las nuevas van al final, no todas en orden 0', async () => {
    const { fede } = await contexto();
    // `contexto()` ya sembró Living y Altillo directamente en la base, ambas
    // con el orden 0 por defecto: lo que se comprueba es que crearSitio
    // asigne uno mayor, para que la lista siga el orden de creación.
    const primera = await crearSitio(fede, 'Baño');
    const segunda = await crearSitio(fede, 'Garaje');
    expect(segunda.orden).toBeGreaterThan(primera.orden);
  });

  it('rechaza un nombre vacío o solo espacios', async () => {
    const { fede } = await contexto();
    await expect(crearSitio(fede, '   ')).rejects.toThrow('El sitio necesita un nombre.');
  });

  it('rechaza dos sitios con el mismo nombre en la misma casa', async () => {
    const { fede } = await contexto();
    await expect(crearSitio(fede, 'living')).rejects.toThrow(/Ya hay un sitio/);
  });

  it('otra localización sí puede repetir el nombre', async () => {
    const { ana } = await contexto();
    await expect(crearSitio(ana, 'Living')).resolves.toBeDefined();
  });

  it('renombrar conserva el id, y con él dónde está cada libro', async () => {
    const { fede, living, ej } = await contexto();
    const renombrada = await renombrarSitio(fede, living.id, 'Living, estante 3');
    expect(renombrada.id).toBe(living.id);

    const [tras] = await db.select().from(ejemplar).where(eq(ejemplar.id, ej.id));
    expect(tras.sitioId).toBe(living.id);
  });

  it('SÍ deja renombrar el sitio de otra localización', async () => {
    // Esta prueba decía lo contrario. Se invirtió a pedido, y por lo que este módulo
    // ya declaraba: la localización no es un límite de seguridad. Exigirla dejaba a una
    // cuenta nueva sin poder ordenar sus propios libros — pasó en producción.
    const { ana, living } = await contexto();
    await expect(renombrarSitio(ana, living.id, 'Living compartido'))
      .resolves.toMatchObject({ nombre: 'Living compartido' });
  });

  it('renombrar a su propio nombre no choca consigo misma', async () => {
    const { fede, living } = await contexto();
    await expect(renombrarSitio(fede, living.id, 'Living')).resolves.toBeDefined();
  });

  it('lista con el conteo de ejemplares de cada una', async () => {
    const { fede, living, altillo } = await contexto();
    const filas = await sitiosConConteo(fede.localizacionId);
    expect(filas.find((f) => f.id === living.id)?.ejemplares).toBe(1);
    // Sin ejemplares el LEFT JOIN da una fila igual, con el conteo en 0 —
    // no debe desaparecer de la lista.
    expect(filas.find((f) => f.id === altillo.id)?.ejemplares).toBe(0);
  });
});

describe('préstamos', () => {
  beforeEach(limpiarTablas);

  it('presta a un usuario y marca el ejemplar como prestado', async () => {
    const { fede, ana, ej } = await contexto();
    await prestar(fede, ej.id, { usuarioId: ana.id });
    const [tras] = await db.select().from(ejemplar).where(eq(ejemplar.id, ej.id));
    expect(tras.estado).toBe('prestado');
  });

  it('presta a alguien de fuera por nombre', async () => {
    const { fede, ej } = await contexto();
    const p = await prestar(fede, ej.id, { texto: 'Mi cuñado' });
    expect(p.aTexto).toBe('Mi cuñado');
    expect(p.aUsuarioId).toBeNull();
  });

  it('rechaza prestar sin destinatario', async () => {
    const { fede, ej } = await contexto();
    await expect(prestar(fede, ej.id, {})).rejects.toThrow();
  });

  it('rechaza prestar algo ya prestado', async () => {
    const { fede, ana, ej } = await contexto();
    await prestar(fede, ej.id, { usuarioId: ana.id });
    await expect(prestar(fede, ej.id, { texto: 'Otro' })).rejects.toThrow();
  });

  it('devolver cierra el préstamo sin borrar el historial', async () => {
    const { fede, ana, ej } = await contexto();
    await prestar(fede, ej.id, { usuarioId: ana.id });
    await devolver(fede, ej.id);

    const [tras] = await db.select().from(ejemplar).where(eq(ejemplar.id, ej.id));
    expect(tras.estado).toBe('disponible');

    const historial = await db.select().from(prestamo).where(eq(prestamo.ejemplarId, ej.id));
    expect(historial).toHaveLength(1);
    expect(historial[0].hasta).not.toBeNull();
  });

  it('devolver deja el ejemplar y el préstamo coherentes', async () => {
    const { fede, ana, ej } = await contexto();
    await prestar(fede, ej.id, { usuarioId: ana.id });
    await devolver(fede, ej.id);

    const [prestamoTras] = await db.select().from(prestamo).where(eq(prestamo.ejemplarId, ej.id));
    const [ejemplarTras] = await db.select().from(ejemplar).where(eq(ejemplar.id, ej.id));
    expect(prestamoTras.hasta).not.toBeNull();
    expect(ejemplarTras.estado).toBe('disponible');
  });

  it('permite prestar de nuevo tras la devolución y conserva ambos', async () => {
    const { fede, ana, ej } = await contexto();
    await prestar(fede, ej.id, { usuarioId: ana.id });
    await devolver(fede, ej.id);
    await prestar(fede, ej.id, { texto: 'Vecino' });
    expect(await db.select().from(prestamo)).toHaveLength(2);
  });

  it('lista los préstamos abiertos de toda la familia', async () => {
    const { fede, ana, ej } = await contexto();
    await prestar(fede, ej.id, { usuarioId: ana.id });
    const abiertos = await prestamosAbiertos();
    expect(abiertos).toHaveLength(1);
    expect(abiertos[0].titulo).toBe('Dune');
  });
});

describe('traspasar: el libro cambia de manos sin volver a casa', () => {
  beforeEach(limpiarTablas);

  it('cierra el préstamo abierto y abre otro, y el ejemplar sigue prestado', async () => {
    const { fede, ana, ej } = await contexto();
    await prestar(fede, ej.id, { usuarioId: ana.id });

    const nuevo = await traspasar(fede, ej.id, { texto: 'Cacho' });

    // Sigue prestado: nunca volvió al estante, así que su estado no cambia.
    const [tras] = await db.select().from(ejemplar).where(eq(ejemplar.id, ej.id));
    expect(tras.estado).toBe('prestado');

    // Un solo préstamo abierto, el nuevo, y apunta al anterior.
    const abiertos = await prestamosAbiertos();
    expect(abiertos).toHaveLength(1);
    expect(abiertos[0].aTexto).toBe('Cacho');
    expect(nuevo.desdePrestamoId).not.toBeNull();

    // Y el de Ana quedó cerrado, en el registro.
    const devueltos = await prestamosDevueltos();
    expect(devueltos).toHaveLength(1);
    expect(devueltos[0].aUsuario).toBe('Ana');
  });

  it('se puede traspasar dos veces seguidas', async () => {
    // El índice único parcial admite UN préstamo abierto por ejemplar y Postgres
    // lo comprueba por sentencia: si el INSERT fuera antes del UPDATE, esto
    // reventaría. Se prueba dos veces porque el segundo traspaso parte de un
    // préstamo que ya era un traspaso.
    const { fede, ana, ej } = await contexto();
    await prestar(fede, ej.id, { usuarioId: ana.id });
    await traspasar(fede, ej.id, { texto: 'Cacho' });
    await traspasar(fede, ej.id, { texto: 'Tita' });

    const abiertos = await prestamosAbiertos();
    expect(abiertos).toHaveLength(1);
    expect(abiertos[0].aTexto).toBe('Tita');

    // La cadena completa: tres etapas, dos de ellas traspasos.
    const h = await historialDeEjemplar(ej.id);
    expect(h).toHaveLength(3);
    expect(h.filter((x) => x.traspaso)).toHaveLength(2);
  });

  it('borrar un eslabón deja al siguiente como préstamo normal', async () => {
    // La clave foránea es ON DELETE SET NULL: el préstamo posterior queda en pie y
    // deja de contarse como traspaso, porque la etapa de la que venía ya no existe.
    // Con RESTRICT habría que deshacer la cadena de atrás para adelante; con
    // CASCADE se borrarían préstamos reales.
    const { fede, ana, ej } = await contexto();
    await prestar(fede, ej.id, { usuarioId: ana.id });
    await traspasar(fede, ej.id, { texto: 'Cacho' });
    await traspasar(fede, ej.id, { texto: 'Tita' });

    const antes = await historialDeEjemplar(ej.id);
    expect(antes.filter((x) => x.traspaso)).toHaveLength(2);

    // Se borra el eslabón del medio: el de Cacho.
    const cacho = antes.find((x) => x.aTexto === 'Cacho')!;
    await borrarPrestamo(fede, cacho.prestamoId);

    const despues = await historialDeEjemplar(ej.id);
    expect(despues).toHaveLength(2);
    // El de Tita sigue ahí y ya no dice que se lo pasaron.
    const tita = despues.find((x) => x.aTexto === 'Tita')!;
    expect(tita.traspaso).toBe(false);
    // Y sigue siendo el único abierto: borrar no lo cerró.
    expect(tita.hasta).toBeNull();
  });

  it('la clave foránea RECHAZA un enlace a un préstamo que no existe', async () => {
    // Prueba positiva de que la restricción está viva. Las otras dos comprueban el
    // COMPORTAMIENTO que la restricción produce, y podrían pasar por casualidad si
    // alguien reimplementara el nulificado a mano en el servicio; esta no: solo
    // pasa si el motor rechaza el id, que es lo que la migración 0021 agregó.
    //
    // Antes de esa migración la columna era un `integer` pelado —el comentario
    // afirmaba lo contrario— y este INSERT entraba sin protestar.
    const { fede, ana, ej } = await contexto();
    await prestar(fede, ej.id, { usuarioId: ana.id });

    await expect(
      db.update(prestamo).set({ desdePrestamoId: 999999 })
        .where(eq(prestamo.ejemplarId, ej.id))
    ).rejects.toThrow();
  });

  it('no queda ningún enlace apuntando a una fila que no existe', async () => {
    // Es lo que la clave foránea garantiza y lo que su ausencia permitía: antes de
    // la migración 0021 el id colgaba y el historial seguía mostrando el traspaso.
    const { fede, ana, ej } = await contexto();
    await prestar(fede, ej.id, { usuarioId: ana.id });
    await traspasar(fede, ej.id, { texto: 'Cacho' });
    const h = await historialDeEjemplar(ej.id);
    await borrarPrestamo(fede, h.find((x) => x.aUsuario === 'Ana')!.prestamoId);

    const colgados = await db.execute(sql`
      select count(*) as n from prestamo p
      where p.desde_prestamo_id is not null
        and not exists (select 1 from prestamo q where q.id = p.desde_prestamo_id)
    `);
    expect(Number(colgados[0].n)).toBe(0);
  });

  it('se niega si el ejemplar NO está prestado', async () => {
    // Sin esto sería un `prestar` disfrazado: dejaría el ejemplar marcado como
    // prestado sin que nadie se lo haya prestado.
    const { fede, ej } = await contexto();
    await expect(traspasar(fede, ej.id, { texto: 'Cacho' })).rejects.toThrow();
  });

  it('se niega sin destinatario', async () => {
    const { fede, ana, ej } = await contexto();
    await prestar(fede, ej.id, { usuarioId: ana.id });
    await expect(traspasar(fede, ej.id, {})).rejects.toThrow();
  });

  it('el dueño manda: otro miembro no puede traspasar', async () => {
    // Misma guarda que `prestar` y `devolver`, en la misma primera línea.
    const { fede, ana, ej } = await contexto();
    await prestar(fede, ej.id, { texto: 'Cacho' });
    await expect(traspasar(ana, ej.id, { texto: 'Tita' })).rejects.toThrow(/no es tuyo/);
  });
});

describe('el registro de préstamos', () => {
  beforeEach(limpiarTablas);

  it('devolver no borra nada: el préstamo queda en el registro', async () => {
    const { fede, ana, ej } = await contexto();
    await prestar(fede, ej.id, { usuarioId: ana.id });
    await devolver(fede, ej.id);

    expect(await prestamosAbiertos()).toHaveLength(0);
    const devueltos = await prestamosDevueltos();
    expect(devueltos).toHaveLength(1);
    expect(devueltos[0].aUsuario).toBe('Ana');
    expect(devueltos[0].hasta).not.toBeNull();
  });

  it('el historial de un ejemplar va del más reciente al más viejo', async () => {
    const { fede, ana, ej } = await contexto();
    await prestar(fede, ej.id, { texto: 'Primero' });
    await devolver(fede, ej.id);
    await prestar(fede, ej.id, { usuarioId: ana.id });

    const h = await historialDeEjemplar(ej.id);
    expect(h).toHaveLength(2);
    expect(h[0].aUsuario).toBe('Ana');      // el abierto, más reciente
    expect(h[0].hasta).toBeNull();
    expect(h[1].aTexto).toBe('Primero');
  });

  it('prestar de nuevo tras devolver NO cuenta como traspaso', async () => {
    // La diferencia que la columna guarda: acá el libro SÍ volvió a casa.
    const { fede, ana, ej } = await contexto();
    await prestar(fede, ej.id, { texto: 'Primero' });
    await devolver(fede, ej.id);
    await prestar(fede, ej.id, { usuarioId: ana.id });

    const h = await historialDeEjemplar(ej.id);
    expect(h.every((x) => x.traspaso === false)).toBe(true);
  });

  it('los abiertos salen del más VIEJO al más nuevo', async () => {
    // El que lleva ocho meses afuera es el que hay que mirar, no el de ayer.
    const { fede, ana, ed, living, ej } = await contexto();
    const [otro] = await db.insert(ejemplar).values({
      edicionId: ed.id, propietarioId: fede.id, tipo: 'fisico', sitioId: living.id
    }).returning();

    await prestar(fede, ej.id, { usuarioId: ana.id });
    await db.update(prestamo).set({ desde: new Date('2025-01-01') })
      .where(eq(prestamo.ejemplarId, ej.id));
    await prestar(fede, otro.id, { texto: 'Reciente' });

    const abiertos = await prestamosAbiertos();
    expect(abiertos[0].desde.getTime()).toBeLessThan(abiertos.at(-1)!.desde.getTime());
  });
});

describe('borrar un sitio', () => {
  beforeEach(limpiarTablas);

  it('un sitio vacío se borra sin más', async () => {
    const { fede, altillo } = await contexto();
    await borrarSitio(fede, altillo.id);
    const quedan = await sitiosDeLocalizacion(altillo.localizacionId);
    expect(quedan.map((s) => s.id)).not.toContain(altillo.id);
  });

  it('con libros dentro SE NIEGA si no se dice a dónde van', async () => {
    // `ejemplar.sitio_id` apunta acá: borrar a ciegas dejaría los libros sin
    // estante sin que nadie lo haya pedido. El mensaje trae la cuenta.
    const { fede, living } = await contexto();
    await expect(borrarSitio(fede, living.id)).rejects.toThrow(/1 ejemplar/);
  });

  it('mueve los libros al sitio elegido y después borra', async () => {
    const { fede, living, altillo, ej } = await contexto();
    const r = await borrarSitio(fede, living.id, { moverA: altillo.id });

    expect(r).toEqual({ movidos: 1, aSitio: altillo.id });
    const [tras] = await db.select().from(ejemplar).where(eq(ejemplar.id, ej.id));
    expect(tras.sitioId).toBe(altillo.id);
    expect(await sitiosDeLocalizacion(living.localizacionId))
      .not.toContainEqual(expect.objectContaining({ id: living.id }));
  });

  it('o los deja sin sitio, que es un estado válido', async () => {
    // Así entran los lotes de un CSV: no traen estante y se asignan después.
    const { fede, living, ej } = await contexto();
    const r = await borrarSitio(fede, living.id, { dejarSinSitio: true });

    expect(r.movidos).toBe(1);
    expect(r.aSitio).toBeNull();
    const [tras] = await db.select().from(ejemplar).where(eq(ejemplar.id, ej.id));
    expect(tras.sitioId).toBeNull();
  });

  it('SÍ mueve a un sitio de otra localización', async () => {
    // Esta prueba decía lo contrario —«no mueve a un sitio de OTRA localización»,
    // con el argumento de que un libro de esta casa no está en el estante de otra— y
    // se invirtió a pedido: un libro se lleva a la oficina y ahí se queda. Vaciar un
    // estante es mover libros, así que sigue la misma regla que «Mover».
    const { fede, ana, living, ej } = await contexto();
    const ajeno = await crearSitio(ana, 'Estante de Ana');
    await expect(borrarSitio(fede, living.id, { moverA: ajeno.id }))
      .resolves.toEqual({ movidos: 1, aSitio: ajeno.id });

    const [tras] = await db.select().from(ejemplar).where(eq(ejemplar.id, ej.id));
    expect(tras.sitioId).toBe(ajeno.id);
  });

  it('un sitio inventado sigue sin valer como destino', async () => {
    const { fede, living } = await contexto();
    await expect(borrarSitio(fede, living.id, { moverA: 999_999 }))
      .rejects.toThrow(/No existe ese sitio/);
  });

  it('no se mueve a sí mismo', async () => {
    const { fede, living } = await contexto();
    await expect(borrarSitio(fede, living.id, { moverA: living.id }))
      .rejects.toThrow(/que estás borrando/);
  });

  it('cualquiera borra un sitio VACÍO, sea de la localización que sea', async () => {
    // Antes solo el admin podía tocar los sitios de otra localización. Se invirtió a
    // pedido: lo que protege algo es la propiedad de los EJEMPLARES, no de la
    // localización — y un estante vacío no tiene ejemplares que proteger.
    const { ana, altillo } = await contexto();
    await borrarSitio(ana, altillo.id);
    expect(await sitiosDeLocalizacion(altillo.localizacionId))
      .not.toContainEqual(expect.objectContaining({ id: altillo.id }));
  });

  it('el conteo de la pantalla refleja el borrado', async () => {
    const { fede, living, altillo } = await contexto();
    await borrarSitio(fede, living.id, { moverA: altillo.id });
    const con = await sitiosConConteo(living.localizacionId);
    expect(con).toHaveLength(1);
    expect(con[0]).toMatchObject({ id: altillo.id, ejemplares: 1 });
  });
});

describe('borrar un sitio no toca los libros de otra persona', () => {
  beforeEach(limpiarTablas);

  /**
   * El agujero era real y no teórico: el UPDATE de `borrarSitio` va por `sitio_id`,
   * no por propietario, así que cualquier miembro de la localización podía vaciar un
   * estante y con eso reescribir de dónde salen los libros de otra persona. Se
   * pierde «Living, estante 3» de cada ejemplar —el trabajo humano que la edición no
   * tiene cómo reponer— y no se recupera desde la aplicación, porque la fila del
   * sitio ya no está.
   *
   * Las otras dos operaciones sobre el sitio de un ejemplar sí lo comprobaban:
   * `moverEjemplar` y `asignarSitioEnBloque`. Era un hueco, no una excepción.
   */
  async function otroMiembroDeLaCasa(localizacionId: number) {
    const [quique] = await db.insert(usuario).values({
      nombre: 'Quique', email: 'q@e.com', hashPassword: 'x', localizacionId
    }).returning();
    return quique;
  }

  it('un miembro no puede vaciar un estante con libros ajenos', async () => {
    const { fede, casaF, living, ej } = await contexto();
    const quique = await otroMiembroDeLaCasa(casaF.id);

    // Quique es de la misma localización que Fede: pasa `sitioModificable`, que es
    // todo lo que había antes.
    await expect(borrarSitio(quique, living.id, { dejarSinSitio: true }))
      .rejects.toThrow(/de otra persona/);

    // Y el libro de Fede sigue donde estaba, con su sitio y su fila intactos.
    const [tras] = await db.select().from(ejemplar).where(eq(ejemplar.id, ej.id));
    expect(tras.sitioId).toBe(living.id);
    expect(await sitiosDeLocalizacion(casaF.id)).toHaveLength(2);
    expect(fede.id).not.toBe(quique.id);
  });

  it('tampoco moviéndolos a otro sitio, que es la otra puerta', async () => {
    const { casaF, living, altillo, ej } = await contexto();
    const quique = await otroMiembroDeLaCasa(casaF.id);

    await expect(borrarSitio(quique, living.id, { moverA: altillo.id }))
      .rejects.toThrow(/de otra persona/);

    const [tras] = await db.select().from(ejemplar).where(eq(ejemplar.id, ej.id));
    expect(tras.sitioId).toBe(living.id);
  });

  it('el dueño sí vacía su propio estante', async () => {
    const { fede, living, altillo, ej } = await contexto();
    await expect(borrarSitio(fede, living.id, { moverA: altillo.id }))
      .resolves.toEqual({ movidos: 1, aSitio: altillo.id });

    const [tras] = await db.select().from(ejemplar).where(eq(ejemplar.id, ej.id));
    expect(tras.sitioId).toBe(altillo.id);
  });

  it('un admin sí, porque puede modificar cualquier ejemplar', async () => {
    // Mismo criterio que `puedeModificarEjemplar`: lo que la propiedad determina es
    // quién puede MODIFICAR, y el admin puede todo. Si esto cambiara, un admin no
    // podría limpiar la instalación que administra.
    const { admin, living, ej } = await contexto();
    await expect(borrarSitio(admin, living.id, { dejarSinSitio: true }))
      .resolves.toEqual({ movidos: 1, aSitio: null });

    const [tras] = await db.select().from(ejemplar).where(eq(ejemplar.id, ej.id));
    expect(tras.sitioId).toBeNull();
  });

  it('un estante vacío se borra sin importar de quién sea la casa', async () => {
    const { casaF, altillo } = await contexto();
    const quique = await otroMiembroDeLaCasa(casaF.id);
    await expect(borrarSitio(quique, altillo.id)).resolves.toEqual({ movidos: 0, aSitio: null });
  });
});

describe('cualquier cuenta puede crear una localización y sus estantes', () => {
  beforeEach(limpiarTablas);

  /**
   * Lo reportó el uso real: una cuenta nueva no podía crear una localización, así que
   * tampoco un estante donde poner sus propios libros. Hacía falta un admin para decir
   * «tengo libros en otra casa».
   *
   * `exigirLocalizacion` exigía que fuera la propia salvo para un admin, y eso
   * contradecía lo que este módulo ya declaraba tres veces: la localización NO es un
   * límite de seguridad. Lo que sigue atado a la propiedad es quién puede modificar un
   * ejemplar, y eso no se toca.
   */
  it('un miembro crea un sitio en una localización que no es la suya', async () => {
    const { ana, casaF } = await contexto();
    // Ana es de casaA; casaF no es su localización.
    expect(ana.localizacionId).not.toBe(casaF.id);

    const creado = await crearSitio(ana as Usuario, 'Estante de invitados', casaF.id);
    expect(creado.localizacionId).toBe(casaF.id);
  });

  it('y renombra un sitio de otra localización', async () => {
    const { ana, living } = await contexto();
    const tras = await renombrarSitio(ana as Usuario, living.id, 'Living de Fede');
    expect(tras.nombre).toBe('Living de Fede');
  });

  it('pero una localización inventada sigue sin valer', async () => {
    const { ana } = await contexto();
    await expect(crearSitio(ana as Usuario, 'En el aire', 999_999))
      .rejects.toThrow(/No existe esa localización/);
  });

  it('lo que NO cambia: no puede sacar de su estante los libros de otra persona', async () => {
    // La comprobación que sí protege algo sigue en pie, en la única operación capaz de
    // mover libros ajenos.
    const { ana, living } = await contexto();
    await expect(borrarSitio(ana as Usuario, living.id, { dejarSinSitio: true }))
      .rejects.toThrow(/de otra persona/);
  });
});

/**
 * Dar de baja es DOS operaciones, y cuál corre no lo elige quien aprieta el
 * botón sino lo que hay guardado. Un libro que nunca salió de casa no dejó
 * rastro que valga la pena conservar; uno que se prestó seis veces, sí — y ese
 * rastro es de otras personas, no sólo del libro.
 */
describe('dar de baja un ejemplar', () => {
  beforeEach(limpiarTablas);

  it('sin préstamos lo borra de verdad', async () => {
    const { fede, ej } = await contexto();

    expect(await darDeBajaEjemplar(fede as Usuario, ej.id))
      .toEqual({ accion: 'borrado', prestamos: 0 });
    expect(await db.select().from(ejemplar).where(eq(ejemplar.id, ej.id))).toHaveLength(0);
  });

  it('con préstamos lo retira y conserva quién lo tuvo', async () => {
    const { fede, ej } = await contexto();
    const p = await prestar(fede as Usuario, ej.id, { texto: 'Marta' });
    await devolver(fede as Usuario, ej.id);

    expect(await darDeBajaEjemplar(fede as Usuario, ej.id))
      .toEqual({ accion: 'retirado', prestamos: 1 });

    const [tras] = await db.select().from(ejemplar).where(eq(ejemplar.id, ej.id));
    expect(tras.retiradoEn).not.toBeNull();
    // Y el registro sigue en pie: es la razón de retirar en vez de borrar.
    expect(await db.select().from(prestamo).where(eq(prestamo.id, p.id))).toHaveLength(1);
    expect(await historialDeEjemplar(ej.id)).toHaveLength(1);
  });

  // Un libro que ya no tenés no está en «Living, estante 3». Dejarlo ahí ensucia
  // el recuento del estante y bloquea su borrado.
  it('al retirarlo lo saca de su sitio', async () => {
    const { fede, ej, living } = await contexto();
    await devolver(fede as Usuario, (await prestar(fede as Usuario, ej.id, { texto: 'Marta' })).ejemplarId);

    await darDeBajaEjemplar(fede as Usuario, ej.id);

    const [tras] = await db.select().from(ejemplar).where(eq(ejemplar.id, ej.id));
    expect(tras.sitioId).toBeNull();
    const [{ cuantos }] = await db
      .select({ cuantos: sql<number>`count(*)::int` })
      .from(ejemplar).where(eq(ejemplar.sitioId, living.id));
    expect(cuantos).toBe(0);
  });

  it('no se presta lo que ya no se tiene', async () => {
    const { fede, ej } = await contexto();
    await devolver(fede as Usuario, (await prestar(fede as Usuario, ej.id, { texto: 'Marta' })).ejemplarId);
    await darDeBajaEjemplar(fede as Usuario, ej.id);

    await expect(prestar(fede as Usuario, ej.id, { texto: 'Otro' })).rejects.toThrow(/de baja/);
  });

  it('no se da de baja a espaldas de quien lo tiene', async () => {
    const { fede, ej } = await contexto();
    await prestar(fede as Usuario, ej.id, { texto: 'Marta' });

    await expect(darDeBajaEjemplar(fede as Usuario, ej.id)).rejects.toThrow(/prestado/);
    expect(await db.select().from(ejemplar).where(eq(ejemplar.id, ej.id))).toHaveLength(1);
  });

  it('no se da de baja el ejemplar de otra persona', async () => {
    const { ana, ej } = await contexto();
    await expect(darDeBajaEjemplar(ana as Usuario, ej.id)).rejects.toThrow(/no es tuyo/);
    expect(await db.select().from(ejemplar).where(eq(ejemplar.id, ej.id))).toHaveLength(1);
  });

  // Un ebook es un fichero de Calibre: darlo de baja acá lo devolvería el
  // próximo sync, así que la baja de un ebook es borrarlo de Calibre.
  it('no se da de baja un ebook', async () => {
    const { fede, ed } = await contexto();
    const [digital] = await db.insert(ejemplar).values({
      edicionId: ed.id, propietarioId: fede.id, tipo: 'digital', calibreBookId: 4242
    }).returning();

    await expect(darDeBajaEjemplar(fede as Usuario, digital.id)).rejects.toThrow(/Calibre/);
  });

  it('no se da de baja dos veces', async () => {
    const { fede, ej } = await contexto();
    await devolver(fede as Usuario, (await prestar(fede as Usuario, ej.id, { texto: 'Marta' })).ejemplarId);
    await darDeBajaEjemplar(fede as Usuario, ej.id);

    await expect(darDeBajaEjemplar(fede as Usuario, ej.id)).rejects.toThrow(/ya estaba/);
  });

  // El CHECK del motor es la última red, como en el resto del esquema: una ruta
  // futura que retire sin soltar el sitio debe fallar acá.
  it('el motor no admite un retirado con sitio', async () => {
    const { ej } = await contexto();
    await expect(
      db.update(ejemplar).set({ retiradoEn: new Date() }).where(eq(ejemplar.id, ej.id))
    ).rejects.toThrow();
  });
});
