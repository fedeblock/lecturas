import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario, sitio, ejemplar, edicion, obra } from '../../src/lib/server/db/schema';
import { load } from '../../src/routes/buscar/+page.server';
import { limpiarTablas } from '../ayudas/db';

// Igual que en `lector-ruta`: al `load` se le pasa lo que mira y se lo fuerza
// al tipo del framework, que es lo que hace SvelteKit al invocarlo.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const cargar = (query = '') => (load as any)({
  url: new URL(`http://x/buscar${query}`),
  locals: { usuario: null }
});

async function unaCasaConEstante() {
  const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
  await db.insert(usuario).values({
    nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', rol: 'admin', localizacionId: casa.id
  });
  const [estante] = await db.insert(sitio)
    .values({ localizacionId: casa.id, nombre: 'estante 3' }).returning();
  return { casa, estante };
}

describe('la ruta de buscar', () => {
  beforeEach(limpiarTablas);

  it('elegir dónde está fuerza el formato físico', async () => {
    // «Ebook» + una casa no es una búsqueda rara: es una que no puede dar nada,
    // porque `ejemplar_digital_ck` prohíbe que un digital tenga sitio.
    const { casa } = await unaCasaConEstante();
    const datos = await cargar(`?donde=casa:${casa.id}&formato=digital`);
    expect(datos.filtros.formato).toBe('fisico');
    expect(datos.filtros.localizacionId).toBe(casa.id);
  });

  it('sin dónde, el formato es el que se pidió', async () => {
    await unaCasaConEstante();
    expect((await cargar('?formato=digital')).filtros.formato).toBe('digital');
  });

  it('baja hasta el sitio y no lo confunde con la casa', async () => {
    const { estante } = await unaCasaConEstante();
    const datos = await cargar(`?donde=sitio:${estante.id}`);
    expect(datos.filtros.sitioId).toBe(estante.id);
    expect(datos.filtros.localizacionId).toBeUndefined();
  });

  it('un «dónde» inventado no filtra ni fuerza nada', async () => {
    await unaCasaConEstante();
    const datos = await cargar('?donde=cualquiera');
    expect(datos.filtros.localizacionId).toBeUndefined();
    expect(datos.filtros.sitioId).toBeUndefined();
    expect(datos.filtros.formato).toBeUndefined();
  });

  it('la consulta equivalente NO lleva dónde está', async () => {
    // El selector no es un campo del lenguaje: copiar ese texto pierde el
    // filtro, y copiar la URL no. Está decidido así y por eso se afirma.
    const { casa } = await unaCasaConEstante();
    const datos = await cargar(`?q=autor:Lem&donde=casa:${casa.id}`);
    expect(datos.consultaEquivalente).not.toContain('casa');
    expect(datos.consultaEquivalente).not.toContain(String(casa.id));
    expect(datos.donde).toBe(`casa:${casa.id}`);
  });

  it('ofrece los sitios que existen, agrupados por casa', async () => {
    const { casa, estante } = await unaCasaConEstante();
    const datos = await cargar();
    expect(datos.sitios).toEqual([{
      id: estante.id,
      nombre: 'estante 3',
      localizacionId: casa.id,
      localizacionNombre: 'Casa'
    }]);
  });

  it('buscar por una casa devuelve lo que hay en ella', async () => {
    const { casa, estante } = await unaCasaConEstante();
    const [o] = await db.insert(obra)
      .values({ tituloCanonico: 'Dune', tituloNorm: 'dune' }).returning();
    const [e] = await db.insert(edicion).values({
      obraId: o.id, titulo: 'Dune', tituloNorm: 'dune', idioma: 'spa'
    }).returning();
    const [u] = await db.select().from(usuario);
    await db.insert(ejemplar).values({
      edicionId: e.id, propietarioId: u!.id, tipo: 'fisico', sitioId: estante.id
    });

    const datos = await cargar(`?donde=casa:${casa.id}`);
    expect(datos.resultados.map((r: { titulo: string }) => r.titulo)).toEqual(['Dune']);
  });
});
