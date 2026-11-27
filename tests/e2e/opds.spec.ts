import { test, expect } from '@playwright/test';
import { DOMParser, type Element } from '@xmldom/xmldom';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
const ATOM='http://www.w3.org/2005/Atom';
const parse=(xml:string)=>new DOMParser({onError:(level,message)=>{throw new Error(`${level}: ${message}`);}}).parseFromString(xml,'application/xml');
function links(n: ReturnType<typeof parse> | Element) { return Array.from(n.getElementsByTagNameNS(ATOM,'link')).map(l=>({rel:l.getAttribute('rel'),href:l.getAttribute('href')!,type:l.getAttribute('type')})); }
// Se obtiene la clave mediante el formulario real. El consumidor HTTP posterior empieza sin cookies.
test('recorre OPDS por HTTP: páginas, búsqueda, ficha, JPEG, EPUB/PDF y revocación', async ({page,playwright,baseURL}) => {
  await page.goto('/entrar'); await page.getByLabel('Email').fill('opds-http@ejemplo.com'); await page.getByLabel('Contraseña').fill('secreto123'); await page.getByRole('button',{name:'Entrar',exact:true}).click();
  await expect(page).toHaveURL('/'); await page.goto('/perfil'); await page.waitForLoadState('networkidle');
  const crear = async (nombre: string) => {
    await page.getByLabel('Nombre del dispositivo').fill(nombre);
    await page.getByRole('button',{name:'Crear clave'}).click();
    const campo=page.getByLabel('Clave del dispositivo'); await expect(campo).toBeVisible();
    return campo.inputValue();
  };
  const clave=await crear('Kobo HTTP');
  await page.reload(); await page.waitForLoadState('networkidle');
  const otra=await crear('Kindle HTTP');
  const basico=(clave: string)=>'Basic '+Buffer.from(`opds-http@ejemplo.com:${clave}`).toString('base64');
  const lector=await playwright.request.newContext({baseURL,extraHTTPHeaders:{authorization:basico(clave),'accept-language':'es'}});
  const anonimo=await playwright.request.newContext({baseURL});
  const sin=await anonimo.get('/opds');expect(sin.status()).toBe(401);expect(sin.headers()['www-authenticate']).toContain('Basic');expect(sin.headers()['location']).toBeUndefined();
  const xml=async(url:string)=>{const r=await lector.get(url);expect(r.status()).toBe(200);return parse(await r.text());};
  const raiz=await xml('/opds');
  const todos=links(raiz).find(l=>l.rel==='subsection' && l.href.includes('orden=titulo'))!.href;
  const primera=await xml(todos);expect(primera.getElementsByTagNameNS(ATOM,'entry').length).toBe(50);
  expect(links(primera).some(l=>l.rel==='previous')).toBe(false);
  const siguiente=links(primera).find(l=>l.rel==='next')!.href, segunda=await xml(siguiente);
  expect(segunda.getElementsByTagNameNS(ATOM,'entry').length).toBe(1);expect(links(segunda).some(l=>l.rel==='next')).toBe(false);expect(links(segunda).some(l=>l.rel==='previous')).toBe(true);
  const os=await xml(links(raiz).find(l=>l.rel==='search')!.href);
  const buscar=os.getElementsByTagName('Url')[0].getAttribute('template')!.replace('{searchTerms}',encodeURIComponent('García'));
  const resultados=await xml(buscar);expect(resultados.getElementsByTagNameNS(ATOM,'entry').length).toBe(50);
  const entrada=resultados.getElementsByTagNameNS(ATOM,'entry')[0];
  const detalle=links(entrada).find(l=>l.rel==='self')!.href, ficha=await xml(detalle);
  const recursos=links(ficha), portada=recursos.find(l=>l.rel==='http://opds-spec.org/image/thumbnail')!.href;
  const jpeg=await lector.get(portada);expect(jpeg.headers()['content-type']).toBe('image/jpeg');expect((await sharp(await jpeg.body()).metadata()).format).toBe('jpeg');
  const epub=recursos.find(l=>l.rel==='http://opds-spec.org/acquisition'&&l.type==='application/epub+zip')!.href;
  const descarga=await lector.get(epub);expect(descarga.status()).toBe(200);expect(await descarga.body()).toEqual(readFileSync(new URL('../fixtures/opds.epub',import.meta.url)));
  const head=await lector.head(epub);expect(head.status()).toBe(200);expect(head.headers()['content-length']).toBe(descarga.headers()['content-length']);
  for (const link of recursos) {
    expect(new URL(link.href).origin).toBe(baseURL);
    expect(new URL(link.href).pathname.startsWith('/opds')).toBe(true);
    expect((await lector.get(link.href)).status()).toBe(200);
  }
  expect((await head.body()).length).toBe(0);
  const pdf=await lector.get(recursos.find(l=>l.type==='application/pdf')!.href);
  expect(pdf.status()).toBe(200);expect(await pdf.body()).toEqual(readFileSync(new URL('../fixtures/opds.pdf',import.meta.url)));
  for(const l of links(raiz)) {const r=await lector.get(l.href);expect(r.status()).toBe(200);expect(new URL(l.href).origin).toBe(baseURL);}
  const bloqueada=await lector.post('/perfil?/crearClaveOpds',{form:{nombre:'No autorizado'},maxRedirects:0});
  expect([303,403]).toContain(bloqueada.status());
  await page.locator('.opds-dispositivo').filter({hasText:'Kobo HTTP'}).getByRole('button',{name:'Revocar'}).click();
  await expect(page.locator('.opds-dispositivo').filter({hasText:'Kobo HTTP'})).toHaveCount(0);
  for(const url of ['/opds',todos,siguiente,buscar,detalle,portada,epub]) {
    const r=await lector.get(url);expect(r.status()).toBe(401);expect(r.headers()['location']).toBeUndefined();
  }
  const vigente=await anonimo.get('/opds',{headers:{authorization:basico(otra)}});expect(vigente.status()).toBe(200);
  await lector.dispose(); await anonimo.dispose();
});
