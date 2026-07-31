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

  await suyo.getByText('Se lo pasó a…').click();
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
  await expect(suyo.getByText(/vuelve a estar disponible/)).toBeVisible();
  await expect(confirmar).toBeVisible();
  await expect(confirmar).not.toHaveClass(/peligro/);
});

test('un préstamo cargado por error se borra, y no queda registro', async ({ page }) => {
  await entrar(page);
  await prestarUno(page, 'Equivocado');
  await page.goto('/prestamos');

  const ficha = page.locator('.tarjeta').filter({ hasText: 'A Equivocado' });
  await ficha.getByRole('button', { name: 'Borrar', exact: true }).click();
  await expect(page.getByText(/No queda registro/)).toBeVisible();
  const destructivo = ficha.getByRole('button', { name: 'Borrar del registro' });
  // ESTE sí es rojo: es lo único de la pantalla que no deja rastro.
  await expect(destructivo).toHaveClass(/peligro/);
  await destructivo.click();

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
  await fila.getByRole('button', { name: 'Borrar', exact: true }).click();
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
  await page.getByRole('button', { name: /^Quién lo tuvo/ }).click();
  await expect(page.getByText('Elsa')).toBeVisible();
});

test('en el registro, el sello de «se lo pasaron» va al lado del nombre y no rompe la fila', async ({ page }) => {
  // Estaba mal, y se midió por qué: pegado al nombre sin hueco (0px), colgando
  // 4,2px por debajo de su línea de base, y con la celda en 47px contra los 38,7 de
  // una fila normal. El `margin: 0.375rem 0.375rem 0 0` de `.sello` sirve para una
  // fila DE sellos, no para uno al lado de un nombre.
  await entrar(page);
  await prestarUno(page, 'Cachito');

  await page.goto('/prestamos');
  const suyo = page.locator('li.tarjeta').filter({ hasText: 'A Cachito' });
  await suyo.getByText('Se lo pasó a…').click();
  await suyo.locator('input[name="destinoTexto"]').fill('Mirta la del 3');
  await suyo.getByRole('button', { name: 'Anotar el cambio' }).click();

  const deMirta = page.locator('li.tarjeta').filter({ hasText: 'A Mirta la del 3' });
  await deMirta.getByText('Devolver', { exact: true }).click();
  await deMirta.getByRole('button', { name: 'Sí, ya lo devolvió' }).click();

  // El sello va en la fila de MIRTA y no en la de Cachito: marca al que RECIBIÓ el
  // libro de otra persona en vez de que se lo prestaran desde casa. Es la lectura
  // del dato —`desde_prestamo_id` apunta al préstamo anterior— y la que se ve en la
  // pantalla.
  const celda = page.locator('tbody .quien-lo-tuvo').filter({ hasText: 'Mirta la del 3' });
  await expect(celda.locator('.sello')).toHaveCount(1);

  const medidas = await celda.evaluate((n) => {
    const sello = n.querySelector('.sello')!.getBoundingClientRect();
    const texto = document.createRange();
    texto.selectNodeContents(n.firstChild!);
    const t = texto.getBoundingClientRect();
    return {
      hueco: sello.left - t.right,
      centros: Math.abs((sello.top + sello.bottom) / 2 - (t.top + t.bottom) / 2),
      altoCelda: n.closest('td')!.getBoundingClientRect().height,
      // El relleno de la celda sale del CSS: así esta prueba mide lo que quiere
      // medir —que la fila siga teniendo UNA línea de alto— y no se rompe cuando
      // la densidad de las tablas cambia, como pasó al importar el ritmo nuevo.
      relleno: (() => {
        const td = getComputedStyle(n.closest('td')!);
        return parseFloat(td.paddingTop) + parseFloat(td.paddingBottom);
      })()
    };
  });

  expect(medidas.hueco, 'el sello quedó pegado al nombre').toBeGreaterThan(3);
  expect(medidas.centros, 'el sello no está centrado con el nombre').toBeLessThan(1.5);
  expect(
    medidas.altoCelda - medidas.relleno,
    `la fila mide ${medidas.altoCelda}px con ${medidas.relleno}px de relleno: el sello la estiró`
  ).toBeLessThan(28);
});

test('la tabla y la ficha cuentan los mismos días para el mismo préstamo', async ({ page }) => {
  // Un préstamo cargado y devuelto el mismo día decía «1 d» en la tabla de Préstamos
  // y «0 días» en el historial de la ficha: la tabla hacía su propia cuenta con
  // `Math.max(1, Math.round(…))` y el componente `Antiguedad` usaba `Math.floor`. Un
  // solo hecho, dos números, en dos pantallas del mismo producto.
  await entrar(page);
  const ficha = await prestarUno(page, 'Delia');

  await page.goto('/prestamos');
  const suyo = page.locator('li.tarjeta').filter({ hasText: 'A Delia' });
  await suyo.getByText('Devolver', { exact: true }).click();
  await suyo.getByRole('button', { name: 'Sí, ya lo devolvió' }).click();
  await expect(page.getByText('Queda en el registro')).toBeVisible();

  // La tabla: el préstamo duró cero días cumplidos, y eso es lo que dice.
  const celdaCuanto = page.locator('tbody tr')
    .filter({ hasText: 'Delia' }).locator('td.dato').nth(2);
  await expect(celdaCuanto).toHaveText('0 d');

  // Y la ficha, para el mismo préstamo, el mismo número.
  await page.goto(ficha);
  await page.getByRole('button', { name: /^Quién lo tuvo/ }).click();
  // Al renglón de la etapa dentro del historial, no al `li.op` que lo contiene:
  // ese envuelve las nueve etapas y tiene nueve `.antiguedad` adentro.
  const etapa = page.locator('.lista-simple li').filter({ hasText: 'Delia' }).first();
  await expect(etapa.locator('.antiguedad')).toContainText('0 días');
});
