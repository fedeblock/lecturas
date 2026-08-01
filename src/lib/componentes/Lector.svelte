<script lang="ts">
  import { onMount, onDestroy, untrack } from 'svelte';
  import { enhance } from '$app/forms';
  import { formatearTamano } from '$lib/tamano';

  /**
   * El lector de libros, dentro de su propia pantalla.
   *
   * Es un componente y no el `+page.svelte` entero por un motivo concreto:
   * SvelteKit reutiliza la instancia de una página cuando solo cambia un
   * parámetro de la ruta, así que ir de `/leer/12` a `/leer/13` no volvería a
   * correr `onMount` y se seguiría viendo el libro anterior. La página lo
   * monta dentro de un `{#key}`, y así cada libro empieza de cero.
   */
  type Libro = {
    ejemplarId: number;
    obraId: number;
    titulo: string;
    autores: string | null;
    formatoUrl: string;
    bytes: number | null;
    posicion: { cfi: string; fraccion: number } | null;
    yaLeyendo: boolean;
  };

  let { libro }: { libro: Libro } = $props();

  /** `<foliate-view>`, tipado con lo poco que esta pantalla le pide. */
  type VistaFoliate = HTMLElement & {
    open(fichero: File): Promise<void>;
    init(opciones: { lastLocation?: string | null }): Promise<void>;
    next(): Promise<void>;
    prev(): Promise<void>;
    goTo(destino: unknown): Promise<unknown>;
    renderer: { setAttribute(nombre: string, valor: string): void };
    book?: { toc?: { label: string; href: string }[] };
  };

  type Relocate = CustomEvent<{
    fraction?: number;
    cfi?: string;
    tocItem?: { label?: string } | null;
  }>;

  let contenedor: HTMLDivElement;
  let vista: VistaFoliate | null = null;

  let cargando = $state(true);
  let errorCarga = $state<string | null>(null);
  let indice = $state<{ label: string; href: string }[]>([]);
  let indiceAbierto = $state(false);

  // `untrack` porque son el valor INICIAL a propósito: a partir del montaje los
  // mueve el lector, no el servidor. Sin él, Svelte avisa —con razón— de que
  // leer un `$props()` dentro de un `$state()` suele ser un error.
  let porcentaje = $state(untrack(() => libro.posicion?.fraccion ?? 0));
  let leyendo = $state(untrack(() => libro.yaLeyendo));
  let capitulo = $state<string | null>(null);

  // El tamaño del cuerpo del libro. Vive en el navegador y no en la base: es
  // una preferencia de lectura de este rato, no un dato del catálogo.
  let escala = $state(100);
  const PASO = 10;
  const MIN = 70;
  const MAX = 180;

  const tamano = $derived(formatearTamano(libro.bytes));
  // Los 27 ficheros de más de 10 MB de la biblioteca, y el de 240. Bajarlos
  // enteros en un teléfono va mal, y conviene decirlo antes y no a mitad.
  const esPesado = $derived((libro.bytes ?? 0) > 25 * 1024 * 1024);

  // --- Guardado de la posición -------------------------------------------
  //
  // Dos disparos, y hacen falta los dos: el debounce cubre la lectura normal
  // —pasar páginas emite `relocate` en cada página y no hay que escribir una
  // vez por página— y `pagehide` cubre lo único que el debounce no puede, que
  // es cerrar la pestaña antes de que venza.
  const ESPERA = 2000;
  let temporizador: ReturnType<typeof setTimeout> | null = null;
  let pendiente: { cfi: string; fraccion: number } | null = null;

  const urlPosicion = $derived(`/leer/${libro.ejemplarId}/posicion`);

  function programarGuardado(posicion: { cfi: string; fraccion: number }) {
    pendiente = posicion;
    if (temporizador) clearTimeout(temporizador);
    temporizador = setTimeout(guardar, ESPERA);
  }

  async function guardar() {
    if (!pendiente) return;
    const cuerpo = JSON.stringify(pendiente);
    pendiente = null;
    try {
      await fetch(urlPosicion, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: cuerpo
      });
    } catch {
      // Perder una posición no justifica interrumpir a quien está leyendo. El
      // próximo `relocate` vuelve a intentarlo, y `pagehide` es la red.
    }
  }

  function guardarAlSalir() {
    if (!pendiente) return;
    // `sendBeacon` no admite cabeceras, así que el tipo viaja en el Blob. Es
    // lo único que sobrevive al cierre de la pestaña.
    navigator.sendBeacon(
      urlPosicion,
      new Blob([JSON.stringify(pendiente)], { type: 'application/json' })
    );
    pendiente = null;
  }

  // --- Arranque -----------------------------------------------------------

  onMount(async () => {
    try {
      // Import dinámico y no estático: `view.js` hace `customElements.define`
      // al cargarse, y eso solo existe en el navegador.
      await import('$lib/vendor/foliate-js/view.js');

      const respuesta = await fetch(`/ebook/${libro.ejemplarId}/${libro.formatoUrl}`);
      if (!respuesta.ok) throw new Error(`El servidor respondió ${respuesta.status}.`);

      const blob = await respuesta.blob();
      // El nombre y el tipo importan: `makeBook` reconoce EPUB y MOBI por sus
      // bytes iniciales, pero FB2 solo por la extensión o el MIME.
      const fichero = new File([blob], `libro.${libro.formatoUrl}`, {
        type: respuesta.headers.get('content-type') ?? ''
      });

      vista = document.createElement('foliate-view') as VistaFoliate;
      vista.addEventListener('relocate', alMoverse as EventListener);
      contenedor.append(vista);

      await vista.open(fichero);
      vista.renderer.setAttribute('max-inline-size', '38rem');
      vista.renderer.setAttribute('gap', '6');
      vista.renderer.setAttribute('margin', '48px');

      // `lastLocation` acepta el CFI tal cual: es lo que devolvió `getCFI` la
      // última vez, y foliate lo resuelve solo, sea real (EPUB) o sintético
      // (MOBI, FB2).
      await vista.init({ lastLocation: libro.posicion?.cfi ?? null });

      indice = vista.book?.toc ?? [];
      cargando = false;
    } catch (e) {
      errorCarga = e instanceof Error ? e.message : 'No se pudo abrir el libro.';
      cargando = false;
    }
  });

  onDestroy(() => {
    if (temporizador) clearTimeout(temporizador);
    // En una navegación interna no hay `pagehide`: este es el cierre que evita
    // perder los últimos segundos de lectura.
    guardarAlSalir();
  });

  function alMoverse(evento: Relocate) {
    const { fraction, cfi, tocItem } = evento.detail;
    // `fraction` es del LIBRO ENTERO, no de la sección: lo calcula
    // SectionProgress pesando cada sección por su tamaño.
    if (typeof fraction === 'number') porcentaje = Math.round(fraction * 100);
    if (tocItem?.label) capitulo = tocItem.label;
    if (cfi) programarGuardado({ cfi, fraccion: porcentaje });
  }

  function cambiarEscala(delta: number) {
    escala = Math.min(MAX, Math.max(MIN, escala + delta));
  }

  function irA(href: string) {
    indiceAbierto = false;
    vista?.goTo(href);
  }

  function alTeclado(evento: KeyboardEvent) {
    if (evento.key === 'ArrowRight') vista?.next();
    if (evento.key === 'ArrowLeft') vista?.prev();
    if (evento.key === 'Escape') indiceAbierto = false;
  }
