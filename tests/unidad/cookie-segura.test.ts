import { afterEach, describe, expect, it } from 'vitest';
import { cookieSegura } from '../../src/lib/server/auth/session';

/**
 * La regla es el esquema de `ORIGIN`, no `NODE_ENV`.
 *
 * Con la regla vieja (`NODE_ENV === 'production'`) una instancia servida por
 * HTTP plano marcaba la cookie de sesión como `Secure`, el navegador la
 * descartaba, y el login fallaba de la forma más confusa posible: el POST
 * devolvía 200, la sesión se creaba en la base, y la pantalla volvía a
 * `/entrar` sin ningún mensaje de error. Pasó de verdad en la prueba de
 * despliegue en `servidor`.
 */
describe('cookieSegura', () => {
  const original = { ORIGIN: process.env.ORIGIN, NODE_ENV: process.env.NODE_ENV };

  afterEach(() => {
    for (const [clave, valor] of Object.entries(original)) {
      if (valor === undefined) delete process.env[clave];
      else process.env[clave] = valor;
    }
  });

  it('con ORIGIN https va Secure', () => {
    process.env.ORIGIN = 'https://libros.ejemplo.com';
    process.env.NODE_ENV = 'production';
    expect(cookieSegura()).toBe(true);
  });

  it('con ORIGIN http NO va Secure, aunque NODE_ENV sea production', () => {
    process.env.ORIGIN = 'http://servidor:3000';
    process.env.NODE_ENV = 'production';
    expect(cookieSegura()).toBe(false);
  });

  it('localhost por http tampoco la necesita', () => {
    process.env.ORIGIN = 'http://localhost:3000';
    expect(cookieSegura()).toBe(false);
  });

  it('sin ORIGIN se cae a NODE_ENV, como el servidor de desarrollo', () => {
    delete process.env.ORIGIN;

    process.env.NODE_ENV = 'development';
    expect(cookieSegura()).toBe(false);

    process.env.NODE_ENV = 'production';
    expect(cookieSegura()).toBe(true);
  });
});
