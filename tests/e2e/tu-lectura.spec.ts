import { test, expect, type Page } from '@playwright/test';

/**
 * «Tu lectura»: que cambiar de estado no destruya nada, que se vea quién leyó el
 * libro, y que terminarlo sugiera reseñarlo.
 *
 * Cada prueba crea SU libro. Es la regla del fichero de E2E de este proyecto —lo
 * que un fichero muta tiene que ser suyo— y acá pesa doble: estas pruebas marcan
 * estados y dejan reseñas, y las dos cosas cambian el promedio de estrellas que
 * otros ficheros leen en la ficha.
 */
async function entrarComo(page: Page, email: string) {
  await page.goto('/entrar');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Contraseña').fill('secreto123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  // 15 s y no los 5 por defecto, por lo mismo que en el resto de la suite: ocho
  // contextos de navegador contra un solo proceso de Node.
  await expect(page).toHaveURL('/', { timeout: 15_000 });
}

/**
 * El autor es «Zenobia Quiroga» y no «Nadie», y los títulos no comparten
 * palabras con los de `flujos.spec.ts`.
 *
 * No es coquetería: el alta de `/obra/nueva` detecta duplicados con
 * `word_similarity` sobre título Y autor (`catalogo/resolver.ts`), y con el
 * mismo autor «Nadie» un «Un libro con progreso que no se pierde» de este
 * fichero se comía al «Un libro con nota que se pierde» de aquel — el segundo en
 * crearse no llegaba a existir y su prueba fallaba, pero solo cuando los dos
 * ficheros corrían en la misma base, o sea nunca en aislamiento.
 */
async function crearLibroPropio(page: Page, titulo: string) {
  await page.goto('/obra/nueva?modo=mano');
  await page.getByLabel('Título').fill(titulo);
  await page.getByLabel('Autor').fill('Zenobia Quiroga');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('heading', { name: titulo, level: 1 })).toBeVisible();
}

