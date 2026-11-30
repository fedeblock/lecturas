import { test, expect, type Page } from '@playwright/test';

/**
 * El muro, de punta a punta.
 *
 * **Afirma FORMA y no contenido**, y no es pereza. El seed usa una cuenta por
 * fichero porque Playwright paraleliza por fichero y el estado compartido produce
 * fallos que no son del producto (ver el comentario de `sembrar.ts`). El muro es
 * estado compartido POR DEFINICIÓN: cualquier fichero que marque una lectura o
 * preste un libro le cambia el inicio a todos los demás, y ni siquiera se sabe
 * cuál va a ser el primer renglón. Afirmar «el primer renglón dice Dune» sería
 * escribir una prueba que falla los martes.
 *
 * Lo que sí se puede afirmar: que el bloque existe, que respeta su tope de 5, y
 * que un nombre lleva a la página de esa persona. Eso es lo que se rompería si el
 * muro se rompiera.
 *
 * La cuenta es `paleta@ejemplo.com` porque esta prueba no ESCRIBE nada y solo
 * necesita una sesión: `fede@` es la dueña de los ejemplares del seed, `riel@` la
 * usa `resenas.spec.ts` y `recomendada@` recibe las recomendaciones.
 */
async function entrarComo(page: Page, email: string) {
  await page.goto('/entrar');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Contraseña').fill('secreto123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  // 15 s y no los 5 por defecto, por lo mismo que en `resenas.spec.ts`: ocho
  // contextos de navegador contra un solo proceso de Node.
  await expect(page).toHaveURL('/', { timeout: 15_000 });
}

test('el inicio muestra el muro y lleva al perfil de quien hizo algo', async ({ page }) => {
  await entrarComo(page, 'paleta@ejemplo.com');

  await expect(page.getByRole('heading', { name: 'En la biblioteca' })).toBeVisible();

  // El seed carga ejemplares, así que el bloque nunca está vacío en E2E. Si
  // algún día lo estuviera, el bloque se esconde entero y esto avisa.
  const renglones = page.locator('ul.muro > li');
  await expect(renglones.first()).toBeVisible();
  expect(await renglones.count()).toBeLessThanOrEqual(5);

  /*
    Se busca el enlace POR SU FORMA (`href^="/perfil/"`) y no por el nombre de
    una persona: cuál es el primer renglón depende de lo que hayan hecho los
    otros ficheros mientras esta prueba corría. El clic en el nombre es lo que
    pidió el producto; de quién sea ese nombre no lo decide esta prueba.
  */
  const nombre = page.locator('ul.muro > li a[href^="/perfil/"]').first();
  const texto = (await nombre.innerText()).trim();
  await nombre.click();

  await expect(page).toHaveURL(/\/perfil\/\d+$/);
  await expect(page.getByRole('heading', { name: texto, level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Su actividad' })).toBeVisible();
});

test('la ráfaga de altas se abre y muestra títulos', async ({ page }) => {
  await entrarComo(page, 'paleta@ejemplo.com');

  // El seed crea varios ejemplares seguidos y de la misma cuenta, así que caen
  // todos dentro de la misma ventana y forman una ráfaga.
  const detalle = page.locator('ul.muro > li details').first();
  await expect(detalle).toBeVisible();
  await detalle.getByText('Ver cuáles').click();
  await expect(detalle.locator('ul.muestra li').first()).toBeVisible();
});

test('en un perfil, sin avatar, la fecha sigue pegada a la derecha', async ({ page }) => {
  /*
    Una aserción de GEOMETRÍA, que es rara acá y está justificada.

    `Actividad` dibuja una rejilla de tres columnas —cara, frase, cuándo— y
    `/perfil/[id]` la monta con `mostrarActor={false}`, así que quedan dos hijos
    para tres columnas: sin la clase `.sin-cara`, la frase cae en la primera
    columna y la FECHA en la del medio, flotando a media pantalla.

    Ni `npm run check` ni un `toBeVisible()` lo ven: el HTML es correcto y el
    elemento está visible, solo que en el sitio equivocado. Lo único que lo
    distingue es dónde termina.
  */
  await entrarComo(page, 'paleta@ejemplo.com');
  await page.goto('/perfil/1');
  await expect(page.getByRole('heading', { name: 'Su actividad' })).toBeVisible();

  const muro = page.locator('ul.muro');
  const fecha = page.locator('ul.muro > li time').first();
  const cajaMuro = (await muro.boundingBox())!;
  const cajaFecha = (await fecha.boundingBox())!;

  const sobra = cajaMuro.x + cajaMuro.width - (cajaFecha.x + cajaFecha.width);
  expect(sobra, 'la fecha debería terminar donde termina el muro').toBeLessThan(4);
});

test('un cursor corrupto sirve la primera página en vez de romper', async ({ page }) => {
  await entrarComo(page, 'paleta@ejemplo.com');
  const res = await page.goto('/perfil/1?cursor=basura-pegada-a-mano');
  expect(res?.status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Su actividad' })).toBeVisible();
});
