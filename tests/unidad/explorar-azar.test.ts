import { describe, expect, it } from 'vitest';
import { urlAzar, filtrosDeAzar } from '../../src/lib/server/explorar/pantalla';

/*
  «Al azar» conserva los filtros puestos, y las dos funciones que lo hacen
  recorren `FACETAS` en vez de enumerar claves a mano. Estas pruebas fijan esa
  propiedad: si alguna vez se escribiera la lista a mano, una faceta nueva se
  saltearía EN SILENCIO —el botón seguiría andando y devolvería libros de
  cualquier casa— que es el peor modo de fallar que tiene esta pantalla.
*/
describe('«Al azar» conserva los filtros', () => {
  it('lleva y trae el de localización, como cualquier otro', () => {
    const activos = { localizacion: ['casa:3'], etiqueta: ['42'] };
    const url = urlAzar(activos);
    expect(url).toContain('localizacion=casa%3A3');

    const filtros = filtrosDeAzar(new URL(`http://x${url}`));
    expect(filtros).toContainEqual({ campo: 'localizacion', valor: 'casa:3' });
    expect(filtros).toContainEqual({ campo: 'etiqueta', valor: '42' });
  });

  it('conserva varios valores de la misma faceta', () => {
    const url = urlAzar({ localizacion: ['casa:3', 'sitio:12'] });
    expect(filtrosDeAzar(new URL(`http://x${url}`)).map((f) => f.valor))
      .toEqual(['casa:3', 'sitio:12']);
  });

  it('un valor ilegible se pasa tal cual, para que no amplíe el resultado', () => {
    // `dondeDe` lo convierte en una condición imposible. Descartarlo acá
    // mostraría MÁS libros que la URL buena.
    const filtros = filtrosDeAzar(new URL('http://x/explorar/azar?localizacion=cualquiera'));
    expect(filtros).toEqual([{ campo: 'localizacion', valor: 'cualquiera' }]);
  });

  it('sin filtros no cuelga un query vacío', () => {
    expect(urlAzar({})).toBe('/explorar/azar');
  });
});
