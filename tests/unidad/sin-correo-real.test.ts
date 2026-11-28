import { describe, expect, it } from 'vitest';
import { correoConfigurado } from '../../src/lib/server/correo';

/*
  El `.env` de quien desarrolla puede tener SMTP de verdad, y `npm test` corre en
  cada despliegue. Una prueba que se olvide de sustituir el envío mandaría correos
  reales: la configuración de la suite tiene que impedirlo, no la memoria de nadie.
*/
describe('la suite no puede enviar correo', () => {
  it('no ve ninguna configuración SMTP aunque el .env la tenga', () => {
    expect(correoConfigurado()).toBe(false);
  });
});
