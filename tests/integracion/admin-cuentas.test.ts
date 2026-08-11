import { describe, it, expect, beforeEach } from 'vitest';
import { m } from '../../src/lib/paraglide/messages.js';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario, sitio } from '../../src/lib/server/db/schema';
import {
  crearUsuario, cambiarActivo, cambiarRol, cambiarLocalizacion, restablecerPassword,
  editarCuenta, crearLocalizacion, renombrarLocalizacion, borrarLocalizacion,
  localizacionesConUso, estadisticasUsuarios,
  ErrorAltaUsuario
} from '../../src/lib/server/admin/usuarios';
import { verificarPassword } from '../../src/lib/server/auth/password';
import { limpiarTablas } from '../ayudas/db';

async function casa(nombre = 'Casa') {
  const [h] = await db.insert(localizacion).values({ nombre }).returning();
  return h;
}

const alta = (over: Partial<Parameters<typeof crearUsuario>[0]> & { localizacionId: number }) =>
  crearUsuario({
    nombre: 'Alguien', email: `a${Math.abs(over.localizacionId)}@e.com`,
    password: 'secretoo123', rol: 'miembro', ...over
  });

/**
 * La invariante del último admin es lo único de este módulo que, si falla, deja
 * la instalación sin forma de entrar a Administración: la salida sería el CLI
 * por ssh o un UPDATE a mano en Postgres. Por eso las tres rutas que llegan al
 * mismo estado roto tienen prueba propia.
 */
