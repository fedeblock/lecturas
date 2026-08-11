import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../../src/lib/server/db';
import { localizacion, usuario } from '../../src/lib/server/db/schema';
import { limpiarTablas } from '../ayudas/db';
import { anotarIdioma } from '../../src/lib/server/idioma';
import { extractLocaleFromRequestAsync } from '../../src/lib/paraglide/runtime.js';

/**
 * La cadena de estrategias, ejercitada de punta a punta.
 *
 * Prueba el MECANISMO, no los textos: qué idioma sale para cada combinación de
 * columna y cabecera. Los textos los cubre la suite de cada pantalla.
 *
 * `extractLocaleFromRequestAsync` es la misma función que `paraglideMiddleware`
 * llama por dentro —vía `shouldRedirect`— y recibe el mismo `Request` que le
 * pasa el `handle`. Probarla directamente evita levantar un servidor y sigue
 * cubriendo el eslabón que importa.
 */
describe('el idioma de la interfaz', () => {
  let idCasa: number;

  beforeEach(async () => {
    await limpiarTablas();
    const [casa] = await db.insert(localizacion).values({ nombre: 'Casa' }).returning();
    idCasa = casa!.id;
  });

  const pedido = (aceptaIdioma: string) =>
    new Request('http://localhost/', { headers: { 'Accept-Language': aceptaIdioma } });

  async function cuenta(idioma: 'es' | 'en' | null) {
    const [u] = await db.insert(usuario).values({
      nombre: 'Fede', email: 'f@e.com', hashPassword: 'x', localizacionId: idCasa, idioma
    }).returning();
    return u!;
  }

  /**
   * EL CASO QUE IMPORTA, y el motivo por el que la cabecera dice `es-AR`.
   *
   * La columna y el navegador se CONTRADICEN a propósito. Si el `WeakMap` de
   * `server/idioma.ts` fallara —porque el middleware empezara a clonar el
   * `Request` antes de consultar las estrategias, por ejemplo— la cadena caería
   * en silencio a `preferredLanguage` y devolvería `es`. La app seguiría
   * andando y el error solo se vería para quien eligió un idioma distinto al de
   * su navegador, que es justo el caso que nadie prueba a mano.
   *
   * Con la cabecera en `en-US` esta prueba pasaría igual con el WeakMap roto, y
   * no diría nada.
   */
  it('la columna le gana al navegador cuando se contradicen', async () => {
    const u = await cuenta('en');
    const req = pedido('es-AR,es;q=0.9');
    anotarIdioma(req, u.idioma);

    expect(await extractLocaleFromRequestAsync(req)).toBe('en');
  });

  it('sin columna, decide el navegador', async () => {
    const u = await cuenta(null);
    const req = pedido('en-US,en;q=0.9');
    anotarIdioma(req, u.idioma);

    expect(await extractLocaleFromRequestAsync(req)).toBe('en');
  });

  it('sin columna y sin cabecera conocida, cae en castellano', async () => {
    const u = await cuenta(null);
    const req = pedido('fr-FR,fr;q=0.9');
    anotarIdioma(req, u.idioma);

    expect(await extractLocaleFromRequestAsync(req)).toBe('es');
  });

  /**
   * `/entrar` es la única ruta pública: ahí no hay cuenta y nadie anota nada.
   * Se prueba sin llamar a `anotarIdioma`, que es exactamente lo que hace el
   * `handle` cuando `locals.usuario` es nulo.
   */
  it('sin sesión, decide el navegador', async () => {
    expect(await extractLocaleFromRequestAsync(pedido('en-GB,en;q=0.9'))).toBe('en');
  });

  it('cada pedido lleva su propio idioma', async () => {
    const enIngles = pedido('es-AR');
    const enCastellano = pedido('es-AR');
    anotarIdioma(enIngles, 'en');
    anotarIdioma(enCastellano, null);

    expect(await extractLocaleFromRequestAsync(enIngles)).toBe('en');
    expect(await extractLocaleFromRequestAsync(enCastellano)).toBe('es');
  });
});
