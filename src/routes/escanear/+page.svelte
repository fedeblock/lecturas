<script lang="ts">
  import { enhance } from '$app/forms';
  import { goto } from '$app/navigation';
  import { onDestroy, tick, untrack } from 'svelte';
  import { iniciarCamara, type DetenerCamara } from '$lib/client/escaneo/camara';
  import YaEnElCatalogo from '$lib/componentes/YaEnElCatalogo.svelte';
  import Rotulo from '$lib/componentes/Rotulo.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  let isbn = $state('');
  let video = $state<HTMLVideoElement>();
  let formularioConsulta = $state<HTMLFormElement>();
  let detener = $state<DetenerCamara | null>(null);
  let errorCamara = $state<string | null>(null);
  let camaraSolicitada = $state(false);
  /**
   * El sitio elegido ARRANCA con lo que dice el servidor, que lo leyó de la cookie.
   *
   * Antes arrancaba en `''` y se restauraba desde `sessionStorage` en `onMount`, con
   * dos consecuencias que se vieron usándolo en un teléfono: la elección se perdía al
   * cerrar la pestaña, y hasta que hidrataba el selector mostraba «Elegí un sitio»
   * aunque hubiera una elección guardada.
   */
  // `untrack`: es un valor SEMILLA, no un espejo de `data`. Quien elige otro sitio
  // manda, y una recarga de `data` no debe pisarle la elección — el mismo motivo por
  // el que la bio del perfil se inicializa así.
  let sitioId = $state(untrack(() => data.sitioElegido));
  let sitioDeFormularioProcesado = $state<string | null>(null);
  let isbnDeFormularioProcesado = $state<string | null>(null);
  let sesion = $state<Array<{
    id: number; isbn: string; obraId: number; titulo: string;
    sitioId: number; notaEjemplar: string | null; creado: string;
  }>>([]);

  /**
   * La lista de sitios es la del SERVIDOR, sin copia local.
   *
   * Estaba como `$state([])` rellenado por un `$effect`, y eso significaba que el
   * HTML que manda el servidor no tenía ni un `<option>` de sitio: aparecían recién
   * al hidratar. Medido contra el servidor de producción, el select venía con
   * «Elegí un sitio» y «Crear nuevo sitio…» y nada más — que es exactamente lo que se
   * vio en el teléfono: un selector que no ofrece ningún sitio.
   *
   * El `sitioCreado` que devuelve la acción no hace falta empalmarlo a mano:
   * `use:enhance` invalida los datos al terminar, así que `load` corre otra vez y la
   * lista ya viene con el nuevo.
   */
  const sitios = $derived(data.sitios);

  async function abrirCamara() {
    if (!video || detener) return;
    errorCamara = null;
    camaraSolicitada = true;
    try {
      detener = await iniciarCamara(video, async (codigo) => {
        detener = null;
        isbn = codigo;
        await tick();
        formularioConsulta?.requestSubmit();
      });
    } catch {
      errorCamara = 'No pudimos abrir la cámara. Probá escribiendo el ISBN.';
      camaraSolicitada = false;
    }
  }

  function cerrarCamara() {
    detener?.();
    detener = null;
    camaraSolicitada = false;
  }

  async function volverCamara() {
    cerrarCamara();
    isbn = '';
    await goto('/escanear');
    await tick();
    void abrirCamara();
  }

  onDestroy(cerrarCamara);

  /**
   * Elegir un sitio ya no escribe en `sessionStorage`: lo recuerda el SERVIDOR, en
   * una cookie, en cuanto el id llega por cualquiera de los formularios de esta
   * pantalla. Así la elección sobrevive a cerrar la pestaña y llega marcada en el
   * primer HTML, sin depender de que el JavaScript haya corrido.
   */
  function seleccionarSitio(elegida: string) {
    sitioId = elegida;
  }

  function cambiarSitio(evento: Event) {
    seleccionarSitio((evento.currentTarget as HTMLSelectElement).value);
  }

  $effect(() => {
    const isbnDeResultado = form && 'isbn' in form ? form.isbn : undefined;
    if (isbnDeResultado && isbnDeResultado !== isbnDeFormularioProcesado) {
      isbnDeFormularioProcesado = isbnDeResultado;
      isbn = isbnDeResultado;
    }
    const sitioDeResultado = form && 'sitioId' in form ? form.sitioId : undefined;
    if (sitioDeResultado && sitioDeResultado !== sitioDeFormularioProcesado) {
      sitioDeFormularioProcesado = sitioDeResultado;
      seleccionarSitio(sitioDeResultado);
    }
    const nuevo = form?.ejemplar;
    if (nuevo && !sesion.some((item) => item.id === nuevo.id)) sesion.unshift(nuevo);
    if (form?.ejemplarActualizado) {
      sesion = sesion.map((item) => item.id === form.ejemplarActualizado.id ? { ...item, ...form.ejemplarActualizado } : item);
    }
    if (form?.ejemplarBorradoId) sesion = sesion.filter((item) => item.id !== form.ejemplarBorradoId);
    // El sitio recién creado queda elegido. La LISTA no se toca: ya vino en `data`
    // porque `use:enhance` invalidó y `load` corrió otra vez.
    const creada = form?.sitioCreado;
    if (creada && String(creada.id) !== sitioId) seleccionarSitio(String(creada.id));
  });

  $effect(() => {
    if (form?.paso === 'esperando' && camaraSolicitada && !detener) void abrirCamara();
  });