describe('siempre queda un admin activo', () => {
  beforeEach(limpiarTablas);

  it('no deja bajar de rol al único admin', async () => {
    const h = await casa();
    const jefa = await alta({ localizacionId: h.id, email: 'jefa@e.com', rol: 'admin' });

    await expect(cambiarRol(jefa.id, 'miembro')).rejects.toThrow(ErrorAltaUsuario);

    // Y sigue siendo admin: el rechazo no dejó el cambio a medias.
    const [tras] = await db.select({ rol: usuario.rol }).from(usuario)
      .where(eq(usuario.id, jefa.id));
    expect(tras.rol).toBe('admin');
  });

  it('no deja desactivar al único admin', async () => {
    const h = await casa();
    const jefa = await alta({ localizacionId: h.id, email: 'jefa@e.com', rol: 'admin' });

    await expect(cambiarActivo(jefa.id, false)).rejects.toThrow(ErrorAltaUsuario);

    const [tras] = await db.select({ activo: usuario.activo }).from(usuario)
      .where(eq(usuario.id, jefa.id));
    expect(tras.activo).toBe(true);
  });

  it('con dos admins deja tocar a uno, y después ya no al otro', async () => {
    // Es el tercer camino, y el que no se siente peligroso: bajar a uno de dos
    // admins parece inofensivo, y deja la casa con uno solo que después se puede
    // desactivar. Sin la invariante en el servicio, esta era la que se escapaba.
    const h = await casa();
    const una = await alta({ localizacionId: h.id, email: 'una@e.com', rol: 'admin' });
    const otra = await alta({ localizacionId: h.id, email: 'otra@e.com', rol: 'admin' });

    await cambiarRol(otra.id, 'miembro');   // queda `una`

    await expect(cambiarRol(una.id, 'miembro')).rejects.toThrow(ErrorAltaUsuario);
    await expect(cambiarActivo(una.id, false)).rejects.toThrow(ErrorAltaUsuario);
  });

  it('un admin DESACTIVADO no cuenta como salida', async () => {
    // Si `adminsActivosSin` no filtrara por `activo`, un admin desactivado
    // contaría y dejaría bajar al único que sí puede entrar.
    const h = await casa();
    const activa = await alta({ localizacionId: h.id, email: 'activa@e.com', rol: 'admin' });
    const dormida = await alta({ localizacionId: h.id, email: 'dormida@e.com', rol: 'admin' });

    await cambiarActivo(dormida.id, false);

    await expect(cambiarRol(activa.id, 'miembro')).rejects.toThrow(ErrorAltaUsuario);
  });

  it('sí deja desactivar a un miembro cuando hay un solo admin', async () => {
    // La invariante no puede volverse un candado general: desactivar a alguien
    // que no es admin no tiene nada que ver con ella.
    const h = await casa();
    await alta({ localizacionId: h.id, email: 'jefa@e.com', rol: 'admin' });
    const pibe = await alta({ localizacionId: h.id, email: 'pibe@e.com' });

    await cambiarActivo(pibe.id, false);
    const [tras] = await db.select({ activo: usuario.activo }).from(usuario)
      .where(eq(usuario.id, pibe.id));
    expect(tras.activo).toBe(false);
  });

  it('no se mete cuando NO hay ningún admin todavía', async () => {
    // La invariante mira los dos estados, antes y después, y no solo el de
    // después. Mirando solo el después, desactivar a un miembro en una
    // instalación sin ningún admin —una base recién sembrada— daba «es la única
    // cuenta de administración», que además de bloquear algo legítimo era falso.
    // Lo atraparon dos pruebas que ya existían en admin-usuarios.test.ts.
    const h = await casa();
    const pibe = await alta({ localizacionId: h.id, email: 'pibe@e.com' });

    await cambiarActivo(pibe.id, false);
    const [tras] = await db.select({ activo: usuario.activo }).from(usuario)
      .where(eq(usuario.id, pibe.id));
    expect(tras.activo).toBe(false);
  });

  it('deja bajar de rol a un admin ya desactivado', async () => {
    // Otro caso del mismo error: un admin desactivado no cuenta como admin
    // activo, así que bajarlo de rol no le quita nada a nadie.
    const h = await casa();
    const jefa = await alta({ localizacionId: h.id, email: 'jefa@e.com', rol: 'admin' });
    const dormida = await alta({ localizacionId: h.id, email: 'dormida@e.com', rol: 'admin' });
    await cambiarActivo(dormida.id, false);

    // Con `jefa` activa esto ya funcionaría; lo que se prueba es que sigue
    // funcionando si `jefa` no estuviera.
    await cambiarActivo(jefa.id, false).catch(() => undefined);
    await cambiarRol(dormida.id, 'miembro');

    const [tras] = await db.select({ rol: usuario.rol }).from(usuario)
      .where(eq(usuario.id, dormida.id));
    expect(tras.rol).toBe('miembro');
  });

  it('nombrar a otro admin destraba al primero', async () => {
    const h = await casa();
    const jefa = await alta({ localizacionId: h.id, email: 'jefa@e.com', rol: 'admin' });
    const pibe = await alta({ localizacionId: h.id, email: 'pibe@e.com' });

    await expect(cambiarRol(jefa.id, 'miembro')).rejects.toThrow(ErrorAltaUsuario);
    await cambiarRol(pibe.id, 'admin');
    await cambiarRol(jefa.id, 'miembro');   // ahora sí

    const [tras] = await db.select({ rol: usuario.rol }).from(usuario)
      .where(eq(usuario.id, jefa.id));
    expect(tras.rol).toBe('miembro');
  });
});

