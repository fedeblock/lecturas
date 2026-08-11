import { describe, it, expect, afterEach } from 'vitest';
import { FACETAS } from '../../src/lib/server/explorar/facetas';
import { overwriteGetLocale } from '../../src/lib/paraglide/runtime.js';

/**
 * El texto de las facetas sigue al idioma del pedido, y no al del primero.
 *
 * `FACETAS` es una constante de módulo: su array se construye UNA vez, cuando
 * el primer pedido importa el archivo. Si los rótulos fueran cadenas puestas
 * ahí, el idioma de ese primer pedido quedaría clavado para todos los demás.
 *
 * Que sean getters es lo que lo evita, y esta prueba es la única forma de
 * demostrarlo: el módulo se importa UNA SOLA VEZ acá arriba y se lee dos veces
 * con idiomas distintos. Si alguien los volviera cadenas, `svelte-check` no
 * diría nada —el tipo sigue siendo `string`— y esto se pondría rojo.
 */
describe('los rótulos de las facetas', () => {
  afterEach(() => overwriteGetLocale(() => 'es'));

  const rotulos = () =>
    Object.fromEntries(FACETAS.map((f) => [f.clave, f.rotuloCorto]));

  it('cambian de idioma sin volver a importar el módulo', () => {
    overwriteGetLocale(() => 'es');
    expect(rotulos().autor).toBe('Autor');
    expect(rotulos().localizacion).toBe('Dónde está');

    overwriteGetLocale(() => 'en');
    expect(rotulos().autor).toBe('Author');
    expect(rotulos().localizacion).toBe('Where it is');

    overwriteGetLocale(() => 'es');
    expect(rotulos().autor).toBe('Autor');
  });

  it('las siete tienen rótulo, rótulo corto y plural en los dos idiomas', () => {
    for (const idioma of ['es', 'en'] as const) {
      overwriteGetLocale(() => idioma);
      for (const f of FACETAS) {
        expect(f.rotulo, `${f.clave}/${idioma}`).toBeTruthy();
        expect(f.rotuloCorto, `${f.clave}/${idioma}`).toBeTruthy();
        expect(f.plural, `${f.clave}/${idioma}`).toBeTruthy();
      }
    }
  });

  it('el plural no es el rótulo con una «s» pegada', () => {
    // El comentario del tipo lo dice y conviene fijarlo: «autors» y
    // «editorials» son lo que sale de derivarlo, y son las dos que se ven.
    overwriteGetLocale(() => 'es');
    const porClave = Object.fromEntries(FACETAS.map((f) => [f.clave, f]));
    expect(porClave.autor!.plural).toBe('autores');
    expect(porClave.editorial!.plural).toBe('editoriales');
  });
});
