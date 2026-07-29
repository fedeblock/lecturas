import { describe, expect, it } from 'vitest';
import {
  estaFresca, proximoIntentoTrasError
} from '../../src/lib/server/goodreads/recepcion';

const AHORA = new Date('2026-07-29T12:00:00Z');
const HACE = (dias: number) => new Date(AHORA.getTime() - dias * 24 * 60 * 60 * 1000);

describe('estaFresca', () => {
  it('un ok dura 30 días', () => {
    expect(estaFresca({ estado: 'ok', consultado: HACE(29), proximoIntento: HACE(29) }, AHORA)).toBe(true);
    expect(estaFresca({ estado: 'ok', consultado: HACE(31), proximoIntento: HACE(31) }, AHORA)).toBe(false);
  });

  it('un sin-coincidencia dura 7 días', () => {
    expect(estaFresca({ estado: 'sin-coincidencia', consultado: HACE(6), proximoIntento: HACE(6) }, AHORA)).toBe(true);
    expect(estaFresca({ estado: 'sin-coincidencia', consultado: HACE(8), proximoIntento: HACE(8) }, AHORA)).toBe(false);
  });

  it('un error respeta su proximoIntento, no un plazo fijo', () => {
    const dentroDeUnaHora = new Date(AHORA.getTime() + 60 * 60 * 1000);
    expect(estaFresca({ estado: 'error', consultado: HACE(0), proximoIntento: dentroDeUnaHora }, AHORA)).toBe(true);

    const haceUnaHora = new Date(AHORA.getTime() - 60 * 60 * 1000);
    expect(estaFresca({ estado: 'error', consultado: HACE(0), proximoIntento: haceUnaHora }, AHORA)).toBe(false);
  });
});

describe('proximoIntentoTrasError', () => {
  it('crece con los intentos y se corta a 24 horas, igual que trabajos.ts', () => {
    const hora = 60 * 60 * 1000;
    expect(proximoIntentoTrasError(0, AHORA).getTime() - AHORA.getTime()).toBe(hora);
    expect(proximoIntentoTrasError(1, AHORA).getTime() - AHORA.getTime()).toBe(2 * hora);
    expect(proximoIntentoTrasError(5, AHORA).getTime() - AHORA.getTime()).toBe(6 * hora);
    expect(proximoIntentoTrasError(50, AHORA).getTime() - AHORA.getTime()).toBe(24 * hora);
  });
});
