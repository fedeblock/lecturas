import { test, expect, type Page } from '@playwright/test';

async function entrar(page: Page) {
  await page.goto('/entrar');
  await page.getByLabel('Email').fill('fede@ejemplo.com');
  await page.getByLabel('Contraseña').fill('secreto123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL('/');
}

/**
 * Estas pruebas leen de la caché sembrada en `sembrar.ts`, no de Goodreads.
 * Las llamadas a Goodreads salen del servidor dentro de `load`, así que
 * `context.route` no las intercepta: la única forma determinista de probar
 * esto de punta a punta es con la fila de caché ya puesta.
 */
test.describe('recepción de Goodreads en la ficha', () => {
  test('muestra valoración, serie y géneros cuando hay datos cacheados', async ({ page }) => {
    await entrar(page);
    await page.goto('/obra/1');

    await expect(page.getByRole('heading', { name: 'Crónicas de un pueblo lejano', level: 1 }))
      .toBeVisible();

    await expect(page.getByText('En Goodreads')).toBeVisible();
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
