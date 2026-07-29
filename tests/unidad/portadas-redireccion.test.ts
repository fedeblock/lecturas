import { describe, it, expect } from 'vitest';
import { mkdtempSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { guardarPortadaExterna } from '../../src/lib/server/enriquecimiento/portadas';

// Un PNG real de 4×4: lo que se comprueba es que sharp lo decodifique.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC',
  'base64'
);

const imagen = () =>
  new Response(new Uint8Array(PNG), {
    status: 200,
    headers: { 'content-type': 'image/png', 'content-length': String(PNG.length) }
  });

const redireccion = (a: string) =>
  new Response(null, { status: 302, headers: { location: a } });

const dir = () => mkdtempSync(join(tmpdir(), 'portadas-'));

describe('portadas externas y redirecciones', () => {
  it('sigue la cadena real de Open Library hasta archive.org', async () => {
    // Open Library no sirve la imagen: 302 a archive.org, que a su vez manda a
    // un nodo `iaNNNNNN.us.archive.org` distinto en cada petición. Con
    // `redirect: 'error'` ninguna portada de proveedor llegaba nunca.
    const saltos = [
      'https://archive.org/download/olcovers524/olcovers524-L.zip/5246374-L.jpg',
      'https://ia800606.us.archive.org/view_archive.php?archive=/32/items/x.zip&file=y.jpg'
    ];
    let i = 0;
    const d = dir();
    const nombre = await guardarPortadaExterna({
      url: 'https://covers.openlibrary.org/b/id/5246374-L.jpg',
      directorio: d,
      fetchExterno: async () => (i < saltos.length ? redireccion(saltos[i++]) : imagen())
    });

    expect(nombre).toMatch(/^[a-f0-9]{64}\.webp$/);
    expect(existsSync(join(d, nombre!))).toBe(true);
  });

  it('NO sigue una redirección a un host que no es de los proveedores', async () => {
    // Es la razón por la que se siguen a mano: seguir a ciegas la redirección
    // de un tercero es como se llega a un SSRF. Un proveedor comprometido no
    // puede usarnos para pedirle nada a la red interna.
    for (const destino of [
      'https://169.254.169.254/latest/meta-data/',
      'http://localhost:5432/',
      'https://ejemplo.com/a.jpg',
      'https://archive.org.malo.com/a.jpg'
    ]) {
      const nombre = await guardarPortadaExterna({
        url: 'https://covers.openlibrary.org/b/id/1-L.jpg',
        directorio: dir(),
        fetchExterno: async () => redireccion(destino)
      });
      expect(nombre, `no debería seguir a ${destino}`).toBeNull();
    }
  });

  it('corta una cadena de redirecciones interminable', async () => {
    const d = dir();
    const nombre = await guardarPortadaExterna({
      url: 'https://covers.openlibrary.org/b/id/1-L.jpg',
      directorio: d,
      // Siempre redirige a un host permitido: sin tope, esto no termina.
      fetchExterno: async () => redireccion('https://archive.org/otra-vez.jpg')
    });
    expect(nombre).toBeNull();
    expect(readdirSync(d)).toEqual([]);
  });

  it('rechaza una redirección relativa que salga a otro host', async () => {
    // Una `Location` puede no traer host: se resuelve contra la actual, y el
    // resultado se valida igual.
    const nombre = await guardarPortadaExterna({
      url: 'https://covers.openlibrary.org/b/id/1-L.jpg',
      directorio: dir(),
      fetchExterno: async () => redireccion('//ejemplo.com/a.jpg')
    });
    expect(nombre).toBeNull();
  });
});