describe('editar una cuenta desde administración', () => {
  beforeEach(limpiarTablas);

  it('cambia nombre y email, normalizando el email', async () => {
    const h = await casa();
    const u = await alta({ localizacionId: h.id, email: 'vieja@e.com' });

    await editarCuenta(u.id, { nombre: '  Ana Ríos ', email: '  ANA@Ejemplo.COM ' });

    const [tras] = await db.select({ nombre: usuario.nombre, email: usuario.email })
      .from(usuario).where(eq(usuario.id, u.id));
    // Minúsculas y sin espacios porque /entrar busca así: guardarlo tal cual
    // dejaría a la cuenta sin poder entrar nunca.
    expect(tras).toEqual({ nombre: 'Ana Ríos', email: 'ana@ejemplo.com' });
  });

  it('rechaza un email que ya tiene otra cuenta, con mensaje y no con un 500', async () => {
    const h = await casa();
    const una = await alta({ localizacionId: h.id, email: 'una@e.com' });
    await alta({ localizacionId: h.id, email: 'otra@e.com' });

    // Sin la comprobación, el índice único `usuario_email_uq` aborta la petición
    // con un error de Postgres y la pantalla muestra un 500 sin explicar nada.
    await expect(editarCuenta(una.id, { nombre: 'Una', email: 'otra@e.com' }))
      .rejects.toThrow(ErrorAltaUsuario);
  });

  it('deja guardar el mismo email de la propia cuenta', async () => {
    const h = await casa();
    const u = await alta({ localizacionId: h.id, email: 'igual@e.com' });
    // El chequeo de unicidad tiene que excluirse a sí mismo, o cambiar solo el
    // nombre sería imposible.
    await editarCuenta(u.id, { nombre: 'Otro Nombre', email: 'igual@e.com' });
    const [tras] = await db.select({ nombre: usuario.nombre }).from(usuario)
      .where(eq(usuario.id, u.id));
    expect(tras.nombre).toBe('Otro Nombre');
  });

  it('restablece la contraseña y la nueva sirve para entrar', async () => {
    const h = await casa();
    const u = await alta({ localizacionId: h.id, email: 'olvido@e.com' });

    await restablecerPassword(u.id, 'otraclave99');

    const [tras] = await db.select({ hash: usuario.hashPassword }).from(usuario)
      .where(eq(usuario.id, u.id));
    expect(await verificarPassword(tras.hash, 'otraclave99')).toBe(true);
    expect(await verificarPassword(tras.hash, 'secretoo123')).toBe(false);
  });

  it('rechaza una contraseña corta', async () => {
    const h = await casa();
    const u = await alta({ localizacionId: h.id, email: 'corta@e.com' });
    await expect(restablecerPassword(u.id, 'abc')).rejects.toThrow(ErrorAltaUsuario);
  });

  it('muda de localizacion solo a uno que existe', async () => {
    const a = await casa('Casa A');
    const b = await casa('Casa B');
    const u = await alta({ localizacionId: a.id, email: 'muda@e.com' });

    await cambiarLocalizacion(u.id, b.id);
    const [tras] = await db.select({ localizacionId: usuario.localizacionId }).from(usuario)
      .where(eq(usuario.id, u.id));
    expect(tras.localizacionId).toBe(b.id);

    await expect(cambiarLocalizacion(u.id, 999999)).rejects.toThrow(ErrorAltaUsuario);
  });
});

describe('localizaciones', () => {
  beforeEach(limpiarTablas);

  it('crea uno y no admite dos con el mismo nombre', async () => {
    // Es lo que faltaba para poder empezar de cero desde la interfaz: el alta de
    // cuentas necesita una localización, y sin ninguno el desplegable venía vacío.
    const creado = await crearLocalizacion('  Casa de Villa Crespo  ');
    expect(creado.nombre).toBe('Casa de Villa Crespo');
    await expect(crearLocalizacion('Casa de Villa Crespo')).rejects.toThrow(ErrorAltaUsuario);
  });

  it('rechaza un nombre vacío', async () => {
    await expect(crearLocalizacion('   ')).rejects.toThrow(ErrorAltaUsuario);
  });

  it('renombra, y no encima de otro que ya se llama así', async () => {
    const a = await crearLocalizacion('Casa A');
    await crearLocalizacion('Casa B');

    await renombrarLocalizacion(a.id, 'Casa Nueva');
    await expect(renombrarLocalizacion(a.id, 'Casa B')).rejects.toThrow(ErrorAltaUsuario);

    // Renombrarse al nombre que ya tiene no es un choque consigo mismo.
    await renombrarLocalizacion(a.id, 'Casa Nueva');
  });

  it('cuenta cuántas cuentas y sitios cuelgan de cada uno', async () => {
    // Es lo que sustituye al borrado: en vez de ofrecer borrar una localización y
    // dejar cuentas sin `localizacion_id` —que es NOT NULL—, la pantalla muestra qué
    // cuelga de él.
    const h = await casa('Con gente');
    await crearLocalizacion('Vacío');
    await alta({ localizacionId: h.id, email: 'x@e.com' });

    const lista = await localizacionesConUso();
    const porNombre = Object.fromEntries(lista.map((x) => [x.nombre, x]));
    expect(porNombre['Con gente'].cuentas).toBe(1);
    expect(porNombre['Vacío'].cuentas).toBe(0);
    expect(porNombre['Vacío'].sitios).toBe(0);
  });
});

