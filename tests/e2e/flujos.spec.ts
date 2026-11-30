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

/**
 * Cierra el diálogo de reseña, si se abrió.
 *
 * Terminar un libro que todavía no reseñaste lo abre SOLO: es deliberado —es
 * cuando se opina— y es modal, así que hasta cerrarlo no se puede tocar nada más
 * de la página. Estas pruebas no vienen a reseñar; cierran y siguen.
 *
 * Es condicional a propósito: sobre un libro YA reseñado no se abre nada, y una
 * espera incondicional colgaría treinta segundos.
 */
async function cerrarResenaSiSeAbrio(page: Page) {
  const dialogo = page.getByRole('dialog');
  // Se ESPERA a que aparezca en vez de preguntar si ya está: el diálogo lo abre
  // el callback de `use:enhance`, o sea después de que vuelva el POST, y un
  // `isVisible()` inmediato contesta que no y deja la prueba clickeando debajo
  // de un modal que llega un instante más tarde.
  //
  // El `catch` es el caso legítimo: sobre un libro YA reseñado no se abre nada.
  const aparecio = await dialogo
    .waitFor({ state: 'visible', timeout: 3000 })
    .then(() => true)
    .catch(() => false);
  if (!aparecio) return;

  await dialogo.getByRole('button', { name: 'Cancelar' }).click();
  await expect(dialogo).toBeHidden();
}

test('redirige a entrar sin sesión', async ({ page }) => {
  await page.goto('/buscar');
  await expect(page).toHaveURL('/entrar');
});

test('rechaza credenciales incorrectas sin revelar si el email existe', async ({ page }) => {
  await page.goto('/entrar');
  await page.getByLabel('Email').fill('fede@ejemplo.com');
  await page.getByLabel('Contraseña').fill('incorrecta');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByText('Email o contraseña incorrectos.')).toBeVisible();
});

// Esta prueba crea Rayuela por /obra/nueva; la prueba de notas, más abajo,
// da por sentado que ya existe (la de búsqueda por sinopsis NO depende de
// esta: busca un libro distinto, sembrado en global-setup.ts). Playwright
// corre los tests de un mismo archivo en serie en un solo worker por diseño
// (ver nota en el reporte de la tarea), así que este orden funciona — pero
// un --shard o un fullyParallel:true futuro lo rompería en silencio.
test('alta manual, préstamo y devolución', async ({ page }) => {
  await entrar(page);
  await page.goto('/obra/nueva?modo=mano');
  await page.getByLabel('Título').fill('Rayuela');
  await page.getByLabel('Autor').fill('Julio Cortázar');
  await page.getByRole('button', { name: 'Guardar' }).click();

  // level: 1 porque la ficha también repite el título como <h2> de la
  // edición: sin el filtro de nivel, el locator matchea dos encabezados y
  // Playwright tira un error de "strict mode violation" antes de llegar a
  // decidir si es visible.
  await expect(page.getByRole('heading', { name: 'Rayuela', level: 1 })).toBeVisible();

  // "Prestar" es un <summary> (disclosure nativo), no un <button>: Chromium
  // no le asigna rol "button" en el árbol de accesibilidad (verificado con
  // una prueba aislada antes de escribir esto — getByRole devolvía 0
  // elementos). getByText es el selector correcto para un summary.
  await page.getByText('Prestar', { exact: true }).click();
  // "¿A quién?" es el <select> de miembros de la localización (Fede es el único
  // sembrado); Ana no es miembro, así que va en el campo de texto libre
  // "O escribí un nombre", no en ese select — llenarlo con .fill() falla
  // igual que le pasaría a cualquier usuario real intentándolo.
  await page.getByLabel('O escribe un nombre').fill('Ana');
  await page.getByRole('button', { name: 'Confirmar préstamo' }).click();
  await expect(page.getByText('Prestado a Ana')).toBeVisible();

  await page.goto('/prestamos');
  // Acotado a la ficha de ESTE libro: la pantalla lista todos los préstamos
  // abiertos de la casa, y otro fichero de pruebas puede tener uno abierto a la
  // vez —Playwright paraleliza por fichero—. Sin acotar, «Devolver» es ambiguo.
  const suyo = page.locator('li.tarjeta').filter({ hasText: 'Rayuela' });
  await expect(suyo).toHaveCount(1);
  // Devolver abre UN renglón con su aviso, en la ficha del préstamo: el producto
  // pide decir qué pasa antes de que pase.
  await suyo.getByText('Devolver', { exact: true }).click();
  await suyo.getByRole('button', { name: 'Sí, ya lo devolvió' }).click();
  // Rayuela ya no está fuera de casa. No se comprueba el vacío de la pantalla
  // entera: otro fichero puede tener su propio préstamo abierto en paralelo.
  await expect(page.locator('li.tarjeta').filter({ hasText: 'Rayuela' })).toHaveCount(0);
});

test('marcar como leído y escribir una nota privada', async ({ page }) => {
  await entrar(page);
  await page.goto('/buscar?q=Rayuela');
  await page.getByRole('link', { name: /Rayuela/ }).first().click();

  // Antes esto era `expect(page.getByText('Terminado')).toBeVisible()`, y no
  // podía fallar: "Terminado" es uno de los cuatro botones de estado y se
  // renderiza siempre, así que la aserción ya era cierta ANTES del clic y
  // seguía siéndolo si `marcarEstado` reventaba y la acción fallaba en
  // silencio. Lo que hay que comprobar es el ESTADO resultante, no la
  // etiqueta: el botón lleva `class:activo` atado a
  // `data.lecturas[e.id]?.estado === opcion.valor`, así que la clase es el
  // único reflejo en el DOM de que la lectura quedó de verdad en terminado.
  //
  // La expresión regular con \b es a propósito: el elemento renderiza varias
  // clases juntas (la de estado más la del ámbito de Svelte), y
  // `toHaveClass('activo')` con una cadena exige que el atributo entero sea
  // exactamente eso.
  const terminado = page.getByRole('button', { name: 'Terminado' });
  await terminado.click();
  await cerrarResenaSiSeAbrio(page);
  await expect(terminado).toHaveClass(/\bactivo\b/);

  // El alta de notas vive dentro de un <details>: leer las notas es lo
  // frecuente y escribir una es lo ocasional, así que el formulario está
  // colapsado hasta que se lo pide.
  await page.locator('summary', { hasText: 'Anotar algo' }).first().click();
  await page.getByLabel('Nueva nota').fill('El capítulo 68 es un idioma inventado.');
  await page.getByRole('button', { name: 'Guardar nota' }).click();
  await expect(page.getByText('El capítulo 68')).toBeVisible();
  await expect(page.getByText('Privada')).toBeVisible();
});

test('crear una lista colaborativa y añadirle un libro', async ({ page }) => {
  await entrar(page);
  await page.goto('/listas');
  await page.getByRole('button', { name: 'Nueva lista' }).click();
  await page.getByLabel('Nombre').fill('Para el verano');
  await page.getByLabel('Visible para la familia').check();
  await page.getByLabel('Colaborativa').check();
  await page.getByRole('button', { name: 'Crear' }).click();

  await expect(page.getByRole('heading', { name: 'Para el verano' })).toBeVisible();
  // A la BAJADA de la cabecera, no al documento entero: «Colaborativa» también es
  // la etiqueta de una casilla dentro del formulario de edición. El subtítulo
  // suelto pasó a ser la línea de qué es esta lista, dentro de la cabecera.
  await expect(page.locator('p.bajada').filter({ hasText: 'Colaborativa' })).toBeVisible();
});

// Antes esta prueba buscaba "Rayuela" — el TÍTULO del libro creado en la
// primera prueba. Eso la hacía un falso verde: pasaba igual si la búsqueda
// por sinopsis estuviera completamente rota, porque el título por sí solo
// ya explica el resultado. "Crónicas de un pueblo lejano" (sembrado en
// global-setup.ts vía sembrarE2E, no por /obra/nueva, que no tiene campo de
// sinopsis) no contiene "fantastico" en su título; solo su sinopsis dice
// "fantásticos". Buscar "fantastico" (sin tilde) contra ese libro prueba
// dos cosas a la vez, de punta a punta por HTTP real: que el resultado
// viene de la sinopsis y no del título, y que la configuración
// 'espanol_sin_acentos' (Task 13, migración 0009) realmente pliega acentos
// también al consultar, no solo al indexar.
test('la búsqueda encuentra por sinopsis, incluso sin la tilde', async ({ page }) => {
  await entrar(page);
  await page.goto('/buscar?q=fantastico');
  await expect(page.getByRole('link', { name: /Crónicas de un pueblo lejano/ })).toBeVisible();
});

// El defecto que motivó el selector: la ficha ofrecía un enlace único a
// formatos[0], así que de los tres ficheros de este libro solo uno era
// alcanzable, y cuál dependía del orden de inserción en Calibre.
test('la ficha de un libro multiformato deja elegir formato y muestra el tamaño', async ({ page }) => {
  await entrar(page);
  await page.goto('/buscar?q=Carpatos');
  await page.getByRole('link', { name: /castillo de los Cárpatos/ }).click();

  await page.getByRole('button', { name: 'Descargar' }).click();

  await expect(page.getByRole('link', { name: 'PDF (487 KB)' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'DOC (381 KB)' })).toBeVisible();
  // Sin tamaño en la base: no puede pintarse como "0 B".
  await expect(page.getByRole('link', { name: 'EPUB (tamaño desconocido)' })).toBeVisible();

  await expect(page.getByRole('link', { name: /^PDF/ }))
    .toHaveAttribute('href', /\/ebook\/\d+\/PDF$/);
});

// El caso común: 2004 de los 2056 libros tienen un único formato, y ahí un
// desplegable sería un clic de más para una decisión que no existe.
test('la ficha de un libro de un solo formato ofrece el enlace directo', async ({ page }) => {
  await entrar(page);
  await page.goto('/buscar?q=Rayuela digital');
  await page.getByRole('link', { name: /Rayuela digital/ }).click();

  await expect(page.getByRole('link', { name: 'Descargar EPUB (234 KB)' }))
    .toHaveAttribute('href', /\/ebook\/\d+\/EPUB$/);
  await expect(page.getByRole('button', { name: 'Descargar' })).toHaveCount(0);
});

