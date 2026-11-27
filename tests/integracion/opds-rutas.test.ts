import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { DOMParser } from '@xmldom/xmldom';
import { atenderOpds } from '../../src/lib/server/opds/http';
import { handle } from '../../src/hooks.server';
import { crearCredencial } from '../../src/lib/server/opds/credenciales';
import { contextoOpds } from '../ayudas/opds';
import { limpiarTablas } from '../ayudas/db';
import { db } from '../../src/lib/server/db';
import { edicion } from '../../src/lib/server/db/schema';
beforeEach(limpiarTablas);
async function pedir(camino: string, authorization?: string, method = 'GET') {
  const url = new URL(camino, 'https://libros.example');
  const request = new Request(url, { method, headers: authorization ? { authorization } : {} });
  const event = { url, request, cookies: { get: () => undefined }, locals: { usuario: null } };
  return handle({ event, resolve: atenderOpds } as never);
}
async function acceso() { const c = await contextoOpds(); const { clave } = await crearCredencial(c.u.id, 'Kobo'); return { ...c, basic: 'Basic ' + Buffer.from(`${c.u.email}:${clave}`).toString('base64') }; }
const caminos = ['/opds', '/opds/libros', '/opds/autores', '/opds/autores/1', '/opds/etiquetas', '/opds/etiquetas/1', '/opds/buscar?q=garcia', '/opds/opensearch.xml', '/opds/ediciones/1', '/opds/ebook/1/EPUB', '/opds/portada/1/96'];
describe('transporte OPDS', () => {
  it('exige Basic sin cookie ni redirección en todos los recursos', async () => {
    for (const p of caminos) { const r = await pedir(p); expect(r.status).toBe(401); expect(r.headers.get('www-authenticate')).toContain('Basic'); expect(r.headers.has('location')).toBe(false); }
  });
  it('sirve feeds, búsqueda y entrada; fechas estables y respuestas privadas', async () => {
    const { basic } = await acceso();
    for (const p of caminos.slice(0, 9)) {
      const r = await pedir(p, basic); expect(r.status).toBe(200); expect(r.headers.get('content-type')).toMatch(/(atom\+xml|opensearchdescription\+xml)/);
      expect(r.headers.get('cache-control')).toContain('no-store');
      const texto = await r.text(); expect(await (await pedir(p, basic)).text()).toBe(texto);
      expect(new DOMParser().parseFromString(texto, 'application/xml').documentElement).toBeTruthy();
      const head = await pedir(p, basic, 'HEAD'); expect(head.headers.get('content-type')).toBe(r.headers.get('content-type')); expect(await head.text()).toBe('');
    }
    expect(await (await pedir('/opds/buscar', basic)).text()).not.toContain('<entry>');
    const vacio = await pedir('/opds/libros?pagina=9007199254740991', basic);
    expect(vacio.status).toBe(200); expect(await vacio.text()).not.toContain('<entry>');
    expect(await (await pedir('/opds/buscar?q=garcia', basic)).text()).toContain('Cien años');
  });
  it('valida números y parámetros antes de ejecutar consultas', async () => {
    const { basic } = await acceso();
    for (const p of ['/opds/libros?orden=no', '/opds/buscar?q=' + 'a'.repeat(201), ...['0','01','-1','1e3','9007199254740992'].flatMap(n => ['/opds/libros?pagina='+n,'/opds/autores?pagina='+n]), ...['2147483648','1e3','0','01'].flatMap(n => ['/opds/autores/'+n,'/opds/ediciones/'+n,'/opds/ebook/'+n+'/EPUB','/opds/portada/'+n+'/96']), '/opds/portada/1/100']) {
      await expect(pedir(p, basic)).rejects.toMatchObject({ status: 400 });
    }
    for (const p of ['/opds/ediciones/999', '/opds/autores/999', '/opds/etiquetas/999', '/opds/otro']) await expect(pedir(p, basic)).rejects.toMatchObject({ status: 404 });
  });
  it('deriva la fecha de navegación de los datos persistidos', async () => {
    const { basic, ed } = await acceso();
    await db.update(edicion).set({ actualizado: new Date('2020-01-01') }).where(eq(edicion.id, ed.id));
    const r = await pedir('/opds', basic); expect(await r.text()).toContain('2020-01-01T00:00:00.000Z');
  });
});

it('conserva el orden de una búsqueda al pasar a la página siguiente', async () => {
  const {u,o,basic}=await acceso();
  const eds=await db.insert(edicion).values(Array.from({length:51},(_,i)=>({obraId:o.id,titulo:'Igual',tituloNorm:'igual',idioma:'spa',autoresTexto:'García Márquez'}))).returning();
  const {ejemplar}=await import('../../src/lib/server/db/schema');
  await db.insert(ejemplar).values(eds.map((e,i)=>({edicionId:e.id,propietarioId:u.id,tipo:'digital' as const,calibreBookId:10+i,formatos:[{formato:'EPUB',bytes:100}]})));
  const parse=(s:string)=>new DOMParser().parseFromString(s,'application/xml');
  const uno=parse(await (await pedir('/opds/buscar?q=garcia&orden=recientes',basic)).text());
  const next=Array.from(uno.getElementsByTagName('link')).find(l=>l.getAttribute('rel')==='next')!.getAttribute('href')!;
  const dos=parse(await (await pedir(next,basic)).text());
  const ids=(d:ReturnType<typeof parse>)=>Array.from(d.getElementsByTagName('entry')).map(e=>e.getElementsByTagName('id')[0].textContent);
  expect(new URL(next).searchParams.get('orden')).toBe('recientes');
  expect(ids(uno).filter(id=>ids(dos).includes(id))).toEqual([]);
  expect(ids(uno).length+ids(dos).length).toBe(52);
});
