import { describe, it, expect, afterEach } from 'vitest';
import { cifra, fecha, etiquetaLocal } from '../../src/lib/formatos';
import { nombreDeIdioma } from '../../src/lib/idiomas';
import { overwriteGetLocale } from '../../src/lib/paraglide/runtime.js';

const en = (idioma: 'es' | 'en') => overwriteGetLocale(() => idioma);
afterEach(() => en('es'));

describe('los formatos', () => {
  it('el castellano de esta casa es el rioplatense, no el de España', () => {
    // `es-AR` y no `es`: la etiqueta elige variante, y de ella dependen el punto
    // de miles y cómo se escribe una fecha larga.
    en('es');
    expect(etiquetaLocal()).toBe('es-AR');
    en('en');
    expect(etiquetaLocal()).toBe('en-US');
  });

  it('el separador de miles cambia con el idioma', () => {
    en('es');
    expect(cifra(1846)).toBe('1.846');
    en('en');
    expect(cifra(1846)).toBe('1,846');
  });

  it('las fechas también', () => {
    const d = new Date('2026-08-10T12:00:00Z');
    const opciones = { day: 'numeric', month: 'long', timeZone: 'UTC' } as const;

    en('es');
    expect(fecha(d, opciones)).toBe('10 de agosto');
    en('en');
    expect(fecha(d, opciones)).toBe('August 10');
  });
});

describe('los nombres de idioma del catálogo', () => {
  it('siguen al idioma de la interfaz', () => {
    en('es');
    expect(nombreDeIdioma('spa')).toBe('Español');
    expect(nombreDeIdioma('eng')).toBe('Inglés');
    en('en');
    expect(nombreDeIdioma('spa')).toBe('Spanish');
    expect(nombreDeIdioma('eng')).toBe('English');
  });

  it('las dos variantes ISO del mismo idioma dan el mismo nombre', () => {
    // `fre`/`fra` y `ger`/`deu` son la bibliográfica y la terminológica, y las
    // dos llegan de proveedores distintos. Es la razón por la que esto no usa
    // `Intl.DisplayNames`, que resolvería unas y otras no.
    en('en');
    expect(nombreDeIdioma('fre')).toBe(nombreDeIdioma('fra'));
    expect(nombreDeIdioma('ger')).toBe(nombreDeIdioma('deu'));
  });

  it('un código sin mapear se muestra crudo, no se inventa', () => {
    en('en');
    expect(nombreDeIdioma('xyz')).toBe('xyz');
  });

  it('«sin determinar» se traduce, porque es interfaz y no un código', () => {
    en('es');
    expect(nombreDeIdioma('und')).toBe('Sin determinar');
    en('en');
    expect(nombreDeIdioma('und')).toBe('Not determined');
  });
});
