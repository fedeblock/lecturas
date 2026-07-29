import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { esAnchoValido } from '../calibre/portadas';
import type { FetchExterno } from './tipos';

const MAX_BYTES = 5 * 1024 * 1024;
const NOMBRE_PORTADA = /^[a-f0-9]{64}\.webp$/;

function nombrePara(url: string) {
  return `${createHash('sha256').update(url).digest('hex')}.webp`;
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
  if (url.protocol !== 'https:') return null;

  const nombre = nombrePara(url.href);
  const destino = join(opciones.directorio, nombre);
  if (existsSync(destino)) return nombre;

  let respuesta: Response;
  try {
    respuesta = await (opciones.fetchExterno ?? fetch)(url);
  } catch {
    return null;
  }
  if (!respuesta.ok || !respuesta.headers.get('content-type')?.startsWith('image/')) return null;

  const declarado = Number(respuesta.headers.get('content-length'));
  if (Number.isFinite(declarado) && declarado > MAX_BYTES) return null;
  const bytes = Buffer.from(await respuesta.arrayBuffer());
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
