import { test, expect, type Page } from '@playwright/test';

/**
 * Crea un sitio en el primer grupo.
 *
 * El alta ya no vive en un `<details>`: es el último RENGLÓN de la lista de sitios
 * de cada localización, siempre abierto —es donde se agrega una fila en una tabla—.
 * Así que no hay nada que desplegar y dos altas seguidas funcionan sin comprobar
 * ningún estado.
 */
async function crearSitio(page: Page, nombre: string) {
  const alta = page.locator('form[action="?/crear"]').first();
  await alta.locator('input[name="nombre"]').fill(nombre);
  await alta.getByRole('button', { name: 'Crear sitio' }).click();
  await expect(page.getByText(`Sitio «${nombre}» creado`)).toBeVisible();
}

/**
 * El renglón de un sitio, acotado por su NOMBRE y no por «algún texto que aparezca
 * dentro».
 *
 * `filter({ hasText: 'Con libros' })` parecía bastar y no bastaba: el panel de
 * borrado de cualquier sitio CON libros lista los demás como destino —«Al sitio
 * «Con libros»»—, así que ese otro renglón también contiene el texto y el
 * localizador resolvía a dos.
 *
 * Y solo se veía en la suite completa: hace falta que otro fichero haya dejado un
 * libro en el estante sembrado para que aparezca su desplegable de destinos. En
 * aislamiento el estante estaba vacío, el panel decía «Está vacío» sin `<select>`, y
 * la prueba pasaba. Playwright paraleliza por fichero sobre una sola base, así que
 * acotar por un texto que otro fichero puede hacer aparecer es una prueba que falla
 * según el orden.
 *
 * El nombre vive en el `<strong>` del cuerpo del renglón, y se compara ENTERO:
 * «Destino» no puede confundirse con otro renglón que lo mencione.
 */
function fichaDeSitio(page: Page, nombre: string) {
  return page.locator('li.op').filter({
    has: page.locator('.cuerpo strong', { hasText: new RegExp(`^${nombre}$`) })
  });
}

/**
 * El renglón de confirmación del borrado, que es HERMANO del renglón del sitio y no
 * hijo suyo: una confirmación destructiva tiene que decir qué se borra, así que el
 * renglón con el nombre y la cifra se queda a la vista en vez de ser reemplazado.
 *
 * Se acota por el botón, que lleva el nombre del sitio adentro —«Borrar «Destino»»—
 * y es lo único único de ese renglón.
 */
function panelDeBorrado(page: Page, nombre: string) {
  return page.locator('li.op').filter({
    has: page.getByRole('button', { name: `Borrar «${nombre}»` })
  });
}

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

test('los sitios se ven agrupados por su localización', async ({ page }) => {
  // Un sitio está DENTRO de una localización, y la pantalla lo dice: el nombre de
  // la localización es el rótulo del grupo, con la cifra de sitios que tiene.
  await entrar(page);
  await page.goto('/sitios');

  const grupo = page.getByRole('heading', { name: /Casa de Fede/ });
  await expect(grupo).toBeVisible();

  // Y el estante sembrado cuelga de ese grupo, no de una lista suelta.
  await expect(fichaDeSitio(page, 'Living, estante 3')).toHaveCount(1);
});

test('crear, renombrar y borrar un sitio vacío', async ({ page }) => {
  await entrar(page);
  await page.goto('/sitios');

  await crearSitio(page, 'Caja del altillo');

  await fichaDeSitio(page, 'Caja del altillo')
    .getByRole('button', { name: 'Renombrar' }).click();

  // A partir de acá se acota por FORMULARIO y no por el texto de la ficha: al abrir
  // el renombrado, el nombre pasa a ser el `value` de un input y deja de ser texto
  // del nodo, así que `hasText` ya no lo encuentra.
  const renombrar = page.locator('form[action="?/renombrar"]');
  await renombrar.locator('input[name="nombre"]').fill('Caja del garaje');
  await renombrar.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('Nombre cambiado')).toBeVisible();

  // Vacío: se borra sin preguntar a dónde van los libros.
  await fichaDeSitio(page, 'Caja del garaje').getByRole('button', { name: 'Borrar' }).click();
  const panel = panelDeBorrado(page, 'Caja del garaje');
  await expect(panel.getByText('Está vacío')).toBeVisible();
  await panel.getByRole('button', { name: 'Borrar «Caja del garaje»' }).click();

  await expect(page.getByText('Sitio borrado')).toBeVisible();
  await expect(fichaDeSitio(page, 'Caja del garaje')).toHaveCount(0);
});