</script>

<svelte:window onkeydown={alTeclado} onpagehide={guardarAlSalir} />

<div class="lector" style="--escala-lectura: {escala}%">
  <header class="barra">
    <a class="salir" href="/obra/{libro.obraId}">← Volver</a>

    <span class="obra">
      <span class="titulo-obra">{libro.titulo}</span>
      {#if libro.autores}<span class="autores-obra">{libro.autores}</span>{/if}
    </span>

    <span class="controles">
      {#if indice.length > 0}
        <button
          type="button"
          class="secundario"
          aria-expanded={indiceAbierto}
          onclick={() => (indiceAbierto = !indiceAbierto)}
        >Índice</button>
      {/if}

      <span class="escala" role="group" aria-label="Tamaño del texto">
        <button
          type="button" class="secundario" onclick={() => cambiarEscala(-PASO)}
          disabled={escala <= MIN} aria-label="Achicar el texto"
        >A−</button>
        <span class="valor-escala">{escala}%</span>
        <button
          type="button" class="secundario" onclick={() => cambiarEscala(PASO)}
          disabled={escala >= MAX} aria-label="Agrandar el texto"
        >A+</button>
      </span>

      <!-- Hojear no publica: abrir el lector no marca nada, y guardar la
           posición tampoco. Empezar a leer sigue siendo un acto deliberado, y
           este es el botón que lo hace. -->
      {#if leyendo}
        <span class="sello">Leyendo</span>
      {:else}
        <form
          method="POST"
          action="?/leyendo"
          use:enhance={() => async ({ update }) => {
            leyendo = true;
            await update({ reset: false });
          }}
        >
          <button type="submit">Marcar como leyendo</button>
        </form>
      {/if}
    </span>
  </header>

  <div class="pagina" bind:this={contenedor}>
    <!-- Dentro de `.pagina` y no al lado a propósito: es el único ancestro
         posicionado, así que acá la lámina cae debajo de la barra en vez de
         taparla. Lámina y no modal: el sistema no tiene modales. Se cierra
         eligiendo un capítulo, con Escape, o volviendo a apretar «Índice». -->
    {#if indiceAbierto}
      <nav class="indice" aria-label="Índice del libro">
        <ul class="lista-simple">
          {#each indice as item (item.href)}
            <li>
              <button type="button" class="enlace-indice" onclick={() => irA(item.href)}>
                {item.label}
              </button>
            </li>
          {/each}
        </ul>
      </nav>
    {/if}

    {#if cargando}
      <p class="vacio">
        Abriendo «{libro.titulo}»{#if tamano} — {tamano}{/if}…
        {#if esPesado}
          <br />Este libro es grande: en un teléfono puede tardar bastante.
        {/if}
      </p>
    {/if}
    {#if errorCarga}
      <p class="error">
        No se pudo abrir el libro. {errorCarga}
        <br />
        <a href="/ebook/{libro.ejemplarId}/{libro.formatoUrl}">
          Descargarlo y abrirlo aparte
        </a>
      </p>
    {/if}
  </div>

  <footer class="pie">
    <!-- El único gráfico del sistema: una raya de 3px. -->
    <span class="progreso" role="img" aria-label="{porcentaje} por ciento leído">
      <span class="relleno" style="width: {porcentaje}%"></span>
    </span>
    <span class="cifras">
      {#if capitulo}<span class="capitulo">{capitulo}</span>{/if}
      <span class="pct">{porcentaje}%</span>
    </span>
  </footer>
</div>

<style>
  /* Alto completo y sin scroll de página: el que pagina es el libro, dentro de
     su propio iframe. */
  .lector {
    display: grid;
    grid-template-rows: auto 1fr auto;
    height: 100%;
    min-height: 0;
    background: var(--superficie-pagina);
  }

  .barra {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--espacio-3);
    padding: var(--espacio-3) var(--espacio);
    border-bottom: 1px solid var(--borde);
    background: var(--superficie-nav);
  }

  .salir {
    white-space: nowrap;
  }

  .obra {
    display: flex;
    flex-direction: column;
    min-width: 0;
    flex: 1;
  }

  .titulo-obra {
    font-family: var(--fuente-titulo);
    font-size: var(--texto-base);
    font-weight: var(--peso-semi);
    color: var(--texto-cuerpo);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .autores-obra {
    font-size: var(--texto-menor);
    color: var(--texto-apagado);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .controles {
    display: flex;
    align-items: center;
    gap: var(--espacio-3);
  }

  .escala {
    display: flex;
    align-items: center;
    gap: var(--espacio-2);
  }

  .valor-escala {
    font-family: var(--fuente-catalogo);
    font-size: var(--texto-sello);
    color: var(--texto-apagado);
    font-variant-numeric: tabular-nums;
    min-width: 4ch;
    text-align: center;
  }

  .indice {
    position: absolute;
    inset-block-start: 0;
    inset-inline-start: 0;
    z-index: 2;
    max-height: 60%;
    overflow-y: auto;
    margin: var(--espacio-3);
    padding: var(--espacio-3);
    /* Con `position: absolute` el ancho se encoge al contenido, y los títulos
       de capítulo largos se salían de la lámina. Se le da una medida propia,
       topada por la pantalla para que en un teléfono no la desborde. */
    width: min(22rem, calc(100% - var(--espacio-5)));
    background: var(--superficie-ficha);
    border: 1px solid var(--borde);
    border-radius: var(--radio-grande);
  }

  .enlace-indice {
    background: none;
    border: none;
    padding: var(--espacio-2) 0;
    min-height: var(--toque-min);
    color: var(--texto-enlace);
    font-family: var(--fuente-interfaz);
    font-size: var(--texto-secundario);
    text-align: left;
    width: 100%;
    cursor: pointer;
  }

  .pagina {
    position: relative;
    min-height: 0;
    display: grid;
  }

  /* El tamaño de letra del libro. Va al elemento de foliate, que lo propaga al
     iframe del contenido; el CSS del libro vive ahí adentro y no se escapa. */
  .pagina :global(foliate-view) {
    font-size: var(--escala-lectura);
  }

  .pagina .vacio,
  .pagina .error {
    place-self: center;
    max-width: var(--ancho-lectura);
    padding: var(--espacio);
    text-align: center;
  }

  .pie {
    display: flex;
    align-items: center;
    gap: var(--espacio-3);
    padding: var(--espacio-3) var(--espacio);
    border-top: 1px solid var(--borde);
    background: var(--superficie-nav);
  }

  .progreso {
    flex: 1;
    height: 3px;
    background: var(--superficie-hundida);
    border-radius: 3px;
    overflow: hidden;
  }

  .relleno {
    display: block;
    height: 100%;
    background: var(--accion-fondo);
  }

  .cifras {
    display: flex;
    align-items: baseline;
    gap: var(--espacio-3);
    min-width: 0;
  }

  .capitulo {
    font-size: var(--texto-menor);
    color: var(--texto-apagado);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 40ch;
  }

  .pct {
    font-family: var(--fuente-catalogo);
    font-size: var(--texto-sello);
    color: var(--texto-apagado);
    font-variant-numeric: tabular-nums;
  }
</style>
