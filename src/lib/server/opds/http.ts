import { error, type RequestEvent } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '../db';
import { autor, tag, ejemplar } from '../db/schema';
import { listarAutores, listarEtiquetas, listarPublicaciones, obtenerPublicacion, resumenCatalogo } from '../lectores/catalogo';
import { respuestaEbook } from '../calibre/descarga';
import { respuestaPortada } from '../portadas/respuesta';
import { TIPOS_EBOOK } from '../calibre/tipos';
import { m } from '$lib/paraglide/messages.js';
import { origenOpds, urlOpds } from './urls';
import { serializarAdquisiciones, serializarEntrada, serializarNavegacion, serializarOpenSearch, TIPO_ADQUISICION, TIPO_NAVEGACION, type EnlaceOpds } from './atom';
export function numeroOpds(valor: string, maximo = 2147483647): number {
  const n = Number(valor);
  if (!/^[1-9][0-9]*$/.test(valor) || !Number.isSafeInteger(n) || n > maximo) error(400, 'Invalid OPDS number');
  return n;
}
type Evento = Pick<RequestEvent, 'url' | 'request' | 'locals'>;
export async function atenderOpds({ url, request, locals }: Evento): Promise<Response> {
  if (!locals.usuario) return new Response(null, { status: 401, headers: { 'www-authenticate': 'Basic realm="Lecturas OPDS", charset="UTF-8"', 'cache-control':'private, no-store' } });
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
  const metodo = request.method as 'GET' | 'HEAD', origen = origenOpds(url);
  const pagina = numeroOpds(url.searchParams.get('pagina') ?? '1', Number.MAX_SAFE_INTEGER);
  const ruta = url.pathname.replace(/\/$/, '');
  const href = (p: string, q?: Record<string, string | number>) => urlOpds(origen, p, q);
  const responder = (xml: string, tipo: string) => new Response(metodo === 'HEAD' ? null : xml, { headers: { 'content-type': tipo + ';charset=utf-8', 'cache-control': 'private, no-store' } });
  const enlaces = (tipo: string, consulta: Record<string, string | number> = {}, total?: number, up = '/opds'): EnlaceOpds[] => {
    const r: EnlaceOpds[] = [
      { rel: 'self', href: href(ruta, consulta), tipo },
      { rel: 'start', href: href('/opds'), tipo: TIPO_NAVEGACION },
      { rel: 'search', href: href('/opds/opensearch.xml'), tipo: 'application/opensearchdescription+xml' }
    ];
    if (ruta !== '/opds') r.push({ rel: 'up', href: href(up), tipo: TIPO_NAVEGACION });
    if (total !== undefined) {
      if (pagina > 1) r.push({ rel:'previous', href:href(ruta,{...consulta,pagina:pagina-1}), tipo });
      if (pagina < Math.ceil(total / 50)) r.push({ rel:'next', href:href(ruta,{...consulta,pagina:pagina+1}), tipo });
    }
    return r;
  };
  if (ruta === '/opds/opensearch.xml') return responder(serializarOpenSearch(origen), 'application/opensearchdescription+xml');
  if (ruta === '/opds') {
    const { actualizado } = await resumenCatalogo();
    const opciones = [
      { titulo:m.opds_alfabetico(), camino:'/opds/libros', consulta:{orden:'titulo'}, tipo:TIPO_ADQUISICION },
      { titulo:m.opds_recientes(), camino:'/opds/libros', consulta:{orden:'recientes'}, tipo:TIPO_ADQUISICION },
      { titulo:m.opds_autores(), camino:'/opds/autores', consulta:undefined, tipo:TIPO_NAVEGACION },
      { titulo:m.opds_etiquetas(), camino:'/opds/etiquetas', consulta:undefined, tipo:TIPO_NAVEGACION }
    ];
    return responder(serializarNavegacion({ id:href(ruta), titulo:m.opds_catalogo(), actualizado, enlaces:enlaces(TIPO_NAVEGACION), entradas:opciones.map(o => ({ id:href(o.camino,o.consulta), titulo:o.titulo, actualizado, enlace:{ rel:'subsection', href:href(o.camino,o.consulta), tipo:o.tipo } })) }),TIPO_NAVEGACION);
  }
  if (ruta === '/opds/autores' || ruta === '/opds/etiquetas') {
    const autores = ruta === '/opds/autores';
    const r = await (autores ? listarAutores(pagina) : listarEtiquetas(pagina));
    return responder(serializarNavegacion({ id:href(ruta), titulo:autores ? m.opds_autores() : m.opds_etiquetas(), actualizado:r.actualizado, enlaces:enlaces(TIPO_NAVEGACION,{pagina},r.total), entradas:r.entradas.map(e => ({id:href(`${ruta}/${e.id}`), titulo:`${e.nombre} (${e.cantidad})`, actualizado:r.actualizado, enlace:{rel:'subsection',href:href(`${ruta}/${e.id}`),tipo:TIPO_ADQUISICION}})) }),TIPO_NAVEGACION);
  }
  const filtro = ruta.match(/^\/opds\/(autores|etiquetas)\/([^/]+)$/);
  if (ruta === '/opds/libros' || ruta === '/opds/buscar' || filtro) {
    const orden = url.searchParams.get('orden') ?? 'titulo';
    if (orden !== 'titulo' && orden !== 'recientes') error(400,'Invalid OPDS order');
    const q = ruta === '/opds/buscar' ? (url.searchParams.get('q') ?? '').trim() : undefined;
    if ((q?.length ?? 0) > 200) error(400,'OPDS query too long');
    let autorId: number | undefined, etiquetaId: number | undefined;
    let titulo: string = ruta === '/opds/buscar' ? m.opds_busqueda() : orden === 'recientes' ? m.opds_recientes() : m.opds_alfabetico();
    if (filtro) {
      const id = numeroOpds(filtro[2]);
      const tabla = filtro[1] === 'autores' ? autor : tag;
      const [f] = await db.select({nombre:tabla.nombre}).from(tabla).where(eq(tabla.id,id)).limit(1);
      if (!f) error(404,'OPDS index not found');
      titulo = f.nombre;
      if (filtro[1] === 'autores') autorId=id; else etiquetaId=id;
    }
    const r = await listarPublicaciones({pagina,porPagina:50,orden,q,autorId,etiquetaId});
    const filtros = {orden,...(q === undefined ? {} : {q})};
    const consulta = {pagina,...filtros};
    return responder(serializarAdquisiciones({id:href(ruta, filtros),titulo,actualizado:r.actualizado,enlaces:enlaces(TIPO_ADQUISICION,consulta,r.total,filtro ? `/opds/${filtro[1]}` : '/opds'),publicaciones:r.publicaciones},origen),TIPO_ADQUISICION);
  }
  const ficha = ruta.match(/^\/opds\/ediciones\/([^/]+)$/);
  if (ficha) {
    const p = await obtenerPublicacion(numeroOpds(ficha[1]));
    if (!p) error(404,'OPDS edition not found');
    return responder(serializarEntrada(p,origen),'application/atom+xml;type=entry;profile=opds-catalog');
  }
  const portada = ruta.match(/^\/opds\/portada\/([^/]+)\/([^/]+)$/);
  if (portada) {
    const edicionId = numeroOpds(portada[1]), ancho = numeroOpds(portada[2]);
    if (ancho !== 96 && ancho !== 288) error(400,'Invalid OPDS cover width');
    if (!await obtenerPublicacion(edicionId)) error(404,'OPDS edition not found');
    return respuestaPortada({edicionId,ancho,formato:'jpeg',metodo});
  }
  const archivo = ruta.match(/^\/opds\/ebook\/([^/]+)\/([^/]+)$/);
  if (archivo) {
    const ejemplarId = numeroOpds(archivo[1]), formato = archivo[2].toUpperCase();
    if (!Object.hasOwn(TIPOS_EBOOK,formato)) error(404,'OPDS format not found');
    const [ej] = await db.select().from(ejemplar).where(eq(ejemplar.id,ejemplarId)).limit(1);
    if (!ej || ej.tipo !== 'digital' || ej.retiradoEn || !ej.formatos?.some(f => f.formato.toUpperCase() === formato)) error(404,'OPDS acquisition not found');
    const r = await respuestaEbook({ejemplarId,formato,metodo});
    r.headers.set('cache-control','private, no-store'); return r;
  }
  error(404,'OPDS route not found');
}
