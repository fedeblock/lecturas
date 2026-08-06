import { describe, it, expect } from 'vitest';
import {
  tandaValida, TANDA_MINIMA, TANDA_MAXIMA, TANDA_POR_DEFECTO
} from '../../src/lib/tanda-indexacion';

/**
 * El tamaño de tanda viene de un formulario, así que es entrada del cliente: los
 * `min`/`max` del campo guían a quien usa la pantalla y no protegen de nada.
 *
 * Lo que se acota no es un capricho: cada edición son hasta cuatro llamadas de
 * embedding contra un tercero, y esto corre DENTRO de la petición HTTP. Pedir
 * mil dejaría la pantalla colgada y se comería el plazo de reserva de la cola.
 */
describe('tandaValida', () => {
  it('deja pasar un número dentro del rango', () => {
    expect(tandaValida('25')).toBe(25);
    expect(tandaValida(String(TANDA_MINIMA))).toBe(TANDA_MINIMA);
    expect(tandaValida(String(TANDA_MAXIMA))).toBe(TANDA_MAXIMA);
  });

  it('acota por arriba y por abajo en vez de rechazar', () => {
    // Acotar y no fallar: un valor fuera de rango es alguien probando con la
    // consola, no un error que merezca una frase en pantalla.
    expect(tandaValida('100000')).toBe(TANDA_MAXIMA);
    expect(tandaValida('0')).toBe(TANDA_MINIMA);
    expect(tandaValida('-5')).toBe(TANDA_MINIMA);
  });

  it.each([null, '', 'diez', '10.5', 'NaN', 'Infinity'])(
    'lo que no es un entero (%s) cae al valor por defecto',
    (malo) => {
      expect(tandaValida(malo)).toBe(TANDA_POR_DEFECTO);
    }
  );

  it('el valor por defecto está dentro del rango', () => {
    expect(TANDA_POR_DEFECTO).toBeGreaterThanOrEqual(TANDA_MINIMA);
    expect(TANDA_POR_DEFECTO).toBeLessThanOrEqual(TANDA_MAXIMA);
  });
});
