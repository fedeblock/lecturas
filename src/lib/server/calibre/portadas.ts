import sharp from 'sharp';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, statSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { resolverDentroDeBiblioteca } from './archivos';

/**
 * Anchos permitidos, en píxeles. Lista blanca y no un `?w=` libre: si no,
 * cualquiera puede pedir diez mil anchos distintos y llenar el volumen de
 * caché.
 *
 * Salen de las tres cajas del sistema de diseño —44×66 en lista, 96×144 en
 * ficha, 120×180 destacado— multiplicadas para pantallas de densidad doble y
 * redondeadas hacia arriba:
 *
 *   96  = 44 × 2, con margen
 *   288 = 96 × 3, y cubre también los 120 destacados a 2,4×
 *
 * Dos entradas y no tres porque las cajas de 96 y 120 están tan cerca que un
 * tercer fichero por portada no compra nada.
 */
export const ANCHOS = [96, 288] as const;
export type AnchoMiniatura = (typeof ANCHOS)[number];

export function esAnchoValido(n: number): n is AnchoMiniatura {
  return (ANCHOS as readonly number[]).includes(n);
}

/**
 * Devuelve la ruta de la miniatura en caché, generándola si hace falta, o
 * `null` si el ancho no vale, la portada no existe, o la ruta se sale de la
 * biblioteca.
 *
 * **La biblioteca de Calibre se monta `:ro`**, así que la caché vive fuera de
 * ella, en su propio volumen.
 *
 * La invalidación va en el nombre del fichero: `mtime` y tamaño del origen.
 * La huella del sync cubre metadatos, no la imagen — reemplazar una portada en
 * Calibre no mueve nada en `metadata.db` —, así que la señal tiene que salir
 * del fichero. Como el nombre cambia solo, no hay caché que purgar ni
 * contabilidad que mantener; las claves viejas quedan como peso muerto, igual
 * que las huellas huérfanas del espejo.
 */
export async function miniaturaPortada(opciones: {
  rutaLibreria: string;
  portadaRuta: string;
  ancho: number;
  cacheDir: string;
  formato?: 'webp' | 'jpeg';
}): Promise<string | null> {
  const { rutaLibreria, portadaRuta, ancho, cacheDir, formato = 'webp' } = opciones;

  if (!esAnchoValido(ancho)) return null;

  const origen = resolverDentroDeBiblioteca(rutaLibreria, portadaRuta);
  if (!origen) return null;

  const { mtimeMs, size } = statSync(origen);
  // El nombre se deriva de un hash de la ruta relativa, no de la ruta misma:
  // los títulos traen barras, acentos y dos puntos que no valen como nombre
  // de fichero en todos los sistemas.
  const clave = createHash('sha1').update(portadaRuta).digest('hex').slice(0, 16);
  const destino = join(cacheDir, `${clave}-${Math.round(mtimeMs)}-${size}-${ancho}.${formato === 'jpeg' ? 'jpg' : 'webp'}`);

  if (existsSync(destino)) return destino;

  mkdirSync(cacheDir, { recursive: true });

  // Se escribe a un temporal y se renombra: el rename es atómico dentro del
  // mismo sistema de ficheros, así que dos peticiones simultáneas de la misma
  // portada no pueden dejar un webp a medio escribir servido como bueno.
  const temporal = `${destino}.${randomUUID()}.tmp`;
  await sharp(origen)
    .resize({ width: ancho, withoutEnlargement: true })
    .toFormat(formato, { quality: 80 })
    .toFile(temporal);
  renameSync(temporal, destino);

  return destino;
}
