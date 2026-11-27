import { test, expect, type Page } from '@playwright/test';

/**
 * Puntuar y reseñar un libro, de punta a punta.
 *
 * Usa «Rayuela digital», que ningún otro fichero toca: una reseña cambia el
 * promedio que se ve en TODA ficha de esa obra, y Playwright paraleliza por
 * fichero sobre una sola base — reseñar el libro de Macondo le movería las
 * estrellas a `recomendaciones.spec.ts` mientras corre.
 *
 * La cuenta es `riel@ejemplo.com` y no la de Fede por el mismo motivo: la reseña
 * es nominativa y la propia sale primera de la lista.
 */
async function entrarComo(page: Page, email: string) {
  await page.goto('/entrar');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Contraseña').fill('secreto123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  // 15 s y no los 5 por defecto, por lo mismo que en `recomendaciones.spec.ts`:
  // ocho contextos de navegador contra un solo proceso de Node.
  await expect(page).toHaveURL('/', { timeout: 15_000 });
}

const TEXTO = 'Se lee salteado y funciona igual';

test('se puntúa desde la obra y el promedio aparece en la ficha de buscar', async ({ page }) => {
  await entrarComo(page, 'riel@ejemplo.com');

  await page.goto('/buscar?q=Rayuela');
  await page.locator('.tarjeta').first().click();
  await page.waitForURL(/\/obra\/\d+/);
  const ficha = page.url();

  // El control propio: la cuarta estrella de la sección de reseñas. Clickearla
  // abre el diálogo con esa selección ya puesta — no guarda nada todavía.
  const seccion = page.locator('#resenas');
  await seccion.getByRole('button', { name: '4 estrellas' }).click();

  const dialogo = page.getByRole('dialog');
  await expect(dialogo).toBeVisible();

  // Las CUATRO estrellas llegan marcadas al diálogo. Es una regresión de verdad:
  // `showModal()` enfoca el primer elemento de dentro —la primera estrella— y su
  // previsualización de foco dibujaba UNA sola llena, tapando la selección real.
  await expect(dialogo.locator('button.estrella.llena')).toHaveCount(4);

  await dialogo.getByLabel('Tu reseña (opcional)').fill(TEXTO);
  await dialogo.getByRole('button', { name: 'Guardar' }).click();

  // La reseña, nominativa, con el nombre de quien la escribió.
  await expect(page.getByText('Reseña guardada.')).toBeVisible();
  const mia = seccion.locator('li').filter({ hasText: TEXTO });
  await expect(mia).toBeVisible();
  await expect(mia.getByText('Riel')).toBeVisible();

  // Y el promedio de la casa, que con una sola reseña es esa misma.
  await expect(seccion.getByText('de 1 reseña en esta casa')).toBeVisible();

  // En la ficha de resultado, las estrellas llevan a la sección — que es lo que
  // hace falta que funcione en las siete pantallas donde vive `FichaLibro`.
  await page.goto('/buscar?q=Rayuela');
  const tarjeta = page.locator('.tarjeta').first();
  await expect(tarjeta.getByText('4,0 · 1')).toBeVisible();
  await tarjeta.getByRole('link', { name: /Reseñas de la casa/ }).click();
  await expect(page).toHaveURL(`${ficha}#resenas`);

  // Cambiar de opinión corrige la reseña; no abre una segunda.
  await page.locator('#resenas').getByRole('button', { name: '2 estrellas' }).click();
  const otra = page.getByRole('dialog');
  await expect(otra.getByLabel('Tu reseña (opcional)')).toHaveValue(TEXTO);
  await otra.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('#resenas').getByText('de 1 reseña en esta casa')).toBeVisible();

  // Y borrarla la saca del todo: es el deshacer de una estrella puesta por error.
  await page.locator('#resenas').getByRole('button', { name: '2 estrellas' }).click();
  const tercera = page.getByRole('dialog');
  await tercera.getByRole('button', { name: 'Borrar mi reseña' }).click();
  await tercera.getByRole('button', { name: 'Borrar mi reseña' }).click();
  await expect(page.getByText('Reseña borrada.')).toBeVisible();
  await expect(page.getByText('Todavía nadie la reseñó. Puedes ser el primero.')).toBeVisible();
});
