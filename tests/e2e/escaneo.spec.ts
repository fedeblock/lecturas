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

test('la pantalla de escaneo ofrece cámara e ISBN manual antes de pedir datos externos', async ({ page }) => {
  await entrar(page);
  await page.goto('/escanear');

  await expect(page.getByRole('heading', { name: 'Escanear libros' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Abrir cámara' })).toBeVisible();
  await expect(page.getByLabel('Sitio de esta sesión')).toBeVisible();
  await page.getByLabel('Sitio de esta sesión').selectOption('nueva');
  await expect(page.getByLabel('Nuevo sitio')).toBeVisible();
  await expect(page.getByLabel('ISBN')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Buscar ISBN' })).toBeVisible();
});

test('conserva el sitio al confirmar un ISBN consultado', async ({ page }) => {
  await entrar(page);
  await page.goto('/escanear');

  const sitio = page.getByLabel('Sitio de esta sesión');
  await sitio.selectOption({ label: 'Living, estante 3' });
  await page.getByLabel('ISBN').fill('9788499180304');
  await page.getByRole('button', { name: 'Buscar ISBN' }).click();

  await expect(page.getByRole('heading', { name: 'Confirmar libro' })).toBeVisible();
  await expect(sitio).toHaveValue('1');
  await page.getByRole('button', { name: 'Agregar ejemplar' }).click();

  await expect(page.getByText('Ejemplar guardado.')).toBeVisible();
  await expect(sitio).toHaveValue('1');
  await expect(page.getByRole('listitem').filter({ hasText: '9788499180304' }).getByRole('combobox')).toHaveValue('1');
});

test('permite buscar sin sitio y conserva la búsqueda al pedirla para guardar', async ({ page }) => {
  await entrar(page);
  await page.goto('/escanear');

  await page.getByLabel('ISBN').fill('9788499180304');
  await page.getByRole('button', { name: 'Buscar ISBN' }).click();
  await expect(page.getByRole('heading', { name: 'Confirmar libro' })).toBeVisible();

  await page.getByRole('button', { name: 'Agregar ejemplar' }).click();

  await expect(page.getByText('Elegí un sitio para esta sesión.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Confirmar libro' })).toBeVisible();
  await expect(page.getByLabel('ISBN')).toHaveValue('9788499180304');
});