</script>

<svelte:head><title>Escanear libros · BlockReads</title></svelte:head>

<div class="cabecera-pantalla">
  <div class="titulo">
    <h1>Escanear libros</h1>
    <p class="bajada">
      Mostrá el código de barras. También podés escribir el ISBN. Todo lo de esta
      sesión entra en el mismo sitio.
    </p>
  </div>
  <div class="acciones">
    {#if detener}<button type="button" class="secundario chico" onclick={cerrarCamara}>Cerrar cámara</button>
    {:else}<button type="button" class="chico" onclick={abrirCamara}>Abrir cámara</button>{/if}
  </div>
</div>

{#if form?.mensaje}<p class="exito">{form.mensaje}</p>{/if}

<!--
  Dos columnas: la cámara y lo que sale de ella a la izquierda, LA SESIÓN al
  costado. Antes el visor ocupaba el ancho entero y todo el alto de la pantalla
  —una mano gigante sosteniendo un libro— y lo único que no se veía era lo único
  que hace falta saber mientras se escanea: qué libros ya entraron. Cada libro
  escaneado desaparecía de la vista apenas se guardaba.
  La cámara va primera en el marcado para que al envolverse —un teléfono— quede
  arriba, que es donde se apunta; la sesión sigue en la misma pantalla, no en otra.
-->
<div class="escaneo">
  <div class="camara">
    <!-- Proporción fija y tope de alto: una cámara es un instrumento con el que se
         apunta a un código de barras, no una foto a sangre. -->
    <section class="visor-escaneo panel hundido" aria-label="Vista de la cámara">
      <video bind:this={video} autoplay muted playsinline></video>
    </section>
    {#if errorCamara}<p class="error">{errorCamara}</p>{/if}
    <p class="ayuda">
      Con luz de frente y el código dentro del recuadro lee en menos de un segundo.
      Si no lo encuentra, escribí el ISBN al costado: es el mismo camino.
    </p>

    {#if form?.paso === 'confirmar'}
      <h2>Confirmar libro</h2>
      {#if form.yaEsta}<YaEnElCatalogo paradero={form.yaEsta} />{/if}
      <article class="tarjeta">
        <strong>{form.libro.titulo}</strong>
        {#if form.libro.autores.length}<span class="autores">{form.libro.autores.join(', ')}</span>{/if}
        <span class="subtitulo">{form.libro.idioma}{#if form.libro.anio} · {form.libro.anio}{/if}{#if form.libro.editorial} · {form.libro.editorial}{/if}{#if form.libro.paginas} · {form.libro.paginas} pág.{/if}</span>
        {#if form.tienePortada}<span class="sello">Portada disponible</span>{/if}
      </article>
      {@const repetido = sesion.some((item) => item.isbn === form.isbn)}
      <form method="POST" action="?/confirmar" use:enhance>
        <input type="hidden" name="isbn" value={form.isbn} />
        <input type="hidden" name="metadatos" value={JSON.stringify(form.resultado)} />
        <input type="hidden" name="sitioId" value={sitioId} />
        {#if repetido}
          <p class="error">Este ISBN ya se escaneó en esta sesión. Para agregar otra copia, explicá por qué.</p>
          <div class="campo">
            <label for="nota-duplicado">Nota de la segunda copia</label>
            <input id="nota-duplicado" name="notaEjemplar" required />
          </div>
        {/if}
        <div class="fila">
          <button type="submit">Agregar ejemplar</button>
          <button type="button" class="secundario" onclick={volverCamara}>Volver a la cámara</button>
        </div>
      </form>
    {:else if form?.paso === 'sin-datos'}
      {#if form.yaEsta}<YaEnElCatalogo paradero={form.yaEsta} />{/if}
      <p class="vacio">No encontramos una ficha para este ISBN.</p>
      <p>Podés guardarlo igual y vamos a volver a buscar los datos después.</p>
      {@const repetido = sesion.some((item) => item.isbn === form.isbn)}
      <form method="POST" action="?/confirmar" use:enhance>
        <input type="hidden" name="isbn" value={form.isbn} />
        <input type="hidden" name="sinDatos" value="1" />
        <input type="hidden" name="sitioId" value={sitioId} />
        <!--
          Cómo llamarlo mientras no haya datos. Sin esto el título es «ISBN 9788499180304»
          y una sesión de veinte libros sin ficha es una lista de veinte números donde no
          se puede saber cuál es cuál.

          Opcional a propósito: escaneando cien libros a toda velocidad nadie quiere
          teclear. Y solo aparece si el libro NO está ya en el catálogo — si está, el
          nombre que tiene manda, porque cambiarlo mandaría el libro a la cola de revisión
          en vez de sumar la copia.
        -->
        {#if !form.yaEsta}
          <div class="campo">
            <label for="titulo-provisional">¿Qué libro es? (opcional)</label>
            <input id="titulo-provisional" name="tituloProvisional" type="text" maxlength="300"
              placeholder="El nombre de la tapa, para reconocerlo" />
            <small class="subtitulo">
              Es provisional: cuando algún proveedor conozca el ISBN, su ficha reemplaza
              esto. Para un nombre que no se pise, editá la ficha del libro.
            </small>
          </div>
        {/if}
        {#if repetido}
          <p class="error">Este ISBN ya se escaneó en esta sesión. Para agregar otra copia, explicá por qué.</p>
          <div class="campo">
            <label for="nota-duplicado">Nota de la segunda copia</label>
            <input id="nota-duplicado" name="notaEjemplar" required />
          </div>
        {/if}
        <div class="fila">
          <button type="submit">Guardar ISBN sin ficha</button>
          <button type="button" class="secundario" onclick={volverCamara}>Volver a la cámara</button>
        </div>
      </form>
    {:else if form?.paso === 'revision'}
      <p class="error">Este ISBN se parece a una edición existente y quedó para revisar.</p>
    {/if}
  </div>

  <!-- La sesión: el estado que se consulta a cada rato mientras se escanea. En qué
       sitio están entrando, cuántos van, y deshacer el último. -->
  <div class="sesion">
    <Rotulo contador={sesion.length}>Esta sesión</Rotulo>

    <form bind:this={formularioConsulta} method="POST" action="?/consultar" use:enhance>
      <ul class="ops">
        <li class="op">
          <!-- El rótulo visible es corto porque la columna es angosta; el nombre
               accesible es la pregunta entera. -->
          <span class="rotulo-op">Sitio</span>
          <select
            id="sitioId"
            name="sitioId"
            aria-label="Sitio de esta sesión"
            bind:value={sitioId}
            onchange={cambiarSitio}
          >
            <option value="">Elegí un sitio</option>
            {#each sitios as sitio (sitio.id)}<option value={String(sitio.id)}>{sitio.nombre}</option>{/each}
            <option value="nueva">Crear nuevo sitio…</option>
          </select>
          <p class="ayuda">Todo lo que se escanee entra ahí. Se puede cambiar después, libro por libro.</p>
        </li>
        <li class="op">
          <label class="rotulo-op" for="isbn">ISBN</label>
          <input id="isbn" name="isbn" bind:value={isbn} inputmode="numeric" placeholder="9788499180304" required />
          <span class="acciones"><button type="submit" class="chico">Buscar ISBN</button></span>
        </li>
        {#if form?.error}<li class="op"><p class="error">{form.error}</p></li>{/if}
      </ul>
    </form>

    {#if sitioId === 'nueva'}
      <ul class="ops">
        <li class="op">
          <label class="rotulo-op" for="nueva-sitio">Nuevo sitio</label>
          <form method="POST" action="?/crearSitio" use:enhance class="en-linea">
            <input id="nueva-sitio" name="nombre" placeholder="Living, estante 3" required />
            <button type="submit" class="chico">Crear sitio</button>
          </form>
        </li>
      </ul>
    {/if}

    {#if sesion.length === 0}
      <p class="vacio">Todavía no entró ninguno.</p>
    {:else}
      <ul class="ops sesion-lista">
        {#each sesion as item (item.id)}
          <li class="op">
            <span class="cuerpo">
              <!-- El TÍTULO y no solo el ISBN, y enlazado a la ficha: es la respuesta a
                   «de qué libro hablamos» y a «cómo lo abro para editarlo». El ISBN queda
                   al lado en mono, que es la voz del catálogo. -->
              <a class="titulo-obra" href="/obra/{item.obraId}">{item.titulo}</a>
              <span class="subtitulo dato">{item.isbn}</span>
              <span class="subtitulo">Agregado {new Date(item.creado).toLocaleString('es-ES')}</span>
            </span>
            <form method="POST" action="?/editarEjemplar" use:enhance class="en-linea">
              <input type="hidden" name="ejemplarId" value={item.id} />
              <select name="sitioId" value={item.sitioId} aria-label="Sitio de este ejemplar">
                {#each sitios as sitio (sitio.id)}<option value={sitio.id}>{sitio.nombre}</option>{/each}
              </select>
              <input name="notaEjemplar" value={item.notaEjemplar ?? ''} placeholder="Nota" aria-label="Nota de este ejemplar" />
              <button type="submit" class="secundario chico">Guardar</button>
            </form>
            <span class="acciones">
              <form method="POST" action="?/borrarEjemplar" use:enhance>
                <input type="hidden" name="ejemplarId" value={item.id} />
                <button type="submit" class="secundario chico">Borrar copia</button>
              </form>
            </span>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</div>

<style>
  /* Dos columnas que se envuelven por ancho intrínseco, sin punto de quiebre: la
     cámara pide más sitio que la sesión, así que se le da el doble de crecimiento
     y una base mayor. */
  .escaneo {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: var(--espacio-10);
  }

  .camara {
    flex: 2 1 20rem;
    min-width: 0;
  }

  .sesion {
    flex: 1 1 16rem;
    min-width: 0;
  }

  /* El visor no crece a lo alto: 22rem es lo que hace falta para encuadrar un
     código de barras, y de ahí para arriba solo empuja la sesión fuera de la
     pantalla. */
  .camara :global(.visor-escaneo) {
    max-height: 22rem;
    padding: 0;
  }

  /* El rótulo de la sesión abre la columna: no lleva el margen de arriba que un
     rótulo pone cuando separa dos bloques apilados. */
  .sesion :global(h3) {
    margin-top: 0;
  }

  .sesion-lista {
    margin-top: var(--espacio-5);
  }

  .sesion-lista .titulo-obra,
  .sesion-lista .subtitulo {
    display: block;
  }
</style>
