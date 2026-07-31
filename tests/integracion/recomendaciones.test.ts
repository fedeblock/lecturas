import { describe, it, expect, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario, obra, edicion, recomendacion } from '../../src/lib/server/db/schema';
import {
  recomendar, recomendacionesPara, marcarVista, destinatariosPosibles
} from '../../src/lib/server/social/recomendaciones';
import { limpiarTablas } from '../ayudas/db';
import type { Usuario } from '../../src/lib/server/auth/session';

async function contexto() {
  const [casa] = await db.insert(localizacion).values({ nombre: 'Casa de Fede' }).returning();
  const [oficina] = await db.insert(localizacion).values({ nombre: 'Oficina' }).returning();

  const [fede] = await db.insert(usuario).values({
    nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', rol: 'admin', localizacionId: casa.id
  }).returning();
  const [ana] = await db.insert(usuario).values({
    nombre: 'Ana', email: 'a@e.com', hashPassword: 'x', localizacionId: casa.id
  }).returning();
  // En OTRA localización: recomendar no se limita a la casa, y esto lo hace
  // comprobable. Es la diferencia con prestar.
  const [quique] = await db.insert(usuario).values({
    nombre: 'Quique', email: 'q@e.com', hashPassword: 'x', localizacionId: oficina.id
  }).returning();
  const [baja] = await db.insert(usuario).values({
    nombre: 'Baja', email: 'b@e.com', hashPassword: 'x', localizacionId: casa.id, activo: false
  }).returning();

  const [dune] = await db.insert(obra).values({
    tituloCanonico: 'Dune', tituloNorm: 'dune'
  }).returning();
  await db.insert(edicion).values({
    obraId: dune.id, titulo: 'Dune', tituloNorm: 'dune', idioma: 'spa'
  });

  return { casa, oficina, fede: fede as Usuario, ana: ana as Usuario, quique, baja, dune };
}

describe('recomendar una obra', () => {
  beforeEach(limpiarTablas);

  it('llega a quien la recibe, con el motivo escrito', async () => {
    const { fede, ana, dune } = await contexto();
    await recomendar(fede, { obraId: dune.id, aUsuarioId: ana.id, mensaje: 'Te va a gustar' });

    const recibidas = await recomendacionesPara(ana.id);
    expect(recibidas).toHaveLength(1);
    expect(recibidas[0]).toMatchObject({
      obraId: dune.id, titulo: 'Dune', mensaje: 'Te va a gustar', de: 'Fede'
    });
  });

  it('cruza de localización: no es un préstamo', async () => {
    // `prestar` se limita a los miembros porque un libro físico se da en la mano.
    // Una recomendación es información y viaja.
    const { fede, quique, dune } = await contexto();
    await recomendar(fede, { obraId: dune.id, aUsuarioId: quique.id, mensaje: 'Para la oficina' });

    expect(await recomendacionesPara(quique.id)).toHaveLength(1);
  });

  it('el mensaje es obligatorio, y se normaliza', async () => {
    const { fede, ana, dune } = await contexto();
    await expect(recomendar(fede, { obraId: dune.id, aUsuarioId: ana.id, mensaje: '   ' }))
      .rejects.toThrow(/por qué/);

    await recomendar(fede, {
      obraId: dune.id, aUsuarioId: ana.id, mensaje: '  Vale   la    pena  '
    });
    expect((await recomendacionesPara(ana.id))[0].mensaje).toBe('Vale la pena');
  });

  it('no se puede recomendar a uno mismo', async () => {
    const { fede, dune } = await contexto();
    await expect(recomendar(fede, { obraId: dune.id, aUsuarioId: fede.id, mensaje: 'Ojo' }))
      .rejects.toThrow(/a vos/);
  });

  it('una cuenta desactivada no es destinataria', async () => {
    // Nadie va a leer un aviso que no puede entrar a ver.
    const { fede, baja, dune } = await contexto();
    await expect(recomendar(fede, { obraId: baja.id, aUsuarioId: baja.id, mensaje: 'Hola' }))
      .rejects.toThrow();
    await expect(recomendar(fede, { obraId: dune.id, aUsuarioId: baja.id, mensaje: 'Hola' }))
      .rejects.toThrow(/No existe esa cuenta/);
  });

  it('una obra que no existe se rechaza con palabras, no con la clave foránea', async () => {
    const { fede, ana } = await contexto();
    await expect(recomendar(fede, { obraId: 999_999, aUsuarioId: ana.id, mensaje: 'Mirá' }))
      .rejects.toThrow(/No existe esa obra/);
  });

  it('no se puede recomendar dos veces lo mismo sin que la vean', async () => {
    const { fede, ana, dune } = await contexto();
    await recomendar(fede, { obraId: dune.id, aUsuarioId: ana.id, mensaje: 'Leelo' });
    await expect(recomendar(fede, { obraId: dune.id, aUsuarioId: ana.id, mensaje: 'En serio' }))
      .rejects.toThrow(/todavía no lo vio/);

    expect(await recomendacionesPara(ana.id)).toHaveLength(1);
  });

  it('pero sí después de que la vio: insistir un año más tarde es legítimo', async () => {
    // El índice único es PARCIAL, sobre las que están sin ver. Si fuera total,
    // «en serio, leelo» sería imposible para siempre.
    const { fede, ana, dune } = await contexto();
    await recomendar(fede, { obraId: dune.id, aUsuarioId: ana.id, mensaje: 'Leelo' });
    const [primera] = await recomendacionesPara(ana.id);
    await marcarVista(ana, primera.id);

    await expect(recomendar(fede, { obraId: dune.id, aUsuarioId: ana.id, mensaje: 'En serio' }))
      .resolves.toMatchObject({ aQuien: 'Ana' });

    const filas = await db.select().from(recomendacion).where(eq(recomendacion.obraId, dune.id));
    expect(filas).toHaveLength(2);
  });

  it('dos personas pueden recomendar la misma obra a la misma persona', async () => {
    const { fede, ana, quique, dune } = await contexto();
    await recomendar(fede, { obraId: dune.id, aUsuarioId: ana.id, mensaje: 'De Fede' });
    await recomendar(quique as Usuario, { obraId: dune.id, aUsuarioId: ana.id, mensaje: 'De Quique' });

    const recibidas = await recomendacionesPara(ana.id);
    expect(recibidas.map((r) => r.de).sort()).toEqual(['Fede', 'Quique']);
  });
});

