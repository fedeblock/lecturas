import Database from 'better-sqlite3';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

// Un JPEG real de 60x90, generado una vez y empotrado en base64. Empotrado y
// no producido con sharp porque `crearLibreriaFixture` es síncrona y sharp no
// lo es; hacerla asíncrona obligaría a tocar todas las llamadas existentes.
// Tiene que ser un JPEG que decodifique de verdad: las pruebas de miniaturas
// lo pasan por sharp, y unos bytes inventados no probarían nada.
const JPEG_MINIMO = Buffer.from(
  '/9j/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCABaADwDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFgEBAQEAAAAAAAAAAAAAAAAAAAQF/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AgANtAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA//9k=',
  'base64'
);

/**
 * Un formato del libro. La forma corta ('EPUB') sirve cuando la prueba no
 * mira el tamaño; la larga permite fijarlo, incluido el 0 que trae de verdad
 * una fila de una biblioteca real.
 */
export type FormatoFixture = string | { formato: string; bytes: number };

export type LibroFixture = {
  id: number; title: string; author: string; authors?: string[]; lang?: string;
  isbn?: string; comments?: string; formats?: FormatoFixture[]; publisher?: string;
  tags?: string[];
  /**
   * Otros identificadores de la tabla `identifiers`. `asin` se guarda con el
   * tipo 'amazon_es', que es el más frecuente en una biblioteca real.
   */
  asin?: string; goodreads?: string;
  /** Crea un cover.jpg real en la carpeta del libro y marca has_cover. */
  cover?: boolean;
  /**
   * El sello tal cual lo escribe Calibre: UTC, con la forma
   * '2005-11-14 23:00:00+00:00'. Se pasa crudo para poder probar el
   * centinela '0101-01-01' y el desfase de zona horaria.
   */
  pubdate?: string;
};

const BYTES_POR_DEFECTO = 1024;

/** Crea una metadata.db mínima con la forma real del esquema de Calibre. */
export function crearLibreriaFixture(libros: LibroFixture[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'calibre-fixture-'));
  const ruta = join(dir, 'metadata.db');
  const db = new Database(ruta);

  db.exec(`
    create table books (
      id integer primary key, title text, pubdate text, series_index real,
      path text not null default '', has_cover boolean default 0
    );
    create table authors (id integer primary key, name text);
    create table books_authors_link (book integer, author integer);
    create table languages (id integer primary key, lang_code text);
    create table books_languages_link (book integer, lang_code integer);
    create table identifiers (id integer primary key, book integer, type text, val text);
    create table comments (id integer primary key, book integer, text text);
    create table data (
      id integer primary key, book integer, format text,
      uncompressed_size integer not null, name text,
      unique(book, format)
    );
    create table publishers (id integer primary key, name text);
    create table books_publishers_link (book integer, publisher integer);
    create table tags (id integer primary key, name text);
    create table books_tags_link (book integer, tag integer);
    create table series (id integer primary key, name text);
    create table books_series_link (book integer, series integer);
  `);

  let autorId = 1000;
  for (const l of libros) {
    // Calibre guarda la carpeta del libro en `books.path`, relativa a la raíz
    // de la biblioteca, con la forma "Autor/Título (id)".
    const carpeta = `${l.author}/${l.title} (${l.id})`;
    db.prepare('insert into books (id, title, path, has_cover, pubdate) values (?, ?, ?, ?, ?)')
      .run(l.id, l.title, carpeta, l.cover ? 1 : 0, l.pubdate ?? null);

    if (l.cover) {
      mkdirSync(join(dir, carpeta), { recursive: true });
      writeFileSync(join(dir, carpeta, 'cover.jpg'), JPEG_MINIMO);
    }
    const nombresAutores = l.authors ?? [l.author];
    for (const nombre of nombresAutores) {
      const id = autorId++;
      db.prepare('insert into authors (id, name) values (?, ?)').run(id, nombre);
      db.prepare('insert into books_authors_link (book, author) values (?, ?)').run(l.id, id);
    }
    db.prepare('insert into languages (id, lang_code) values (?, ?)').run(l.id, l.lang ?? 'spa');
    db.prepare('insert into books_languages_link (book, lang_code) values (?, ?)').run(l.id, l.id);
    if (l.isbn) db.prepare("insert into identifiers (book, type, val) values (?, 'isbn', ?)").run(l.id, l.isbn);
    if (l.asin) db.prepare("insert into identifiers (book, type, val) values (?, 'amazon_es', ?)").run(l.id, l.asin);
    if (l.goodreads) db.prepare("insert into identifiers (book, type, val) values (?, 'goodreads', ?)").run(l.id, l.goodreads);
    if (l.comments) db.prepare('insert into comments (book, text) values (?, ?)').run(l.id, l.comments);
    if (l.publisher) {
      db.prepare('insert into publishers (id, name) values (?, ?)').run(l.id, l.publisher);
      db.prepare('insert into books_publishers_link (book, publisher) values (?, ?)').run(l.id, l.id);
    }
    for (const [indice, nombre] of (l.tags ?? []).entries()) {
      const tagId = l.id * 100 + indice;
      db.prepare('insert into tags (id, name) values (?, ?)').run(tagId, nombre);
      db.prepare('insert into books_tags_link (book, tag) values (?, ?)').run(l.id, tagId);
    }
    for (const f of l.formats ?? ['EPUB']) {
      const { formato, bytes } = typeof f === 'string' ? { formato: f, bytes: BYTES_POR_DEFECTO } : f;
      db.prepare('insert into data (book, format, uncompressed_size, name) values (?, ?, ?, ?)')
        .run(l.id, formato, bytes, l.title);
    }
  }

  db.close();
  return dir;
}
