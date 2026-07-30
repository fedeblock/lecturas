import { test, expect, type Page } from '@playwright/test';

async function entrar(page: Page) {
  await page.goto('/entrar');
  await page.getByLabel('Email').fill('fede@ejemplo.com');
  await page.getByLabel('Contraseña').fill('secreto123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL('/');
}

/**
 * Un PNG real de 8×12 (vertical a propósito: el avatar se recorta a cuadrado, y
 * una imagen ya cuadrada no probaría el recorte). Va en base64 para no depender
 * de ningún fichero del repositorio.
 */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAMCAIAAADQ/GvKAAAACXBIWXMAAAPoAAAD6AG1e1Jr' +
  'AAAAFElEQVQYlWM4YaOBFTGMSmigBQEALApwgbGeoT0AAAAASUVORK5CYII=',
  'base64'
);

test('sin avatar se ven las iniciales, y no una silueta', async ({ page }) => {
  await entrar(page);
  await page.goto('/perfil');
  // El sistema no tiene iconos: el respaldo son las iniciales, como una edición
  // sin portada cae a su lomo.
  const iniciales = page.locator('.avatar.iniciales.cabecera');
  await expect(iniciales).toBeVisible();
  // La semilla llama «Fede» a esta cuenta: una sola palabra, una sola letra.
  await expect(iniciales).toHaveText('F');
});

test('se sube un avatar, se sirve, y se puede quitar', async ({ page }) => {
  await entrar(page);
  await page.goto('/perfil');

  await page.getByLabel('Imagen').setInputFiles({
    name: 'yo.png', mimeType: 'image/png', buffer: PNG
  });
  await page.getByRole('button', { name: 'Subir avatar' }).click();
  await expect(page.getByText('Avatar actualizado.')).toBeVisible();

  // Ya no hay iniciales: hay una imagen, y se sirve de verdad.
  await expect(page.locator('.avatar.iniciales.cabecera')).toHaveCount(0);
  const img = page.locator('img.avatar.cabecera');
  await expect(img).toBeVisible();

  const src = await img.getAttribute('src');
  const r = await page.request.get(src!);
  expect(r.status()).toBe(200);
  // Nunca se guardan los bytes recibidos: todo pasa por sharp y sale WebP, así
  // que un ejecutable renombrado a .png no sobrevive y el EXIF se descarta.
  expect(r.headers()['content-type']).toBe('image/webp');

  await page.getByRole('button', { name: 'Quitar el avatar' }).click();
  await expect(page.getByText('Vuelven tus iniciales')).toBeVisible();
  await expect(page.locator('.avatar.iniciales.cabecera')).toBeVisible();
});

test('un fichero que no es imagen se rechaza con un motivo', async ({ page }) => {
  await entrar(page);
  await page.goto('/perfil');

  await page.getByLabel('Imagen').setInputFiles({
    name: 'trampa.png', mimeType: 'image/png', buffer: Buffer.from('#!/bin/sh\necho hola\n')
  });
  await page.getByRole('button', { name: 'Subir avatar' }).click();
  await expect(page.getByText('Eso no parece una imagen.')).toBeVisible();
});

test('el avatar no se sirve sin sesión', async ({ page, browser }) => {
  await entrar(page);
  // Con sesión, una cuenta sin avatar da 404 —no 403—: cualquiera con sesión ve
  // el avatar de cualquier miembro, y eso es una decisión, no un descuido.
  const conSesion = await page.request.get('/avatar/1');
  expect([200, 404]).toContain(conSesion.status());

  // Sin sesión, `hooks.server.ts` manda a /entrar antes de que la ruta llegue a
  // devolver su propio 401. Hay que pedir sin seguir redirecciones: siguiéndolas
  // se llega a la pantalla de login con un 200 y la prueba pasaría sola.
  const anonimo = await browser.newContext();
  const r = await anonimo.request.get('/avatar/1', { maxRedirects: 0 });
  expect(r.status()).toBe(303);
  expect(r.headers()['location']).toBe('/entrar');
  expect(r.headers()['content-type']).not.toBe('image/webp');
  await anonimo.close();
});

test('el nombre y la bio se guardan y se ven donde importa', async ({ page }) => {
  await entrar(page);
  await page.goto('/perfil');

  await page.getByLabel('Sobre vos').fill('Leo de noche, con la persiana baja.');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('Datos guardados.')).toBeVisible();

  // La bio aparece en la lista de cuentas de administración.
  await page.goto('/admin/usuarios');
  await expect(page.getByText('«Leo de noche, con la persiana baja.»')).toBeVisible();
});

test('cambiar la contraseña exige la actual', async ({ page }) => {
  await entrar(page);
  await page.goto('/perfil');

  await page.getByLabel('Contraseña actual').fill('la-que-no-es');
  await page.getByLabel('Contraseña nueva').fill('otraclave99');
  await page.getByRole('button', { name: 'Cambiar la contraseña' }).click();
  await expect(page.getByText('La contraseña actual no coincide.')).toBeVisible();
});

test('desde el inicio se llega a la cuenta, y se puede cerrar sesión', async ({ page }) => {
  await entrar(page);
  await page.getByRole('link', { name: 'Tu cuenta' }).first().click();
  await expect(page).toHaveURL('/perfil');

  // /salir existía y ninguna pantalla lo enlazaba: era la única función del
  // producto sin ninguna forma de llegar.
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page).toHaveURL('/entrar');
});
