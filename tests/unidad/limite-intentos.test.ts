import { describe, expect, it } from 'vitest';
import { crearControlDeAcceso } from '../../src/lib/server/auth/intentos';

const control = () => crearControlDeAcceso({ maximo: 2, ventanaMs: 60_000, sinCuenta: 3 });

/** Muchos emails inventados, cada uno hasta quedar bloqueado. */
function inundar(c: ReturnType<typeof control>) {
  for (let i = 0; i < 20; i++) {
    c.intentar(`inventado-${i}`, false);
    c.intentar(`inventado-${i}`, false);
  }
}

describe('contra una inundación de emails inventados', () => {
  it('una cuenta bloqueada sigue bloqueada', () => {
    const c = control();
    c.intentar('victima', true);
    c.intentar('victima', true);
    inundar(c);
    expect(c.intentar('victima', true)).toBe(false);
  });

  it('las demás personas pueden seguir entrando', () => {
    const c = control();
    inundar(c);
    expect(c.intentar('otra-persona', true)).toBe(true);
    expect(c.intentar('uno-nuevo', false)).toBe(true);
  });

  it('lo guardado de emails sin cuenta tiene tope: se olvida el más antiguo', () => {
    const c = control();
    c.intentar('antiguo', false);
    c.intentar('antiguo', false);
    expect(c.intentar('antiguo', false)).toBe(false);
    inundar(c);
    expect(c.intentar('antiguo', false)).toBe(true);
  });
});
