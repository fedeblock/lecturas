import { test, expect, type Page } from '@playwright/test';
import { FACETAS } from '../../src/lib/server/explorar/facetas';

// Del registro y no escrito a mano: este número ya quedó viejo una vez, al
// entrar la séptima faceta, y lo que la prueba defiende no es cuántas hay sino
// que se repartan en horizontal.
const CUANTAS = FACETAS.length;

async function entrar(page: Page) {
  await page.goto('/entrar');
  await page.getByLabel('Email').fill('fede@ejemplo.com');
  await page.getByLabel('Contraseña').fill('secreto123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL('/', { timeout: 15_000 });
}

test('las facetas se reparten en horizontal', async ({ page }) => {
  await entrar(page);

  for (const ancho of [1440, 1100, 900, 700, 531, 390, 320]) {
    await page.setViewportSize({ width: ancho, height: 900 });
    await page.goto('/explorar/etiqueta');

    const m = await page.locator('.facetas').evaluate((n) => {
      const enlaces = [...n.querySelectorAll('a')];
      const filas = new Set(enlaces.map((a) => Math.round(a.getBoundingClientRect().y)));
      return {
        opciones: enlaces.length,
        filas: filas.size,
        anchoControl: Math.round(n.getBoundingClientRect().width),
        anchoOpcion: Math.round(enlaces[0].getBoundingClientRect().width),
        recorta: n.scrollWidth > n.clientWidth + 1
      };
    });
    expect(m.opciones, `faltan facetas a ${ancho}px`).toBe(CUANTAS);
    // El defecto era UNA columna: las facetas apiladas en vertical, porque el
    // control vivía dentro de `.acciones`, que se encoge al contenido. La regla
    // es que nunca haya una opción por fila.
    expect(m.filas, `las facetas se apilaron en vertical a ${ancho}px`).toBeLessThan(m.opciones);
    // Y con sitio de sobra van todas en una sola fila.
    if (ancho >= 700) expect(m.filas, `no entraron en una fila a ${ancho}px`).toBe(1);
    // Ninguna se esconde detrás de un deslizamiento.
    expect(m.recorta, `las facetas se recortan a ${ancho}px`).toBe(false);
  }

});

test('se puede quedar solo con los libros en papel', async ({ page }) => {
  await entrar(page);
  await page.goto('/explorar/etiqueta');

  await page.locator('.facetas').getByRole('link', { name: 'Formato' }).click();
  await page.getByRole('link', { name: 'Agregar Físico al filtro' }).click();

  await expect(page).toHaveURL(/\/explorar\/formato\/fisico/);
  await expect(page.getByRole('heading', { level: 1, name: 'Físico' })).toBeVisible();
});
