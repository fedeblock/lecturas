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
/**
 * Dónde tiene que haber una puerta a cada pantalla, en un teléfono.
 *
 * `/escanear` NO está en la lista del inicio a propósito: escanear es otra forma
 * de agregar un libro, no una función paralela, así que su puerta está dentro de
 * `/obra/nueva`. Eso es jerarquía, no un olvido — y por eso la prueba comprueba
 * cada pantalla desde donde le corresponde y no todas desde el inicio.
 */
const PUERTAS: Record<string, string[]> = {
  '/': ['/buscar', '/explorar/etiqueta', '/lecturas', '/listas', '/prestamos',
        '/obra/nueva', '/sitios', '/perfil', '/admin'],
  '/obra/nueva': ['/escanear']
};

async function visiblesEn(page: Page, ruta: string) {
  await page.goto(ruta);
  return page.locator('a').evaluateAll((ns) =>
    ns
      .filter((n) => (n as HTMLElement).offsetParent !== null)
      .map((n) => n.getAttribute('href') ?? '')
  );
}

test('toda pantalla del producto tiene puerta en un teléfono', async ({ page }) => {
  await entrar(page);
  await page.setViewportSize({ width: 390, height: 800 });

  for (const [desde, destinos] of Object.entries(PUERTAS)) {
    const visibles = await visiblesEn(page, desde);
    const faltan = destinos.filter((d) => !visibles.some((h) => h === d || h.startsWith(`${d}?`)));
    expect(faltan, `sin puerta desde ${desde} a 390px: ${faltan.join(', ')}`).toEqual([]);
  }
});

test('con riel, el propio riel lleva a todo: no hace falta pasar por el inicio', async ({ page }) => {
  // La otra mitad de la regla: a partir de 60rem la navegación lateral tiene que
  // ofrecer lo mismo que el bloque «Además» del inicio, para no obligar a volver
  // a la pantalla de inicio para llegar a Sitios o a Tu cuenta.
  await entrar(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/prestamos');   // una pantalla cualquiera, lejos del inicio

  const barra = page.getByRole('navigation', { name: 'Principal' });
  const enRiel = await barra.locator('a').evaluateAll((ns) =>
    ns.filter((n) => (n as HTMLElement).offsetParent !== null)
      .map((n) => n.getAttribute('href') ?? ''));

  for (const d of ['/sitios', '/perfil', '/obra/nueva', '/admin']) {
    expect(enRiel, `el riel no lleva a ${d}`).toContain(d);
  }

  // Y el interruptor de paleta también está, con sus tres opciones.
  for (const nombre of ['Como el sistema', 'Siempre claro', 'Siempre oscuro']) {
    await expect(barra.getByRole('button', { name: nombre })).toBeVisible();
  }
});

test('el interruptor del riel cambia la paleta sin moverte de pantalla', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await entrar(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/prestamos');

  const barra = page.getByRole('navigation', { name: 'Principal' });
  await barra.getByRole('button', { name: 'Siempre oscuro' }).click();

  // Sigue en /prestamos: `volver` es dónde se estaba.
  await expect(page).toHaveURL('/prestamos');
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-tema')))
    .toBe('noche');
  await expect(barra.getByRole('button', { name: 'Siempre oscuro' }))
    .toHaveAttribute('aria-pressed', 'true');

  // Se deja como estaba para no arrastrar el tema a otras pruebas.
  await barra.getByRole('button', { name: 'Como el sistema' }).click();
  await expect(page).toHaveURL('/prestamos');
});

test('en la barra del teléfono NO entra Sitios, y no se recorta nada', async ({ page }) => {
  // La contracara de subir Sitios al riel: en la barra no cabe. Son cinco
  // palabras más la lupa y a 320px ya se recortaba «Préstamos» —de ahí el cuerpo
  // fluido—. Un séptimo objetivo rompe eso, así que Sitios lleva `solo-riel`.
  await entrar(page);
  await page.setViewportSize({ width: 320, height: 720 });
  const barra = page.getByRole('navigation', { name: 'Principal' });

  const objetivos = barra.getByRole('link').filter({ visible: true });
  await expect(objetivos).toHaveCount(6);
  await expect(barra.getByRole('link', { name: 'Sitios' })).not.toBeVisible();

  for (const o of await objetivos.filter({ hasText: /\S/ }).all()) {
    const recortado = await o.evaluate((n) => n.scrollWidth > n.clientWidth + 1);
    expect(recortado).toBe(false);
  }
});

test('escanear se alcanza desde «Agregar un libro»', async ({ page }) => {
  await entrar(page);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/obra/nueva');
  await page.getByRole('link', { name: /Escanear libros con la cámara/ }).click();
  await expect(page).toHaveURL('/escanear');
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
  // A ancho de teléfono: con riel, el inicio NO repite «Cómo se ve» —el riel ya lo
  // ofrece— así que este control solo existe por debajo de 60rem.
  await page.setViewportSize({ width: 390, height: 800 });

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

test('el selector de tema entra sin deslizarse, hasta a 320px', async ({ page }) => {
  // Al cuerpo de un botón, «Como el sistema / Siempre claro / Siempre oscuro»
  // ocupaba más que la pantalla de un teléfono y el segmentado se pasaba a
  // deslizar — el mismo defecto que tenía el estado de lectura. Con el cuerpo de
  // sello entran las tres.
  await entrar(page);

  for (const ancho of [390, 360, 320]) {
    await page.setViewportSize({ width: ancho, height: 900 });
    await page.goto('/');

    const control = page.locator('.selector-tema');
    const desborda = await control.evaluate((n) => n.scrollWidth > n.clientWidth + 1);
    expect(desborda, `el selector de tema desborda a ${ancho}px`).toBe(false);

    // Las tres opciones visibles y dentro de la caja.
    const caja = (await control.boundingBox())!;
    const opciones = await control.getByRole('button').all();
    expect(opciones).toHaveLength(3);
    for (const o of opciones) {
      const c = (await o.boundingBox())!;
      expect(c.width).toBeGreaterThan(20);
      expect(c.x + c.width).toBeLessThanOrEqual(caja.x + caja.width + 1);
    }
  }

  // Y es el tamaño de un sello: 11px.
  expect(await page.locator('.selector-tema button').first()
    .evaluate((n) => getComputedStyle(n).fontSize)).toBe('11px');
});
