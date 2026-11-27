import { describe, expect, it } from 'vitest';
import { DOMParser } from '@xmldom/xmldom';
import { serializarAdquisiciones, serializarEntrada, serializarNavegacion, serializarOpenSearch, TIPO_ADQUISICION, TIPO_NAVEGACION } from '../../src/lib/server/opds/atom';
import { urlOpds } from '../../src/lib/server/opds/urls';
import type { PublicacionLectores } from '../../src/lib/server/lectores/tipos';
const origen = new URL('https://libros.example:8444');
const fecha = new Date('2026-01-02T03:04:05Z');
const p: PublicacionLectores = { edicionId: 4, obraId: 2, titulo: `A & <B> " ' 日本語\u0001\ud800`, autores: [{ id: 2, nombre: 'Dos' }, { id: 1, nombre: 'Uno' }], idioma: 'spa', editorial: 'A & B', anio: 1967, isbn: '9780307474728', sinopsis: '<script>texto & más</script>', actualizado: fecha, tienePortada: true, etiquetas: [{ id: 1, nombre: 'A " B' }], adquisiciones: [{ ejemplarId: 6, formato: 'EPUB', tipo: 'application/epub+zip', bytes: 120 }, { ejemplarId: 7, formato: 'PDF', tipo: 'application/pdf', bytes: null }] };
function parse(xml: string) { return new DOMParser({ onError: (nivel, mensaje) => { throw new Error(`${nivel}: ${mensaje}`); } }).parseFromString(xml, 'application/xml'); }
const ATOM = 'http://www.w3.org/2005/Atom';
describe('Atom OPDS', () => {
  it('serializa XML independiente bien formado y conserva metadatos como texto', () => {
    const xml = serializarEntrada(p, origen), doc = parse(xml);
    expect(doc.documentElement?.namespaceURI).toBe(ATOM);
    expect(doc.getElementsByTagName('title')[0].textContent).toBe(`A & <B> " ' 日本語��`);
    expect(doc.getElementsByTagName('summary')[0].textContent).toBe(p.sinopsis);
    expect(doc.getElementsByTagName('script').length).toBe(0);
    expect(Array.from(doc.getElementsByTagName('author')).map(n => n.textContent)).toEqual(['Dos', 'Uno']);
    expect(doc.getElementsByTagName('updated')[0].textContent).toBe(fecha.toISOString());
    expect(doc.getElementsByTagName('dc:identifier')[0].textContent).toBe('urn:isbn:9780307474728');
    expect(doc.getElementsByTagName('dc:issued')[0].textContent).toBe('1967');
    expect(doc.getElementsByTagName('published').length).toBe(0);
    const links = Array.from(doc.getElementsByTagName('link'));
    const archivos = links.filter(l => l.getAttribute('rel') === 'http://opds-spec.org/acquisition');
    expect(archivos).toHaveLength(2);
    expect(archivos[0].getAttribute('type')).toBe('application/epub+zip');
    expect(archivos[0].getAttribute('length')).toBe('120');
    expect(archivos[1].hasAttribute('length')).toBe(false);
    expect(links.filter(l => l.getAttribute('type') === 'image/jpeg')).toHaveLength(2);
    for (const l of links) { const u = new URL(l.getAttribute('href')!); expect(u.origin).toBe(origen.origin); expect(u.pathname.startsWith('/opds')).toBe(true); expect(u.username + u.password).toBe(''); }
  });
  it('incluye autor del catálogo y fallback sin inventar autor bibliográfico', () => {
    const xml = serializarAdquisiciones({ id: urlOpds(origen, '/opds/libros'), titulo: 'Libros', actualizado: fecha, enlaces: [], publicaciones: [{ ...p, autores: [] }] }, origen);
    const doc = parse(xml);
    expect(Array.from(doc.getElementsByTagName('author')).map(n => n.textContent)).toEqual(['BlockReads', 'BlockReads']);
    expect(TIPO_ADQUISICION).toContain('kind=acquisition');
    expect(TIPO_NAVEGACION).toContain('kind=navigation');
  });
  it('serializa navegación y OpenSearch con plantilla codificada', () => {
    const href = urlOpds(origen, '/opds/buscar', { q: 'García & otros', pagina: 2 });
    const xml = serializarNavegacion({ id: urlOpds(origen, '/opds'), titulo: 'Catálogo', actualizado: fecha, enlaces: [], entradas: [{ id: href, titulo: 'Buscar', actualizado: fecha, enlace: { rel: 'subsection', href, tipo: TIPO_ADQUISICION } }] });
    expect(parse(xml).getElementsByTagName('link')[0].getAttribute('href')).toBe(href);
    const os = parse(serializarOpenSearch(origen));
    expect(os.documentElement?.namespaceURI).toBe('http://a9.com/-/spec/opensearch/1.1/');
    expect(os.getElementsByTagName('Url')[0].getAttribute('template')).toBe(`${origen.origin}/opds/buscar?q={searchTerms}`);
  });
  it('limita enlaces al ámbito OPDS y elimina credenciales del origen', () => {
    expect(urlOpds(new URL('https://u:secreto@libros.example'), '/opds')).toBe('https://libros.example/opds');
    for (const p of ['/perfil', '/opds-otro', '/opds/../perfil', '//evil.test/opds']) expect(() => urlOpds(origen, p)).toThrow();
    expect(() => urlOpds(origen, '//evil.example/opds')).toThrow();
    expect(() => urlOpds(origen, '/opds/../perfil')).toThrow();
    expect(() => urlOpds(origen, '/opds-otro')).toThrow();
    expect(urlOpds(new URL('https://user:secret@libros.example'), '/opds')).toBe('https://libros.example/opds');
  });
});

it('cada entrada de navegación cumple content o alternate exigido por Atom', () => {
  const titulo='Autor & <colección>';
  const doc=parse(serializarNavegacion({id:urlOpds(origen,'/opds'),titulo:'Catálogo',actualizado:fecha,enlaces:[],entradas:[{id:urlOpds(origen,'/opds/autores'),titulo,actualizado:fecha,enlace:{rel:'subsection',href:urlOpds(origen,'/opds/autores'),tipo:TIPO_NAVEGACION}}]}));
  for(const e of Array.from(doc.getElementsByTagNameNS(ATOM,'entry'))) {
    const contenido=e.getElementsByTagNameNS(ATOM,'content');
    const alternativa=Array.from(e.getElementsByTagNameNS(ATOM,'link')).some(l=>l.getAttribute('rel')==='alternate');
    expect(contenido.length === 1 || alternativa).toBe(true);
    if(contenido.length) expect(contenido[0].textContent).toBe(titulo);
  }
});
