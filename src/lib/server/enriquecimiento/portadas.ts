import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { esAnchoValido } from '../calibre/portadas';
import type { FetchExterno } from './tipos';

const MAX_BYTES = 5 * 1024 * 1024;
const NOMBRE_PORTADA = /^[a-f0-9]{64}\.webp$/;
/**
 * Los hosts desde los que se admite DESCARGAR una portada.
 *
 * Es una lista, no un dominio: `esUrlPortadaExternaPermitida` compara el
 * hostname entero, así que `books.google.com.malo.test` no entra.
 *
 * Los dos últimos se comprobaron en vivo antes de añadirlos: ninguno redirige
 * —responden 200 con `image/*` directamente—, por lo que no hacen falta en
 * HOSTS_REDIRECCION.
 */
const HOSTS_PORTADA = new Set([
  'covers.openlibrary.org',
  'inventaire.io',
  // La miniatura de `imageLinks.thumbnail` de la API de volúmenes.
  'books.google.com',
  // Goodreads no sirve sus propias portadas: el `imageUrl` que devuelven tanto
  // su GraphQL como el `__NEXT_DATA__` de la página apunta acá.
  'm.media-amazon.com'
]);

/**
 * Los hosts a los que se admite SEGUIR una redirección.
 *
 * Open Library no sirve la imagen: responde 302 a `archive.org`, que a su vez
 * responde 302 a un nodo `iaNNNNNN.us.archive.org` distinto en cada petición.
 * Con `redirect: 'error'` la descarga fallaba siempre y ninguna portada de
 * proveedor llegaba nunca — ni por el escaneo ni por la ficha.
 *
 * Se siguen a mano y revalidando cada salto, en vez de poner
 * `redirect: 'follow'`: seguir a ciegas la redirección de un tercero es como
 * se llega a un SSRF, y el número del nodo es variable pero su forma no.
 */
const HOSTS_REDIRECCION = /^(archive\.org|ia\d+\.us\.archive\.org)$/;

/** Cuántos saltos se admiten. Open Library usa dos; tres deja margen. */
const MAX_SALTOS = 3;

function esRedireccionPermitida(valor: string): boolean {
  try {
    const url = new URL(valor);
    return url.protocol === 'https:' && !url.port &&
      (HOSTS_PORTADA.has(url.hostname) || HOSTS_REDIRECCION.test(url.hostname));
  } catch {
    return false;
  }
}

function nombrePara(url: string) {
  return `${createHash('sha256').update(url).digest('hex')}.webp`;
}

/** Sólo aceptamos los hosts de los proveedores que normalizamos internamente. */
export function esUrlPortadaExternaPermitida(valor: string): boolean {
  try {
    const url = new URL(valor);
    return url.protocol === 'https:' && !url.port && HOSTS_PORTADA.has(url.hostname);
  } catch {
    return false;
  }
}

async function leerCuerpoLimitado(respuesta: Response): Promise<Buffer | null> {
  if (!respuesta.body) return null;
  const lector = respuesta.body.getReader();
  const partes: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await lector.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BYTES) return null;
      partes.push(value);
    }
    return Buffer.concat(partes, total);
  } catch {
    return null;
  } finally {
    await lector.cancel().catch(() => undefined);
  }
}

/** Descarga y convierte una portada, sin dejar que una URL remota sea una ruta local. */
export async function guardarPortadaExterna(opciones: {
  url: string;
  directorio: string;
  fetchExterno?: FetchExterno;
}): Promise<string | null> {
  let url: URL;
  try {
    url = new URL(opciones.url);
  } catch {
    return null;
  }
  if (!esUrlPortadaExternaPermitida(url.href)) return null;

  const nombre = nombrePara(url.href);
  const destino = join(opciones.directorio, nombre);
  if (existsSync(destino)) return nombre;

  // Se siguen las redirecciones A MANO, comprobando cada destino: `follow`
  // dejaría que un proveedor comprometido nos mandara a donde quisiera, y
  // `error` —lo que había— hacía fallar todas las portadas de Open Library,
  // que sirve las suyas desde archive.org.
  let respuesta: Response;
  let actual = url;
  try {
    for (let salto = 0; ; salto++) {
      respuesta = await (opciones.fetchExterno ?? fetch)(actual, {
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000)
      });

      const destino = respuesta.status >= 300 && respuesta.status < 400
        ? respuesta.headers.get('location')
        : null;
      if (!destino) break;
      if (salto >= MAX_SALTOS) return null;

      // Relativa a la actual: una `Location` puede no traer el host.
      const siguiente = new URL(destino, actual);
      if (!esRedireccionPermitida(siguiente.href)) return null;
      actual = siguiente;
    }
  } catch {
    return null;
  }
  if (!respuesta.ok || !respuesta.headers.get('content-type')?.startsWith('image/')) return null;

  const declarado = Number(respuesta.headers.get('content-length'));
  if (Number.isFinite(declarado) && declarado > MAX_BYTES) return null;
  const bytes = await leerCuerpoLimitado(respuesta);
  if (!bytes) return null;
  if (bytes.length === 0 || bytes.length > MAX_BYTES) return null;

  mkdirSync(opciones.directorio, { recursive: true });
  const temporal = `${destino}.${process.pid}.tmp`;
  try {
    await sharp(bytes)
      .resize({ width: 1200, height: 1800, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toFile(temporal);
    renameSync(temporal, destino);
    return nombre;
  } catch {
    return null;
  }
}

/** Genera una miniatura a partir de un WebP ya validado y guardado por Lecturas. */
export async function miniaturaPortadaExterna(opciones: {
  portada: string;
  directorio: string;
  ancho: number;
}): Promise<string | null> {
  if (!NOMBRE_PORTADA.test(opciones.portada) || !esAnchoValido(opciones.ancho)) return null;
  const origen = join(opciones.directorio, opciones.portada);
  if (!existsSync(origen)) return null;

  const { mtimeMs, size } = statSync(origen);
  const miniaturas = join(opciones.directorio, 'miniaturas');
  const destino = join(miniaturas, `${opciones.portada.slice(0, -5)}-${Math.round(mtimeMs)}-${size}-${opciones.ancho}.webp`);
  if (existsSync(destino)) return destino;

  mkdirSync(miniaturas, { recursive: true });
  const temporal = `${destino}.${process.pid}.tmp`;
  try {
    await sharp(origen)
      .resize({ width: opciones.ancho, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile(temporal);
    renameSync(temporal, destino);
    return destino;
  } catch {
    return null;
  }
}
