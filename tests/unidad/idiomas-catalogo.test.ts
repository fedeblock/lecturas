import { describe, expect, it } from 'vitest';
import {
  IDIOMA_DESCONOCIDO, codigoDeIdioma, codigoDeNombreDeIdioma
} from '../../src/lib/server/catalogo/idiomas';

describe('codigoDeIdioma', () => {
  it('traduce los códigos de dos letras que usan Google Books y compañía', () => {
    expect(codigoDeIdioma('es')).toBe('spa');
    expect(codigoDeIdioma('en')).toBe('eng');
    expect(codigoDeIdioma('nl')).toBe('nld');
    expect(codigoDeIdioma('ja')).toBe('jpn');
    expect(codigoDeIdioma('ca')).toBe('cat');
  });

  /**
   * Igual que `open-library.ts`, que devuelve verbatim cualquier código de tres
   * letras. La ISO 639-2 tiene variante bibliográfica y terminológica —`fre` y
   * `fra`, `ger` y `deu`— y las dos son legítimas: `$lib/idiomas` nombra las
   * dos. Reescribirlas sería inventar precisión que no tenemos.
   */
  it('deja pasar un código de tres letras tal cual', () => {
    for (const codigo of ['spa', 'eng', 'nld', 'fra', 'fre', 'deu', 'ger', 'grc']) {
      expect(codigoDeIdioma(codigo), codigo).toBe(codigo);
    }
  });

  it('normaliza mayúsculas y espacios', () => {
    expect(codigoDeIdioma('  EN  ')).toBe('eng');
    expect(codigoDeIdioma('SPA')).toBe('spa');
  });

  /**
   * Lo que no se sabe se dice, no se inventa. Devolver `spa` acá es lo que
   * hacía que un libro neerlandés se fundiera con una edición española del
   * mismo título y autor en `resolver`, y que `altaLibro` descartara su ISBN.
   */
  it('devuelve «sin determinar» en vez de inventar español', () => {
    for (const valor of ['zz', 'xx', '', '   ', null, undefined, 'no-es-un-codigo']) {
      expect(codigoDeIdioma(valor), String(valor)).toBe(IDIOMA_DESCONOCIDO);
    }
    expect(IDIOMA_DESCONOCIDO).toBe('und');
  });

  it('devuelve siempre algo que la confirmación acepta', () => {
    // `resultadoDeConfirmacion` rechaza el resultado ENTERO si el idioma no
    // son tres letras minúsculas, y ese rechazo ocurre después de que la
    // pantalla de confirmación ya se vio.
    for (const valor of ['es', 'zz', 'spa', '', null, 'JA']) {
      expect(/^[a-z]{3}$/.test(codigoDeIdioma(valor)), String(valor)).toBe(true);
    }
  });
});

describe('codigoDeNombreDeIdioma', () => {
  /** Goodreads publica el nombre en inglés, no el código. */
  it('traduce los nombres que publica Goodreads', () => {
    expect(codigoDeNombreDeIdioma('Spanish; Castilian')).toBe('spa');
    expect(codigoDeNombreDeIdioma('English')).toBe('eng');
    expect(codigoDeNombreDeIdioma('Dutch; Flemish')).toBe('nld');
    expect(codigoDeNombreDeIdioma('Japanese')).toBe('jpn');
  });

  it('prueba todas las variantes separadas por punto y coma', () => {
    // La lista de la ISO no promete que la variante que conocemos vaya primera.
    expect(codigoDeNombreDeIdioma('Castilian; Spanish')).toBe('spa');
    expect(codigoDeNombreDeIdioma('Flemish; Dutch')).toBe('nld');
  });

  it('corta en la coma y en el paréntesis', () => {
    expect(codigoDeNombreDeIdioma('Greek, Modern (1453-)')).toBe('ell');
  });

  it('devuelve «sin determinar» para un nombre que no conoce', () => {
    for (const valor of ['Klingon', '', '   ', null, undefined]) {
      expect(codigoDeNombreDeIdioma(valor), String(valor)).toBe(IDIOMA_DESCONOCIDO);
    }
  });
});
