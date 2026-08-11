import { randomBytes } from 'node:crypto';
import { m } from '$lib/paraglide/messages.js';
import { existsSync, mkdirSync, rmSync, renameSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import sharp from 'sharp';

/**
 * Tope de bytes ANTES de decodificar. Una imagen puede ser chica comprimida y
 * enorme una vez descomprimida —una PNG de 30.000 × 30.000 píxeles ocupa unos
 * pocos KB y 3,6 GB en memoria—, así que el primer filtro es el tamaño del
 * fichero, no lo que sharp diga después.
 */
export const BYTES_MAXIMOS = 5 * 1024 * 1024;

/** Tope de ancho al re-codificar. Una lista no necesita más que esto. */
export const ANCHO_MAXIMO = 1200;

/**
 * Tope de ancho de un avatar. Se dibuja a 120px como máximo —la cabecera del
 * perfil— así que 256 cubre las pantallas de densidad doble y nada más. Guardar
 * un avatar de 1200px sería multiplicar por veinte el peso de un volumen que
 * entra en la política de respaldo, para píxeles que nadie ve.
 */
export const ANCHO_AVATAR = 256;

/**
 * Guarda una imagen subida por alguien y devuelve el NOMBRE del fichero.
 *
 * Es la primera superficie del producto que acepta un fichero del usuario, así
 * que las tres reglas van juntas y ninguna es opcional:
 *
 * 1. **Nunca se guardan los bytes recibidos.** Todo pasa por sharp y sale como
 *    WebP. Un ejecutable renombrado a `.png` no sobrevive a la decodificación,
 *    y de paso se descarta el EXIF — que en una foto de teléfono lleva las
 *    coordenadas GPS de dónde se sacó.
 * 2. **El nombre lo pone el servidor**, aleatorio. Un nombre elegido por quien
 *    sube es una travesía de directorios esperando a pasar.
 * 3. **El tipo lo decide sharp**, no el `Content-Type` que declare el
 *    navegador: ese campo lo rellena el cliente y puede mentir.
 */
export async function guardarImagenSubida(
  fichero: File,
  dir: string,
  opciones: { bytesNombre?: number; ancho?: number; cuadrada?: boolean } = {}
): Promise<string> {
  if (fichero.size > BYTES_MAXIMOS) {
    throw new Error(m.dom_imagen_pesada({ megas: Math.round(BYTES_MAXIMOS / 1024 / 1024) }));
  }

  const bytes = Buffer.from(await fichero.arrayBuffer());
  // El largo del nombre lo decide el directorio de destino, no esta función:
  // las portadas externas conviven con las que descarga el enriquecimiento,
  // cuyo nombre es un SHA-256 de la URL, y `miniaturaPortadaExterna` exige esa
  // forma exacta. Una subida con nombre de 32 se guardaba bien y se rechazaba
  // al servirla.
  const nombre = `${randomBytes(opciones.bytesNombre ?? 16).toString('hex')}.webp`;

  mkdirSync(dir, { recursive: true });
  const destino = join(dir, nombre);

  // Se escribe a un temporal y se renombra: el rename es atómico dentro del
  // mismo sistema de ficheros, así que una petición no puede dejar un webp a
  // medio escribir servido como bueno.
  const temporal = `${destino}.${process.pid}.tmp`;
  try {
    // `cuadrada` recorta al centro en vez de encajar dentro: un avatar se
    // dibuja en una caja fija, y una foto vertical metida ahí con barras a los
    // costados se ve peor que la misma foto recortada. Es la misma decisión que
    // `object-fit: cover` toma para las portadas, solo que acá se hace al
    // guardar, porque el recorte de un avatar no cambia nunca.
    const ancho = opciones.ancho ?? ANCHO_MAXIMO;
    await sharp(bytes)
      .resize(
        opciones.cuadrada
          ? { width: ancho, height: ancho, fit: 'cover', position: 'centre', withoutEnlargement: true }
          : { width: ancho, withoutEnlargement: true }
      )
      .webp({ quality: 82 })
      .toFile(temporal);
  } catch {
    // El temporal se limpia sí o sí: si no, cada intento fallido deja peso
    // muerto en un volumen que nadie mira.
    rmSync(temporal, { force: true });
    throw new Error(m.dom_no_parece_imagen());
  }
  renameSync(temporal, destino);

  return nombre;
}

/**
 * La ruta absoluta del fichero, o null si el nombre intenta salir del
 * directorio.
 *
 * El nombre sale de la base y lo puso el servidor, así que en teoría no hace
 * falta; se valida igual, porque es la misma disciplina que
 * `resolverDentroDeBiblioteca` aplica a las portadas y cuesta tres líneas.
 */
export function rutaImagenSubida(nombre: string, dir: string): string | null {
  // Se exige un nombre PLANO, no solo uno que caiga dentro del directorio:
  // `guardarImagenSubida` siempre genera `[hex].webp` sin separadores, así que
  // cualquier otra forma —`a/b.webp` incluido— es algo que este código nunca
  // escribió. Rechazarla es más barato que razonar sobre si es inofensiva.
  //
  // 32 para las imágenes de lista, 64 para las portadas: las dos formas que
  // genera este módulo, y ninguna otra.
  if (!/^([a-f0-9]{32}|[a-f0-9]{64})\.webp$/.test(nombre)) return null;

  const base = resolve(dir);
  const ruta = resolve(base, nombre);
  // El cinturón además del tirante: si algún día cambia el patrón de arriba,
  // esto sigue impidiendo salir del directorio.
  if (!ruta.startsWith(base + sep)) return null;
  return ruta;
}

/** Borra el fichero. Borrar dos veces no es un error, así que no revienta. */
export function borrarImagenSubida(nombre: string | null, dir: string): void {
  if (!nombre) return;
  const ruta = rutaImagenSubida(nombre, dir);
  if (ruta) rmSync(ruta, { force: true });
}

/** Si el fichero existe de verdad en el volumen. */
export function existeImagenSubida(nombre: string, dir: string): boolean {
  const ruta = rutaImagenSubida(nombre, dir);
  return ruta !== null && existsSync(ruta);
}
