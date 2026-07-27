import Database from 'better-sqlite3';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

export type LibroFixture = {
  id: number; title: string; author: string; authors?: string[]; lang?: string;
  isbn?: string; comments?: string; formats?: string[]; publisher?: string;
};

/** Crea una metadata.db mínima con la forma real del esquema de Calibre. */
export function crearLibreriaFixture(libros: LibroFixture[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'calibre-fixture-'));
  const ruta = join(dir, 'metadata.db');
  const db = new Database(ruta);

  db.exec(`
    create table books (id integer primary key, title text, pubdate text, series_index real);
    create table authors (id integer primary key, name text);
    create table books_authors_link (book integer, author integer);
    create table languages (id integer primary key, lang_code text);
    create table books_languages_link (book integer, lang_code integer);
    create table identifiers (id integer primary key, book integer, type text, val text);
    create table comments (id integer primary key, book integer, text text);
    create table data (id integer primary key, book integer, format text, name text);
    create table publishers (id integer primary key, name text);
    create table books_publishers_link (book integer, publisher integer);
    create table tags (id integer primary key, name text);
    create table books_tags_link (book integer, tag integer);
    create table series (id integer primary key, name text);
    create table books_series_link (book integer, series integer);
  `);

  let autorId = 1000;
  for (const l of libros) {
    db.prepare('insert into books (id, title) values (?, ?)').run(l.id, l.title);
    const nombresAutores = l.authors ?? [l.author];
    for (const nombre of nombresAutores) {
      const id = autorId++;
      db.prepare('insert into authors (id, name) values (?, ?)').run(id, nombre);
      db.prepare('insert into books_authors_link (book, author) values (?, ?)').run(l.id, id);
    }
    db.prepare('insert into languages (id, lang_code) values (?, ?)').run(l.id, l.lang ?? 'spa');
    db.prepare('insert into books_languages_link (book, lang_code) values (?, ?)').run(l.id, l.id);
    if (l.isbn) db.prepare("insert into identifiers (book, type, val) values (?, 'isbn', ?)").run(l.id, l.isbn);
    if (l.comments) db.prepare('insert into comments (book, text) values (?, ?)').run(l.id, l.comments);
    if (l.publisher) {
      db.prepare('insert into publishers (id, name) values (?, ?)').run(l.id, l.publisher);
      db.prepare('insert into books_publishers_link (book, publisher) values (?, ?)').run(l.id, l.id);
    }
    for (const f of l.formats ?? ['EPUB']) {
      db.prepare('insert into data (book, format, name) values (?, ?, ?)').run(l.id, f, l.title);
    }
  }

  db.close();
  return dir;
}