// La miniatura se sirve interceptada y no desde el servidor: atar la suite E2E a
// que el volumen esté montado la haría fallar por motivos ajenos. La
// generación real ya está cubierta en tests/integracion/portadas.test.ts.
// Un PNG de 1×1, suficiente para que el navegador dispare `load` y no `error`.
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

test('la grilla pide portada solo para los resultados que la tienen', async ({ page }) => {
  await entrar(page);
  await page.route('**/portada/**', (ruta) =>
    ruta.fulfill({ body: PIXEL, contentType: 'image/png' })
  );

  await page.goto('/buscar?q=Carpatos');
  const conPortada = page.locator('img.portada');
  await expect(conPortada).toHaveCount(1);
  await expect(conPortada).toHaveAttribute('src', /^\/portada\/\d+\/96$/);
  await expect(conPortada).toHaveAttribute('loading', 'lazy');

  // Sin portada va el lomo, con el título compuesto en vertical. El sistema
  // de diseño lo exige en vez de un marcador genérico: el placeholder de
  // Calibre es un libro rojo idéntico para todos y no dice nada. Antes acá
  // había un emoji, que rompía además la regla de «cero emoji».
  await page.goto('/buscar?q=Rayuela digital');
  await expect(page.locator('img.portada')).toHaveCount(0);
  const lomo = page.locator('.lomo');
  await expect(lomo).toHaveCount(1);
  await expect(lomo).toContainText('Rayuela digital');
});

// `tienePortada` dice lo que sabía la base en el último sync. Si el fichero
// desapareció de Calibre desde entonces, la ruta devuelve 404 y el navegador
// dibujaría su icono de imagen rota — un icono, que es exactamente lo que este
// sistema no tiene en ninguna parte.
test('una portada que ya no está cae al lomo, no a una imagen rota', async ({ page }) => {
  await entrar(page);
  await page.route('**/portada/**', (ruta) => ruta.fulfill({ status: 404 }));

  await page.goto('/buscar?q=Carpatos');
  await expect(page.locator('img.portada')).toHaveCount(0);
  await expect(page.locator('.lomo')).toContainText('castillo');
});

// Las dos reglas duras del sistema que son verificables sobre el DOM. No
// cubren todo el sistema de diseño, pero sí la que ya se rompió una vez: el
// marcador de portada era un emoji.
test('ninguna pantalla usa emoji ni sombras', async ({ page }) => {
  await entrar(page);

  for (const ruta of ['/', '/buscar?q=Carpatos', '/listas', '/prestamos', '/admin']) {
    await page.goto(ruta);

    const texto = await page.locator('body').innerText();
    // Rango de pictogramas y emoticonos. No incluye los cinco caracteres que
    // el sistema sí permite (★ ← → «» · —), que viven fuera de estos bloques.
    expect(texto, `emoji en ${ruta}`).not.toMatch(/[\u{1F300}-\u{1FAFF}\u{1F900}-\u{1F9FF}]/u);

    const conSombra = await page.evaluate(() =>
      [...document.querySelectorAll('*')].filter((el) => {
        const s = getComputedStyle(el);
        return s.boxShadow !== 'none' || s.textShadow !== 'none';
      }).length
    );
    expect(conSombra, `sombras en ${ruta}`).toBe(0);
  }
});

test('un admin da de alta una cuenta y ve su actividad', async ({ page }) => {
  await entrar(page);
  await page.goto('/admin/usuarios');

  // Acotado al formulario de alta: cada cuenta de la lista trae ahora su propio
  // formulario de edición con un campo «Nombre», así que sin esto el localizador
  // encuentra varios.
  const alta = page.getByRole('form', { name: 'Dar de alta una cuenta' });
  await alta.getByLabel('Nombre').fill('Ana');
  await alta.getByLabel('Email').fill('ana@ejemplo.com');
  await alta.getByLabel('Contraseña inicial').fill('secreto123');
  await page.getByRole('button', { name: 'Crear cuenta' }).click();

  await expect(page.getByText('Cuenta creada para Ana.')).toBeVisible();
  // Recién creada: toda la actividad en cero, y sin valoración media.
  const ficha = page.locator('li.tarjeta').filter({ hasText: 'ana@ejemplo.com' });
  await expect(ficha).toContainText('0 terminados');

  // Todo lo que cambia una cuenta vive detrás de un <details>, igual que el
  // borrado de una lista: con cinco cuentas y cinco controles cada una, la
  // pantalla abierta serían veinticinco controles y ninguna forma de leer de un
  // vistazo quién tiene cuenta.
  await expect(ficha.getByRole('button', { name: 'Desactivar la cuenta' })).not.toBeVisible();
  await ficha.locator('summary').click();
  await expect(ficha.getByRole('button', { name: 'Desactivar la cuenta' })).toBeVisible();
});

