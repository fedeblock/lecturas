import { DOMParser } from '@xmldom/xmldom';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, unlinkSync, symlinkSync, mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { atenderOpds } from '../../src/lib/server/opds/http';
import { respuestaPortada } from '../../src/lib/server/portadas/respuesta';
import { miniaturaPortada } from '../../src/lib/server/calibre/portadas';
import { crearLibreriaFixture } from '../ayudas/calibre-fixture';
import { contextoOpds } from '../ayudas/opds';
import { limpiarTablas } from '../ayudas/db';
import { db } from '../../src/lib/server/db';
import { edicion, ejemplar } from '../../src/lib/server/db/schema';
import { rutaEbook } from '../../src/lib/server/calibre/archivos';
beforeEach(limpiarTablas); afterEach(() => vi.unstubAllEnvs());
async function preparar() {
  const c = await contextoOpds();
  const biblioteca = crearLibreriaFixture([{ id: 1, title: 'Cien años', author: 'García Márquez', formats: ['EPUB','PDF'], cover: true }]);
  writeFileSync(join(biblioteca,'García Márquez/Cien años (1)/Cien años.epub'), Buffer.from('EPUB de prueba: ñ'));
  await sharp({create:{width:600,height:900,channels:3,background:'white'}}).jpeg().toFile(join(biblioteca,'García Márquez/Cien años (1)/cover.jpg'));
  vi.stubEnv('CALIBRE_LIBRARY_PATH', biblioteca); vi.stubEnv('PORTADAS_CACHE_PATH', mkdtempSync(join(tmpdir(),'opds-cover-')));
  await db.update(edicion).set({ portadaRuta: 'García Márquez/Cien años (1)/cover.jpg' }).where(eq(edicion.id,c.ed.id));
  const pedir = (p: string, method = 'GET') => atenderOpds({ url: new URL(p, 'https://libros.example'), request: new Request('https://libros.example'+p,{method}), locals: { usuario: c.u } } as never);
  return { ...c, biblioteca, pedir };
}
describe('archivos OPDS', () => {
  it('descarga el archivo real con MIME, nombre UTF8 y HEAD sin cuerpo', async () => {
    const { pedir, biblioteca } = await preparar();
    const r = await pedir('/opds/ebook/1/EPUB');
    expect(r.headers.get('content-type')).toBe('application/epub+zip'); expect(r.headers.get('content-disposition')).toContain('Cien%20a%C3%B1os.epub');
    expect(Buffer.from(await r.arrayBuffer())).toEqual(readFileSync((await rutaEbook(biblioteca,1,'EPUB'))!));
    const h = await pedir('/opds/ebook/1/EPUB','HEAD'); expect(h.headers.get('content-length')).toBe(r.headers.get('content-length')); expect(await h.text()).toBe('');
    await expect(pedir('/opds/ebook/1/PDF')).rejects.toMatchObject({ status:404 });
    await expect(pedir('/opds/ebook/1/XYZ')).rejects.toMatchObject({ status:404 });
  });
  it('rechaza retirados, físicos y archivos ausentes o enlazados fuera de la biblioteca', async () => {
    const { pedir, biblioteca, ej } = await preparar();
    await db.update(ejemplar).set({ retiradoEn:new Date() }).where(eq(ejemplar.id,ej.id));
    await expect(pedir('/opds/ebook/1/EPUB')).rejects.toMatchObject({status:404});
    await expect(pedir('/opds/portada/1/96')).rejects.toMatchObject({status:404});
    await db.update(ejemplar).set({ retiradoEn:null,tipo:'fisico',calibreBookId:null }).where(eq(ejemplar.id,ej.id));
    await expect(pedir('/opds/ebook/1/EPUB')).rejects.toMatchObject({status:404});
    await db.update(ejemplar).set({ tipo:'digital',calibreBookId:1 }).where(eq(ejemplar.id,ej.id));
    const ruta = (await rutaEbook(biblioteca,1,'EPUB'))!; unlinkSync(ruta);
    await expect(pedir('/opds/ebook/1/EPUB')).rejects.toMatchObject({status:404});
    const ajeno=join(mkdtempSync(join(tmpdir(),'opds-externo-')),'secreto.epub'); writeFileSync(ajeno,'privado'); symlinkSync(ajeno,ruta);
    await expect(pedir('/opds/ebook/1/EPUB')).rejects.toMatchObject({status:404});
  });
  it('genera JPEG para OPDS y conserva WebP y cachés separadas para la web', async () => {
    const { pedir } = await preparar();
    const r = await pedir('/opds/portada/1/96');
    expect(r.headers.get('content-type')).toBe('image/jpeg'); expect(r.headers.get('cache-control')).toContain('must-revalidate');
    expect((await sharp(Buffer.from(await r.arrayBuffer())).metadata()).format).toBe('jpeg');
    const web = await respuestaPortada({edicionId:1,ancho:96,formato:'webp',metodo:'GET'});
    expect((await sharp(Buffer.from(await web.arrayBuffer())).metadata()).format).toBe('webp');
    const h = await pedir('/opds/portada/1/288','HEAD'); expect(await h.text()).toBe('');
    const opciones = {rutaLibreria:process.env.CALIBRE_LIBRARY_PATH!,portadaRuta:'García Márquez/Cien años (1)/cover.jpg',ancho:96,cacheDir:process.env.PORTADAS_CACHE_PATH!};
    expect(await miniaturaPortada({...opciones,formato:'jpeg'})).not.toBe(await miniaturaPortada(opciones));
    const externas = mkdtempSync(join(tmpdir(),'opds-externa-')), nombre = 'a'.repeat(64)+'.webp';
    await sharp({create:{width:300,height:450,channels:3,background:'blue'}}).webp().toFile(join(externas,nombre));
    vi.stubEnv('PORTADAS_EXTERNAS_CACHE_PATH',externas);
    await db.update(edicion).set({portadaRuta:null,portadaExternaRuta:nombre}).where(eq(edicion.id,1));
    const externa = await pedir('/opds/portada/1/288');
    expect((await sharp(Buffer.from(await externa.arrayBuffer())).metadata()).format).toBe('jpeg');
  });
});

