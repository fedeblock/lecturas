import { nombreApp } from '../nombre';
import type { PublicacionLectores } from '../lectores/tipos';
import { urlOpds } from './urls';
export const TIPO_NAVEGACION = 'application/atom+xml;profile=opds-catalog;kind=navigation';
export const TIPO_ADQUISICION = 'application/atom+xml;profile=opds-catalog;kind=acquisition';
export const TIPO_ENTRADA = 'application/atom+xml;type=entry;profile=opds-catalog';
export const TIPO_BUSQUEDA = 'application/opensearchdescription+xml';
export type EnlaceOpds = { rel: string; href: string; tipo: string; titulo?: string };
export type EntradaNavegacionOpds = { id: string; titulo: string; actualizado: Date; enlace: EnlaceOpds };
const NS = 'xmlns="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/terms/" xmlns:opds="http://opds-spec.org/2010/catalog"';
const DECLARACION = '<?xml version="1.0" encoding="UTF-8"?>';
function escapar(texto: string | number): string {
  return Array.from(String(texto), c => {
    const p = c.codePointAt(0)!;
    return p === 9 || p === 10 || p === 13 || (p >= 32 && p <= 0xd7ff) || (p >= 0xe000 && p <= 0xfffd) || (p >= 0x10000 && p <= 0x10ffff) ? c : '\ufffd';
  }).join('').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;').replaceAll("\ufffd", "&#xfffd;");
}
const atributo = (s: string | number) => escapar(s).replaceAll('\n', '&#10;').replaceAll('\r', '&#13;').replaceAll('\t', '&#9;');
const elemento = (nombre: string, texto: string | number) => `<${nombre}>${escapar(texto)}</${nombre}>`;
const autor = (nombre: string) => `<author>${elemento('name', nombre)}</author>`;
const enlace = (e: EnlaceOpds, extra = '') => `<link rel="${atributo(e.rel)}" href="${atributo(e.href)}" type="${atributo(e.tipo)}"${e.titulo ? ` title="${atributo(e.titulo)}"` : ''}${extra}/>`;
type Feed = { id: string; titulo: string; actualizado: Date; enlaces: EnlaceOpds[] };
function cabecera(d: Feed) { return elemento('id', d.id) + elemento('title', d.titulo) + elemento('updated', d.actualizado.toISOString()) + autor(nombreApp()) + d.enlaces.map(e => enlace(e)).join(''); }
export function serializarNavegacion(d: Feed & { entradas: EntradaNavegacionOpds[] }): string {
  return `${DECLARACION}<feed ${NS}>${cabecera(d)}${d.entradas.map(e => `<entry>${elemento('id', e.id)}${elemento('title', e.titulo)}${elemento('updated', e.actualizado.toISOString())}${elemento('content', e.titulo)}${enlace(e.enlace)}</entry>`).join('')}</feed>`;
}
function entrada(p: PublicacionLectores, origen: URL): string {
  const id = urlOpds(origen, `/opds/ediciones/${p.edicionId}`);
  return elemento('id', id) + elemento('title', p.titulo) + elemento('updated', p.actualizado.toISOString())
    + (p.autores.length ? p.autores.map(a => autor(a.nombre)).join('') : autor(nombreApp()))
    + elemento('dc:language', p.idioma)
    + (p.editorial ? elemento('dc:publisher', p.editorial) : '')
    + (p.anio ? elemento('dc:issued', p.anio) : '')
    + (p.isbn ? elemento('dc:identifier', `urn:isbn:${p.isbn}`) : '')
    + (p.sinopsis ? `<summary type="text">${escapar(p.sinopsis)}</summary>` : '')
    + p.etiquetas.map(t => `<category term="${atributo(t.nombre)}" label="${atributo(t.nombre)}"/>`).join('')
    + enlace({ rel: 'self', href: id, tipo: TIPO_ENTRADA })
    + enlace({ rel: 'alternate', href: id, tipo: TIPO_ENTRADA })
    + (p.tienePortada ? [96, 288].map(ancho => enlace({ rel: `http://opds-spec.org/image${ancho === 96 ? '/thumbnail' : ''}`, href: urlOpds(origen, `/opds/portada/${p.edicionId}/${ancho}`), tipo: 'image/jpeg' })).join('') : '')
    + p.adquisiciones.map(a => enlace({ rel: 'http://opds-spec.org/acquisition', href: urlOpds(origen, `/opds/ebook/${a.ejemplarId}/${a.formato}`), tipo: a.tipo, titulo: a.formato }, a.bytes === null ? '' : ` length="${a.bytes}"`)).join('');
}
export function serializarAdquisiciones(d: Feed & { publicaciones: PublicacionLectores[] }, origen: URL): string {
  return `${DECLARACION}<feed ${NS}>${cabecera(d)}${d.publicaciones.map(p => `<entry>${entrada(p, origen)}</entry>`).join('')}</feed>`;
}
export function serializarEntrada(p: PublicacionLectores, origen: URL): string {
  return `${DECLARACION}<entry ${NS}>${entrada(p, origen)}</entry>`;
}
export function serializarOpenSearch(origen: URL): string {
  const plantilla = `${urlOpds(origen, '/opds/buscar')}?q={searchTerms}`;
  return `${DECLARACION}<OpenSearchDescription xmlns="http://a9.com/-/spec/opensearch/1.1/"><ShortName>${escapar(nombreApp())}</ShortName><Description>${escapar(nombreApp())} OPDS</Description><InputEncoding>UTF-8</InputEncoding><Url type="${atributo(TIPO_ADQUISICION)}" template="${atributo(plantilla)}"/></OpenSearchDescription>`;
}
