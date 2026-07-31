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

/**
 * El tema como preferencia de la cuenta.
 *
 * Las cuatro pruebas de arriba fijan qué pasa con `sistema`, que es el valor por
 * defecto. Estas fijan el TERCER camino, el que antes no existía: una paleta
 * elegida a mano, que tiene que ganarle al ajuste del sistema operativo en las
 * dos direcciones — y emitida por el servidor, no resuelta en el cliente.
 */
/**
 * El control con palabras vive en `main`; el riel tiene el de iconos, con los
 * mismos nombres accesibles. Sin acotar a `main`, el localizador encuentra los
 * dos y Playwright aborta por ambigüedad.
 */
const control = (page: import('@playwright/test').Page, nombre: string) =>
  page.locator('main').getByRole('button', { name: nombre });

/**
 * Este fichero entra con su PROPIA cuenta, no con la de Fede.
 *
 * `usuario.tema` es una preferencia de la CUENTA, y acá se cambia. Playwright
 * paraleliza por fichero sobre una sola base, así que dos ficheros que cambian el
 * tema de la misma cuenta se pisan: se vio fallar «siempre claro» con
 * `aria-pressed="false"` porque el otro fichero había dejado «noche» entre el POST y
 * la aserción. No es un defecto del producto ni algo que se arregle esperando más —
 * es estado compartido y mutable.
 *
 * La cuenta la siembra `sembrar.ts`, con el mismo rol y la misma localización que
 * Fede: lo único distinto es de quién es la fila que se escribe.
 */
async function entrar(page: import('@playwright/test').Page) {
  await page.goto('/entrar');
  await page.getByLabel('Email').fill('paleta@ejemplo.com');
  await page.getByLabel('Contraseña').fill('secreto123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  // 15 s y no los 5 por defecto: la suite corre ocho contextos de navegador contra
  // UN proceso de Node —que además está redimensionando avatares con sharp y
  // hablando con Postgres—, así que un login puede tardar más que en aislamiento.
  // Cinco segundos hacían fallar el login con «se quedó en /entrar» y eso apunta a
  // credenciales, que es donde se pierde el tiempo buscando: el login se midió y
  // tarda 0,05 s en frío contra un servidor recién arrancado.
  await expect(page).toHaveURL('/', { timeout: 15_000 });
}

const temaDeHtml = (page: import('@playwright/test').Page) =>
  page.evaluate(() => document.documentElement.getAttribute('data-tema'));

test('«siempre oscuro» gana aunque el sistema pida claro', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await entrar(page);
  await page.goto('/perfil');
  await control(page, 'Siempre oscuro').click();
  await expect(page).toHaveURL('/perfil');
  await expect(control(page, 'Siempre oscuro')).toHaveAttribute('aria-pressed', 'true');

  expect(await temaDeHtml(page)).toBe('noche');
  expect(await leerTokens(page)).toMatchObject(NOCHE);

  // Y sobrevive a una carga entera: lo emite el servidor en el `<html>`, así que
  // no hay un destello de la paleta equivocada. Si esto se resolviera en el
  // cliente, el atributo no estaría en el HTML que llega.
  await page.goto('/');
  expect(await temaDeHtml(page)).toBe('noche');
  expect(await leerTokens(page)).toMatchObject(NOCHE);
});

test('«siempre claro» gana aunque el sistema pida oscuro', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await entrar(page);
  await page.goto('/perfil');
  await control(page, 'Siempre claro').click();
  await expect(page).toHaveURL('/perfil');
  await expect(control(page, 'Siempre claro')).toHaveAttribute('aria-pressed', 'true');

  expect(await temaDeHtml(page)).toBe('dia');
  expect(await leerTokens(page)).toMatchObject(DIA);
});

test('«como el sistema» no emite el atributo y devuelve el mando al sistema', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await entrar(page);
  await page.goto('/perfil');

  await control(page, 'Siempre claro').click();
  await expect(page).toHaveURL('/perfil');
  expect(await temaDeHtml(page)).toBe('dia');

  await control(page, 'Como el sistema').click();
  await expect(page).toHaveURL('/perfil');
  await expect(control(page, 'Como el sistema')).toHaveAttribute('aria-pressed', 'true');

  // NO se emite `data-tema="sistema"`: el CSS declara escapes para 'dia' y
  // 'noche', y `[data-tema]` a secas solo redeclara los alias — dejaría la página
  // con la paleta de `:root` y sin forma de volver al sistema.
  expect(await temaDeHtml(page)).toBeNull();
  expect(await leerTokens(page)).toMatchObject(NOCHE);   // el sistema pide oscuro
});