test('el viaje por Terminado no se lleva el progreso', async ({ page }) => {
  // El defecto tal como se veía: ibas por el 42 %, apretabas «Terminado» sin
  // querer, corregías a «Leyendo» y el progreso quedaba en cero. Lo destruían
  // los dos pasos —«Terminado» lo pisaba con 100 y volver bajaba ese 100 a 0— y
  // ninguno avisaba.
  await entrarComo(page, 'fede@ejemplo.com');
  await crearLibroPropio(page, 'Cuaderno del progreso conservado');

  await page.getByRole('button', { name: 'Leyendo' }).click();

  const progreso = page.locator('form[action="?/progreso"]').first();
  await progreso.getByRole('spinbutton').fill('42');
  await progreso.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('.error')).toHaveCount(0);

  await page.getByRole('button', { name: 'Terminado' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click();

  await page.getByRole('button', { name: 'Leyendo' }).click();

  // Sigue en 42, no en 0.
  await expect(
    page.locator('form[action="?/progreso"]').first().getByRole('spinbutton')
  ).toHaveValue('42');
});

test('«Quién lo leyó» muestra una línea por vuelta, con el puntaje de cada uno', async ({
  page,
  browser
}) => {
  await entrarComo(page, 'fede@ejemplo.com');
  await crearLibroPropio(page, 'Tratado de las vueltas compartidas');
  const ficha = page.url();

  await page.getByRole('button', { name: 'Terminado' }).click();

  // Terminar sin reseña abre el diálogo solo: se aprovecha para puntuar.
  const dialogo = page.getByRole('dialog');
  await expect(dialogo).toBeVisible();
  await dialogo.getByRole('button', { name: '4 estrellas' }).click();
  await dialogo.getByRole('button', { name: 'Guardar' }).click();

  await expect(page.getByText('Quién lo leyó')).toBeVisible();

  // Releer suma OTRA línea: una por vuelta, no una por persona.
  await page.getByRole('button', { name: 'Releer' }).click();
  await expect(page.locator('.vuelta')).toHaveCount(2);
  // La abierta primero.
  await expect(page.locator('.vuelta').first()).toContainText('leyendo desde');
  await expect(page.locator('.vuelta').last()).toContainText('terminado el');

  // Y las dos llevan la MISMA puntuación: la reseña es de la obra, no de la vuelta.
  //
  // Se comprueba por el `aria-label` y no por el texto: `Estrellas` en modo
  // promedio dibuja DOS capas de cinco ★ superpuestas —la apagada y la llena
  // recortada— así que el contenido de texto dice «★★★★★ ★★★★★» para cualquier
  // puntaje. Las dos capas van `aria-hidden` y el número vive en la etiqueta.
  await expect(page.locator('.vuelta [aria-label="4 de 5"]')).toHaveCount(2);

  // Otra persona en el mismo libro suma su propia línea, con su nombre.
  const otra = await browser.newContext();
  const suyo = await otra.newPage();
  await entrarComo(suyo, 'riel@ejemplo.com');
  await suyo.goto(ficha);
  await suyo.getByRole('button', { name: 'Terminado' }).click();
  await suyo.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click();

  await expect(suyo.locator('.vuelta')).toHaveCount(3);
  await expect(suyo.locator('.vuelta').filter({ hasText: 'Riel' })).toHaveCount(1);
  await expect(suyo.locator('.vuelta').filter({ hasText: 'Fede' })).toHaveCount(2);
  await otra.close();
});

test('terminar sugiere reseñar, y no insiste con quien ya reseñó', async ({ page }) => {
  await entrarComo(page, 'fede@ejemplo.com');
  await crearLibroPropio(page, 'Manual de la sugerencia oportuna');

  // Sin reseña: se abre solo, y SIN estrella elegida, así que no se puede guardar.
  await page.getByRole('button', { name: 'Terminado' }).click();
  const dialogo = page.getByRole('dialog');
  await expect(dialogo).toBeVisible();
  await expect(dialogo.locator('button.estrella.llena')).toHaveCount(0);
  await expect(dialogo.getByRole('button', { name: 'Guardar' })).toBeDisabled();

  await dialogo.getByRole('button', { name: '5 estrellas' }).click();
  await expect(dialogo.getByRole('button', { name: 'Guardar' })).toBeEnabled();
  await dialogo.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('Reseña guardada.')).toBeVisible();

  // Con reseña puesta, corregirse el estado no vuelve a preguntar.
  await page.getByRole('button', { name: 'Leyendo' }).click();
  await page.getByRole('button', { name: 'Terminado' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('la cruz borra una vuelta propia, y no aparece en las ajenas', async ({ page, browser }) => {
  await entrarComo(page, 'fede@ejemplo.com');
  await crearLibroPropio(page, 'Diario de las vueltas que se borran');
  const ficha = page.url();

  await page.getByRole('button', { name: 'Terminado' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('button', { name: 'Releer' }).click();
  await expect(page.locator('.vuelta')).toHaveCount(2);

  // Otra persona deja SU vuelta en el mismo libro.
  const otra = await browser.newContext();
  const suyo = await otra.newPage();
  await entrarComo(suyo, 'riel@ejemplo.com');
  await suyo.goto(ficha);
  await suyo.getByRole('button', { name: 'Terminado' }).click();
  await suyo.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click();

  // Riel ve tres vueltas y UNA sola cruz: la suya. Lo que hizo otro no se toca.
  await expect(suyo.locator('.vuelta')).toHaveCount(3);
  await expect(suyo.locator('.borrar-vuelta')).toHaveCount(1);
  await otra.close();

  // Fede ve dos cruces —sus dos vueltas— y ninguna en la de Riel.
  await page.reload();
  await expect(page.locator('.vuelta')).toHaveCount(3);
  await expect(page.locator('.borrar-vuelta')).toHaveCount(2);
  await expect(
    page.locator('.vuelta').filter({ hasText: 'Riel' }).locator('.borrar-vuelta')
  ).toHaveCount(0);

  // Sin notas, un clic y se va.
  await page.locator('.vuelta').first().getByRole('button', { name: 'Borrar esta vuelta' }).click();
  await expect(page.getByText('Vuelta borrada.')).toBeVisible();
  await expect(page.locator('.vuelta')).toHaveCount(2);
});

test('con notas de por medio, la cruz avisa antes de llevárselas', async ({ page }) => {
  await entrarComo(page, 'fede@ejemplo.com');
  await crearLibroPropio(page, 'Bitácora con anotaciones al margen');

  await page.getByRole('button', { name: 'Leyendo' }).click();
  await page.locator('summary').filter({ hasText: 'Anotar algo' }).click();
  await page.getByLabel('Nueva nota').fill('Algo que no quiero perder de un clic.');
  await page.getByRole('button', { name: 'Guardar nota' }).click();
  await expect(page.locator('.error')).toHaveCount(0);

  // La cruz ya no borra: pide confirmación y dice cuántas notas se lleva.
  await page.getByRole('button', { name: 'Borrar esta vuelta y su nota' }).click();
  const confirmar = page.getByRole('button', { name: 'Borrar con su nota' });
  await expect(confirmar).toBeVisible();
  await expect(page.locator('.vuelta')).toHaveCount(1);

  await confirmar.click();
  await expect(page.getByText('Vuelta borrada, con su nota.')).toBeVisible();
  await expect(page.locator('.vuelta')).toHaveCount(0);
});

test('la confirmación se va sola', async ({ page }) => {
  await entrarComo(page, 'fede@ejemplo.com');
  await crearLibroPropio(page, 'Almanaque de los avisos efímeros');

  await page.getByRole('button', { name: 'Terminado' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click();
  // «Releer» solo existe sobre una lectura CERRADA, de ahí el «Terminado» de
  // arriba: es la puerta más corta a una confirmación en esta pantalla.
  await page.getByRole('button', { name: 'Releer' }).click();

  const exito = page.getByText('Otra vuelta. La anterior queda guardada.');
  await expect(exito).toBeVisible();
  // Cinco segundos y un poco: si alguien sube el plazo del componente sin pensar,
  // esto falla acá y no en la cara de quien no llegó a leer el aviso.
  await expect(exito).toBeHidden({ timeout: 8000 });

  // Los errores NO se van: `.error` sigue siendo markup pelado y nunca pasa por
  // `Aviso`. Se comprueba sobre el código y no sobre la pantalla porque los
  // errores de esta ficha necesitan saltarse la validación del navegador para
  // producirse, y una prueba que tenga que hacer eso prueba otra cosa.
});
