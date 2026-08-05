import { describe, it, expect, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario, lectura, obra, edicion, lista } from '../../src/lib/server/db/schema';
import { crearUsuario } from '../../src/lib/server/admin/usuarios';
import {
  verPerfil, verPerfilPublico, actualizarPerfil, cambiarPasswordPropia, ponerAvatar, avatarDe,
  ErrorPerfil, MAXIMO_BIO
} from '../../src/lib/server/perfil';
import { verificarPassword } from '../../src/lib/server/auth/password';
import { limpiarTablas } from '../ayudas/db';

async function cuenta(email = 'yo@e.com') {
  const [h] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
  return crearUsuario({
    nombre: 'Fede Block', email, password: 'secretoo123', rol: 'miembro', localizacionId: h.id
  });
}

describe('ver el perfil propio', () => {
  beforeEach(limpiarTablas);

  it('trae los datos, la localización y las cifras, y nunca el hash', async () => {
    const u = await cuenta();
    const p = (await verPerfil(u.id))!;

    expect(p).toMatchObject({
      id: u.id, nombre: 'Fede Block', email: 'yo@e.com',
      rol: 'miembro', localizacionNombre: 'Casa', avatar: null, bio: null,
      terminados: 0, leyendo: 0, notas: 0, listas: 0
    });
    // Mismo criterio que `estadisticasUsuarios`: las columnas van enumeradas
    // una a una justamente para que esto no pueda cambiar sin querer.
    expect(p).not.toHaveProperty('hashPassword');
  });

  it('cuenta lo que la persona leyó', async () => {
    const u = await cuenta();
    const [o] = await db.insert(obra)
      .values({ tituloCanonico: 'Dune', tituloNorm: 'dune' }).returning();
    const [e] = await db.insert(edicion)
      .values({ obraId: o.id, titulo: 'Dune', tituloNorm: 'dune', idioma: 'spa' }).returning();
    await db.insert(lectura).values({ usuarioId: u.id, edicionId: e.id, estado: 'terminado' });

    const p = (await verPerfil(u.id))!;
    expect(p.terminados).toBe(1);
    expect(p.leyendo).toBe(0);
  });

  it('devuelve null para una cuenta que no existe', async () => {
    expect(await verPerfil(999999)).toBeNull();
  });
});

describe('cambiar los datos propios', () => {
  beforeEach(limpiarTablas);

  it('recorta el nombre y guarda la bio', async () => {
    const u = await cuenta();
    await actualizarPerfil(u.id, { nombre: '  Fede  ', bio: '  Leo de noche.  ' });

    const p = (await verPerfil(u.id))!;
    expect(p.nombre).toBe('Fede');
    expect(p.bio).toBe('Leo de noche.');
  });

  it('una bio vacía queda en NULL, no en cadena vacía', async () => {
    // Así «no puso bio» es UN estado y la plantilla no tiene que preguntar por
    // los dos.
    const u = await cuenta();
    await actualizarPerfil(u.id, { nombre: 'Fede', bio: 'algo' });
    await actualizarPerfil(u.id, { nombre: 'Fede', bio: '   ' });

    const [fila] = await db.select({ bio: usuario.bio }).from(usuario)
      .where(eq(usuario.id, u.id));
    expect(fila.bio).toBeNull();
  });

  it('rechaza un nombre vacío y una bio demasiado larga', async () => {
    const u = await cuenta();
    await expect(actualizarPerfil(u.id, { nombre: '  ', bio: '' }))
      .rejects.toThrow(ErrorPerfil);
    await expect(actualizarPerfil(u.id, { nombre: 'Fede', bio: 'x'.repeat(MAXIMO_BIO + 1) }))
      .rejects.toThrow(ErrorPerfil);
  });

  it('no toca el rol, la localización, el email ni activo', async () => {
    // La razón de que este módulo exista aparte: ninguna de sus funciones puede
    // convertirse en una escalada de privilegios.
    const u = await cuenta();
    const antes = await db.select().from(usuario).where(eq(usuario.id, u.id));
    await actualizarPerfil(u.id, { nombre: 'Otro', bio: 'nueva' });
    const [tras] = await db.select().from(usuario).where(eq(usuario.id, u.id));

    expect(tras.rol).toBe(antes[0].rol);
    expect(tras.localizacionId).toBe(antes[0].localizacionId);
    expect(tras.email).toBe(antes[0].email);
    expect(tras.activo).toBe(antes[0].activo);
  });

  it('solo toca la fila de quien pide', async () => {
    const una = await cuenta('una@e.com');
    const otra = await cuenta('otra@e.com');

    await actualizarPerfil(una.id, { nombre: 'Cambiada', bio: '' });

    const [sinTocar] = await db.select({ nombre: usuario.nombre }).from(usuario)
      .where(eq(usuario.id, otra.id));
    expect(sinTocar.nombre).toBe('Fede Block');
  });
});

