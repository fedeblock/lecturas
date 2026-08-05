import { describe, it, expect, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario, edicion, obra, lectura, nota, resena } from '../../src/lib/server/db/schema';
import {
  crearUsuario, estadisticasUsuarios, cambiarActivo, ErrorAltaUsuario,
  asegurarLocalizacion, usuarioPorEmail
} from '../../src/lib/server/admin/usuarios';
import { verificarPassword } from '../../src/lib/server/auth/password';
import { crearSesion, validarSesion } from '../../src/lib/server/auth/session';
import { limpiarTablas } from '../ayudas/db';

async function casa() {
  const [h] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
  return h.id;
}

async function obraDePrueba(titulo: string) {
  const [o] = await db.insert(obra)
    .values({ tituloCanonico: titulo, tituloNorm: titulo.toLowerCase() }).returning();
  return o.id;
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
      rol: 'miembro', localizacionId: await casa()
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
      rol: 'miembro', localizacionId: await casa()
    });
    expect(u.email).toBe('ana@ejemplo.com');
  });

  it('rechaza un email que ya existe, aunque cambie de mayúsculas', async () => {
    const localizacionId = await casa();
    const base = { nombre: 'Ana', password: 'secreto123', rol: 'miembro' as const, localizacionId };
    await crearUsuario({ ...base, email: 'ana@ejemplo.com' });

    await expect(crearUsuario({ ...base, email: 'ANA@ejemplo.com' }))
      .rejects.toThrow(ErrorAltaUsuario);
  });

  it('rechaza una contraseña demasiado corta', async () => {
    await expect(crearUsuario({
      nombre: 'Ana', email: 'ana@ejemplo.com', password: 'corta',
      rol: 'miembro', localizacionId: await casa()
    })).rejects.toThrow(ErrorAltaUsuario);
  });

  it('rechaza una localización que no existe', async () => {
    await expect(crearUsuario({
      nombre: 'Ana', email: 'ana@ejemplo.com', password: 'secreto123',
      rol: 'miembro', localizacionId: 9999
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
      rol: 'miembro', localizacionId: await casa()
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
    const localizacionId = await casa();
    const u = await crearUsuario({
      nombre: 'Ana', email: 'ana@ejemplo.com', password: 'secreto123', rol: 'miembro', localizacionId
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

  it('promedia las reseñas y no las lecturas sin reseñar', async () => {
    const localizacionId = await casa();
    const u = await crearUsuario({
      nombre: 'Ana', email: 'ana@ejemplo.com', password: 'secreto123', rol: 'miembro', localizacionId
    });

    // Desde la migración 0031 el puntaje vive en `resena`, colgado de la OBRA.
    await db.insert(resena).values({ usuarioId: u.id, obraId: await obraDePrueba('A'), puntaje: 5 });
    await db.insert(resena).values({ usuarioId: u.id, obraId: await obraDePrueba('B'), puntaje: 2 });
    // Terminado y sin reseñar: no debe arrastrar la media hacia abajo como si
    // fuera un 0. Es lo mismo que probaba la versión anterior sobre `avg` de una
    // columna con NULL, ahora sobre la ausencia de fila.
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
    const localizacionId = await casa();
    const u = await crearUsuario({
      nombre: 'Ana', email: 'ana@ejemplo.com', password: 'secreto123', rol: 'miembro', localizacionId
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
      rol: 'miembro', localizacionId: await casa()
    });

    const [e] = await estadisticasUsuarios();
    expect(e).toMatchObject({
      terminados: 0, leyendo: 0, pendientes: 0, abandonados: 0, notas: 0,
      valoracionMedia: null, ultimaActividad: null
    });
  });

  it('incluye a los usuarios desactivados, que son los que hay que poder revisar', async () => {
    const localizacionId = await casa();
    const u = await crearUsuario({
      nombre: 'Ana', email: 'ana@ejemplo.com', password: 'secreto123', rol: 'miembro', localizacionId
    });
    await cambiarActivo(u.id, false);

    const filas = await estadisticasUsuarios();
    expect(filas).toHaveLength(1);
    expect(filas[0].activo).toBe(false);
  });

  it('nunca devuelve el hash de la contraseña', async () => {
    await crearUsuario({
      nombre: 'Ana', email: 'ana@ejemplo.com', password: 'secreto123',
      rol: 'miembro', localizacionId: await casa()
    });
    const [e] = await estadisticasUsuarios();
    expect(e).not.toHaveProperty('hashPassword');
  });
});

describe('asegurarLocalizacion', () => {
  beforeEach(limpiarTablas);

  it('por id existente devuelve esa localización y no crea nada', async () => {
    const id = await casa();

    const r = await asegurarLocalizacion(String(id));

    expect(r).toEqual({ id, nombre: 'Casa', recienCreado: false });
    expect(await db.select().from(localizacion)).toHaveLength(1);
  });

  /**
   * Inventar una localización porque alguien tipeó mal un id deja la casa partida en
   * dos, y no se nota hasta que media familia no ve los libros de la otra. El
   * mensaje lista los que hay para que el error se resuelva en el momento.
   */
  it('por id inexistente aborta y enumera las localizaciones que hay', async () => {
    const id = await casa();

    await expect(asegurarLocalizacion(String(id + 99))).rejects.toThrow(ErrorAltaUsuario);
    await expect(asegurarLocalizacion(String(id + 99))).rejects.toThrow(/No existe la localización/);
    await expect(asegurarLocalizacion(String(id + 99))).rejects.toThrow(new RegExp(`${id} \\(Casa\\)`));
    expect(await db.select().from(localizacion)).toHaveLength(1);
  });

  it('por nombre existente se une a ese, sin duplicarlo', async () => {
    const id = await casa();

    const r = await asegurarLocalizacion('Casa');

    expect(r).toEqual({ id, nombre: 'Casa', recienCreado: false });
    expect(await db.select().from(localizacion)).toHaveLength(1);
  });

  it('por nombre nuevo lo crea y lo dice', async () => {
    const r = await asegurarLocalizacion('Casa de la abuela');

    expect(r.nombre).toBe('Casa de la abuela');
    expect(r.recienCreado).toBe(true);
    expect(await db.select().from(localizacion)).toHaveLength(1);
  });

  it('recorta los espacios y rechaza una referencia vacía', async () => {
    const id = await casa();
    expect((await asegurarLocalizacion('  Casa  ')).id).toBe(id);
    await expect(asegurarLocalizacion('   ')).rejects.toThrow(ErrorAltaUsuario);
  });
});

describe('usuarioPorEmail', () => {
  beforeEach(limpiarTablas);

  it('encuentra la cuenta ignorando mayúsculas y espacios', async () => {
    const localizacionId = await casa();
    const creado = await crearUsuario({
      nombre: 'Fede', email: 'fede@ejemplo.com', rol: 'admin', localizacionId, password: 'contrasena-larga'
    });

    for (const busqueda of ['fede@ejemplo.com', 'FEDE@Ejemplo.com', '  fede@ejemplo.com  ']) {
      expect((await usuarioPorEmail(busqueda))?.id).toBe(creado.id);
    }
  });

  it('devuelve null si no existe', async () => {
    expect(await usuarioPorEmail('nadie@ejemplo.com')).toBeNull();
  });

  it('nunca devuelve el hash de la contraseña', async () => {
    const localizacionId = await casa();
    await crearUsuario({
      nombre: 'Fede', email: 'fede@ejemplo.com', rol: 'admin', localizacionId, password: 'contrasena-larga'
    });

    const u = await usuarioPorEmail('fede@ejemplo.com');
    expect(u).not.toHaveProperty('hashPassword');
  });
});