describe('borrar una localización', () => {
  beforeEach(limpiarTablas);

  it('una vacía se borra', async () => {
    const l = await crearLocalizacion('Vacía');
    await borrarLocalizacion(l.id);
    expect((await localizacionesConUso()).map((x) => x.id)).not.toContain(l.id);
  });

  it('con cuentas NO: dejaría a esas personas sin localización', async () => {
    // `usuario.localizacion_id` es NOT NULL y media aplicación lo lee: /sitios,
    // «Mover», el alta de ejemplares. El mensaje dice cuántas hay.
    const l = await casa('Con gente');
    await alta({ localizacionId: l.id, email: 'x@e.com' });
    await expect(borrarLocalizacion(l.id)).rejects.toThrow(/1 cuenta/);
  });

  it('con sitios tampoco, y no los borra en cascada', async () => {
    // Un sitio puede tener libros, y decidir qué pasa con ellos es lo que pide
    // `borrarSitio`. Encadenarlo acá movería libros sin que nadie lo pidiera.
    const l = await casa('Con estantes');
    await db.insert(sitio).values({ localizacionId: l.id, nombre: 'Living' });
    await expect(borrarLocalizacion(l.id)).rejects.toThrow(/1 sitio/);
  });

  it('dice las DOS cosas cuando faltan las dos', async () => {
    const l = await casa('Con todo');
    await alta({ localizacionId: l.id, email: 'y@e.com' });
    await db.insert(sitio).values({ localizacionId: l.id, nombre: 'Living' });
    await expect(borrarLocalizacion(l.id)).rejects.toThrow(/1 cuenta y 1 sitio/);
  });

  it('una que no existe da un mensaje, no un fallo del servidor', async () => {
    // Se afirma contra el MENSAJE, no contra un trozo de su redacción: el
    // catálogo tiene una sola frase para esto y la prueba tiene que seguirla si
    // se reescribe. La versión anterior buscaba «no existe» en minúscula y se
    // rompió al unificar dos redacciones que decían lo mismo al revés —«Esa
    // localización no existe» y «No existe esa localización»—, que era una
    // inconsistencia del castellano y no una diferencia de significado.
    await expect(borrarLocalizacion(999999))
      .rejects.toThrow(m.dom_localizacion_no_existe());
  });
});

describe('estadisticasUsuarios', () => {
  beforeEach(limpiarTablas);

  it('trae el avatar y la bio, y nunca el hash de la contraseña', async () => {
    const h = await casa();
    const u = await alta({ localizacionId: h.id, email: 'con@e.com' });
    await db.update(usuario).set({ avatar: 'a'.repeat(32) + '.webp', bio: 'Leo de noche.' })
      .where(eq(usuario.id, u.id));

    const [fila] = await estadisticasUsuarios();
    expect(fila.avatar).toBe('a'.repeat(32) + '.webp');
    expect(fila.bio).toBe('Leo de noche.');
    expect(fila.localizacionId).toBe(h.id);
    // La razón de enumerar las columnas a mano en la consulta.
    expect(fila).not.toHaveProperty('hashPassword');
    expect(fila).not.toHaveProperty('hash_password');
  });
});
