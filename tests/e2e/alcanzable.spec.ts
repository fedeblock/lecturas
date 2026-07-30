import { test, expect, type Page } from '@playwright/test';

async function entrar(page: Page) {
  await page.goto('/entrar');
  await page.getByLabel('Email').fill('fede@ejemplo.com');
  await page.getByLabel('Contraseña').fill('secreto123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL('/');
}

/**
 * Ninguna pantalla construida puede quedar sin forma de llegar EN UN TELÉFONO.
 *
 * Es la regla que hizo falta escribir: los `secundarios` del riel están ocultos
 * por debajo de 60rem, así que colgar algo solo de ahí lo borra del móvil. Pasó
 * con «Sitios» —existía, estaba enlazado en el riel, y en un teléfono no había
 * ninguna manera de abrirlo—.
 *
 * La guía gráfica manda en la ESTÉTICA, no en qué existe: si el sistema de diseño
 * no menciona un enlace, se incorpora con su lenguaje visual, no se elimina.
 *
 * Esta prueba recorre los enlaces VISIBLES a 390px partiendo del inicio, un nivel,
 * y exige que cada destino del producto aparezca. Cuando se agregue una pantalla
 * nueva, esto falla hasta que tenga por dónde entrarse.
 */
const DESTINOS = [
  '/buscar', '/explorar/etiqueta', '/lecturas', '/listas', '/prestamos',
  '/obra/nueva', '/escanear', '/sitios', '/perfil', '/admin'
];

test('todo destino del producto se alcanza desde el inicio en un teléfono', async ({ page }) => {
  await entrar(page);
  await page.setViewportSize({ width: 390, height: 800 });

  const visibles = await page.locator('a').evaluateAll((ns) =>
    ns
      .filter((n) => (n as HTMLElement).offsetParent !== null)
      .map((n) => n.getAttribute('href') ?? '')
  );

  const faltan = DESTINOS.filter((d) => !visibles.some((h) => h === d || h.startsWith(`${d}?`)));
  expect(faltan, `sin forma de llegar desde el inicio a 390px: ${faltan.join(', ')}`).toEqual([]);
});

test('el enlace a Sitios del inicio abre la pantalla de verdad', async ({ page }) => {
  // Que el href exista no alcanza: la ruta se renombró de /ubicaciones a /sitios
  // y un enlace al nombre viejo daría 404 sin que la prueba de arriba lo notara.
  await entrar(page);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.getByRole('link', { name: /^Sitios:/ }).click();
  await expect(page).toHaveURL('/sitios');
  await expect(page.getByRole('heading', { name: 'Sitios', level: 1 })).toBeVisible();
});

test('el selector de tema del inicio cambia la paleta y vuelve al inicio', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await entrar(page);

  await page.getByRole('button', { name: 'Siempre oscuro' }).click();
  // Vuelve a donde se pidió, no a /perfil: el endpoint respeta `volver`.
  await expect(page).toHaveURL('/');
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-tema'))).toBe('noche');

  // Y el mismo control en «Tu cuenta» muestra lo elegido acá.
  await page.goto('/perfil');
  await expect(page.getByRole('button', { name: 'Siempre oscuro' }))
    .toHaveAttribute('aria-pressed', 'true');

  // Se deja como estaba para no arrastrar el tema a otras pruebas.
  await page.getByRole('button', { name: 'Como el sistema' }).click();
  await expect(page).toHaveURL('/perfil');
});

test('el endpoint del tema no redirige fuera del sitio', async ({ page }) => {
  // Sin la comprobación de ruta local, un formulario fabricado con
  // `volver=https://otro-sitio` haría de esto un redirector abierto.
  await entrar(page);
  const origen = new URL(page.url()).origin;

  // El `origin` va explícito: SvelteKit rechaza con 403 todo POST de formulario
  // cuya cabecera no coincida con el sitio, así que sin esto la petición ni llega
  // a la comprobación que se quiere probar —y la prueba pasaría por el motivo
  // equivocado. Que ese 403 exista se comprueba abajo.
  const r = await page.request.post('/tema', {
    form: { tema: 'sistema', volver: 'https://ejemplo.invalido/fuera' },
    headers: { origin: origen },
    maxRedirects: 0
  });
  expect(r.status()).toBe(303);
  expect(r.headers()['location']).toBe('/');
});

test('el endpoint del tema rechaza un POST de otro sitio', async ({ page }) => {
  // La protección de SvelteKit, que es la primera barrera: un formulario alojado
  // en otro dominio no puede cambiarle la paleta a nadie.
  await entrar(page);
  const r = await page.request.post('/tema', {
    form: { tema: 'noche', volver: '/' },
    headers: { origin: 'https://ejemplo.invalido' },
    maxRedirects: 0
  });
  expect(r.status()).toBe(403);
});
