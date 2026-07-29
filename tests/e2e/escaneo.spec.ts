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

test('conserva la ubicación al confirmar un ISBN consultado', async ({ page }) => {
  await entrar(page);
  await page.goto('/escanear');

  const ubicacion = page.getByLabel('Ubicación de esta sesión');
  await ubicacion.selectOption({ label: 'Living, estante 3' });
  await page.getByLabel('ISBN').fill('9788499180304');
  await page.getByRole('button', { name: 'Buscar ISBN' }).click();

  await expect(page.getByRole('heading', { name: 'Confirmar libro' })).toBeVisible();
  await expect(ubicacion).toHaveValue('1');
  await page.getByRole('button', { name: 'Agregar ejemplar' }).click();

  await expect(page.getByText('Ejemplar guardado.')).toBeVisible();
  await expect(ubicacion).toHaveValue('1');
  await expect(page.getByRole('listitem').filter({ hasText: '9788499180304' }).getByRole('combobox')).toHaveValue('1');
});

test('permite buscar sin ubicación y conserva la búsqueda al pedirla para guardar', async ({ page }) => {
  await entrar(page);
  await page.goto('/escanear');

  await page.getByLabel('ISBN').fill('9788499180304');
  await page.getByRole('button', { name: 'Buscar ISBN' }).click();
  await expect(page.getByRole('heading', { name: 'Confirmar libro' })).toBeVisible();

  await page.getByRole('button', { name: 'Agregar ejemplar' }).click();

  await expect(page.getByText('Elegí una ubicación para esta sesión.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Confirmar libro' })).toBeVisible();
  await expect(page.getByLabel('ISBN')).toHaveValue('9788499180304');
});
