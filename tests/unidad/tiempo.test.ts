import { describe, it, expect } from 'vitest';
import { diasEntre, haceCuanto } from '../../src/lib/tiempo';
import { overwriteGetLocale } from '../../src/lib/paraglide/runtime.js';

const DIA = 24 * 60 * 60 * 1000;
const base = new Date('2026-03-01T10:00:00Z');
const mas = (dias: number, horas = 0) =>
  new Date(base.getTime() + dias * DIA + horas * 3600_000);

describe('diasEntre', () => {
  it('cuenta días ENTEROS, no los redondea', () => {
    // El caso que rompía: prestado y devuelto el mismo día. La tabla de préstamos
    // hacía `Math.max(1, Math.round(…))` y decía «1 d»; la ficha, `Math.floor` y
    // decía «0 días». El mismo préstamo, dos números.
    expect(diasEntre(base, mas(0, 8))).toBe(0);
    expect(diasEntre(base, mas(0, 23))).toBe(0);
    expect(diasEntre(base, mas(1))).toBe(1);
    // 1 día y 20 horas es 1 día cumplido, no 2: «lleva 2 días» sería mentira.
    expect(diasEntre(base, mas(1, 20))).toBe(1);
  });

  it('una devolución anterior al préstamo da 0, no un negativo', () => {
    expect(diasEntre(base, mas(-5))).toBe(0);
  });

  it('sin `hasta` cuenta hasta ahora', () => {
    const hace3 = new Date(Date.now() - 3 * DIA - 3600_000);
    expect(diasEntre(hace3)).toBe(3);
  });
});

describe('haceCuanto', () => {
  it('nunca dice «hace más de 0 años»', () => {
    // El defecto: `Math.round(345 / 30)` es 12, así que la guarda `meses < 12`
    // fallaba y se caía a la rama de años, donde `Math.floor(345 / 365)` es 0.
    // La ventana entera —de 345 a 364 días— decía «hace más de 0 años», y se veía
    // arriba de la lista de préstamos abiertos, que va del más viejo primero.
    for (let dias = 300; dias <= 400; dias++) {
      expect(haceCuanto(dias), `con ${dias} días`).not.toContain('de 0 años');
    }
  });

  it('la frontera exacta de la ventana que fallaba', () => {
    expect(haceCuanto(344)).toBe('hace 11 meses');
    expect(haceCuanto(345)).toBe('hace 12 meses');
    expect(haceCuanto(364)).toBe('hace 12 meses');
    expect(haceCuanto(365)).toBe('hace más de 1 año');
    expect(haceCuanto(730)).toBe('hace más de 2 años');
  });

  it('en inglés, las mismas fronteras y las formas del inglés', () => {
    /*
      El singular y el plural ya no los escribe `tiempo.ts`: los eligen las
      variantes del mensaje con `Intl.PluralRules`. Lo que SIGUE decidiendo esta
      función es la aritmética —dónde cae el corte entre días, meses y años— y
      eso tiene que ser idéntico en los dos idiomas.

      Se comprueban las mismas fronteras que arriba, que es lo que demuestra que
      la lógica quedó del lado correcto de la mudanza.
    */
    overwriteGetLocale(() => 'en');
    try {
      expect(haceCuanto(0)).toBe('today');
      expect(haceCuanto(1)).toBe('1 day ago');
      expect(haceCuanto(2)).toBe('2 days ago');
      expect(haceCuanto(30)).toBe('30 days ago');
      expect(haceCuanto(31)).toBe('1 month ago');
      expect(haceCuanto(344)).toBe('11 months ago');
      expect(haceCuanto(345)).toBe('12 months ago');
      expect(haceCuanto(365)).toBe('over 1 year ago');
      expect(haceCuanto(730)).toBe('over 2 years ago');
    } finally {
      overwriteGetLocale(() => 'es');
    }
  });

  it('los tramos cortos, con singular y plural escritos', () => {
    expect(haceCuanto(0)).toBe('hoy');
    expect(haceCuanto(1)).toBe('hace 1 día');
    expect(haceCuanto(2)).toBe('hace 2 días');
    expect(haceCuanto(30)).toBe('hace 30 días');
    expect(haceCuanto(31)).toBe('hace 1 mes');
    expect(haceCuanto(60)).toBe('hace 2 meses');
  });

  it('ninguna frase queda en singular con un número que no es 1', () => {
    // «1 días» y «hace 2 día» son el error que la escritura a mano evita; que no
    // reaparezca al retocar los tramos es lo que fija esta prueba.
    for (let dias = 0; dias <= 1200; dias++) {
      const frase = haceCuanto(dias);
      if (/\b1 (día|mes|año)\b/.test(frase)) continue;
      expect(frase, `con ${dias} días`).not.toMatch(/\b(\d+) (día|mes|año)\b/);
    }
  });
});