describe('marcar una recomendación como vista', () => {
  beforeEach(limpiarTablas);

  it('desaparece del inicio pero la fila queda, con su fecha', async () => {
    const { fede, ana, dune } = await contexto();
    await recomendar(fede, { obraId: dune.id, aUsuarioId: ana.id, mensaje: 'Leelo' });
    const [recibida] = await recomendacionesPara(ana.id);

    expect(await marcarVista(ana, recibida.id)).toBe(true);
    expect(await recomendacionesPara(ana.id)).toHaveLength(0);

    // El hecho no se borra: es el material del sistema de recomendación futuro.
    const [fila] = await db.select().from(recomendacion)
      .where(eq(recomendacion.id, recibida.id));
    expect(fila).toBeDefined();
    expect(fila.vistaEn).not.toBeNull();
  });

  it('solo la marca quien la recibió', async () => {
    // Sin el filtro por destinatario, un id ajeno en el formulario le sacaría el
    // aviso del inicio a otra persona.
    const { fede, ana, quique, dune } = await contexto();
    await recomendar(fede, { obraId: dune.id, aUsuarioId: ana.id, mensaje: 'Leelo' });
    const [recibida] = await recomendacionesPara(ana.id);

    expect(await marcarVista(quique as Usuario, recibida.id)).toBe(false);
    expect(await marcarVista(fede, recibida.id)).toBe(false);
    expect(await recomendacionesPara(ana.id)).toHaveLength(1);
  });

  it('marcarla dos veces no mueve la fecha', async () => {
    const { fede, ana, dune } = await contexto();
    await recomendar(fede, { obraId: dune.id, aUsuarioId: ana.id, mensaje: 'Leelo' });
    const [recibida] = await recomendacionesPara(ana.id);

    await marcarVista(ana, recibida.id);
    const [primera] = await db.select().from(recomendacion).where(eq(recomendacion.id, recibida.id));

    expect(await marcarVista(ana, recibida.id)).toBe(false);
    const [segunda] = await db.select().from(recomendacion).where(eq(recomendacion.id, recibida.id));
    expect(segunda.vistaEn?.getTime()).toBe(primera.vistaEn?.getTime());
  });

  it('una que no existe no revienta', async () => {
    const { ana } = await contexto();
    expect(await marcarVista(ana, 999_999)).toBe(false);
  });
});

describe('a quién se le puede recomendar', () => {
  beforeEach(limpiarTablas);

  it('cualquier cuenta activa que no sea la propia, con su localización', async () => {
    const { fede, casa, oficina } = await contexto();
    const posibles = await destinatariosPosibles(fede);

    expect(posibles.map((p) => p.nombre)).toEqual(['Ana', 'Quique']);
    // Agrupables: «Ana» de una casa y «Ana» de otra son dos personas.
    expect(posibles.find((p) => p.nombre === 'Ana')!.localizacionNombre).toBe('Casa de Fede');
    expect(posibles.find((p) => p.nombre === 'Quique')!.localizacionId).toBe(oficina.id);
    expect(posibles.every((p) => p.localizacionId === casa.id)).toBe(false);
  });

  it('vienen juntas por localización, para no abrir dos veces el mismo grupo', async () => {
    const { fede } = await contexto();
    const ids = (await destinatariosPosibles(fede)).map((p) => p.localizacionId);

    const bloques: number[] = [];
    for (const id of ids) if (bloques.at(-1) !== id) bloques.push(id);
    expect(bloques.length).toBe(new Set(bloques).size);
  });

  it('nunca trae el hash de la contraseña', async () => {
    // Todo lo que un `load` devuelve termina serializado en el HTML.
    const { fede } = await contexto();
    const [uno] = await destinatariosPosibles(fede);
    expect(Object.keys(uno).sort()).toEqual(
      ['id', 'localizacionId', 'localizacionNombre', 'nombre']
    );
  });
});
