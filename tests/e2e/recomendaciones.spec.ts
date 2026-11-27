import { test, expect, type Page } from '@playwright/test';

/**
 * Recomendar un libro, de punta a punta y con dos cuentas.
 *
 * La cuenta que RECIBE es propia de este fichero (`recomendada@ejemplo.com`, la
 * siembra `sembrar.ts`) y no la de Fede: una recomendación aparece en el inicio de
 * quien la recibe, así que mandársela a una cuenta compartida le cambiaría la
 * pantalla a otro fichero. Playwright paraleliza por fichero sobre una sola base.
 */
async function entrarComo(page: Page, email: string) {
  await page.goto('/entrar');
  await page.getByLabel('Email').fill(email);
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

const MOTIVO = 'Empezá por el desierto y no lo sueltes';

test('se recomienda un libro y aparece en el inicio de la otra persona', async ({ page, browser }) => {
  await entrarComo(page, 'fede@ejemplo.com');

  // Desde la ficha de una obra, en «Tu lectura»: es una decisión sobre el libro.
  await page.goto('/buscar?q=Macondo');
  await page.locator('.tarjeta').first().click();
  await page.waitForURL(/\/obra\/\d+/);
  const ficha = page.url();

  await page.getByText('Recomendárselo a alguien').click();
  await page.getByLabel('¿A quién se lo recomiendas?').selectOption({ label: 'Recomendada' });
  await page.getByLabel('Por qué').fill(MOTIVO);
  await page.getByRole('button', { name: 'Recomendar', exact: true }).click();

  // La confirmación dice A QUIÉN: con veinte nombres en el desplegable,
  // equivocarse de persona es el error probable.
  await expect(page.getByText('Se lo recomendaste a Recomendada.')).toBeVisible();

  // Y en el inicio de la otra persona, con el motivo como cita y quién la mandó.
  const otra = await browser.newContext();
  const suyo = await otra.newPage();
  await entrarComo(suyo, 'recomendada@ejemplo.com');

  const bloque = suyo.locator('li').filter({ hasText: MOTIVO });
  await expect(bloque).toHaveCount(1);
  await expect(bloque.getByText(`«${MOTIVO}»`)).toBeVisible();
  await expect(bloque.getByText('De Fede')).toBeVisible();

  // La ficha lleva a la obra: una recomendación que no se puede abrir no sirve.
  await bloque.getByRole('link').first().click();
  await expect(suyo).toHaveURL(ficha);

  // «Visto» la saca del inicio, y no vuelve al recargar.
  await suyo.goto('/');
  await suyo.locator('li').filter({ hasText: MOTIVO })
    .getByRole('button', { name: 'Visto' }).click();
  await expect(suyo.locator('li').filter({ hasText: MOTIVO })).toHaveCount(0);

  await suyo.reload();
  await expect(suyo.locator('li').filter({ hasText: MOTIVO })).toHaveCount(0);
  await expect(suyo.getByText('Te recomendaron')).toHaveCount(0);

  await otra.close();
});

test('no se puede recomendar dos veces lo mismo sin que lo vean', async ({ page }) => {
  await entrarComo(page, 'fede@ejemplo.com');
  await page.goto('/buscar?q=fantastico');
  await page.locator('.tarjeta').first().click();
  await page.waitForURL(/\/obra\/\d+/);

  const mandar = async (motivo: string) => {
    const desplegable = page.getByLabel('¿A quién se lo recomiendas?');
    if (!(await desplegable.isVisible())) {
      await page.getByText('Recomendárselo a alguien').click();
    }
    await desplegable.selectOption({ label: 'Recomendada' });
    await page.getByLabel('Por qué').fill(motivo);
    await page.getByRole('button', { name: 'Recomendar', exact: true }).click();
  };

  await mandar('La primera vez');
  await expect(page.getByText('Se lo recomendaste a Recomendada.')).toBeVisible();

  // El índice único parcial lo impide, y el mensaje lo dice con palabras en vez de
  // dejar salir «duplicate key value violates unique constraint».
  await mandar('La segunda vez');
  await expect(page.getByText(/Ya se lo recomendaste a Recomendada/)).toBeVisible();
});

test('el inicio no muestra el bloque cuando no hay nada sin ver', async ({ page }) => {
  // Un rótulo «Te recomendaron 0» no responde ninguna pregunta, ocupa un renglón y
  // empuja hacia abajo lo que sí. Es el criterio del kit.
  await entrarComo(page, 'riel@ejemplo.com');
  await expect(page.getByText('Te recomendaron')).toHaveCount(0);
});

test('el mensaje es obligatorio: el formulario no se envía sin motivo', async ({ page }) => {
  await entrarComo(page, 'fede@ejemplo.com');
  await page.goto('/buscar?q=Macondo');
  await page.locator('.tarjeta').first().click();
  await page.waitForURL(/\/obra\/\d+/);

  await page.getByText('Recomendárselo a alguien').click();
  const motivo = page.getByLabel('Por qué');
  await expect(motivo).toHaveAttribute('required', '');
  // Y el navegador lo hace cumplir: sin JavaScript propio de por medio.
  expect(await motivo.evaluate((n: HTMLInputElement) => n.checkValidity())).toBe(false);
});
