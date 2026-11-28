import { describe, expect, it } from 'vitest';
import { crearLimitador } from '../../src/lib/server/auth/intentos';

describe('contador de intentos', () => {
  it('no crece sin fin: al llenarse olvida la clave más antigua', () => {
    const l = crearLimitador({ maximo: 1, ventanaMs: 60_000, claves: 3 });
    expect(l.intentar('a')).toBe(true);
    expect(l.intentar('a')).toBe(false);
    for (const k of ['b', 'c', 'd']) l.intentar(k);
    expect(l.intentar('d')).toBe(false);
    expect(l.intentar('a')).toBe(true);
  });
});
