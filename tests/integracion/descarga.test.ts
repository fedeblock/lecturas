import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, unlinkSync, symlinkSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import Database from 'better-sqlite3';
import { rutaEbook } from '../../src/lib/server/calibre/archivos';

function libreriaConFichero() {
  const dir = mkdtempSync(join(tmpdir(), 'calibre-files-'));
  const carpetaLibro = join(dir, 'Frank Herbert', 'Dune (1)');
  mkdirSync(carpetaLibro, { recursive: true });
  writeFileSync(join(carpetaLibro, 'Dune - Frank Herbert.epub'), 'contenido epub');

  const db = new Database(join(dir, 'metadata.db'));
  db.exec(`
    create table books (id integer primary key, title text, path text);
    create table data (id integer primary key, book integer, format text, name text);
  `);
  db.prepare('insert into books (id, title, path) values (1, ?, ?)')
    .run('Dune', 'Frank Herbert/Dune (1)');
  db.prepare("insert into data (book, format, name) values (1, 'EPUB', ?)")
    .run('Dune - Frank Herbert');
  db.close();
  return dir;
}

describe('rutaEbook', () => {
  it('localiza el fichero de un formato existente', async () => {
    const dir = libreriaConFichero();
    const ruta = await rutaEbook(dir, 1, 'EPUB');
    const esperada = realpathSync(join(dir, 'Frank Herbert/Dune (1)', 'Dune - Frank Herbert.epub'));
    expect(ruta).toBe(esperada);
  });

  it('acepta el formato en minúsculas', async () => {
    const dir = libreriaConFichero();
    expect(await rutaEbook(dir, 1, 'epub')).not.toBeNull();
  });

  it('devuelve null para un formato que el libro no tiene', async () => {
    const dir = libreriaConFichero();
    expect(await rutaEbook(dir, 1, 'MOBI')).toBeNull();
  });

  it('devuelve null para un libro inexistente', async () => {
    const dir = libreriaConFichero();
    expect(await rutaEbook(dir, 999, 'EPUB')).toBeNull();
  });

  // El formato llega desde la URL: no puede usarse para salir de la
  // biblioteca con un ../
  it('rechaza intentos de escapar del directorio de la biblioteca', async () => {
    const dir = libreriaConFichero();
    expect(await rutaEbook(dir, 1, '../../../etc/passwd')).toBeNull();
  });

  // Un enlace simbólico dentro de la biblioteca que apunta fuera debe ser rechazado.
  it('rechaza un enlace simbólico que apunta fuera de la biblioteca', async () => {
    const dir = libreriaConFichero();
    const exterior = mkdtempSync(join(tmpdir(), 'exterior-'));
    const ficheroExterior = join(exterior, 'contenido-externo.epub');
    writeFileSync(ficheroExterior, 'contenido externo');

    const ruta = join(dir, 'Frank Herbert', 'Dune (1)', 'Dune - Frank Herbert.epub');
    unlinkSync(ruta);
    symlinkSync(ficheroExterior, ruta);

    expect(await rutaEbook(dir, 1, 'EPUB')).toBeNull();
  });
});