describe('cambiar la contraseña propia', () => {
  beforeEach(limpiarTablas);

  it('exige la actual', async () => {
    // Sin esto, una sesión abierta en un navegador ajeno alcanza para quedarse
    // con la cuenta.
    const u = await cuenta();
    await expect(cambiarPasswordPropia(u.id, 'la-que-no-es', 'nuevaclave9'))
      .rejects.toThrow(ErrorPerfil);

    const [fila] = await db.select({ hash: usuario.hashPassword }).from(usuario)
      .where(eq(usuario.id, u.id));
    expect(await verificarPassword(fila.hash, 'secretoo123')).toBe(true);
  });

  it('con la actual correcta la cambia', async () => {
    const u = await cuenta();
    await cambiarPasswordPropia(u.id, 'secretoo123', 'nuevaclave9');

    const [fila] = await db.select({ hash: usuario.hashPassword }).from(usuario)
      .where(eq(usuario.id, u.id));
    expect(await verificarPassword(fila.hash, 'nuevaclave9')).toBe(true);
    expect(await verificarPassword(fila.hash, 'secretoo123')).toBe(false);
  });

  it('rechaza una nueva corta, y rechaza la misma de siempre', async () => {
    const u = await cuenta();
    await expect(cambiarPasswordPropia(u.id, 'secretoo123', 'corta'))
      .rejects.toThrow(ErrorPerfil);
    await expect(cambiarPasswordPropia(u.id, 'secretoo123', 'secretoo123'))
      .rejects.toThrow(ErrorPerfil);
  });
});

describe('avatar', () => {
  beforeEach(limpiarTablas);

  it('devuelve el anterior al poner uno nuevo, para poder borrar el fichero', async () => {
    // El orden que impone: primero se escribe el fichero nuevo, después se
    // apunta la base, y solo entonces se borra el viejo. Si `ponerAvatar` no
    // devolviera el anterior, cada cambio dejaría peso muerto en un volumen que
    // nadie mira.
    const u = await cuenta();
    const primero = 'a'.repeat(32) + '.webp';
    const segundo = 'b'.repeat(32) + '.webp';

    expect(await ponerAvatar(u.id, primero)).toBeNull();
    expect(await ponerAvatar(u.id, segundo)).toBe(primero);
    expect(await avatarDe(u.id)).toBe(segundo);

    // Quitarlo también devuelve el que había.
    expect(await ponerAvatar(u.id, null)).toBe(segundo);
    expect(await avatarDe(u.id)).toBeNull();
  });

  it('avatarDe de una cuenta inexistente es null, no un error', async () => {
    expect(await avatarDe(999999)).toBeNull();
  });
});

describe('verPerfilPublico', () => {
  beforeEach(limpiarTablas);

  it('no devuelve email ni rol', async () => {
    const u = await cuenta('privado@ejemplo.com');
    await actualizarPerfil(u.id, { nombre: 'Fede Block', bio: 'Dos líneas.' });

    const p = (await verPerfilPublico(u.id))!;

    expect(p).toMatchObject({ id: u.id, nombre: 'Fede Block', bio: 'Dos líneas.' });
    // La comprobación que importa: lo que no está no se puede filtrar.
    expect(Object.keys(p)).not.toContain('email');
    expect(Object.keys(p)).not.toContain('rol');
    expect(JSON.stringify(p)).not.toContain('privado@ejemplo.com');
  });

  it('las cifras cuentan solo lo visible', async () => {
    // Al revés que `verPerfil`, que es tuyo y te lo muestra entero: decirle a
    // otra persona «tiene 3 listas» de las que 2 son privadas es contarle algo
    // que no puede ver.
    const u = await cuenta('otro@e.com');
    await db.insert(lista).values([
      { propietarioId: u.id, nombre: 'Familiar', visibilidad: 'familia' },
      { propietarioId: u.id, nombre: 'Privada', visibilidad: 'privada' }
    ]);

    expect((await verPerfilPublico(u.id))!.listas).toBe(1);
    expect((await verPerfil(u.id))!.listas).toBe(2);
  });

  it('una cuenta que no existe da null', async () => {
    expect(await verPerfilPublico(9999)).toBeNull();
  });
});