test('la cuenta nueva entra pero no llega a la administración', async ({ page }) => {
  // Depende de la cuenta que crea la prueba anterior: Playwright corre los
  // tests de un mismo fichero en serie, en un solo worker, por diseño.
  await page.goto('/entrar');
  await page.getByLabel('Email').fill('ana@ejemplo.com');
  await page.getByLabel('Contraseña').fill('secreto123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL('/');

  // Ana es miembro, no admin: la sección de administración no es para ella.
  await page.goto('/admin/usuarios');
  await expect(page.getByText('solo para administradores')).toBeVisible();
});

// El POST se lanza desde el navegador ya autenticado como Ana, no con un
// cliente HTTP suelto: así lleva la cookie y el origen correctos, y la
// comprobación de origen de SvelteKit no lo rechaza antes de tiempo. Lo que
// se prueba es la guarda de la acción, que es la única que corre en un POST
// —el `load` no—. Sin ella, cualquiera con sesión podría darse a sí mismo una
// cuenta de administrador.
test('un miembro no puede crear cuentas ni saltándose la interfaz', async ({ page }) => {
  await page.goto('/entrar');
  await page.getByLabel('Email').fill('ana@ejemplo.com');
  await page.getByLabel('Contraseña').fill('secreto123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL('/');

  const respuesta = await page.evaluate(async () => {
    const cuerpo = new FormData();
    cuerpo.set('nombre', 'Intruso');
    cuerpo.set('email', 'intruso@ejemplo.com');
    cuerpo.set('password', 'secreto123');
    cuerpo.set('rol', 'admin');
    cuerpo.set('localizacionId', '1');
    const r = await fetch('/admin/usuarios?/crear', { method: 'POST', body: cuerpo });
    return { status: r.status, texto: await r.text() };
  });

  expect(respuesta.texto).toContain('No autorizado');

  // Y la cuenta no llegó a existir: la guarda impide el alta, no solo devuelve
  // un error. Se comprueba desde la cuenta de admin, que es la única que ve la
  // lista.
  await page.request.post('/salir');
  await entrar(page);
  await page.goto('/admin/usuarios');
  await expect(page.getByText('intruso@ejemplo.com')).toHaveCount(0);
});

// La única herramienta que tiene un admin para echar a alguien. Se prueba por
// HTTP y no solo contra la base porque lo que importa es que la sesión que ya
// estaba abierta deje de valer, no que la columna cambie.
test('desactivar una cuenta echa a quien ya tenía la sesión abierta', async ({ browser }) => {
  const deAna = await browser.newContext();
  const ana = await deAna.newPage();
  await ana.goto('/entrar');
  await ana.getByLabel('Email').fill('ana@ejemplo.com');
  await ana.getByLabel('Contraseña').fill('secreto123');
  await ana.getByRole('button', { name: 'Entrar' }).click();
  await expect(ana).toHaveURL('/');

  const deAdmin = await browser.newContext();
  const admin = await deAdmin.newPage();
  await entrar(admin);
  await admin.goto('/admin/usuarios');
  const deAnaFicha = admin.locator('li.tarjeta').filter({ hasText: 'ana@ejemplo.com' });
  await deAnaFicha.locator('summary').click();
  await deAnaFicha.getByRole('button', { name: 'Desactivar la cuenta' }).click();
  await expect(admin.getByRole('button', { name: 'Reactivar la cuenta' })).toBeVisible();

  // Sin volver a entrar: la sesión que Ana ya tenía deja de validar.
  await ana.goto('/buscar');
  await expect(ana).toHaveURL('/entrar');

  await deAna.close();
  await deAdmin.close();
});

// Explorar es UNA pantalla: el índice y los libros conviven, y la faceta es un
// control y no un nivel de navegación. El hub de seis facetas —un menú de menús
// que no mostraba ni un título— ya no existe: /explorar abre en etiqueta.
test('se puede hojear el catálogo por autor y llegar a un libro', async ({ page }) => {
  await entrar(page);
  await page.goto('/explorar');
  await expect(page).toHaveURL(/\/explorar\/etiqueta/);

  // Desde la primera pantalla ya se ven libros: no hay un paso previo sin nada.
  await expect(page.locator('.rejilla .tarjeta').first()).toBeVisible();

  await page.getByRole('navigation', { name: 'Explorar por' })
    .getByRole('link', { name: 'Autor' }).click();
  await expect(page).toHaveURL(/\/explorar\/autor/);

  await page.locator('.indice a').first().click();
  await expect(page.getByRole('heading', { name: 'Elena Ríos' })).toBeVisible();

  await page.locator('.rejilla .tarjeta').first().click();
  await expect(page).toHaveURL(/\/obra\/\d+/);
});

test('los filtros se suman y se sacan de a uno', async ({ page }) => {
  // Explorar es angostar, no empezar de nuevo. Es la diferencia con el diseño
  // viejo, donde elegir otra faceta perdía lo anterior.
  await entrar(page);
  await page.goto('/explorar/idioma/spa');

  const antes = Number((await page.locator('.resultados .conteo').first().textContent())!
    .replace(/\D/g, ''));

  // Cambiar de faceta CONSERVA el idioma: baja al query string.
  await page.getByRole('navigation', { name: 'Explorar por' })
    .getByRole('link', { name: 'Año' }).click();
  await expect(page).toHaveURL(/idioma=spa/);

  // Y sumar el año angosta todavía más.
  await page.locator('.indice a').first().click();
  await expect(page).toHaveURL(/\/explorar\/anio\/\d+\?idioma=spa/);

  const despues = Number((await page.locator('.resultados .conteo').first().textContent())!
    .replace(/\D/g, ''));
  expect(despues).toBeLessThanOrEqual(antes);

  // Los dos filtros se ven como sellos, y sacar el del idioma deja el otro. Se
  // elige POR CONTENIDO y no por posición: los sellos van en el orden de las
  // facetas, así que «el primero» depende de cuáles estén puestas.
  await expect(page.locator('.filtros .filtro')).toHaveCount(2);
  await page.locator('.filtros .filtro').filter({ hasText: 'Idioma' }).click();
  await expect(page.locator('.filtros .filtro')).toHaveCount(1);
  await expect(page).not.toHaveURL(/idioma=spa/);
});

test('las cifras del índice no prometen listas vacías', async ({ page }) => {
  // La regla que sostiene Explorar: los conteos se cuentan contra los filtros ya
  // puestos. Si se contaran sobre el catálogo entero, una entrada diría «12» y
  // al abrirla no habría ninguno.
  await entrar(page);
  await page.goto('/explorar/etiqueta?idioma=spa');

  const entradas = page.locator('.indice a');
  const cuantas = await entradas.count();
  expect(cuantas).toBeGreaterThan(0);

  const prometido = Number((await entradas.first().locator('.conteo').textContent())!.trim());
  await entradas.first().click();
  await expect(page).toHaveURL(/\/explorar\/etiqueta\/\d+\?idioma=spa/);

  // `toHaveCount` y no `count()`: el segundo no espera la navegación y contaba
  // las fichas de la pantalla anterior.
  await expect(page.locator('.rejilla .tarjeta')).toHaveCount(prometido);
});

test('se eligen dos etiquetas a la vez, y se saca una sin perder la otra', async ({ page }) => {
  await entrar(page);
  await page.goto('/explorar/etiqueta');

  const entradas = page.locator('.indice a');
  const primera = (await entradas.nth(0).locator('.nombre').textContent())!.trim();
  const segunda = (await entradas.nth(1).locator('.nombre').textContent())!.trim();

  await entradas.nth(0).click();
  await expect(page.locator('.filtros .filtro')).toHaveCount(1);

  // La segunda se SUMA: el índice sigue ofreciéndola porque sus cifras se cuentan
  // contra las OTRAS facetas, no contra la etiqueta ya elegida. Si se contaran
  // contra la propia, acá solo aparecerían las que conviven con la primera en el
  // mismo libro y el OR sería inalcanzable.
  await page.locator('.indice a').filter({ hasText: segunda }).first().click();
  await expect(page.locator('.filtros .filtro')).toHaveCount(2);

  // Los dos sellos, con su valor cada uno.
  const sellos = page.locator('.filtros .filtro');
  await expect(sellos.nth(0)).toContainText(primera);
  await expect(sellos.nth(1)).toContainText(segunda);

  // Y la URL lleva las dos, repitiendo el parámetro.
  expect(page.url()).toMatch(/\/explorar\/etiqueta\/[^?]+\?etiqueta=/);

  // Sacar la primera deja la segunda.
  await sellos.nth(0).click();
  await expect(page.locator('.filtros .filtro')).toHaveCount(1);
  await expect(page.locator('.filtros .filtro')).toContainText(segunda);
});

test('una entrada ya elegida se quita desde el propio índice', async ({ page }) => {
  // El índice alterna: sirve para sumar la segunda y también para sacarla sin ir a
  // buscar su sello.
  await entrar(page);
  await page.goto('/explorar/idioma');

  const primera = page.locator('.indice a').first();
  await primera.click();
  await expect(page.locator('.filtros .filtro')).toHaveCount(1);

  const elegida = page.locator('.indice a.activo');
  await expect(elegida).toHaveCount(1);
  await expect(elegida).toHaveAttribute('aria-label', /^Quitar /);

  await elegida.click();
  await expect(page.locator('.filtros .filtro')).toHaveCount(0);
});

test('con dos valores de la misma faceta el título dice cuántos', async ({ page }) => {
  // Con varios no se puede titular con uno solo sin mentir: los sellos dicen
  // cuáles y el h1 dice cuántos.
  await entrar(page);
  await page.goto('/explorar/idioma');
  const entradas = page.locator('.indice a');
  if (await entradas.count() < 2) return;   // la semilla tiene un solo idioma

  await entradas.nth(0).click();
  await page.locator('.indice a').nth(1).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Filtrando por 2 idiomas');
});

test('los plurales de las facetas están escritos a mano, no con un «+ s»', async ({ page }) => {
  // «autors» y «editorials» es lo que sale de pegarle una s al rótulo. Se
  // comprueba en la pantalla, que es donde se lee.
  await entrar(page);
  for (const [ruta, plural] of [
    ['/explorar/autor', 'autores'],
    ['/explorar/editorial', 'editoriales'],
    ['/explorar/anio', 'años']
  ] as const) {
    await page.goto(ruta);
    const dos = await page.locator('.indice a').all();
    if (dos.length < 2) continue;
    await dos[0].click();
    await page.locator('.indice a:not(.activo)').first().click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(`Filtrando por 2 ${plural}`);
  }
});

test('«Al azar» abre un libro de los que quedaron', async ({ page }) => {
  await entrar(page);
  await page.goto('/explorar/idioma/spa');
  await page.getByRole('link', { name: /Al azar/ }).click();
  await expect(page).toHaveURL(/\/obra\/\d+/);
});

test('cada metadato de la ficha lleva a su lista', async ({ page }) => {
  await entrar(page);
  await page.goto('/buscar?q=Macondo');
  await page.locator('.tarjeta').first().click();

  // Autor, año, editorial y etiqueta: los cuatro que pedía el encargo.
  for (const [enlace, encabezado] of [
    ['Elena Ríos', 'Elena Ríos'],
    ['1994', '1994'],
    ['Editorial del Sur', 'Editorial del Sur'],
    ['Realismo mágico', 'Realismo mágico']
  ] as const) {
    await page.getByRole('link', { name: enlace, exact: true }).click();
    await expect(page.getByRole('heading', { name: encabezado })).toBeVisible();
    // La tarjeta trae el título dos veces —el lomo lo compone y el <strong>
    // lo repite—, así que se mira la rejilla de resultados, no el documento
    // entero.
    await expect(
      page.locator('.rejilla').getByText('Crónicas de un pueblo lejano').first()
    ).toBeVisible();
    await page.goBack();
  }
});

test('el idioma se lee traducido, no como código de Calibre', async ({ page }) => {
  await entrar(page);
  await page.goto('/explorar/idioma/spa');
  await expect(page.getByRole('heading', { name: 'Español' })).toBeVisible();
});

test('un valor que no existe da 404 en vez de una lista vacía', async ({ page }) => {
  await entrar(page);
  // Sin esto, /explorar/autor/99999 respondía con el título en blanco y cero
  // resultados, que se lee como «este autor no tiene libros».
  const r = await page.goto('/explorar/autor/99999');
  expect(r?.status()).toBe(404);
});

test('no hay scroll horizontal a 320px', async ({ page }) => {
  // El sistema no tiene media queries de ancho: la columna de 38rem es un
  // max-width y lo nuevo tiene que envolver, no desbordar. Esta prueba es la
  // que atrapa un grid de columnas fijas o un control que no se pliega.
  await entrar(page);
  await page.setViewportSize({ width: 320, height: 720 });

  await page.goto('/buscar?q=Macondo');
  // El href vive en el TÍTULO y ya no en `.tarjeta`: la ficha pasó a ser un
  // `<div>` con el enlace del título estirado por encima, porque las estrellas
  // de reseña llevan a otro sitio y un `<a>` dentro de otro es inválido.
  const ficha = await page.locator('.tarjeta a.titulo').first().getAttribute('href');

  for (const ruta of [
    '/', '/explorar', '/explorar/autor', '/explorar/etiqueta', '/explorar/anio',
    // Editorial es la de más riesgo: los nombres son las cadenas más largas
    // sin espacios del catálogo («Amazon Digital Services LLC - KDP Print US»),
    // y es contra eso que el índice lleva `overflow-wrap: anywhere`.
    '/explorar/editorial',
    '/explorar/titulo', '/explorar/titulo/%23',
    '/explorar/idioma', '/explorar/idioma/spa',
    // El segmentado de Lecturas pliega a 2×2 acá, igual que el de la ficha.
    '/lecturas', '/lecturas?estado=terminado',
    ficha!
  ]) {
    await page.goto(ruta);
    const desborda = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(desborda, `${ruta} desborda a 320px`).toBe(false);
  }
});

// Las enmiendas pedidas sobre Explorar antes de la migración de la barra.
test('navegar por título muestra los libros de la letra, sin paso intermedio', async ({ page }) => {
  await entrar(page);
  // Sin letra, el índice redirige a la primera con contenido: la letra ES el
  // filtro, así que no hay nada que listar entre «la C» y los libros con C.
  await page.goto('/explorar/titulo');
  await expect(page).toHaveURL(/\/explorar\/titulo\/[a-z#]/);

  // Y en esa misma pantalla conviven la fila de letras y los libros.
  await expect(page.getByRole('navigation', { name: 'Iniciales' })).toBeVisible();
  await expect(page.locator('.rejilla .tarjeta').first()).toBeVisible();

  // Cambiar de letra no vuelve a un índice: lleva a los libros de esa letra.
  const otra = page.getByRole('navigation', { name: 'Iniciales' }).getByRole('link').nth(1);
  const letra = (await otra.textContent())!.trim();
  await otra.click();
  await expect(page).toHaveURL(new RegExp(`/explorar/titulo/${letra.toLowerCase()}$`));
});

test('la letra abierta se distingue sin recuadro', async ({ page }) => {
  // Las letras perdieron la caja porque veintisiete recuadros ocupaban media
  // pantalla de teléfono. Lo que NO se perdió son los 44px de toque de §2.
  await entrar(page);
  await page.goto('/explorar/titulo');
  const activa = page.getByRole('navigation', { name: 'Iniciales' })
    .getByRole('link').and(page.locator('[aria-current="page"]'));
  await expect(activa).toHaveCount(1);

  const caja = await activa.boundingBox();
  expect(caja!.height).toBeGreaterThanOrEqual(44);
  expect(caja!.width).toBeGreaterThanOrEqual(44);
});

// La migración de la arquitectura de información de §6.
test('la barra tiene los cinco destinos de §6, sin Buscar ni Admin', async ({ page }) => {
  await entrar(page);
  await page.setViewportSize({ width: 390, height: 800 });
  const barra = page.getByRole('navigation', { name: 'Principal' });

  // En el teléfono la barra son los cinco destinos más la lupa. La marca, el
  // campo de búsqueda y los secundarios están en el marcado pero ocultos:
  // aparecen en el riel, a partir de 60rem, donde hay sitio de sobra.
  //
  // Explorar entró acá porque estaba construido —seis facetas, índices,
  // paginación— y solo se llegaba por un enlace al costado del bloque de temas
  // del inicio: una función a la que solo se llega de casualidad no existe.
  const conTexto = barra.getByRole('link').filter({ visible: true, hasText: /\S/ });
  await expect(conTexto).toHaveText(['Inicio', 'Explorar', 'Lecturas', 'Listas', 'Préstamos'], { useInnerText: true });
  await expect(barra.getByRole('link', { name: 'Buscar' })).toBeVisible();
});

test('en el riel la sección se llama «Mis lecturas», debajo de la marca', async ({ page }) => {
  await entrar(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  const barra = page.getByRole('navigation', { name: 'Principal' });
  await expect(barra.getByRole('link', { name: 'Mis lecturas', exact: true })).toBeVisible();
  await expect(barra.getByRole('link', { name: 'Lecturas', exact: true })).toHaveCount(1); // la marca
});

test('los cinco destinos y la lupa siguen entrando en una barra de teléfono', async ({ page }) => {
  // El handout escribió la regla de cinco destinos suponiendo cuatro palabras y
  // ningún icono. Con Explorar son seis objetivos en 3.5rem de alto, así que el
  // ancho hay que medirlo y no suponerlo: a 320px cada uno tiene que quedar
  // pulsable y con su palabra entera, sin desbordar la barra.
  await entrar(page);
  await page.setViewportSize({ width: 320, height: 720 });
  const barra = page.getByRole('navigation', { name: 'Principal' });
  const objetivos = barra.getByRole('link').filter({ visible: true });

  await expect(objetivos).toHaveCount(6);

  const anchoBarra = (await barra.boundingBox())!.width;
  let suma = 0;
  for (const o of await objetivos.all()) {
    const caja = (await o.boundingBox())!;
    suma += caja.width;
    // Ninguno queda tan angosto que no se pueda tocar.
    expect(caja.width).toBeGreaterThanOrEqual(24);
    expect(caja.height).toBeGreaterThanOrEqual(44);
  }
  expect(suma).toBeLessThanOrEqual(anchoBarra + 1);

  // Y ninguna palabra se corta: el ancho de contenido no supera el de la caja.
  for (const o of await objetivos.filter({ hasText: /\S/ }).all()) {
    const recortado = await o.evaluate((n) => n.scrollWidth > n.clientWidth + 1);
    expect(recortado).toBe(false);
  }
});

test('a partir de 60rem la barra se convierte en el riel de la izquierda', async ({ page }) => {
  // Es el ÚNICO punto de quiebre del sistema, y es una consulta de contenedor:
  // un pulgar necesita la barra abajo; un escritorio no tiene pulgar.
  await entrar(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  const barra = page.getByRole('navigation', { name: 'Principal' });

  // En el riel aparecen la marca y los secundarios, que en el teléfono no.
  await expect(barra.getByRole('link', { name: 'Lecturas', exact: true })).toBeVisible();
  await expect(barra.getByRole('link', { name: 'Sitios' })).toBeVisible();

  // Y está a la izquierda, no abajo: más angosto que el contenido y pegado al
  // borde superior.
  const caja = await barra.boundingBox();
  expect(caja!.x).toBeLessThan(50);
  expect(caja!.width).toBeLessThan(300);
});

test('se busca desde el inicio, que ya no es una lista de enlaces', async ({ page }) => {
  await entrar(page);
  await page.locator('main').getByLabel('Buscar libros').fill('Macondo');
  await page.locator('main').getByRole('button', { name: 'Buscar' }).click();
  await expect(page).toHaveURL(/\/buscar\?q=Macondo/);
  await expect(page.locator('.rejilla').getByText('Crónicas de un pueblo lejano').first())
    .toBeVisible();
});

test('Admin no es una pestaña: vive en «Además» y en el riel', async ({ page }) => {
  await entrar(page);   // fede@ejemplo.com es admin en el seed
  await page.setViewportSize({ width: 390, height: 800 });

  // La cabecera del inicio ya no lleva enlaces: el riel los tiene todos y en un
  // teléfono los tiene «Además», así que repetirlos arriba era una tercera copia.
  await expect(page.getByRole('link', { name: 'Administración' })).toBeVisible();

  // Y no es uno de los cinco destinos de la barra.
  const destinos = page.getByRole('navigation', { name: 'Principal' })
    .getByRole('link').filter({ visible: true, hasText: /\S/ });
  await expect(destinos).toHaveText(['Inicio', 'Explorar', 'Lecturas', 'Listas', 'Préstamos'], { useInnerText: true });
});

test('/obra/nueva sigue siendo alcanzable sin la lista de enlaces', async ({ page }) => {
  // A ancho de escritorio se llega por el riel; el enlace del inicio existe solo
  // por debajo de 60rem, donde el riel no está. Las dos puertas las comprueba
  // alcanzable.spec.ts.
  await entrar(page);
  await page.getByRole('navigation', { name: 'Principal' })
    .getByRole('link', { name: 'Agregar un libro' }).click();
  await expect(page).toHaveURL('/obra/nueva');
});

test('Lecturas separa por estado y cuenta un libro releído una sola vez', async ({ page }) => {
  await entrar(page);
  await page.goto('/buscar?q=Macondo');
  await page.locator('.tarjeta').first().click();
  // Se espera a que la clase cambie antes de navegar: `use:enhance` manda el
  // POST en segundo plano, y un `goto` inmediato correría la carrera.
  const terminado = page.getByRole('button', { name: 'Terminado' });
  await terminado.click();
  await expect(terminado).toHaveClass(/\bactivo\b/);

  await page.goto('/lecturas?estado=terminado');
  await expect(page.locator('.rejilla').getByText('Crónicas de un pueblo lejano').first())
    .toBeVisible();

  // Relectura: la misma edición pasa a «Leyendo» y deja de estar en
  // «Terminado». Sin quedarse con la última lectura saldría en los dos.
  await page.goto('/buscar?q=Macondo');
  await page.locator('.tarjeta').first().click();
  const leyendo = page.getByRole('button', { name: 'Leyendo' });
  await leyendo.click();
  await expect(leyendo).toHaveClass(/\bactivo\b/);

  await page.goto('/lecturas?estado=terminado');
  await expect(page.locator('.rejilla').getByText('Crónicas de un pueblo lejano'))
    .toHaveCount(0);
  await page.goto('/lecturas?estado=leyendo');
  await expect(page.locator('.rejilla').getByText('Crónicas de un pueblo lejano').first())
    .toBeVisible();
});

test('un estado inventado cae en Leyendo en vez de fallar', async ({ page }) => {
  await entrar(page);
  const r = await page.goto('/lecturas?estado=inventado');
  expect(r?.status()).toBe(200);
  await expect(page.getByRole('link', { name: /^Leyendo/ })).toHaveAttribute('aria-current', 'page');
});

test('un estado sin libros dice qué hacer, no solo que está vacío', async ({ page }) => {
  await entrar(page);
  await page.goto('/lecturas?estado=abandonado');
  await expect(page.getByText('Nada en «abandonado» por ahora.')).toBeVisible();
});

// Lo que el kit de diseño compone en PantallaInicio.jsx y PantallaLecturas.jsx
// y la primera versión de estas pantallas no tenía. Se prueba para que no se
// pierda en el próximo retoque.
test('el inicio es el escritorio de §6, no un menú', async ({ page }) => {
  await entrar(page);

  // Saluda por el nombre: la marca no es el título de esta pantalla.
  await expect(page.getByRole('heading', { name: /^Buenas, / })).toBeVisible();

  // Las cifras del catálogo, bajo el buscador.
  await expect(page.getByText(/\d+ obras · \d+ físicos · \d+ ebooks/)).toBeVisible();

  // Las cuatro secciones, cada una con su rótulo. «Te recomendaron» no está:
  // no existe la tabla `recomendacion`.
  for (const rotulo of ['Leyendo ahora', 'Prestado ahora', 'Temas', 'Terminado este año']) {
    await expect(page.getByRole('heading', { name: new RegExp(rotulo) })).toBeVisible();
  }
});

test('los temas del inicio llevan a su lista, con su cifra', async ({ page }) => {
  await entrar(page);
  const tema = page.locator('.tema').first();
  await expect(tema).toBeVisible();
  await tema.click();
  await expect(page).toHaveURL(/\/explorar\/etiqueta\/\d+/);
});

test('el buscador del inicio va en línea, no apilado', async ({ page }) => {
  // Design lo compone con el campo estirado y el botón al lado: apilarlos
  // parte en dos lo que es un solo gesto.
  await entrar(page);
  const campo = await page.locator('main').getByLabel('Buscar libros').boundingBox();
  const boton = await page.locator('main').getByRole('button', { name: 'Buscar' }).boundingBox();
  expect(boton!.x).toBeGreaterThan(campo!.x + campo!.width - 1);
  expect(Math.abs(boton!.y - campo!.y)).toBeLessThan(20);
});

test('una lectura en curso muestra la raya de progreso', async ({ page }) => {
  await entrar(page);
  await page.goto('/buscar?q=Macondo');
  await page.locator('.tarjeta').first().click();
  const leyendo = page.getByRole('button', { name: 'Leyendo' });
  await leyendo.click();
  await expect(leyendo).toHaveClass(/\bactivo\b/);

  await page.goto('/');
  // El único gráfico del sistema: 3px, con la cifra siempre al lado.
  await expect(page.locator('.barra').first()).toBeVisible();
  await expect(page.getByText(/^\d+%$|^pág\. \d+ de \d+$/).first()).toBeVisible();
});

// Listas editables: el dueño manda, siempre.
test('el dueño edita el nombre, la descripción y las etiquetas de su lista', async ({ page }) => {
  await entrar(page);
  await page.goto('/listas');
  await page.getByRole('button', { name: 'Nueva lista' }).click();
  await page.getByLabel('Nombre').fill('Para el verano');
  // `crear` redirige al detalle, así que ya estamos en la lista nueva.
  await page.getByRole('button', { name: 'Crear' }).click();
  await expect(page).toHaveURL(/\/listas\/\d+/);

  await page.getByRole('button', { name: 'Editar', exact: true }).click();
  await page.getByLabel('Nombre').fill('Para el invierno');
  await page.getByLabel('Descripción (opcional)').fill('Novela negra');
  await page.getByLabel('Etiquetas').fill('playa, regalos');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();

  await expect(page.getByRole('heading', { name: 'Para el invierno' })).toBeVisible();
  await expect(page.getByText('Novela negra')).toBeVisible();
  await expect(page.getByText('playa', { exact: true })).toBeVisible();
  await expect(page.getByText('regalos', { exact: true })).toBeVisible();
});

test('borrar avisa qué se destruye, y el botón no está a la vista hasta desplegarlo', async ({ page }) => {
  await entrar(page);
  await page.goto('/listas');
  await page.getByRole('button', { name: 'Nueva lista' }).click();
  await page.getByLabel('Nombre').fill('Efímera');
  // `crear` redirige al detalle, así que ya estamos en la lista nueva.
  await page.getByRole('button', { name: 'Crear' }).click();
  await expect(page).toHaveURL(/\/listas\/\d+/);

  // Esto es lo que sustituye al modal, que este sistema no tiene: el botón con el
  // nombre adentro no se emite hasta abrir la operación, así que borrar exige un
  // gesto deliberado. El renglón de «Borrar» de la cabecera solo la abre.
  const borrar = page.getByRole('button', { name: /^Borrar «/ });
  await expect(borrar).toBeHidden();

  await page.getByRole('button', { name: 'Borrar', exact: true }).click();
  await expect(page.getByText(/no se puede deshacer/i)).toBeVisible();
  await borrar.click();

  await expect(page).toHaveURL('/listas');
  await expect(page.getByRole('link', { name: 'Efímera' })).toHaveCount(0);
});

test('quien no es dueño no ve editar ni borrar', async ({ browser }) => {
  // Fede crea una lista familiar; Ana la ve pero no puede tocarla.
  const deFede = await browser.newContext();
  const fede = await deFede.newPage();
  await entrar(fede);
  await fede.goto('/listas');
  await fede.getByRole('button', { name: 'Nueva lista' }).click();
  await fede.getByLabel('Nombre').fill('De Fede');
  await fede.getByLabel('Visible para la familia').check();
  await fede.getByRole('button', { name: 'Crear' }).click();

  // Cuenta propia para esta prueba: la de Ana la desactiva el test de
  // administración de más arriba, y estos corren en serie sobre la misma base.
  await fede.goto('/admin/usuarios');
  const altaBruno = fede.getByRole('form', { name: 'Dar de alta una cuenta' });
  await altaBruno.getByLabel('Nombre').fill('Bruno');
  await altaBruno.getByLabel('Email').fill('bruno@ejemplo.com');
  await altaBruno.getByLabel('Contraseña inicial').fill('secreto123');
  await fede.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(fede.getByText('Cuenta creada para Bruno.')).toBeVisible();

  const deBruno = await browser.newContext();
  const bruno = await deBruno.newPage();
  await bruno.goto('/entrar');
  await bruno.getByLabel('Email').fill('bruno@ejemplo.com');
  await bruno.getByLabel('Contraseña').fill('secreto123');
  await bruno.getByRole('button', { name: 'Entrar' }).click();
  await expect(bruno).toHaveURL('/');

  await bruno.goto('/listas');
  await bruno.getByRole('link', { name: 'De Fede' }).click();
  await expect(bruno.getByRole('button', { name: 'Editar', exact: true })).toHaveCount(0);
  await expect(bruno.getByRole('button', { name: 'Borrar', exact: true })).toHaveCount(0);

  await deFede.close();
  await deBruno.close();
});

test('no hay scroll horizontal a 320px en el detalle de una lista', async ({ page }) => {
  await entrar(page);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/listas');
  await page.getByRole('button', { name: 'Nueva lista' }).click();
  await page.getByLabel('Nombre').fill('Angosta');
  // `crear` redirige al detalle, así que ya estamos en la lista nueva.
  await page.getByRole('button', { name: 'Crear' }).click();
  await expect(page).toHaveURL(/\/listas\/\d+/);

  // Una operación abierta a la vez, así que se miran por separado: abrir «Borrar»
  // cierra «Editar», y la prueba tiene que ver los dos formularios, no el último.
  const desborda = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );

  await page.getByRole('button', { name: 'Editar', exact: true }).click();
  expect(await desborda(), 'con la edición abierta').toBe(false);

  await page.getByRole('button', { name: 'Borrar', exact: true }).click();
  expect(await desborda(), 'con el borrado abierto').toBe(false);
});

test('la ficha pone tu lectura al costado de la sinopsis, y debajo al angostar', async ({ page }) => {
  await entrar(page);
  await page.goto('/buscar?q=Macondo');
  await page.locator('.tarjeta').first().click();

  const sobre = page.locator('.sobre-la-obra');
  const tuya = page.locator('.tu-lectura');

  // En un escritorio, al costado: la sinopsis se topa en 38rem y el espacio que
  // dejaba ya no queda vacío.
  await page.setViewportSize({ width: 1280, height: 900 });
  const a = (await sobre.boundingBox())!;
  const b = (await tuya.boundingBox())!;
  expect(b.x).toBeGreaterThan(a.x);

  // CON RIEL la sinopsis conserva su medida de lectura —38rem, 608px—: el espacio
  // a su derecha no es hueco, es la columna de «Tu lectura».
  const anchoSinopsis = (await page.locator('.sobre-la-obra .sinopsis').boundingBox())!.width;
  expect(anchoSinopsis).toBeLessThanOrEqual(608 + 1);

  // Al angostar, DEBAJO de la sinopsis y no encima. Es el cambio de criterio: el
  // handout la ponía arriba en un teléfono; ahora primero se lee de qué va el
  // libro y después se decide sobre él.
  await page.setViewportSize({ width: 320, height: 900 });
  const c = (await sobre.boundingBox())!;
  const d = (await tuya.boundingBox())!;
  expect(d.y).toBeGreaterThan(c.y);
});

test('colapsada, la sinopsis usa el ancho en vez de dejar un hueco', async ({ page }) => {
  // Apilado no hay nada al costado del párrafo, así que topar en 38rem solo deja
  // aire muerto a su derecha: medido, 260px a 900px de ventana. El aire lo pone el
  // relleno de `.contenido`, no un tope.
  await entrar(page);
  await page.goto('/buscar?q=Macondo');
  await page.locator('.tarjeta').first().click();
  await page.waitForURL(/\/obra\/\d+/);

  for (const ancho of [900, 700, 500]) {
    await page.setViewportSize({ width: ancho, height: 900 });
    const columna = (await page.locator('.sobre-la-obra').boundingBox())!.width;
    const parrafo = (await page.locator('.sobre-la-obra .sinopsis').boundingBox())!.width;
    expect(parrafo, `la sinopsis deja un hueco a ${ancho}px`).toBeCloseTo(columna, 0);

    // Y no toca el borde: el relleno del contenido sigue ahí.
    const caja = (await page.locator('.sobre-la-obra .sinopsis').boundingBox())!;
    expect(caja.x).toBeGreaterThanOrEqual(12);
    expect(caja.x + caja.width).toBeLessThanOrEqual(ancho - 12);
  }
});

test('el costado baja EN EL MISMO punto en que el riel se vuelve barra', async ({ page }) => {
  // Antes eran dos criterios distintos de «angosto» en la misma pantalla: el riel
  // pasaba a barra a 60rem y la ficha seguía en dos columnas hasta ~42rem, porque
  // el corte lo decidía el `flex-basis`. Ahora el punto es uno solo.
  await entrar(page);
  await page.goto('/buscar?q=Macondo');
  await page.locator('.tarjeta').first().click();
  await page.waitForURL(/\/obra\/\d+/);

  const enDosColumnas = async () => {
    const a = (await page.locator('.sobre-la-obra').boundingBox())!;
    const b = (await page.locator('.tu-lectura').boundingBox())!;
    return b.x > a.x + 1;
  };
  const rielALaIzquierda = async () => {
    const caja = (await page.getByRole('navigation', { name: 'Principal' }).boundingBox())!;
    return caja.width < 300;   // riel de 13rem; la barra ocupa todo el ancho
  };

  // Justo por encima del quiebre: riel Y dos columnas.
  await page.setViewportSize({ width: 1000, height: 900 });
  expect(await rielALaIzquierda()).toBe(true);
  expect(await enDosColumnas()).toBe(true);

  // Justo por debajo: barra abajo Y apilado. En este ancho la versión vieja
  // seguía en dos columnas, que era el defecto.
  await page.setViewportSize({ width: 900, height: 900 });
  expect(await rielALaIzquierda()).toBe(false);
  expect(await enDosColumnas()).toBe(false);
});

test('el estado de lectura no desborda su columna en ningún ancho', async ({ page }) => {
  // Una opción que no se ve es una opción que no existe: el control no se desliza
  // ni recorta. Con «Abandonado» fuera son tres estados, y entran en UNA fila —
  // antes eran cuatro en una rejilla de 2×2 porque no cabían de otra forma.
  await entrar(page);
  await page.goto('/buscar?q=Macondo');
  await page.locator('.tarjeta').first().click();
  await page.waitForURL(/\/obra\/\d+/);

  const control = page.locator('.estado-lectura');

  for (const ancho of [1440, 1100, 1000, 900, 600, 390, 320]) {
    await page.setViewportSize({ width: ancho, height: 950 });

    // Nada de scroll interno: el contenido cabe en la caja.
    const desborda = await control.evaluate(
      (n) => n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 1
    );
    expect(desborda, `el control desborda a ${ancho}px`).toBe(false);

    // Y las TRES opciones se ven de verdad, dentro de la caja del control.
    const caja = (await control.boundingBox())!;
    const botones = await control.getByRole('button').all();
    expect(botones).toHaveLength(3);
    for (const b of botones) {
      const c = (await b.boundingBox())!;
      expect(c.width, `una opción quedó sin ancho a ${ancho}px`).toBeGreaterThan(20);
      expect(c.x + c.width, `una opción se sale del control a ${ancho}px`)
        .toBeLessThanOrEqual(caja.x + caja.width + 1);
    }

    // En UNA sola fila: las tres arrancan a la misma altura. Es lo que permitió
    // sacar la rejilla de 2×2, que dejaba un hueco con tres opciones.
    const alturas = [];
    for (const b of botones) alturas.push(Math.round((await b.boundingBox())!.y));
    expect(new Set(alturas).size, `no quedaron en una fila a ${ancho}px: ${alturas}`).toBe(1);
  }
});

test('los dos controles de estado tienen su caja', async ({ page }) => {
  // `--borde-marcado` ya es un shorthand completo, así que anteponerle
  // «1px solid» producía una declaración inválida y el navegador la descartaba
  // entera: el control estuvo sin caja desde que se escribió.
  //
  // Ahora hay DOS controles y los dos pueden caer en ese error: la rejilla de la
  // ficha de obra (`.estado-lectura`) y el segmentado de /lecturas, que sí se
  // desliza porque ahí ocupa el renglón entero.
  await entrar(page);

  await page.goto('/buscar?q=Macondo');
  await page.locator('.tarjeta').first().click();
  await page.waitForURL(/\/obra\/\d+/);
  expect(await page.locator('.estado-lectura').first()
    .evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe('1px');

  await page.goto('/lecturas');
  expect(await page.locator('.segmentado').first()
    .evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe('1px');
});

test('la ficha de libro se arma en columna, con la raya de progreso en su renglón', async ({ page }) => {
  // `.datos` era un <span> sin dirección, y la ficha ahora lleva bloques
  // dentro: `Progreso` renderiza un <div>, que dentro de un <span> es
  // anidamiento inválido. Se veía como una ficha desarmada.
  await entrar(page);
  await page.goto('/buscar?q=Macondo');
  await page.locator('.tarjeta').first().click();
  const leyendo = page.getByRole('button', { name: 'Leyendo' });
  await leyendo.click();
  await expect(leyendo).toHaveClass(/\bactivo\b/);

  await page.goto('/lecturas');
  const datos = page.locator('.tarjeta .datos').first();
  await expect(datos).toHaveCSS('flex-direction', 'column');

  // El título y la raya de progreso ocupan renglones distintos.
  const titulo = await page.locator('.tarjeta .datos strong').first().boundingBox();
  const barra = await page.locator('.tarjeta .barra').first().boundingBox();
  expect(barra!.y).toBeGreaterThan(titulo!.y + titulo!.height - 1);
});

// El buscador vive en la barra, siempre: campo en el riel, lupa en el teléfono.
test('en el riel hay un campo de búsqueda; en el teléfono, la lupa', async ({ page }) => {
  await entrar(page);
  const barra = page.getByRole('navigation', { name: 'Principal' });

  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(barra.getByRole('searchbox', { name: 'Buscar' })).toBeVisible();
  // En el riel la lupa sobra: hay sitio para el campo entero, y una lupa que
  // abre otra pantalla sería un paso de más.
  await expect(barra.getByRole('link', { name: 'Buscar' })).toBeHidden();

  await page.setViewportSize({ width: 390, height: 800 });
  await expect(barra.getByRole('searchbox', { name: 'Buscar' })).toBeHidden();
  await expect(barra.getByRole('link', { name: 'Buscar' })).toBeVisible();
});

test('el campo del riel busca de verdad', async ({ page }) => {
  await entrar(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('navigation', { name: 'Principal' })
    .getByRole('searchbox', { name: 'Buscar' }).fill('Macondo');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/buscar\?q=Macondo/);
  await expect(page.locator('.rejilla').getByText('Crónicas de un pueblo lejano').first())
    .toBeVisible();
});

test('la búsqueda avanzada filtra por idioma y por año, sin JavaScript de por medio', async ({ page }) => {
  await entrar(page);
  await page.goto('/buscar');
  await page.locator('summary', { hasText: 'Búsqueda avanzada' }).click();
  await page.getByLabel('Idioma').selectOption('spa');
  await page.getByLabel('Año desde').fill('1990');
  await page.getByLabel('Año hasta').fill('1999');
  await page.locator('main').getByRole('button', { name: 'Buscar' }).click();

  // El seed pone «Crónicas de un pueblo lejano» en 1994 y en español.
  await expect(page.locator('.rejilla').getByText('Crónicas de un pueblo lejano').first())
    .toBeVisible();
  // Y la avanzada queda abierta al volver, mostrando con qué se filtró.
  await expect(page.getByLabel('Año desde')).toHaveValue('1990');
});

test('un prefijo acota a un campo, en español y en inglés', async ({ page }) => {
  await entrar(page);

  // El libro del seed es de Elena Ríos; buscar su nombre como AUTOR lo trae,
  // y como autor de otro no.
  await page.goto('/buscar?q=' + encodeURIComponent('author:Ríos'));
  await expect(page.locator('.rejilla').getByText('Crónicas de un pueblo lejano').first())
    .toBeVisible();

  await page.goto('/buscar?q=' + encodeURIComponent('autor:Ríos'));
  await expect(page.locator('.rejilla').getByText('Crónicas de un pueblo lejano').first())
    .toBeVisible();

  await page.goto('/buscar?q=' + encodeURIComponent('autor:Cortázar'));
  await expect(page.locator('.rejilla').getByText('Crónicas de un pueblo lejano'))
    .toHaveCount(0);
});

test('un libro puede estar en varias listas, y se puede sacar de una', async ({ page }) => {
  await entrar(page);

  // Dos listas, para que agregar a una no agote las opciones.
  for (const nombre of ['Playa', 'Regalos']) {
    await page.goto('/listas');
    await page.getByRole('button', { name: 'Nueva lista' }).click();
    await page.getByLabel('Nombre').fill(nombre);
    await page.getByRole('button', { name: 'Crear' }).click();
  }

  await page.goto('/buscar?q=Macondo');
  await page.locator('.tarjeta').first().click();

  await page.getByRole('combobox', { name: 'Elegir lista' }).selectOption({ label: 'Playa' });
  await page.getByRole('button', { name: 'Agregar' }).click();

  // Estar en una lista NO impide estar en otras: la segunda sigue ofreciéndose.
  await expect(page.getByRole('link', { name: 'Playa' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Elegir lista' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Elegir lista' }).selectOption({ label: 'Regalos' });
  await page.getByRole('button', { name: 'Agregar' }).click();
  await expect(page.getByRole('link', { name: 'Regalos' })).toBeVisible();

  // El caso «ya está en todas tus listas» no se prueba acá: estas pruebas
  // comparten base y arrastran las listas de las anteriores, así que agotarlas
  // haría el test dependiente de cuántas dejó la de más arriba. Esa rama está
  // comprobada a mano contra el servidor.

  // Y la cruz de cada sello lo saca de esa lista.
  await page.getByRole('button', { name: 'Quitar de «Playa»' }).click();
  await expect(page.getByRole('link', { name: 'Playa' })).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Elegir lista' })).toBeVisible();
});

// La ficha de un libro físico se puede corregir; la de uno solo digital no,
// porque Calibre es su fuente y el sync la pisaría.
test('la ficha de un libro físico es editable y la de Calibre no', async ({ page }) => {
  await entrar(page);

  // El seed deja «Crónicas de un pueblo lejano» con un ejemplar físico y
  // «Rayuela digital» con uno digital.
  await page.goto('/buscar?q=Macondo');
  await page.locator('.tarjeta').first().click();
  await expect(page.getByRole('button', { name: 'Editar ficha' })).toBeVisible();

  await page.goto('/buscar?q=' + encodeURIComponent('Rayuela digital'));
  await page.locator('.tarjeta').first().click();
  await expect(page.getByRole('button', { name: 'Editar ficha' })).toHaveCount(0);
});

test('editar la ficha cambia el libro y lo deja buscable por lo nuevo', async ({ page }) => {
  await entrar(page);
  // Libro propio: el seed también lo usa Goodreads y no debe mutarse aquí.
  await page.goto('/obra/nueva?modo=mano');
  await page.getByLabel('Título').fill('Ficha para corregir');
  await page.getByLabel('Autor').fill('Autor de prueba');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('heading', { name: 'Ficha para corregir', level: 1 })).toBeVisible();

  await page.getByRole('button', { name: 'Editar ficha' }).click();
  await page.getByLabel('Título').fill('Crónicas revisadas');
  await page.getByLabel('Autores').fill('Elena Ríos, Correctora Nueva');
  await page.getByLabel('Editorial').fill('Editorial del Norte');
  await page.getByLabel('Páginas').fill('312');
  await page.getByRole('button', { name: 'Guardar ficha' }).click();

  await expect(page.getByRole('heading', { name: 'Crónicas revisadas', level: 1 })).toBeVisible();

  // Lo importante no es que la fila cambie, sino que `autores_texto` y
  // `titulo_norm` se rehagan: si no, el libro queda invisible para su propio
  // título nuevo y buscable por el autor viejo.
  await page.goto('/buscar?q=revisadas');
  await expect(page.locator('.rejilla').getByText('Crónicas revisadas').first()).toBeVisible();

  await page.goto('/buscar?q=' + encodeURIComponent('autor:"Correctora Nueva"'));
  await expect(page.locator('.rejilla').getByText('Crónicas revisadas').first()).toBeVisible();
});

test('el resultado de buscar por ISBN sale junto al buscador, no en otra parte', async ({ page }) => {
  // Antes se buscaba al final del desplegable y la propuesta aparecía encima
  // de él, a setecientos píxeles: pulsar y que no pase nada donde estás
  // mirando es lo mismo que estar roto.
  await entrar(page);
  await page.goto('/buscar?q=Macondo');
  await page.locator('.tarjeta').first().click();
  await page.getByRole('button', { name: 'Editar ficha' }).click();

  const buscador = page.getByRole('button', { name: 'Buscar datos' });
  const cajaBuscar = await buscador.boundingBox();
  const cajaTitulo = await page.getByLabel('Título').boundingBox();

  // El buscador va ANTES del formulario manual: primero se prueba el ISBN y,
  // si no da, se corrige a mano.
  expect(cajaBuscar!.y).toBeLessThan(cajaTitulo!.y);

  // Y un ISBN que no existe responde ahí mismo, no en la cabecera de la
  // página. 9789999999990 tiene checksum válido y no está en ningún catálogo.
  await page.getByRole('textbox', { name: 'ISBN', exact: true }).first().fill('9789999999990');
  await buscador.click();
  const error = page.locator('.error');
  await expect(error).toBeVisible();
  const cajaError = await error.boundingBox();
  expect(cajaError!.y).toBeGreaterThan(cajaBuscar!.y - 200);
});

test('achicar el cuerpo del botón no achicó el objetivo de toque', async ({ page }) => {
  // El cuerpo bajó de 15px a 14px —el de una etiqueta— y el relleno horizontal se
  // apretó. El ALTO no: son los 44px de §2, y esta app se usa de pie con una mano.
  // Sin esta prueba, «achicar los botones» se convierte en achicar el objetivo.
  await entrar(page);
  await page.setViewportSize({ width: 390, height: 800 });

  for (const ruta of ['/', '/listas', '/obra/nueva', '/perfil', '/sitios']) {
    await page.goto(ruta);
    // Solo los del contenido: los tres iconos del riel miden 2.25rem a propósito
    // —el riel existe a partir de 60rem, o sea con ratón— y acá no están.
    //
    // Se excluyen `.selector-tema` y `.estado-lectura`: bajaron a la altura de un
    // sello por decisión explícita del 30/07/2026, y su alto lo fija la prueba
    // «los controles de sello miden lo mismo». La exclusión va por selector y no
    // por un `try` general, para que un botón nuevo que se cuele por debajo de
    // 44px siga haciendo fallar esto.
    //
    // Y `.chico`: son los 36px del botón de una FILA DE OPERACIÓN, la excepción
    // medida del handout §3. No se excluye y ya: más abajo se comprueba que su
    // renglón —que es el objetivo de toque de verdad— siga midiendo 44.
    const chicos = ':not(.selector-tema button):not(.estado-lectura button):not(.chico)';
    for (const b of await page.locator(`main button${chicos}`).filter({ visible: true }).all()) {
      const caja = (await b.boundingBox())!;
      const texto = ((await b.textContent()) ?? '').trim().slice(0, 20);
      expect(caja.height, `«${texto}» en ${ruta} mide ${caja.height}px de alto`)
        .toBeGreaterThanOrEqual(44);
    }

    // El botón chico no baja de 36, y el renglón que lo contiene no baja de 44:
    // achicar el botón no puede achicar el objetivo, solo mudarlo al renglón.
    for (const b of await page.locator('main .op button.chico').filter({ visible: true }).all()) {
      const caja = (await b.boundingBox())!;
      const texto = ((await b.textContent()) ?? '').trim().slice(0, 20);
      expect(caja.height, `«${texto}» chico en ${ruta} mide ${caja.height}px`)
        .toBeGreaterThanOrEqual(36);
      const renglon = (await b.locator('xpath=ancestor::li[contains(@class,"op")][1]').boundingBox())!;
      expect(renglon.height, `el renglón de «${texto}» en ${ruta} mide ${renglon.height}px`)
        .toBeGreaterThanOrEqual(44);
    }
  }

  // Y el cuerpo es el de una etiqueta. Se mide en /listas y no en /obra/nueva
  // porque el alta pasó a renglones de operación y ahí todos los botones son
  // `.chico`, que tiene su propio cuerpo —el de un metadato— a propósito.
  await page.goto('/listas');
  const cuerpo = await page.locator('main button:not(.chico)').first()
    .evaluate((n) => getComputedStyle(n).fontSize);
  expect(cuerpo).toBe('14px');

  // El chico baja un paso más, al cuerpo de un metadato: es el botón de un
  // renglón, no el de una pantalla.
  await page.goto('/sitios');
  const cuerpoChico = await page.locator('main button.chico').first()
    .evaluate((n) => getComputedStyle(n).fontSize);
  expect(cuerpoChico).toBe('13px');
});

test('los controles compactos miden 24px, el mínimo de WCAG AA', async ({ page }) => {
  // Los tres salen del mismo token. 24 y no menos porque WCAG 2.5.8 (AA) pide
  // 24×24 y estas dos pantallas se usan en un teléfono; sigue siendo una excepción
  // a los 44px de §2 —que son el AAA— pero una que cumple lo exigible.
  //
  // Se comparan contra el TOKEN y no contra 24 escrito tres veces: si algún día se
  // decide subirlo a 44, los tres se mueven juntos y esto sigue pasando.
  await entrar(page);
  await page.setViewportSize({ width: 390, height: 900 });

  await page.goto('/buscar?q=Macondo');
  await page.locator('.tarjeta').first().click();
  await page.waitForURL(/\/obra\/\d+/);

  const alto = async (sel: string) => (await page.locator(sel).first().boundingBox())!.height;

  // Los tres salen de `--alto-sello`, así que se compara contra el token: si algún
  // día se decide subirlo a 24px para llegar al mínimo de WCAG, los tres se mueven
  // juntos y esto sigue pasando.
  const token = await page.evaluate(() => {
    const v = getComputedStyle(document.documentElement).getPropertyValue('--alto-sello');
    return parseFloat(v) * 16;   // el token va en rem
  });
  // El piso de WCAG 2.5.8 (AA). Si alguien vuelve a bajarlo, esto falla acá y no
  // en la mano de quien no acierta a marcar «Terminado».
  expect(token).toBeGreaterThanOrEqual(24);

  const sello = await alto('.sello');
  expect(sello).toBe(token);
  expect(await alto('.estado-lectura button')).toBe(token);

  await page.goto('/');
  expect(await alto('.selector-tema button')).toBe(token);
});

test('Explorar se puede ordenar por lo último que entró, y el orden viaja', async ({ page }) => {
  // «Recientes» no es una faceta —no hay valores que elegir— sino un ORDEN, así que
  // acompaña a cualquier faceta y a cualquier filtro puesto.
  await entrar(page);
  await page.goto('/explorar/etiqueta');

  const control = page.getByRole('navigation', { name: 'Ordenar los libros' });
  await expect(control).toBeVisible();

  // Por defecto, A-Z, y el orden por defecto NO se escribe en la URL: dos URLs para
  // la misma pantalla son dos entradas en el historial.
  await expect(control.getByRole('link', { name: 'A-Z' })).toHaveAttribute('aria-current', 'true');
  expect(page.url()).not.toContain('orden=');

  const titulosDe = () => page.locator('.rejilla .titulo-obra, .rejilla strong')
    .allTextContents();
  const alfabetico = await titulosDe();

  await control.getByRole('link', { name: 'Añadidos recientes' }).click();
  await expect(page).toHaveURL(/orden=recientes/);
  await expect(control.getByRole('link', { name: 'Añadidos recientes' }))
    .toHaveAttribute('aria-current', 'true');

  const recientes = await titulosDe();
  expect(recientes.length).toBeGreaterThan(1);
  // Los mismos libros: el orden no filtra.
  expect([...recientes].sort()).toEqual([...alfabetico].sort());

  // Y el orden SOBREVIVE al elegir una etiqueta: es lo que lo hace útil.
  await page.locator('.indice a').first().click();
  await expect(page).toHaveURL(/orden=recientes/);
  await expect(page.getByRole('navigation', { name: 'Ordenar los libros' })
    .getByRole('link', { name: 'Añadidos recientes' })).toHaveAttribute('aria-current', 'true');
});

/**
 * Un libro recién creado, para las pruebas que MUTAN su estado de lectura.
 *
 * Los libros sembrados los comparten quince pruebas de este fichero, y varias les
 * marcan estados, los valoran y les escriben notas. Cualquiera de esas cosas cambia el
 * camino que se prueba acá, así que el libro tiene que ser propio.
 */
async function crearLibroPropio(page: Page, titulo: string) {
  await page.goto('/obra/nueva?modo=mano');
  await page.getByLabel('Título').fill(titulo);
  await page.getByLabel('Autor').fill('Nadie');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('heading', { name: titulo, level: 1 })).toBeVisible();
}

test('apretar el estado activo lo quita, y no deja una lectura duplicada', async ({ page }) => {
  // El defecto tal como ocurrió en producción, con dos cuentas: sin apagado, corregirse
  // un «Terminado» equivocado obligaba a apretar OTRO estado — y eso bifurca una
  // relectura, porque `marcarEstado` reutiliza la lectura ABIERTA y la terminada ya no
  // lo está. Quedaban dos filas del mismo libro y «Terminado este año» lo contaba dos
  // veces.
  // El libro se crea PARA esta prueba. Otras del mismo fichero marcan estados y
  // escriben notas sobre los libros sembrados, y una nota cambia el camino que se
  // prueba acá: con algo que perder, el apagado deja de ser de un clic. Playwright
  // corre las pruebas de un fichero en orden sobre la misma base.
  await entrar(page);
  await crearLibroPropio(page, 'Un libro para apagar el estado');

  const terminado = page.getByRole('button', { name: 'Terminado' });
  await terminado.click();
  await cerrarResenaSiSeAbrio(page);
  await expect(terminado).toHaveClass(/\bactivo\b/);
  await expect(terminado).toHaveAttribute('aria-pressed', 'true');

  // Apretarlo otra vez lo APAGA en vez de no hacer nada.
  await terminado.click();
  await expect(page.getByText('Estado quitado.')).toBeVisible();
  await expect(terminado).not.toHaveClass(/\bactivo\b/);

  // Y ninguno de los tres quedó activo: el libro no tiene estado.
  for (const nombre of ['Pendiente', 'Leyendo', 'Terminado']) {
    await expect(page.getByRole('button', { name: nombre })).not.toHaveClass(/\bactivo\b/);
  }
});

test('con una nota de por medio, quitar el estado avisa de lo que se pierde', async ({ page }) => {
  // Un clic no puede destruir una nota: `nota.lectura_id` es `cascade`, así que se
  // van con la lectura. Ahí el apagado va detrás de un aviso, que es el patrón del
  // producto para todo lo destructivo.
  //
  // Antes este caso se montaba sobre una VALORACIÓN, que también se perdía. Desde la
  // migración 0031 el puntaje vive en `resena`, colgado del usuario y de la obra, así
  // que quitar el estado de lectura ya no se lo lleva y lo único que queda en juego
  // son las notas.
  await entrar(page);
  await crearLibroPropio(page, 'Un libro con nota que se pierde');

  await page.getByRole('button', { name: 'Terminado' }).click();
  await cerrarResenaSiSeAbrio(page);

  // El formulario vive detrás de «Anotar algo», que está cerrado por defecto.
  await page.locator('summary').filter({ hasText: 'Anotar algo' }).click();
  await page.getByLabel('Nueva nota').fill('Algo que no quiero perder de un clic.');
  await page.getByRole('button', { name: 'Guardar nota' }).click();
  await expect(page.locator('.error')).toHaveCount(0);
  await expect(page.locator('summary').filter({ hasText: 'Quitar mi estado' }))
    .toBeVisible();

  // Ya no se apaga de un clic: el botón sigue marcando el estado.
  const terminado = page.getByRole('button', { name: 'Terminado' });
  await terminado.click();
  // Segundo «Terminado» de esta prueba, y el diálogo vuelve a abrirse: sigue sin
  // haber reseña, así que la sugerencia es correcta las dos veces.
  await cerrarResenaSiSeAbrio(page);
  await expect(terminado).toHaveClass(/\bactivo\b/);

  // El camino explícito, con lo que se pierde dicho antes.
  // El `summary` y el botón de dentro se llaman igual, así que hay que acotar al
  // elemento: `getByText` encuentra los dos.
  await page.locator('summary').filter({ hasText: 'Quitar mi estado' }).click();
  await expect(page.getByText(/se pierde tu nota/)).toBeVisible();
  await page.getByRole('button', { name: 'Quitar mi estado' }).click();
  await expect(page.getByText('Estado quitado.')).toBeVisible();
});

test('corregirse el estado no duplica el libro en «Terminado este año»', async ({ page }) => {
  // El duplicado, de punta a punta. Volvió después del primer arreglo porque aquel
  // cerró el camino en esta pantalla y no tocó `marcarEstado`, que era donde estaba
  // la bifurcación: cualquier cambio de estado sobre un libro terminado insertaba
  // una lectura nueva. Terminado → Leyendo → Terminado dejaba DOS filas «terminado»
  // y el estante del inicio mostraba el libro dos veces.
  await entrar(page);
  const titulo = `Un libro que no se duplica ${Date.now() % 100000}`;
  await crearLibroPropio(page, titulo);

  const terminado = page.getByRole('button', { name: 'Terminado' });
  const leyendo = page.getByRole('button', { name: 'Leyendo' });

  await terminado.click();
  await cerrarResenaSiSeAbrio(page);
  await expect(terminado).toHaveClass(/\bactivo\b/);

  // Corregirse: los tres botones son un selector, así que esto CAMBIA la lectura.
  await leyendo.click();
  await expect(leyendo).toHaveClass(/\bactivo\b/);
  await terminado.click();
  await expect(terminado).toHaveClass(/\bactivo\b/);

  // Una sola vuelta en el estante del inicio, que cuenta filas de lectura sin
  // deduplicar —y hace bien: muestra vueltas, no títulos—. Ahí es donde el
  // duplicado se veía.
  await page.goto('/');
  await expect(page.locator('.estante').getByRole('link', { name: new RegExp(titulo) }))
    .toHaveCount(1);
});

test('«Releer» sí empieza otra vuelta, y la anterior queda guardada', async ({ page }) => {
  // La contracara: bifurcar sigue siendo posible, pero solo cuando se pide. Es lo
  // que permite separar «me equivoqué» de «lo leí otra vez», que antes entraban
  // por el mismo botón y eran indistinguibles.
  await entrar(page);
  const titulo = `Un libro para releer ${Date.now() % 100000}`;
  await crearLibroPropio(page, titulo);

  await page.getByRole('button', { name: 'Terminado' }).click();
  await cerrarResenaSiSeAbrio(page);
  await page.getByRole('button', { name: 'Releer' }).click();

  await expect(page.getByText('Otra vuelta. La anterior queda guardada.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Leyendo' })).toHaveClass(/\bactivo\b/);

  // La vuelta vieja sigue en el estante —una sola vez, no duplicada— y la nueva
  // está en curso arriba, en «Leyendo». Las dos a la vez son la prueba de que
  // releer conserva la vuelta anterior en vez de pisarla.
  await page.goto('/');
  await expect(page.locator('.estante').getByRole('link', { name: new RegExp(titulo) }))
    .toHaveCount(1);
  await expect(page.locator('.lista-simple').getByRole('link', { name: new RegExp(titulo) }))
    .toHaveCount(1);
});

test('cualquier cuenta puede crear una localización desde Sitios', async ({ page }) => {
  // Lo reportó el uso real: una cuenta nueva no podía crear una localización, así que
  // tampoco un estante donde poner sus libros. Hacía falta un admin para decir «tengo
  // libros en otra casa».
  await entrar(page);
  await page.goto('/sitios');

  const nombre = `Oficina de prueba ${Date.now() % 100000}`;
  await page.getByLabel('Nombre', { exact: true }).last().fill(nombre);
  await page.getByRole('button', { name: 'Crear localización' }).click();

  await expect(page.getByText(`Localización «${nombre}» creada`)).toBeVisible();
  // Y aparece como grupo, con su propio alta de sitios.
  await expect(page.getByRole('heading', { name: new RegExp(nombre) })).toBeVisible();
});

test('el bloque de Goodreads muestra lo que hay y enlaza a la página del libro', async ({ page }) => {
  // Se guardaban valoración, reseñas, descripción, páginas y legacyId; la ficha
  // solo pintaba valoración, serie y géneros. Y la descripción llega con HTML
  // cuando Goodreads no ofrece la variante sin etiquetas —5 de las 11 filas de
  // la base de desarrollo—, así que sin limpiarla al guardar el lector vería
  // `<br/>` y `<i>` literales, porque la plantilla escapa.
  await entrar(page);
  await page.goto('/obra/1');

  const bloque = page.locator('.recepcion');
  await expect(bloque).toBeVisible();

  // Las cifras, con el punto medio separado: `{#if}` recortaba el espacio y
  // quedaba «valoraciones· 1.520 reseñas».
  await expect(bloque).toContainText(/valoraciones · [\d.]+ reseñas/);

  // El enlace sale del legacyId, así que apunta al libro emparejado y no a una
  // búsqueda. Es la salida a todo lo que Goodreads tiene y acá no se muestra.
  const enlace = bloque.getByRole('link', { name: /Ver en Goodreads/ });
  await expect(enlace).toHaveAttribute('href', /^https:\/\/www\.goodreads\.com\/book\/show\/\d+$/);

  // Sale del sitio: otra pestaña, y sin dejarle a Goodreads acceso a
  // `window.opener` de la ficha.
  await expect(enlace).toHaveAttribute('target', '_blank');
  await expect(enlace).toHaveAttribute('rel', /noopener/);

  // Y ninguna etiqueta a la vista.
  const conEtiquetas = await bloque.evaluate((n) => /<[a-zA-Z]/.test(n.textContent ?? ''));
  expect(conEtiquetas, 'se ven etiquetas HTML en la descripción').toBe(false);

  // El desglose por estrella, de 5 a 1, y sumando 100 exacto: cinco cifras a la
  // vista que no sumen cien se notan sin saber por qué.
  const filas = await bloque.locator('.desglose li').evaluateAll((ns) =>
    ns.map((n) => (n.textContent ?? '').replace(/\s+/g, ' ').trim())
  );
  expect(filas).toHaveLength(5);
  expect(filas[0]).toMatch(/^5 ★/);
  expect(filas[4]).toMatch(/^1 ★/);
  const suma = filas.reduce((a, f) => a + Number(f.match(/(\d+)%/)![1]), 0);
  expect(suma, `los porcentajes suman ${suma}`).toBe(100);
});