it('sirve la copia EPUB elegida y el PDF del segundo ejemplar al seguir los enlaces publicados', async () => {
  const {u,ed,pedir}=await preparar();
  await db.insert(ejemplar).values({edicionId:ed.id,propietarioId:u.id,tipo:'digital',calibreBookId:2,formatos:[{formato:'EPUB',bytes:50},{formato:'PDF',bytes:40}]});
  const biblioteca=crearLibreriaFixture([{id:1,title:'Uno',author:'Prueba',formats:['EPUB']},{id:2,title:'Dos',author:'Prueba',formats:['EPUB','PDF']}]);
  const archivos=[['Prueba/Uno (1)/Uno.epub','primera copia EPUB'],['Prueba/Dos (2)/Dos.epub','segunda copia EPUB'],['Prueba/Dos (2)/Dos.pdf','PDF exclusivo de la segunda copia']];
  for(const [ruta,bytes] of archivos) {mkdirSync(dirname(join(biblioteca,ruta)),{recursive:true});writeFileSync(join(biblioteca,ruta),bytes);}
  vi.stubEnv('CALIBRE_LIBRARY_PATH',biblioteca);
  const ficha=await pedir('/opds/ediciones/'+ed.id), doc=new DOMParser().parseFromString(await ficha.text(),'application/xml');
  const enlaces=Array.from(doc.getElementsByTagName('link')).filter(l=>l.getAttribute('rel')==='http://opds-spec.org/acquisition');
  expect(enlaces).toHaveLength(2);
  for(const enlace of enlaces) {
    const url=new URL(enlace.getAttribute('href')!);
    const r=await pedir(url.pathname);
    expect(r.status).toBe(200);
    expect(await r.text()).toBe(enlace.getAttribute('type')==='application/epub+zip'?'primera copia EPUB':'PDF exclusivo de la segunda copia');
  }
  expect(await (await pedir('/opds/ebook/2/EPUB')).text()).toBe('segunda copia EPUB');
});
