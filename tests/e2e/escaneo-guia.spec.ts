import { test, expect, type Page } from '@playwright/test';

async function entrar(page: Page) {
  await page.goto('/entrar');
  await page.getByLabel('Email').fill('fede@ejemplo.com');
  await page.getByLabel('Contraseña').fill('secreto123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL('/', { timeout: 15_000 });
}

/*
  Una cámara falsa de resolución CONOCIDA: un lienzo capturado con
  `captureStream`. Hace falta que el lienzo cambie o el stream no emite cuadros.
*/
const camaraFalsa = (ancho: number, alto: number) => `
  const lienzo = document.createElement('canvas');
  lienzo.width = ${ancho}; lienzo.height = ${alto};
  const ctx = lienzo.getContext('2d');
  setInterval(() => {
    ctx.fillStyle = '#888'; ctx.fillRect(0, 0, ${ancho}, ${alto});
    ctx.fillStyle = '#222'; ctx.fillRect(Math.random() * 50, 0, 40, ${alto});
  }, 100);
  navigator.mediaDevices.getUserMedia = async () => lienzo.captureStream(30);
`;

async function abrirCamara(page: Page) {
  await entrar(page);
  await page.goto('/escanear');
  await page.getByRole('button', { name: 'Abrir cámara' }).click();
}

async function anchoRelativo(page: Page) {
  const guia = page.locator('.guia-encuadre');
  await expect(guia).toBeVisible({ timeout: 10_000 });
  const caja = (await guia.boundingBox())!;
  const visor = (await page.locator('.visor-escaneo').boundingBox())!;
  return { caja, visor, fraccion: caja.width / visor.width };
}

/*
  La guía dice cuán cerca hay que traer el libro, y por qué se calcula en vivo.

  El mínimo son 190 px de ancho de código EN EL CUADRO —medido: 119 px no lee
  nunca y 143 px lee siempre, y 190 es ese piso con el desenfoque que tiene una
  cámara real—. Cuántos píxeles de PANTALLA son esos depende de la resolución que
  negocie cada cámara, así que una fracción fija sería falsa en la mitad de los
  equipos. Con la misma pantalla: 20 % del ancho a 1280x720 y 30 % a 640x480.
*/
test('la guía de encuadre pide más pantalla cuanto peor es la cámara', async ({ page }) => {
  await page.addInitScript(camaraFalsa(1280, 720));
  await abrirCamara(page);
  const buena = await anchoRelativo(page);

  expect(buena.fraccion).toBeGreaterThan(0.15);
  expect(buena.fraccion).toBeLessThan(0.25);
});

test('con una cámara pobre la misma guía se agranda', async ({ page }) => {
  await page.addInitScript(camaraFalsa(640, 480));
  await abrirCamara(page);
  const pobre = await anchoRelativo(page);

  expect(pobre.fraccion).toBeGreaterThan(0.25);
});

test('la guía va centrada sobre el visor y se va con la cámara', async ({ page }) => {
  await page.addInitScript(camaraFalsa(1280, 720));
  await abrirCamara(page);
  const { caja, visor } = await anchoRelativo(page);

  expect(caja.width).toBeLessThan(visor.width);
  expect(Math.abs((caja.x + caja.width / 2) - (visor.x + visor.width / 2))).toBeLessThan(2);
  expect(Math.abs((caja.y + caja.height / 2) - (visor.y + visor.height / 2))).toBeLessThan(2);

  await page.getByRole('button', { name: 'Cerrar cámara' }).click();
  await expect(page.locator('.guia-encuadre')).toHaveCount(0);
});
