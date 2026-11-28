import { afterEach, describe, expect, it, vi } from 'vitest';
import { crearLimitador } from '../../src/lib/server/auth/intentos';

const MINUTO = 60_000;

describe('contador de intentos lleno', () => {
  afterEach(() => vi.useRealTimers());

  it('llenarlo con claves inventadas no libera una cuenta bloqueada', () => {
    const l = crearLimitador({ maximo: 2, ventanaMs: MINUTO, claves: 3 });
    l.intentar('victima');
    l.intentar('victima');
    for (let i = 0; i < 20; i++) l.intentar(`inventada-${i}`);
    expect(l.intentar('victima')).toBe(false);
  });

  it('para hacer sitio olvida primero la clave con menos intentos', () => {
    const l = crearLimitador({ maximo: 5, ventanaMs: MINUTO, claves: 3 });
    for (let i = 0; i < 3; i++) l.intentar('insistente');
    l.intentar('b');
    l.intentar('c');
    l.intentar('d');
    expect([l.intentar('insistente'), l.intentar('insistente'), l.intentar('insistente')])
      .toEqual([true, true, false]);
  });

  it('si todas están bloqueadas rechaza las nuevas hasta que venzan', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const l = crearLimitador({ maximo: 1, ventanaMs: MINUTO, claves: 2 });
    l.intentar('a');
    l.intentar('b');
    expect(l.intentar('c')).toBe(false);
    vi.setSystemTime(Date.now() + MINUTO + 1);
    expect(l.intentar('c')).toBe(true);
  });
});
