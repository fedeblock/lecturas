import { test, expect, type Page } from '@playwright/test';

async function entrar(page: Page) {
  await page.goto('/entrar');
  await page.getByLabel('Email').fill('fede@ejemplo.com');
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

test('cambiar el avatar cambia la URL, o el navegador sigue mostrando el viejo', async ({ page }) => {
  // El endpoint responde `cache-control: private, max-age=3600` sobre `/avatar/{id}`,
  // que es una URL estable. El nombre del fichero cambia en cada subida, la URL no,
  // así que el navegador servía la foto vieja de su caché —hasta una hora— mientras
  // la pantalla decía «Avatar actualizado.». La asimetría era lo peor: «quitar» sí
  // surtía efecto al instante, porque ahí cambia el elemento.
  await entrar(page);
  await page.goto('/perfil');

  const img = page.locator('img.avatar.cabecera');

  await page.getByLabel('Imagen').setInputFiles({
    name: 'una.png', mimeType: 'image/png', buffer: PNG
  });
  await page.getByRole('button', { name: 'Subir avatar' }).click();
  await expect(page.getByText('Avatar actualizado.')).toBeVisible();
  const primera = await img.getAttribute('src');

  // La URL lleva una versión, y es el nombre del fichero: lo único que cambia en
  // cada subida sin agregar nada al modelo.
  expect(primera, 'la URL del avatar no lleva versión').toMatch(/^\/avatar\/\d+\?v=.+/);

  await page.getByLabel('Imagen').setInputFiles({
    name: 'otra.png', mimeType: 'image/png', buffer: PNG
  });
  await page.getByRole('button', { name: 'Subir avatar' }).click();

  // Se espera el CAMBIO DE `src`, no el cartel: «Avatar actualizado.» ya está en
  // pantalla desde la subida anterior, así que esperarlo no espera nada y se leía el
  // src viejo. Es el mismo tipo de trampa que el `<details>` que sigue abierto.
  await expect(img, 'la URL no cambió al cambiar la foto')
    .not.toHaveAttribute('src', primera!);
  const segunda = await img.getAttribute('src');
  // Y sigue sirviendo: la versión es cosmética para el servidor, que la ignora.
  expect((await page.request.get(segunda!)).status()).toBe(200);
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

test('un miembro ve el avatar de otra persona', async ({ page, browser }) => {
  // Es la decisión que el docblock de `avatarDe` declara y que ninguna prueba
  // tocaba: solo se había probado pedir el propio y pedirlo sin sesión. Un
  // avatar es cómo se reconoce a alguien en un préstamo o al pie de una lista
  // compartida, así que cualquiera con sesión ve el de cualquiera.
  await entrar(page);
  await page.goto('/perfil');
  await page.getByLabel('Imagen').setInputFiles({
    name: 'yo.png', mimeType: 'image/png', buffer: PNG
  });
  await page.getByRole('button', { name: 'Subir avatar' }).click();
  await expect(page.getByText('Avatar actualizado.')).toBeVisible();

  const mio = (await page.locator('img.avatar.cabecera').getAttribute('src'))!;

  // Una cuenta que NO es admin, creada para esto.
  await page.goto('/admin/usuarios');
  const alta = page.getByRole('form', { name: 'Dar de alta una cuenta' });
  await alta.getByLabel('Nombre').fill('Vecina');
  await alta.getByLabel('Email').fill('vecina@ejemplo.com');
  await alta.getByLabel('Contraseña inicial').fill('secreto123');
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page.getByText('Cuenta creada para Vecina.')).toBeVisible();

  const deVecina = await browser.newContext();
  const vecina = await deVecina.newPage();
  await vecina.goto('/entrar');
  await vecina.getByLabel('Email').fill('vecina@ejemplo.com');
  await vecina.getByLabel('Contraseña').fill('secreto123');
  await vecina.getByRole('button', { name: 'Entrar' }).click();
  await expect(vecina).toHaveURL('/');

  const r = await vecina.request.get(mio);
  expect(r.status()).toBe(200);
  expect(r.headers()['content-type']).toBe('image/webp');

  // Y no por ser admin: Vecina es miembro y no llega a la administración.
  const adm = await vecina.request.get('/admin', { maxRedirects: 0 });
  expect(adm.status()).toBe(403);

  await deVecina.close();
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

test('subir un avatar no pisa la bio a medio escribir', async ({ page }) => {
  // `use:enhance` recarga los datos de la página tras CUALQUIER acción. Con la
  // bio copiada desde `perfil.bio` en un `$effect`, ese efecto se volvía a
  // ejecutar y pisaba lo que la persona estaba escribiendo.
  await entrar(page);
  await page.goto('/perfil');

  await page.getByLabel('Sobre vos').fill('Primera versión.');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('Datos guardados.')).toBeVisible();

  // Se escribe algo nuevo SIN guardar, y se sube un avatar.
  await page.getByLabel('Sobre vos').fill('Segunda versión, sin guardar.');
  await page.getByLabel('Imagen').setInputFiles({
    name: 'yo.png', mimeType: 'image/png', buffer: PNG
  });
  await page.getByRole('button', { name: 'Subir avatar' }).click();
  await expect(page.getByText('Avatar actualizado.')).toBeVisible();

  // Lo escrito sigue ahí.
  await expect(page.getByLabel('Sobre vos')).toHaveValue('Segunda versión, sin guardar.');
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

test('las preferencias de cuenta muestran todas las opciones sin deslizar a 320px', async ({ page }) => {
  await entrar(page);
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/perfil');

  for (const nombre of ['Tema', 'Idioma']) {
    const selector = page.getByRole('navigation', { name: nombre, exact: true });
    await expect(selector).toBeVisible();
    const medidas = await selector.evaluate((n) => ({ ancho: n.clientWidth, contenido: n.scrollWidth }));
    expect(medidas.contenido, `${nombre} esconde opciones fuera del renglón`).toBeLessThanOrEqual(medidas.ancho + 1);
  }
});
