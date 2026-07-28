import { describe, it, expect, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { hogar, usuario, edicion, obra, lectura, nota } from '../../src/lib/server/db/schema';
import {
  crearUsuario, estadisticasUsuarios, cambiarActivo, ErrorAltaUsuario
} from '../../src/lib/server/admin/usuarios';
import { verificarPassword } from '../../src/lib/server/auth/password';
import { crearSesion, validarSesion } from '../../src/lib/server/auth/session';
import { limpiarTablas } from '../ayudas/db';

async function casa() {
  const [h] = await db.insert(hogar).values({ nombre: 'Casa' }).returning();
  return h.id;
}

async function edicionDePrueba(titulo: string) {
  const [o] = await db.insert(obra)
    .values({ tituloCanonico: titulo, tituloNorm: titulo.toLowerCase() }).returning();
  const [e] = await db.insert(edicion).values({
    obraId: o.id, titulo, tituloNorm: titulo.toLowerCase(), idioma: 'spa'
  }).returning();
  return e.id;
}

describe('crearUsuario', () => {
  beforeEach(limpiarTablas);

  it('crea un usuario cuya contraseña verifica después', async () => {
    const u = await crearUsuario({
      nombre: 'Ana', email: 'ana@ejemplo.com', password: 'secreto123',
      rol: 'miembro', hogarId: await casa()
    });

    const [guardado] = await db.select().from(usuario).where(eq(usuario.id, u.id));
    expect(guardado.hashPassword).not.toBe('secreto123');
    expect(await verificarPassword(guardado.hashPassword, 'secreto123')).toBe(true);
    expect(guardado.rol).toBe('miembro');
    expect(guardado.activo).toBe(true);
  });

  // /entrar pasa el email a minúsculas antes de buscarlo. Si el alta lo
  // guardara tal cual, un usuario creado como "Ana@Ejemplo.com" no podría
  // entrar nunca, y el mensaje de error diría "email o contraseña
  // incorrectos" sin ninguna pista de qué pasó.
  it('normaliza el email a minúsculas y sin espacios', async () => {
    const u = await crearUsuario({
      nombre: 'Ana', email: '  Ana@Ejemplo.COM  ', password: 'secreto123',
      rol: 'miembro', hogarId: await casa()
    });
    expect(u.email).toBe('ana@ejemplo.com');
  });

  it('rechaza un email que ya existe, aunque cambie de mayúsculas', async () => {
    const hogarId = await casa();
    const base = { nombre: 'Ana', password: 'secreto123', rol: 'miembro' as const, hogarId };
    await crearUsuario({ ...base, email: 'ana@ejemplo.com' });

    await expect(crearUsuario({ ...base, email: 'ANA@ejemplo.com' }))
      .rejects.toThrow(ErrorAltaUsuario);
  });

  it('rechaza una contraseña demasiado corta', async () => {
    await expect(crearUsuario({
      nombre: 'Ana', email: 'ana@ejemplo.com', password: 'corta',
      rol: 'miembro', hogarId: await casa()
    })).rejects.toThrow(ErrorAltaUsuario);
  });

  it('rechaza un hogar que no existe', async () => {
    await expect(crearUsuario({
      nombre: 'Ana', email: 'ana@ejemplo.com', password: 'secreto123',
      rol: 'miembro', hogarId: 9999
    })).rejects.toThrow(ErrorAltaUsuario);
  });
});

describe('cambiarActivo', () => {
  beforeEach(limpiarTablas);

  // `validarSesion` ya exige `usuario.activo`, así que desactivar corta el
  // acceso de inmediato. Se prueba de punta a punta porque es la única
  // herramienta que tiene un admin para echar a alguien.
  it('desactivar deja fuera a quien ya tenía sesión abierta', async () => {
    const u = await crearUsuario({
      nombre: 'Ana', email: 'ana@ejemplo.com', password: 'secreto123',
      rol: 'miembro', hogarId: await casa()
    });
    const s = await crearSesion(u.id);
    expect(await validarSesion(s.id)).not.toBeNull();

    await cambiarActivo(u.id, false);
    expect(await validarSesion(s.id)).toBeNull();

    await cambiarActivo(u.id, true);
    expect(await validarSesion(s.id)).not.toBeNull();
  });
});

describe('estadisticasUsuarios', () => {
  beforeEach(limpiarTablas);

  it('cuenta las lecturas por estado', async () => {
    const hogarId = await casa();
    const u = await crearUsuario({
      nombre: 'Ana', email: 'ana@ejemplo.com', password: 'secreto123', rol: 'miembro', hogarId
    });

    for (const estado of ['terminado', 'terminado', 'leyendo', 'pendiente', 'abandonado'] as const) {
      await db.insert(lectura).values({
        usuarioId: u.id, edicionId: await edicionDePrueba(`L${Math.random()}`), estado
      });
    }

    const [e] = await estadisticasUsuarios();
    expect(e).toMatchObject({
      terminados: 2, leyendo: 1, pendientes: 1, abandonados: 1
    });
  });

  it('promedia solo las lecturas valoradas', async () => {
    const hogarId = await casa();
    const u = await crearUsuario({
      nombre: 'Ana', email: 'ana@ejemplo.com', password: 'secreto123', rol: 'miembro', hogarId
    });

    await db.insert(lectura).values({
      usuarioId: u.id, edicionId: await edicionDePrueba('A'), estado: 'terminado', valoracion: 5
    });
    await db.insert(lectura).values({
      usuarioId: u.id, edicionId: await edicionDePrueba('B'), estado: 'terminado', valoracion: 2
    });
    // Sin valorar: no debe arrastrar la media hacia abajo como si fuera 0.
    await db.insert(lectura).values({
      usuarioId: u.id, edicionId: await edicionDePrueba('C'), estado: 'terminado'
    });

    const [e] = await estadisticasUsuarios();
    expect(e.valoracionMedia).toBeCloseTo(3.5, 5);
  });

  // El admin ve cuántas notas hay, nunca su contenido. Un conteo no revela
  // qué escribió nadie, y la columna `visibilidad` sigue siendo el único
  // mecanismo de privacidad del sistema.
  it('cuenta las notas privadas junto con las familiares, sin exponer el texto', async () => {
    const hogarId = await casa();
    const u = await crearUsuario({
      nombre: 'Ana', email: 'ana@ejemplo.com', password: 'secreto123', rol: 'miembro', hogarId
    });
    const [l] = await db.insert(lectura).values({
      usuarioId: u.id, edicionId: await edicionDePrueba('A'), estado: 'leyendo'
    }).returning();

    await db.insert(nota).values({ lecturaId: l.id, texto: 'secreta', visibilidad: 'privada' });
    await db.insert(nota).values({ lecturaId: l.id, texto: 'compartida', visibilidad: 'familia' });

    const [e] = await estadisticasUsuarios();
    expect(e.notas).toBe(2);
    expect(JSON.stringify(e)).not.toContain('secreta');
  });

  it('devuelve ceros y sin valoración para un usuario sin actividad', async () => {
    await crearUsuario({
      nombre: 'Ana', email: 'ana@ejemplo.com', password: 'secreto123',
      rol: 'miembro', hogarId: await casa()
    });

    const [e] = await estadisticasUsuarios();
    expect(e).toMatchObject({
      terminados: 0, leyendo: 0, pendientes: 0, abandonados: 0, notas: 0,
      valoracionMedia: null, ultimaActividad: null
    });
  });

  it('incluye a los usuarios desactivados, que son los que hay que poder revisar', async () => {
    const hogarId = await casa();
    const u = await crearUsuario({
      nombre: 'Ana', email: 'ana@ejemplo.com', password: 'secreto123', rol: 'miembro', hogarId
    });
    await cambiarActivo(u.id, false);

    const filas = await estadisticasUsuarios();
    expect(filas).toHaveLength(1);
    expect(filas[0].activo).toBe(false);
  });

  it('nunca devuelve el hash de la contraseña', async () => {
    await crearUsuario({
      nombre: 'Ana', email: 'ana@ejemplo.com', password: 'secreto123',
      rol: 'miembro', hogarId: await casa()
    });
    const [e] = await estadisticasUsuarios();
    expect(e).not.toHaveProperty('hashPassword');
  });
});