test('borrar un sitio CON libros obliga a decir a dónde van', async ({ page }) => {
  await entrar(page);
  await page.goto('/sitios');
  await crearSitio(page, 'Con libros');
  await crearSitio(page, 'Destino');

  // El libro se crea PARA esta prueba y se le asigna el sitio en el alta. Antes
  // usaba el libro sembrado y lo movía, y era frágil: otros ficheros lo prestan y
  // lo mueven —Playwright paraleliza por fichero—, así que «el estante que tiene
  // libros» no era un hecho estable. Un libro propio no lo toca nadie.
  await page.goto('/obra/nueva?modo=mano');
  await page.getByLabel('Título').fill('Libro para probar sitios');
  await page.getByLabel('Autor').fill('Nadie');
  await page.getByLabel('Sitio (opcional)').selectOption({ label: 'Con libros' });
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('heading', { name: 'Libro para probar sitios', level: 1 }))
    .toBeVisible();

  await page.goto('/sitios');
  await fichaDeSitio(page, 'Con libros').getByRole('button', { name: 'Borrar' }).click();
  const conLibros = panelDeBorrado(page, 'Con libros');

  // Dice cuántos hay y ofrece el destino: no se borra a ciegas.
  await expect(conLibros.getByText(/Tiene 1 ejemplar/)).toBeVisible();
  const opciones = conLibros.locator('select[name="aDonde"] option');
  await expect(opciones.filter({ hasText: 'Destino' })).toHaveCount(1);
  await expect(opciones.filter({ hasText: 'Quedan sin sitio' })).toHaveCount(1);

  // Los destinos vienen AGRUPADOS por localización, porque se ofrecen los de todas:
  // vaciar un estante es mover libros, y mover ya no se limita a una localización.
  // Antes el select se armaba con los sitios de una sola y no tenía ningún optgroup,
  // así que quien vaciaba el último estante de la oficina solo podía dejar los libros
  // sin sitio.
  const grupos = conLibros.locator('select[name="aDonde"] optgroup');
  expect(await grupos.count()).toBeGreaterThan(0);
  await expect(grupos.first()).toHaveAttribute('label', /.+/);

  await conLibros.locator('select[name="aDonde"]').selectOption({ label: 'Al sitio «Destino»' });
  await conLibros.getByRole('button', { name: 'Borrar «Con libros»' }).click();

  await expect(page.getByText(/se movieron al sitio elegido/)).toBeVisible();
  // El libro no se perdió: está en el destino.
  // `exact`: el aviso de borrado del propio Destino también dice «1 ejemplar».
  await expect(fichaDeSitio(page, 'Destino').getByText('1 ejemplar', { exact: true }))
    .toBeVisible();
});

test('una localización con cuentas o sitios no se puede borrar, y dice por qué', async ({ page }) => {
  await entrar(page);
  await page.goto('/admin/localizaciones');

  const ficha = page.locator('li.tarjeta').filter({ hasText: 'Casa de Fede' });
  await ficha.getByText(/^Borrar «/).click();

  // El aviso trae las cifras: «no se puede» sin el número obliga a ir a contar.
  // Acotado al párrafo del aviso: «cuenta» también aparece en la cifra del grupo.
  await expect(ficha.getByText(/No se puede todavía: tiene/)).toBeVisible();
  // Y no ofrece el botón: no hay forma de intentarlo.
  await expect(ficha.getByRole('button', { name: 'Borrar la localización' })).toHaveCount(0);
});

test('una localización vacía sí se borra', async ({ page }) => {
  await entrar(page);
  await page.goto('/admin/localizaciones');

  await page.getByLabel('Nombre').last().fill('Oficina de prueba');
  await page.getByRole('button', { name: 'Crear localización' }).click();
  await expect(page.getByText('Localización «Oficina de prueba» creada')).toBeVisible();

  // Otra prueba crea «Oficina de prueba <sufijo>»: identificar por nombre entero.
  const nombre = page.getByText('Oficina de prueba', { exact: true });
  const ficha = page.locator('li.tarjeta').filter({ has: nombre });
  await ficha.getByText(/^Borrar «/).click();
  await expect(ficha.getByText(/Está vacía/)).toBeVisible();
  await ficha.getByRole('button', { name: 'Borrar la localización' }).click();

  await expect(page.getByText('Localización borrada')).toBeVisible();
  await expect(page.locator('li.tarjeta').filter({ has: nombre })).toHaveCount(0);
});
