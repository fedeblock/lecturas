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
 * Estas pruebas leen de la caché sembrada en `sembrar.ts`, no de Goodreads.
 *
 * Dos capas lo garantizan. `load` nunca consulta —solo lee la caché—, y
 * `playwright.config.ts` fija `GOODREADS_DESACTIVADO=1`, con lo que tampoco el
 * endpoint de refresco sale a la red. Nada de esto se podría lograr con
 * `context.route`: la consulta saldría del servidor, no del navegador.
 */
test.describe('recepción de Goodreads en la ficha', () => {
  test('muestra valoración, serie y géneros cuando hay datos cacheados', async ({ page }) => {
    await entrar(page);
    await page.goto('/obra/1');

    await expect(page.getByRole('heading', { name: 'Crónicas de un pueblo lejano', level: 1 }))
      .toBeVisible();

    await expect(page.getByRole('heading', { name: 'En Goodreads' })).toBeVisible();
    // Con coma decimal y el separador de miles en es-AR.
    await expect(page.getByText('4,02')).toBeVisible();
    await expect(page.getByText('de 61.428 valoraciones')).toBeVisible();
    await expect(page.getByText('Serie: Pueblos lejanos, #2')).toBeVisible();
    await expect(page.getByText('Ficción', { exact: true })).toBeVisible();
  });

  test('una obra sin coincidencia no deja hueco ni mensaje de error', async ({ page }) => {
    await entrar(page);
    await page.goto('/obra/2');

    await expect(page.getByRole('heading', { name: 'Rayuela digital', level: 1 })).toBeVisible();

    // Ni el bloque ni un error: la ficha se ve igual que antes de esta función.
    await expect(page.getByText('En Goodreads')).toHaveCount(0);
    await expect(page.locator('.error')).toHaveCount(0);
  });
});
