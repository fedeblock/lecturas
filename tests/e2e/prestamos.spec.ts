import { test, expect, type Page } from '@playwright/test';

async function entrar(page: Page) {
  await page.goto('/entrar');
  await page.getByLabel('Email').fill('fede@ejemplo.com');
  await page.getByLabel('Contraseña').fill('secreto123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL('/');
}

/** Deja un libro físico prestado a un nombre libre, y devuelve su ficha. */
async function prestarUno(page: Page, aQuien: string) {
  await page.goto('/buscar?q=Macondo');
  await page.locator('.tarjeta').first().click();
  await page.waitForURL(/\/obra\/\d+/);
  const ficha = page.url();

  // Si ya estaba prestado de una corrida anterior, se devuelve primero.
  const abrir = page.getByText('Devolver', { exact: true });
  if (await abrir.count() > 0) {
    await abrir.first().click();
    await page.getByRole('button', { name: 'Sí, ya lo devolvió' }).first().click();
  }

  await page.getByText('Prestar', { exact: true }).click();
  await page.locator('form[action="?/prestar"] input[name="destinoTexto"]').first().fill(aQuien);
  await page.getByRole('button', { name: 'Confirmar préstamo' }).click();
  await expect(page.getByText(`Prestado a ${aQuien}`)).toBeVisible();
  return ficha;
}

test('el formulario de prestar entra en una fila, no en cuatro campos apilados', async ({ page }) => {
  await entrar(page);
  await page.goto('/buscar?q=Macondo');
  await page.locator('.tarjeta').first().click();
  await page.waitForURL(/\/obra\/\d+/);

  const abrir = page.getByText('Devolver', { exact: true });
  if (await abrir.count() > 0) {
    await abrir.first().click();
    await page.getByRole('button', { name: 'Sí, ya lo devolvió' }).first().click();
  }

  await page.getByText('Prestar', { exact: true }).click();
  const form = page.locator('form[action="?/prestar"]').first();

  // Todo en una fila que envuelve: el alto del formulario tiene que ser una
  // fracción de lo que era apilado (cuatro campos con etiqueta pasaban de 250px).
  const alto = (await form.boundingBox())!.height;
  expect(alto, `el formulario mide ${alto}px de alto`).toBeLessThan(140);

  // Y sigue funcionando sin JavaScript: es un select y un input en el mismo form,
  // no un control que necesite un listener.
  await expect(form.locator('select[name="destinoUsuarioId"]')).toHaveCount(1);
  await expect(form.locator('input[name="destinoTexto"]')).toHaveCount(1);
  await expect(form).toHaveAttribute('method', /post/i);
});

test('se pasa el libro a otra persona sin que vuelva a casa', async ({ page }) => {
  await entrar(page);
  await prestarUno(page, 'Cacho');

  await page.goto('/prestamos');
  // Acotado a su ficha: la pantalla lista los préstamos de toda la casa y otro
  // fichero puede tener uno abierto en paralelo.
  const suyo = page.locator('li.tarjeta').filter({ hasText: 'A Cacho' });
  await expect(suyo).toHaveCount(1);

  await suyo.getByText('Se lo pasó a otra persona').click();
  await suyo.locator('input[name="destinoTexto"]').fill('Tita');
  await suyo.getByRole('button', { name: 'Anotar el cambio' }).click();

  await expect(page.getByText('cambió de manos sin volver a casa')).toBeVisible();
  // Ahora lo tiene Tita, y se dice que se lo pasaron.
  await expect(page.getByText('A Tita')).toBeVisible();
  await expect(page.getByText('se lo pasaron, no volvió a casa')).toBeVisible();

  // Y el de Cacho quedó en el registro.
  await expect(page.locator('table').getByText('Cacho')).toBeVisible();
});

test('devolver deja el préstamo en el registro, no lo borra', async ({ page }) => {
  await entrar(page);
  await prestarUno(page, 'Quique');

  await page.goto('/prestamos');
  const suyo = page.locator('li.tarjeta').filter({ hasText: 'A Quique' });
  await suyo.getByText('Devolver', { exact: true }).click();
  await suyo.getByRole('button', { name: 'Sí, ya lo devolvió' }).click();
  await expect(page.getByText('Queda en el registro de abajo')).toBeVisible();

  // Ya no está fuera de casa, pero sí en la tabla.
  await expect(page.locator('.tarjeta').filter({ hasText: 'A Quique' })).toHaveCount(0);
  await expect(page.locator('table').getByText('Quique')).toBeVisible();
});

test('devolver avisa qué pasa ANTES de hacerlo', async ({ page }) => {
  await entrar(page);
  await prestarUno(page, 'Nora');
  await page.goto('/prestamos');

  const suyo = page.locator('li.tarjeta').filter({ hasText: 'A Nora' });
  // El botón de confirmar no está a la vista hasta desplegarlo, como en borrar una
  // lista: el aviso se lee primero.
  const confirmar = suyo.getByRole('button', { name: 'Sí, ya lo devolvió' });
  await expect(confirmar).not.toBeVisible();

  await suyo.getByText('Devolver', { exact: true }).click();
  await expect(suyo.getByText(/Cierra el préstamo de Nora/)).toBeVisible();
  await expect(confirmar).toBeVisible();
  await expect(confirmar).toHaveClass(/peligro/);
});

test('un préstamo cargado por error se borra, y no queda registro', async ({ page }) => {
  await entrar(page);
  await prestarUno(page, 'Equivocado');
  await page.goto('/prestamos');

  const ficha = page.locator('.tarjeta').filter({ hasText: 'A Equivocado' });
  await ficha.getByText('Borrar este préstamo').click();
  await expect(page.getByText(/No queda registro/)).toBeVisible();
  await ficha.getByRole('button', { name: 'Borrar del registro' }).click();

  await expect(page.getByText('Préstamo borrado del registro')).toBeVisible();

  // No está fuera de casa NI en el registro: es la diferencia con devolver.
  await expect(page.locator('.tarjeta').filter({ hasText: 'A Equivocado' })).toHaveCount(0);
  await expect(page.locator('table').getByText('Equivocado')).toHaveCount(0);
});

test('borrar un préstamo abierto devuelve el ejemplar a disponible', async ({ page }) => {
  // Si no, quedaría marcado como prestado sin ningún préstamo que lo explique, y
  // no habría forma de arreglarlo desde la interfaz.
  await entrar(page);
  const ficha = await prestarUno(page, 'Fantasma');

  await page.goto('/prestamos');
  const fila = page.locator('.tarjeta').filter({ hasText: 'A Fantasma' });
  await fila.getByText('Borrar este préstamo').click();
  await fila.getByRole('button', { name: 'Borrar del registro' }).click();
  await expect(page.getByText('Préstamo borrado')).toBeVisible();

  await page.goto(ficha);
  // Vuelve a poder prestarse: el control de prestar está de nuevo.
  await expect(page.getByText('Prestar', { exact: true })).toBeVisible();
  await expect(page.locator('.sello.disponible').first()).toBeVisible();
});

test('el tiempo prestado se ve con su fecha y su raya', async ({ page }) => {
  await entrar(page);
  await prestarUno(page, 'Bruno');
  await page.goto('/prestamos');

  const fila = page.locator('.tarjeta').filter({ hasText: 'A Bruno' });
  // La fecha absoluta Y el tiempo transcurrido: una para escribirle a quien lo
  // tiene, el otro para decidir si pedirlo de vuelta.
  await expect(fila.locator('.antiguedad')).toContainText('desde el');
  await expect(fila.locator('.antiguedad')).toContainText('hoy');
  await expect(fila.locator('.raya-antiguedad')).toBeVisible();
});

test('la ficha muestra quién tuvo el ejemplar', async ({ page }) => {
  await entrar(page);
  const ficha = await prestarUno(page, 'Elsa');

  await page.goto('/prestamos');
  const suyo = page.locator('li.tarjeta').filter({ hasText: 'A Elsa' });
  await suyo.getByText('Devolver', { exact: true }).click();
  await suyo.getByRole('button', { name: 'Sí, ya lo devolvió' }).click();
  await expect(page.getByText('Queda en el registro')).toBeVisible();

  await page.goto(ficha);
  await page.getByText(/^Quién lo tuvo/).click();
  await expect(page.getByText('Elsa')).toBeVisible();
});
