import { describe, it, expect } from 'vitest';
import {
  mkdtempSync, mkdirSync, writeFileSync, statSync, unlinkSync, symlinkSync, readFileSync
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';
import { miniaturaPortada, ANCHOS } from '../../src/lib/server/calibre/portadas';

const RELATIVA = 'Frank Herbert/Dune (1)/cover.jpg';

async function libreriaConPortada() {
  const dir = mkdtempSync(join(tmpdir(), 'portadas-'));
  mkdirSync(join(dir, 'Frank Herbert', 'Dune (1)'), { recursive: true });
  const jpeg = await sharp({
    create: { width: 600, height: 900, channels: 3, background: { r: 20, g: 60, b: 120 } }
  }).jpeg().toBuffer();
  writeFileSync(join(dir, RELATIVA), jpeg);
  return dir;
}

function cache() {
  return mkdtempSync(join(tmpdir(), 'portadas-cache-'));
}

describe('miniaturaPortada', () => {
  it('genera un webp del ancho pedido', async () => {
    const rutaLibreria = await libreriaConPortada();
    const ruta = await miniaturaPortada({
      rutaLibreria, portadaRuta: RELATIVA, ancho: 150, cacheDir: cache()
    });

    expect(ruta).not.toBeNull();
    const meta = await sharp(readFileSync(ruta!)).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.width).toBe(150);
    // El original es 600x900; la miniatura conserva la proporción.
    expect(meta.height).toBe(225);
  });

  it('reutiliza el fichero cacheado en vez de regenerarlo', async () => {
    const rutaLibreria = await libreriaConPortada();
    const cacheDir = cache();
    const opciones = { rutaLibreria, portadaRuta: RELATIVA, ancho: 150, cacheDir };

    const primera = await miniaturaPortada(opciones);
    const mtime = statSync(primera!).mtimeMs;
    const segunda = await miniaturaPortada(opciones);

    expect(segunda).toBe(primera);
    expect(statSync(segunda!).mtimeMs).toBe(mtime);
  });

  // La huella del sync cubre metadatos, no la imagen: reemplazar una portada
  // en Calibre no la mueve. La invalidación tiene que salir del fichero.
  it('regenera cuando la portada de Calibre cambia', async () => {
    const rutaLibreria = await libreriaConPortada();
    const cacheDir = cache();
    const opciones = { rutaLibreria, portadaRuta: RELATIVA, ancho: 150, cacheDir };

    const primera = await miniaturaPortada(opciones);

    const otra = await sharp({
      create: { width: 400, height: 400, channels: 3, background: { r: 200, g: 30, b: 30 } }
    }).jpeg().toBuffer();
    writeFileSync(join(rutaLibreria, RELATIVA), otra);

    const segunda = await miniaturaPortada(opciones);
    expect(segunda).not.toBe(primera);
    expect((await sharp(readFileSync(segunda!)).metadata()).height).toBe(150);
  });

  // Sin lista blanca, cualquiera puede pedir 10 000 anchos distintos y llenar
  // el volumen de caché.
  it('rechaza un ancho que no está en la lista blanca', async () => {
    const rutaLibreria = await libreriaConPortada();
    for (const ancho of [1, 151, 4000, -150, 0]) {
      expect(await miniaturaPortada({
        rutaLibreria, portadaRuta: RELATIVA, ancho, cacheDir: cache()
      })).toBeNull();
    }
    expect(ANCHOS).toContain(150);
  });

  it('devuelve null cuando la portada no existe', async () => {
    const rutaLibreria = await libreriaConPortada();
    expect(await miniaturaPortada({
      rutaLibreria, portadaRuta: 'Nadie/Nada (9)/cover.jpg', ancho: 150, cacheDir: cache()
    })).toBeNull();
  });

  it('rechaza intentos de escapar del directorio de la biblioteca', async () => {
    const rutaLibreria = await libreriaConPortada();
    expect(await miniaturaPortada({
      rutaLibreria, portadaRuta: '../../../etc/passwd', ancho: 150, cacheDir: cache()
    })).toBeNull();
  });

  it('rechaza un enlace simbólico que apunta fuera de la biblioteca', async () => {
    const rutaLibreria = await libreriaConPortada();
    const exterior = mkdtempSync(join(tmpdir(), 'exterior-'));
    const fuera = join(exterior, 'secreto.jpg');
    writeFileSync(fuera, await sharp({
      create: { width: 10, height: 10, channels: 3, background: { r: 0, g: 0, b: 0 } }
    }).jpeg().toBuffer());

    unlinkSync(join(rutaLibreria, RELATIVA));
    symlinkSync(fuera, join(rutaLibreria, RELATIVA));

    expect(await miniaturaPortada({
      rutaLibreria, portadaRuta: RELATIVA, ancho: 150, cacheDir: cache()
    })).toBeNull();
  });
});
