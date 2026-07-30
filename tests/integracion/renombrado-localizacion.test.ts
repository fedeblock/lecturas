import { describe, it, expect, beforeEach } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '../../src/lib/server/db';
import { localizacion, sitio, usuario, ejemplar, obra, edicion } from '../../src/lib/server/db/schema';
import { limpiarTablas } from '../ayudas/db';

/**
 * Fija lo que la migración 0018 tenía que conseguir SIN perder filas.
 *
 * Se escribió a mano porque `drizzle-kit generate` no distingue un renombrado de
 * un «borrar esto y crear aquello» sin preguntarlo, y sin TTY aborta. Un
 * DROP + CREATE se habría llevado por delante todos los sitios y a qué sitio
 * pertenece cada ejemplar.
 *
 * Estas pruebas no comprueban el ALTER en sí —eso se ensayó contra una copia de
 * la base real— sino que el esquema resultante es el que el código espera: los
 * nombres nuevos existen, la clave foránea sigue viva y el CHECK que menciona la
 * columna renombrada sigue vigente.
 */
describe('el esquema quedó renombrado', () => {
  beforeEach(limpiarTablas);

  it('las tablas se llaman localizacion y sitio, y las viejas no existen', async () => {
    const filas = await db.execute(sql`
      select table_name from information_schema.tables
      where table_schema = 'public'
        and table_name in ('localizacion','sitio','hogar','ubicacion')
      order by table_name
    `);
    expect(filas.map((f) => f.table_name)).toEqual(['localizacion', 'sitio']);
  });

  it('las columnas se llaman localizacion_id y sitio_id', async () => {
    const filas = await db.execute(sql`
      select table_name, column_name from information_schema.columns
      where table_schema = 'public'
        and column_name in ('localizacion_id','sitio_id','hogar_id','ubicacion_id')
      order by table_name, column_name
    `);
    expect(filas.map((f) => `${f.table_name}.${f.column_name}`)).toEqual([
      'ejemplar.sitio_id', 'sitio.localizacion_id', 'usuario.localizacion_id'
    ]);
  });

  it('la clave foránea de sitio a localización sigue viva', async () => {
    // Un renombrado con DROP + CREATE la habría perdido; ALTER ... RENAME no.
    await expect(
      db.insert(sitio).values({ localizacionId: 999999, nombre: 'Inventado' })
    ).rejects.toThrow();
  });

  it('el CHECK que menciona la columna renombrada sigue vigente', async () => {
    // Postgres reescribe la expresión del CHECK al renombrar la columna. Si no lo
    // hiciera, un ejemplar digital podría entrar con sitio.
    const [l] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
    const [s] = await db.insert(sitio)
      .values({ localizacionId: l.id, nombre: 'Living, estante 3' }).returning();
    const [u] = await db.insert(usuario).values({
      nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', localizacionId: l.id
    }).returning();
    const [o] = await db.insert(obra)
      .values({ tituloCanonico: 'Dune', tituloNorm: 'dune' }).returning();
    const [e] = await db.insert(edicion)
      .values({ obraId: o.id, titulo: 'Dune', tituloNorm: 'dune', idioma: 'spa' }).returning();

    await expect(db.insert(ejemplar).values({
      edicionId: e.id, propietarioId: u.id, tipo: 'digital',
      sitioId: s.id, calibreBookId: 1
    })).rejects.toThrow();

    // Y un físico con sitio sí entra.
    const [fisico] = await db.insert(ejemplar).values({
      edicionId: e.id, propietarioId: u.id, tipo: 'fisico', sitioId: s.id
    }).returning();
    expect(fisico.sitioId).toBe(s.id);
  });
});
