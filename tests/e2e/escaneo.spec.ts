import { test, expect, type Page } from '@playwright/test';

async function entrar(page: Page) {
  await page.goto('/entrar');
  await page.getByLabel('Email').fill('fede@ejemplo.com');
  await page.getByLabel('Contraseña').fill('secreto123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL('/');
}

test('la pantalla de escaneo ofrece cámara e ISBN manual antes de pedir datos externos', async ({ page }) => {
  await entrar(page);
  await page.goto('/escanear');

  await expect(page.getByRole('heading', { name: 'Escanear libros' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Abrir cámara' })).toBeVisible();
  await expect(page.getByLabel('Ubicación de esta sesión')).toBeVisible();
  await page.getByLabel('Ubicación de esta sesión').selectOption('nueva');
  await expect(page.getByLabel('Nueva ubicación')).toBeVisible();
  await expect(page.getByLabel('ISBN')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Buscar ISBN' })).toBeVisible();
});
