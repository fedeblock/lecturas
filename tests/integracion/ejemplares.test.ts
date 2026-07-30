import { describe, it, expect, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario, sitio, obra, edicion, ejemplar, prestamo } from '../../src/lib/server/db/schema';
import {
  moverEjemplar, asignarSitioEnBloque, crearSitio, renombrarSitio, sitiosConConteo
} from '../../src/lib/server/ejemplares/sitios';
import { prestar, devolver, prestamosAbiertos } from '../../src/lib/server/ejemplares/prestamos';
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
  const [o] = await db.insert(obra).values({ tituloCanonico: 'Dune', tituloNorm: 'dune' }).returning();
  const [ed] = await db.insert(edicion).values({
    obraId: o.id, titulo: 'Dune', tituloNorm: 'dune', idioma: 'spa'
  }).returning();
  const [ej] = await db.insert(ejemplar).values({
    edicionId: ed.id, propietarioId: fede.id, tipo: 'fisico', sitioId: living.id
  }).returning();
  return { fede, ana, admin, living, altillo, ed, ej };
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

  it('no deja renombrar el sitio de otra localización', async () => {
    const { ana, living } = await contexto();
    await expect(renombrarSitio(ana, living.id, 'Mía ahora'))
      .rejects.toThrow('No existe ese sitio.');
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
