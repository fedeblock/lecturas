import { test, expect, type Page } from '@playwright/test';

/**
 * Entrar, con los rótulos en inglés porque este proyecto corre con el navegador
 * en inglés.
 *
 * Espera la redirección a `/` con 15 s y no con los 5 por defecto, por lo mismo
 * que lo hace el resto de la suite: ocho contextos de navegador contra un solo
 * proceso de Node hacen que un login tarde más que en aislamiento. Sin esa
 * espera, la navegación siguiente llega SIN sesión y rebota a `/entrar`, y el
 * fallo se lee como «no encuentro el botón» en vez de «no había entrado».
 */
async function entrarEnIngles(page: Page, email = 'idioma@ejemplo.com') {
  await page.goto('/entrar');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('secreto123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL('/', { timeout: 15_000 });
}

/**
 * La app vista desde un navegador en inglés, sin cuenta y con cuenta.
 *
 * Corre en su propio proyecto de Playwright porque el idioma del navegador se
 * fija al crear el contexto y no se puede cambiar dentro de una prueba.
 *
 * Es la ÚNICA prueba que recorre la cadena de estrategias entera. Las de unidad
 * usan `overwriteGetLocale`, que reemplaza la función y no ejercita ninguna
 * estrategia; la de integración llama a `extractLocaleFromRequestAsync` sin
 * pasar por `paraglideMiddleware`. Lo que solo se ve acá:
 *
 *  - Que `m.*()` acierte dentro de un `load`, que depende del
 *    `AsyncLocalStorage` que monta el middleware.
 *  - Que `%lang%` se reemplace de verdad. Un `.replace` sobre un trozo que no
 *    tiene el marcador no falla: no hace nada, y `<html lang="%lang%">` se
 *    serviría tal cual.
 *  - Que `hooks.client.ts` registre su estrategia ANTES de la primera lectura
 *    del cliente. Si llegara tarde, el runtime resuelve por `navigator.languages`
 *    y CACHEA esa respuesta —`localeInitiallySet` en `runtime.js`— así que el
 *    error se quedaría puesto para toda la sesión.
 */

test('sin cuenta, un navegador en inglés recibe la app en inglés', async ({ page }) => {
  await page.goto('/entrar');

  // El texto y el atributo, los dos: el atributo puede salir bien y el texto
  // mal si el `load` no ve el idioma, y al revés si falla el reemplazo.
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByLabel('Password')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});

test('el marcador de idioma no se sirve crudo', async ({ page }) => {
  // Explícito y aparte porque el modo de fallo es silencioso: si el
  // `transformPageChunk` no encontrara `%lang%`, el HTML saldría con el
  // marcador literal y la página se vería perfecta igual.
  const respuesta = await page.goto('/entrar');
  const html = (await respuesta!.text());
  expect(html).not.toContain('%lang%');
  expect(html).not.toContain('%tema%');
});

test('con la cuenta en castellano, el navegador en inglés pierde', async ({ page }) => {
  /*
    El caso que de verdad discrimina, y por eso la cabecera y la columna se
    contradicen: navegador en inglés, cuenta en castellano.

    Si la estrategia `custom-usuario` no encontrara su entrada —el `WeakMap` de
    `server/idioma.ts` clavado al `Request` original— la cadena caería a
    `preferredLanguage`, la app seguiría andando y esto saldría en inglés.
  */
  await entrarEnIngles(page);

  // La cuenta sembrada arranca con `idioma` en nulo, o sea siguiendo al
  // navegador: hasta acá, inglés.
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');

  await page.goto('/perfil');
  await page.getByRole('button', { name: 'Español', exact: true }).click();

  // Y ahora la columna manda, contra un navegador que sigue en inglés.
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(page.getByRole('link', { name: 'Explorar' }).first()).toBeVisible();

  // Se devuelve a «seguí al navegador» aunque la cuenta sea de este fichero: si
  // alguna vez se agrega otra prueba acá abajo, hereda la columna limpia. El
  // rótulo va en castellano porque la app ya está en castellano.
  await page.getByRole('button', { name: 'Como el navegador' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});

test('traducir un rótulo no deja al riel sin estilos', async ({ page }) => {
  /*
    Esto pasó, y es el defecto más caro que produjo la traducción.

    `app.css` estilaba el riel entero con `nav[aria-label='Principal']`: veintidós
    selectores colgados del TEXTO CASTELLANO de una etiqueta de accesibilidad. Al
    traducirla a «Main» dejaron de coincidir todos a la vez, y el riel apareció
    como una lista de enlaces sueltos arriba a la izquierda. En castellano se
    seguía viendo perfecto, así que ninguna de las 144 pruebas existentes lo vio:
    todas miran roles y texto, y ninguna mira si algo tiene estilos.

    Se comprueba una propiedad que SOLO puede venir de esas reglas —el ancho fijo
    del riel y su columna en la rejilla—, no que la clase exista: que la clase
    esté puesta no prueba que el CSS la use.
  */
  await entrarEnIngles(page);
  await page.setViewportSize({ width: 1400, height: 900 });

  const riel = page.locator('nav.principal');
  await expect(riel).toBeVisible();

  const medidas = await riel.evaluate((n) => {
    const cs = getComputedStyle(n);
    return {
      gridColumn: cs.gridColumn,
      flexDirection: cs.flexDirection,
      ancho: n.getBoundingClientRect().width
    };
  });

  expect(medidas.flexDirection).toBe('column');
  expect(medidas.gridColumn).toContain('1');
  // El riel es una columna angosta, no una fila que ocupa la pantalla.
  expect(medidas.ancho).toBeLessThan(400);
});

/*
  Las pantallas que el spec da por traducidas, recorridas en inglés.

  Existe porque TODAS las demás garantías miran para otro lado. `svelte-check` no
  ve texto. Las 140 pruebas en castellano demuestran que el castellano no cambió,
  que no es lo mismo que el inglés esté completo. Y el contador
  (`npm run i18n:pendientes`) ya mintió tres veces de tres formas distintas —
  buscaba acentos, descartaba palabras capitalizadas, y su regex de comentarios
  se comía plantilla— y las tres se descubrieron mirando una captura.

  Sobre todo, hay una clase que el contador NO PUEDE ver por construcción: el
  texto pegado a una expresión de Svelte, como `· {paginas} pág.{/if}`, que no
  queda entre dos etiquetas ni entre comillas. Esa clase se encontró a mano con
  un grep de «pág.», y sigue suelta en los archivos que faltan.

  Se mira el ARMAZÓN y no el contenido: los títulos, los autores y las notas son
  datos de la biblioteca y están en castellano a propósito —es lo que dice
  `idiomas.ts`—. Por eso las palabras que se buscan son de interfaz, y el texto
  se toma de los roles que forman la interfaz.
*/
const PANTALLAS = [
  '/',
  '/explorar/etiqueta',
  '/buscar',
  '/lecturas',
  '/listas',
  '/prestamos',
  '/sitios',
  '/obra/1',
  '/obra/nueva',
  '/obra/nueva?modo=mano',
  '/importar',
  '/escanear',
  '/admin',
  '/admin/localizaciones',
  '/admin/usuarios',
  '/admin/catalogo',
  '/perfil',
  '/admin/revision'
];

/*
  Dos listas, y la distinción no es cosmética.

  Las EXACTAS son etiquetas de una palabra, y una palabra suelta también puede
  ser un dato: «Editorial del Sur» es una editorial de verdad y «Lang» es el
  nombre de una cuenta. Se exige que el texto del elemento SEA la palabra, no que
  la contenga. La primera versión de esta prueba señalaba las dos como fugas.

  Las FRASES no pueden ser un dato de esta biblioteca en ningún caso, así que se
  buscan en cualquier posición: es lo que atrapa el texto pegado a una expresión
  —«312 pág.»— que es justo lo que el contador no puede ver.
*/
const EXACTAS = new Set([
  'Guardar', 'Cancelar', 'Borrar', 'Prestar', 'Devolver', 'Mover', 'Buscar',
  'Agregar', 'Crear', 'Renombrar', 'Nombre', 'Idioma', 'Editorial', 'Año',
  'Páginas', 'Portada', 'Sitios', 'Reseñas', 'Notas', 'Ejemplares', 'Formato',
  'Título', 'Autores', 'Sinopsis', 'Leyendo', 'Pendiente', 'Terminado'
]);

const FRASES =
  /\b(pág\.|Todavía|Ningún libro|No hay|No queda|Quién lo|Dónde está|Al azar|Anterior|Siguiente)\b/;

test('ninguna pantalla migrada filtra castellano en su armazón', async ({ page }) => {
  await entrarEnIngles(page);

  const fugas: string[] = [];

  for (const ruta of PANTALLAS) {
    await page.goto(ruta);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');

    // Botones, enlaces, encabezados y etiquetas: la interfaz, sin el contenido.
    const textos = await page
      .locator('button, a, h1, h2, h3, label, th, summary, legend, option')
      .allInnerTexts();

    for (const texto of textos) {
      const limpio = texto.replace(/\s+/g, ' ').trim();
      if (EXACTAS.has(limpio)) { fugas.push(`${ruta} · «${limpio}» (etiqueta)`); continue; }
      const frase = FRASES.exec(limpio);
      if (frase) fugas.push(`${ruta} · «${limpio.slice(0, 60)}» (${frase[0]})`);
    }
  }

  expect(fugas, `castellano en el armazón:\n${fugas.join('\n')}`).toEqual([]);
});

test('un error de formulario también llega en inglés', async ({ page }) => {
  /*
    Los ~200 mensajes de error del servidor —`error_*`, `ruta_*`, `dom_*`— solo
    aparecen DESPUÉS de un POST fallido, así que ninguna otra prueba los pone en
    una pantalla. La de fuga navega, y por tanto solo hace GET. La de
    renderizado demuestra que la frase se arma, no que esté conectada a la
    guarda correcta ni que sobreviva el viaje `acción → fail → form.error → DOM`.

    Un solo caso alcanza para probar ese viaje entero, y se elige uno que falla
    por un motivo real y sin efectos: cambiar la contraseña escribiendo mal la
    actual.
  */
  await entrarEnIngles(page);
  await page.goto('/perfil');

  await page.getByLabel('Current password').fill('la-que-no-es');
  await page.getByLabel('New password').fill('otra-cualquiera-larga');
  await page.getByRole('button', { name: 'Change the password' }).click();

  const error = page.locator('.error').first();
  await expect(error).toBeVisible();

  // En inglés y no en castellano: lo que se comprueba es que el mensaje del
  // SERVIDOR cruzó traducido, no que exista un mensaje.
  const texto = (await error.innerText()).trim();
  expect(texto, `el error del servidor salió en castellano: «${texto}»`)
    .not.toMatch(/\b(contraseña|Sesión|inválid|No se pudo|Elegí|Necesitás)\b/i);
  expect(texto.length, 'el error salió vacío').toBeGreaterThan(3);
});

test('el cliente no contradice al servidor al hidratar', async ({ page }) => {
  /*
    La hidratación es donde se vería que `hooks.client.ts` llegó tarde: el
    servidor dibuja en inglés y el cliente, resolviendo por su cuenta, podría
    dibujar otra cosa.

    Se miran los avisos de la consola porque Svelte los emite ahí y no rompe
    nada: la página se ve bien y el defecto solo aparece al navegar.
  */
  const avisos: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'warning' || msg.type() === 'error') avisos.push(msg.text());
  });

  await entrarEnIngles(page);

  // Una navegación del lado del cliente, que es donde el runtime del navegador
  // resuelve el idioma por su cuenta.
  await page.getByRole('link', { name: 'Browse' }).first().click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('navigation', { name: 'Browse by' })).toBeVisible();

  expect(avisos.filter((a) => /hydrat|mismatch/i.test(a))).toEqual([]);
});
