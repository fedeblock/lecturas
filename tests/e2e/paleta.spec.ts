import { test, expect } from '@playwright/test';

/**
 * Fija los valores de las dos paletas, y sobre todo CUÁNDO se aplica cada una.
 *
 * Existe por dos cosas que se descubrieron midiendo y no razonando:
 *
 * 1. La noche se reafinó entera de carbón azul a carbón verde. Sin una prueba
 *    de valores, volver a un `--lino` azulado no rompe nada y nadie se enteraría
 *    hasta abrir la app de noche.
 *
 * 2. `no-preference` COINCIDE con `prefers-color-scheme: light`. El nivel 5 de
 *    Media Queries quitó el valor `no-preference` y define `light` como «prefiere
 *    claro O no expresó preferencia». O sea que poner la noche en `:root` y el
 *    día en la consulta —como pide el sistema de diseño— es una declaración de
 *    intención, no un cambio de comportamiento: nadie pasa de día a noche por
 *    eso. Lo único que cambiaría es un navegador tan viejo que no soporte la
 *    consulta, que recibiría la noche.
 *
 *    Playwright además emula `light` por defecto, así que una prueba que no
 *    declara `colorScheme` mide el ajuste de Playwright y no el producto.
 */

const leerTokens = (page: import('@playwright/test').Page) => page.evaluate(() => {
  const s = getComputedStyle(document.documentElement);
  return {
    lino: s.getPropertyValue('--lino').trim(),
    papel: s.getPropertyValue('--papel').trim(),
    tinta: s.getPropertyValue('--tinta').trim(),
    acento: s.getPropertyValue('--acento').trim(),
    elegido: s.getPropertyValue('--elegido').trim(),
    // El alias tiene que salir de --elegido y no de --tinta: de noche la tinta
    // plena sería un rectángulo blanco en una habitación oscura.
    elegidaFondo: s.getPropertyValue('--accion-elegida-fondo').trim(),
    esquema: s.colorScheme,
    fondo: getComputedStyle(document.body).backgroundColor
  };
});

const NOCHE = {
  lino: '#151814', papel: '#1e221c', tinta: '#ece9de', acento: '#cfa75a',
  elegido: '#3b4235', elegidaFondo: '#3b4235', esquema: 'dark',
  fondo: 'rgb(21, 24, 20)'
};

const DIA = {
  lino: '#e9eae2', papel: '#fafbf6', tinta: '#1a201b', acento: '#1f4a3a',
  elegido: '#1a201b', elegidaFondo: '#1a201b', esquema: 'light',
  fondo: 'rgb(233, 234, 226)'
};

test('con el sistema en oscuro sale la noche verde-carbón', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/entrar');
  expect(await leerTokens(page)).toMatchObject(NOCHE);
});

test('con el sistema en claro sale el día', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/entrar');
  expect(await leerTokens(page)).toMatchObject(DIA);
});

test('sin preferencia sale el día, porque light también significa eso', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'no-preference' });
  await page.goto('/entrar');
  expect(await leerTokens(page)).toMatchObject(DIA);
});

test('los escapes data-tema fuerzan un tema en un subárbol', async ({ page }) => {
  // La maqueta del sistema los usa para mostrar los dos temas en una página, y
  // los alias se declaran en `:root, [data-tema]` justo para esto: la
  // sustitución de var() ocurre en el elemento que declara, así que sin
  // repetirlos en el escape, cambiar --acento no movería --accion-elegida-fondo.
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/entrar');

  const forzado = await page.evaluate(() => {
    const caja = document.createElement('div');
    caja.setAttribute('data-tema', 'dia');
    document.body.append(caja);
    const s = getComputedStyle(caja);
    return {
      lino: s.getPropertyValue('--lino').trim(),
      elegidaFondo: s.getPropertyValue('--accion-elegida-fondo').trim()
    };
  });

  expect(forzado.lino).toBe('#e9eae2');
  expect(forzado.elegidaFondo).toBe('#1a201b');
});
