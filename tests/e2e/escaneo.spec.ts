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

test('la pantalla de escaneo ofrece cámara e ISBN manual antes de pedir datos externos', async ({ page }) => {
  await entrar(page);
  await page.goto('/escanear');

  await expect(page.getByRole('heading', { name: 'Escanear libros' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Abrir cámara' })).toBeVisible();
  await expect(page.getByLabel('Sitio de esta sesión')).toBeVisible();
  await page.getByLabel('Sitio de esta sesión').selectOption('nueva');
  await expect(page.getByLabel('Nuevo sitio')).toBeVisible();
  await expect(page.getByLabel('ISBN')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Buscar ISBN' })).toBeVisible();
});

test('conserva el sitio al confirmar un ISBN consultado', async ({ page }) => {
  await entrar(page);
  await page.goto('/escanear');

  const sitio = page.getByLabel('Sitio de esta sesión');
  await sitio.selectOption({ label: 'Living, estante 3' });
  await page.getByLabel('ISBN').fill('9788499180304');
  await page.getByRole('button', { name: 'Buscar ISBN' }).click();

  await expect(page.getByRole('heading', { name: 'Confirmar libro' })).toBeVisible();
  await expect(sitio).toHaveValue('1');
  await page.getByRole('button', { name: 'Agregar ejemplar' }).click();

  await expect(page.getByText('Ejemplar guardado.')).toBeVisible();
  await expect(sitio).toHaveValue('1');
  await expect(page.getByRole('listitem').filter({ hasText: '9788499180304' }).getByRole('combobox')).toHaveValue('1');
});

test('permite buscar sin sitio y conserva la búsqueda al pedirla para guardar', async ({ page }) => {
  await entrar(page);
  await page.goto('/escanear');

  await page.getByLabel('ISBN').fill('9788499180304');
  await page.getByRole('button', { name: 'Buscar ISBN' }).click();
  await expect(page.getByRole('heading', { name: 'Confirmar libro' })).toBeVisible();

  await page.getByRole('button', { name: 'Agregar ejemplar' }).click();

  await expect(page.getByText('Elegí un sitio para esta sesión.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Confirmar libro' })).toBeVisible();
  await expect(page.getByLabel('ISBN')).toHaveValue('9788499180304');
});

test('el servidor manda los sitios en el HTML, sin esperar al JavaScript', async ({ page }) => {
  // El defecto que se vio escaneando desde un teléfono: el selector no ofrecía
  // ningún sitio. La lista era un `$state([])` que rellenaba un `$effect`, así que
  // el HTML del servidor traía «Elegí un sitio» y «Crear nuevo sitio…» y nada más —
  // medido contra el servidor de producción. Los sitios aparecían recién al hidratar.
  //
  // Con el JavaScript DESACTIVADO no hay hidratación posible, así que esto comprueba
  // exactamente lo que manda el servidor.
  await entrar(page);
  const estado = await page.context().storageState();

  const sinJs = await page.context().browser()!.newContext({
    javaScriptEnabled: false,
    storageState: estado
  });
  const suya = await sinJs.newPage();
  await suya.goto('/escanear');

  const opciones = suya.locator('select[name="sitioId"] option');
  await expect(opciones.filter({ hasText: 'Living, estante 3' })).toHaveCount(1);

  await sinJs.close();
});

test('el sitio elegido se recuerda entre escaneos y al volver', async ({ page }) => {
  // Dar de alta una biblioteca es escanear cien libros al mismo estante. La elección
  // se guardaba en `sessionStorage`, que muere al cerrar la pestaña y que en un
  // teléfono el navegador descarta al pasar a segundo plano. Ahora la recuerda el
  // servidor en una cookie, y por eso vuelve marcada incluso en una pestaña nueva.
  await entrar(page);
  await page.goto('/escanear');
  await page.getByLabel('Sitio de esta sesión').selectOption({ label: 'Living, estante 3' });

  // Un escaneo cualquiera: es el formulario el que lleva el sitio al servidor.
  await page.getByLabel('ISBN').fill('9788499180304');
  await page.getByRole('button', { name: 'Buscar ISBN' }).click();
  await expect(page.getByRole('heading', { name: 'Confirmar libro' })).toBeVisible();

  // Recarga limpia: si la elección dependiera del JavaScript o de la pestaña, acá
  // volvería a «Elegí un sitio».
  await page.goto('/escanear');
  await expect(page.getByLabel('Sitio de esta sesión')).toHaveValue('1');

  // Y en otra pestaña del mismo dispositivo, que es lo que sessionStorage no daba.
  const otra = await page.context().newPage();
  await otra.goto('/escanear');
  await expect(otra.getByLabel('Sitio de esta sesión')).toHaveValue('1');
  await otra.close();
});

test('escanear un libro que ya está avisa, y dice dónde está', async ({ page }) => {
  // Escanear algo que ya tenés es lo más normal del mundo —recorriendo un estante ya
  // cargado, o porque se compró dos veces— y la pantalla no decía nada: guardaba una
  // segunda copia en silencio.
  //
  // ISBN PROPIO de esta prueba: con el que usan las otras del fichero, el libro ya
  // estaba en el catálogo antes de empezar y el «primera vez, sin aviso» no se podía
  // comprobar. Las pruebas de un fichero corren en orden sobre la misma base.
  const ISBN = '9780441172719';
  await entrar(page);
  await page.goto('/escanear');
  await page.getByLabel('Sitio de esta sesión').selectOption({ label: 'Living, estante 3' });

  const escanear = async () => {
    await page.getByLabel('ISBN').fill(ISBN);
    await page.getByRole('button', { name: 'Buscar ISBN' }).click();
  };

  // Se guarda por el botón que haya: si algún proveedor contesta es «Agregar
  // ejemplar» y si no «Guardar ISBN sin ficha». La prueba es del aviso, no de que
  // Open Library o Inventaire conozcan este ISBN hoy — comprobado que uno de los dos
  // conoce este y el otro no.
  //
  // Se ESPERA a que aparezca una de las dos antes de decidir: `count()` no espera, así
  // que preguntarlo de entrada devuelve 0 mientras la petición está en vuelo y el
  // `else` clicaba un botón que no existía.
  const conFicha = page.getByRole('button', { name: 'Agregar ejemplar' });
  const sinFicha = page.getByRole('button', { name: 'Guardar ISBN sin ficha' });
  const guardar = async () => {
    await expect(conFicha.or(sinFicha)).toBeVisible();
    if (await conFicha.count() > 0) await conFicha.click();
    else await sinFicha.click();
  };

  await escanear();
  // La primera vez no hay nada que avisar.
  await expect(page.locator('.ya-esta')).toHaveCount(0);
  await guardar();
  await expect(page.getByText(/Ejemplar guardado|ISBN guardado/)).toBeVisible();

  // La lista de la sesión lo nombra y lo enlaza: es la respuesta a «de qué libro
  // hablamos» y a «cómo lo abro para editarlo». Antes era solo el ISBN.
  const enLaSesion = page.getByRole('listitem').filter({ hasText: ISBN });
  await expect(enLaSesion.getByRole('link')).toHaveAttribute('href', /^\/obra\/\d+$/);

  // La segunda vez sí: dice que ya está, cómo se llama y dónde.
  await escanear();
  const aviso = page.locator('.ya-esta');
  await expect(aviso).toBeVisible();
  await expect(aviso.getByText('Este libro ya está en el catálogo')).toBeVisible();
  await expect(aviso.getByText('en Living, estante 3')).toBeVisible();
  await expect(aviso.getByRole('link').first()).toHaveAttribute('href', /^\/obra\/\d+$/);
});
