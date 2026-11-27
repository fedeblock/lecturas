import { test, expect, type Page } from '@playwright/test';

/**
 * Los patrones de la revisión de julio de 2026: la fila de operación y la escala
 * de radio. Son CSS global, así que lo que rompen no falla en ninguna prueba de
 * comportamiento —la pantalla sigue funcionando, solo que mal— y por eso tienen
 * sus dos guardas acá.
 */
async function entrar(page: Page) {
  await page.goto('/entrar');
  await page.getByLabel('Email').fill('fede@ejemplo.com');
  await page.getByLabel('Contraseña').fill('secreto123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL('/', { timeout: 15_000 });
}

test('la ayuda de una operación baja a su propio renglón', async ({ page }) => {
  // `flex-basis: 100%` NO alcanza para cortar la línea, y esto costó medirlo: el
  // corte de flexbox usa el tamaño hipotético del elemento, que es la base
  // RECORTADA por `max-width`. Con el tope de la medida de lectura (38rem), en un
  // renglón de 1014px la ayuda se recortaba a 608 y entraba en la misma línea que
  // el control: quedaba al costado en vez de debajo. Lo arregla un separador
  // `::after` sin tope, ordenado antes de la ayuda.
  await entrar(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/sitios');

  const medidas = await page
    .locator('.op', { has: page.locator('.ayuda') })
    .first()
    .evaluate((op) => {
      const ayuda = op.querySelector('.ayuda') as HTMLElement;
      const anterior = ayuda.previousElementSibling as HTMLElement;
      return {
        debajo: ayuda.getBoundingClientRect().top >= anterior.getBoundingClientRect().bottom,
        // Y conserva la medida de lectura: un párrafo de 76rem es un defecto.
        // Se mide el TEXTO y no la caja: el tope se consigue con relleno, así que
        // la caja ocupa el renglón entero y su contenido, 38rem.
        ancho: ayuda.clientWidth - parseFloat(getComputedStyle(ayuda).paddingRight),
        tope: parseFloat(getComputedStyle(document.documentElement).fontSize) * 38
      };
    });

  expect(medidas.debajo, 'la ayuda quedó al costado en vez de debajo').toBe(true);
  expect(medidas.ancho, `la ayuda mide ${medidas.ancho}px`).toBeLessThanOrEqual(medidas.tope + 1);
});

test('la escala de radio nueva no desborda ninguna pantalla', async ({ page }) => {
  // Cambiar `--radio` de 3px a la escala de 6/8/12/pastilla toca TODA regla que
  // use el token —fichas, botones, campos, avatares, la nav— incluidas pantallas
  // fuera del alcance de la revisión. Un desborde horizontal es la forma en que
  // eso se manifiesta sin que nada falle.
  await entrar(page);
  await page.setViewportSize({ width: 390, height: 800 });

  const RUTAS = [
    '/', '/buscar?q=a', '/explorar/etiqueta', '/lecturas', '/listas', '/prestamos',
    '/sitios', '/obra/nueva', '/obra/nueva?modo=mano', '/escanear', '/obra/1',
    '/perfil', '/ayuda', '/admin', '/importar'
  ];

  for (const ruta of RUTAS) {
    await page.goto(ruta);
    const desborda = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
    );
    expect(desborda, `${ruta} desborda a lo ancho`).toBe(false);
  }
});
