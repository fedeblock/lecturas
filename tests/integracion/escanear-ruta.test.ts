import { describe, it, expect, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { localizacion, sitio, usuario } from '../../src/lib/server/db/schema';
import { load, actions } from '../../src/routes/escanear/+page.server';
import { limpiarTablas } from '../ayudas/db';

/**
 * Dónde se escanea.
 *
 * El defecto que trajo estas pruebas: la lista de estantes salía de
 * `usuario.localizacionId` —la localización a la que la cuenta PERTENECE— así que
 * quien creaba una localización nueva no tenía cómo cargar libros en ella. Y
 * «Crear nuevo sitio…» creaba sin localización, o sea en la suya: el estante nuevo
 * caía en la casa equivocada y sin avisar. Las dos cosas se comprueban acá.
 */

/** Un `Cookies` de mentira con lo poco que la ruta usa, y su almacén a la vista. */
function cookiesFalsas(inicial: Record<string, string> = {}) {
  const guardadas = new Map(Object.entries(inicial));
  return {
    get: (clave: string) => guardadas.get(clave),
    set: (clave: string, valor: string) => void guardadas.set(clave, valor),
    delete: (clave: string) => void guardadas.delete(clave),
    guardadas
  };
}

// El `load` recibe mucho más de lo que mira: se le pasa lo que usa y se lo fuerza
// al tipo del framework, igual que hace `lector-ruta`.
/* eslint-disable @typescript-eslint/no-explicit-any */
const cargar = (u: { id: number; localizacionId: number }, cookies: ReturnType<typeof cookiesFalsas>) =>
  (load as any)({ locals: { usuario: u }, cookies });

const accion = (
  cual: 'elegirLocalizacion' | 'crearSitio',
  campos: Record<string, string>,
  u: { id: number; localizacionId: number } | null,
  cookies: ReturnType<typeof cookiesFalsas>
) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.set(k, v);
  return (actions[cual] as any)({
    request: { formData: async () => fd },
    locals: { usuario: u },
    cookies
  });
};
/* eslint-enable @typescript-eslint/no-explicit-any */

async function contexto() {
  const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
  const [londres] = await db.insert(localizacion).values({ nombre: 'Londres' }).returning();
  const [bruno] = await db.insert(usuario).values({
    nombre: 'Bruno', email: 'l@e.com', hashPassword: 'x', rol: 'admin', localizacionId: casa.id
  }).returning();
  const [living] = await db.insert(sitio).values({ localizacionId: casa.id, nombre: 'Living' }).returning();
  return { casa, londres, bruno, living };
}

describe('escanear: dónde estoy cargando libros', () => {
  beforeEach(limpiarTablas);

  it('sin elección, ofrece los estantes de la localización de la cuenta', async () => {
    const { bruno, living } = await contexto();

    const datos = await cargar(bruno, cookiesFalsas());
    expect(datos.sitios.map((s: { id: number }) => s.id)).toEqual([living.id]);
    expect(datos.localizacionElegida).toBe(String(bruno.localizacionId));
  });

  // El caso del informe: la localización recién creada no tiene estantes y la
  // pantalla tiene que poder llegar a ella igual.
  it('elegida otra localización, ofrece los estantes de ESA', async () => {
    const { bruno, londres } = await contexto();
    const cookies = cookiesFalsas();
    await accion('elegirLocalizacion', { localizacionId: String(londres.id) }, bruno, cookies);

    const datos = await cargar(bruno, cookies);
    expect(datos.localizacionElegida).toBe(String(londres.id));
    expect(datos.sitios).toEqual([]);
    // Y las dos siguen ofreciéndose, para poder volver.
    expect(datos.localizaciones.map((l: { nombre: string }) => l.nombre)).toEqual(['Casa', 'Londres']);
  });

  it('crea el estante en la localización ELEGIDA, no en la de la cuenta', async () => {
    const { bruno, londres, casa } = await contexto();
    const cookies = cookiesFalsas();
    await accion('elegirLocalizacion', { localizacionId: String(londres.id) }, bruno, cookies);

    await accion('crearSitio', { nombre: 'Desván', localizacionId: String(londres.id) }, bruno, cookies);

    const [creado] = await db.select().from(sitio).where(eq(sitio.nombre, 'Desván'));
    expect(creado.localizacionId).toBe(londres.id);
    expect(creado.localizacionId).not.toBe(casa.id);
    // Y queda elegido, que es lo que hacía antes con el suyo.
    expect(cookies.get('escanear_sitio')).toBe(String(creado.id));
  });

  // Sin la localización en el cuerpo se sigue cayendo a la de la cuenta: es el
  // camino de un miembro que nunca cambia de casa, y no debe romperse.
  it('sin localización en el formulario, crea en la de la cuenta', async () => {
    const { bruno, casa } = await contexto();
    await accion('crearSitio', { nombre: 'Altillo' }, bruno, cookiesFalsas());

    const [creado] = await db.select().from(sitio).where(eq(sitio.nombre, 'Altillo'));
    expect(creado.localizacionId).toBe(casa.id);
  });

  /**
   * Cambiar de localización SUELTA el estante elegido. Si no, el próximo escaneo
   * caería en un estante de la casa anterior — que es exactamente el defecto,
   * sólo que al revés.
   */
  it('al cambiar de localización suelta el estante que había', async () => {
    const { bruno, living, londres } = await contexto();
    const cookies = cookiesFalsas({ escanear_sitio: String(living.id) });

    await accion('elegirLocalizacion', { localizacionId: String(londres.id) }, bruno, cookies);

    expect(cookies.get('escanear_sitio')).toBeUndefined();
    expect((await cargar(bruno, cookies)).sitioElegido).toBe('');
  });

  it('una localización que ya no existe cae a la de la cuenta', async () => {
    const { bruno, living } = await contexto();
    const cookies = cookiesFalsas({ escanear_localizacion: '999999' });

    const datos = await cargar(bruno, cookies);
    expect(datos.localizacionElegida).toBe(String(bruno.localizacionId));
    expect(datos.sitios.map((s: { id: number }) => s.id)).toEqual([living.id]);
  });

  it('sin sesión no ofrece nada y no revienta', async () => {
    await contexto();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const datos = await (load as any)({ locals: { usuario: null }, cookies: cookiesFalsas() });
    expect(datos).toEqual({
      localizaciones: [], sitios: [], localizacionElegida: '', sitioElegido: ''
    });
  });
});
