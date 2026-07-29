import { expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { guardarPortadaExterna, miniaturaPortadaExterna } from '../../src/lib/server/enriquecimiento/portadas';

function cache() {
  return mkdtempSync(join(tmpdir(), 'portadas-externas-'));
}

it('convierte una portada HTTPS externa a un WebP propio y genera miniatura', async () => {
  const original = await sharp({
    create: { width: 600, height: 900, channels: 3, background: { r: 30, g: 80, b: 130 } }
  }).jpeg().toBuffer();
  const directorio = cache();

  const portada = await guardarPortadaExterna({
    url: 'https://covers.openlibrary.org/b/id/12345-L.jpg', directorio,
    fetchExterno: async () => new Response(original, { headers: { 'content-type': 'image/jpeg' } })
  });
  const miniatura = await miniaturaPortadaExterna({ portada: portada!, directorio, ancho: 96 });

  expect(portada).toMatch(/^[a-f0-9]{64}\.webp$/);
  expect(existsSync(join(directorio, portada!))).toBe(true);
  expect((await sharp(readFileSync(join(directorio, portada!))).metadata()).format).toBe('webp');
  expect((await sharp(readFileSync(miniatura!)).metadata()).width).toBe(96);
});

it('rechaza una URL no HTTPS antes de descargarla', async () => {
  let llamadas = 0;
  const portada = await guardarPortadaExterna({
    url: 'http://covers.example.test/book.jpg', directorio: cache(),
    fetchExterno: async () => {
      llamadas++;
      return new Response('nunca');
    }
  });

  expect(portada).toBeNull();
  expect(llamadas).toBe(0);
});

it('rechaza un host ajeno antes de que el servidor lo consulte', async () => {
  let llamadas = 0;
  const portada = await guardarPortadaExterna({
    url: 'https://intranet.example.test/portada.jpg', directorio: cache(),
    fetchExterno: async () => {
      llamadas++;
      return new Response('nunca');
    }
  });

  expect(portada).toBeNull();
  expect(llamadas).toBe(0);
});
