<script lang="ts">
  import { page } from '$app/state';
  import { enhance } from '$app/forms';
  import { m } from '$lib/paraglide/messages.js';
  import { fechaYHora } from '$lib/formatos';
  import { goto } from '$app/navigation';
  import { onDestroy, tick, untrack } from 'svelte';
  import { iniciarCamara, anchoGuiaEnPantalla, type DetenerCamara } from '$lib/client/escaneo/camara';
  import YaEnElCatalogo from '$lib/componentes/YaEnElCatalogo.svelte';
  import Rotulo from '$lib/componentes/Rotulo.svelte';
  import type { PageProps } from './$types';
  import Aviso from '$lib/componentes/Aviso.svelte';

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
      // Además de los eventos: si el vídeo ya tenía metadatos cuando se enganchó
      // el stream, no hay `loadedmetadata` que esperar y la guía se quedaría sin
      // dibujar, en silencio. Si todavía no los tiene, esto no hace nada y el
      // evento la dibuja igual.
      medirVideo();
    } catch {
      errorCamara = m.escanear_camara_error();
      camaraSolicitada = false;
    }
  }

  function cerrarCamara() {
    detener?.();
    detener = null;
    camaraSolicitada = false;
    anchoNativo = 0;
    altoNativo = 0;
  }

  /*
    La guía de encuadre: un recuadro del tamaño MÍNIMO que tiene que ocupar el
    código para poder leerse.

    Se calcula y no se hornea. La resolución la negocia cada cámara —el mismo
    consejo vale «un séptimo del visor» a 1280x720 y casi un cuarto a 640x480—,
    así que la única instrucción que sirve en todas es la que se mide en vivo
    contra el `videoWidth` que haya salido. `resize` además de `loadedmetadata`
    porque un stream puede cambiar de tamaño sin volver a cargar metadatos.
  */
  let anchoVisor = $state(0);
  let altoVisor = $state(0);
  let anchoNativo = $state(0);
  let altoNativo = $state(0);
  const anchoGuia = $derived(anchoGuiaEnPantalla(
    { ancho: anchoNativo, alto: altoNativo },
    { ancho: anchoVisor, alto: altoVisor }
  ));

  function medirVideo() {
    if (!video) return;
    anchoNativo = video.videoWidth;
    altoNativo = video.videoHeight;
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
    const elegida = (evento.currentTarget as HTMLSelectElement).value;
    if (elegida === 'nueva') {
      creando = 'sitio';
      nombreNuevo = '';
      return;
    }
    creando = null;
    seleccionarSitio(elegida);
  }

  /*
    Crear se pide desde el propio desplegable, y el campo se abre DEBAJO.

    Los dos —«Dónde» y «Sitio»— funcionan igual: la última opción de la lista es
    «Crear…», elegirla despliega un campo con su «OK» pegado al renglón que lo
    pidió, y perder el foco cancela. Sin diálogo, sin botón «Cancelar» y sin un
    formulario suelto al final de la pantalla, que era donde caía el de sitio: a
    cuatro renglones de distancia del selector que lo había abierto.

    `creando` es cuál de los dos está abierto, nunca los dos: abrir uno cierra el
    otro por construcción.
  */
  let creando = $state<'localizacion' | 'sitio' | null>(null);
  let nombreNuevo = $state('');

  /**
   * Cancelar al perder el foco.
   *
   * `focusout` y no `blur` porque hace falta que burbujee: el foco se mueve del
   * campo a su propio botón «OK» al tocarlo, y eso NO es salir. Se mira
   * `relatedTarget` contra el contenedor; cuando es null —tocar fuera en un
   * teléfono— también se cancela.
   */
  function alSalirDelCampo(evento: FocusEvent) {
    const caja = evento.currentTarget as HTMLElement;
    const destino = evento.relatedTarget as Node | null;
    if (destino && caja.contains(destino)) return;
    cancelarCreacion();
  }

  /**
   * Enfoca el campo en cuanto aparece.
   *
   * Una acción y no el atributo `autofocus`: el navegador sólo lo honra de forma
   * fiable en la primera pintada del documento, y estos campos nacen mucho
   * después, al elegir «Crear…». Medido: con `autofocus` uno de los dos entraba
   * enfocado y el otro no.
   */
  function enfocar(el: HTMLInputElement) {
    el.focus();
  }

  function cancelarCreacion() {
    // El desplegable vuelve a lo que había: dejarlo en «Crear…» diría que se está
    // creando algo que ya no se está creando.
    if (creando === 'sitio') sitioId = data.sitioElegido;
    creando = null;
    nombreNuevo = '';
  }

  function alElegirDonde(evento: Event) {
    const select = evento.currentTarget as HTMLSelectElement;
    if (select.value === 'nueva') {
      // Se devuelve a la elegida en el acto: «Crear localización…» es una orden,
      // no un valor, y dejarla puesta rompería el `value` del formulario.
      select.value = data.localizacionElegida;
      creando = 'localizacion';
      nombreNuevo = '';
      return;
    }
    creando = null;
    select.form?.requestSubmit();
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

  /**
   * Al cambiar de localización, el sitio elegido deja de existir en la lista.
   *
   * El servidor ya suelta la cookie, pero `sitioId` es estado del navegador
   * sembrado una sola vez: se quedaba apuntando a un estante de la localización
   * anterior y el `<select>` salía EN BLANCO —un valor que ya no está entre sus
   * opciones no dibuja ninguna—. Se vuelve a «Elegí un sitio», que es la verdad.
   *
   * Converge solo: en cuanto vale `''` la condición deja de cumplirse.
   */
  $effect(() => {
    const disponibles = sitios.map((s) => String(s.id));
    if (sitioId && sitioId !== 'nueva' && !disponibles.includes(sitioId)) sitioId = '';
  });

  $effect(() => {
    if (form?.paso === 'esperando' && camaraSolicitada && !detener) void abrirCamara();
  });
</script>

<svelte:head><title>{m.escanear_titulo()} · {page.data.nombreApp}</title></svelte:head>

<div class="cabecera-pantalla">
  <div class="titulo">
    <h1>{m.escanear_titulo()}</h1>
    <p class="bajada">
      {m.escanear_bajada()}
    </p>
  </div>
  <div class="acciones">
    {#if detener}<button type="button" class="secundario chico" onclick={cerrarCamara}>{m.escanear_cerrar_camara()}</button>
    {:else}<button type="button" class="chico" onclick={abrirCamara}>{m.escanear_abrir_camara()}</button>{/if}
  </div>
</div>

{#if form?.mensaje}<Aviso clave={form}>{form.mensaje}</Aviso>{/if}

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
    <section
      class="visor-escaneo panel hundido"
      aria-label={m.escanear_vista_camara()}
      bind:clientWidth={anchoVisor}
      bind:clientHeight={altoVisor}
    >
      <video bind:this={video} autoplay muted playsinline
        onloadedmetadata={medirVideo} onresize={medirVideo}></video>
      <!-- Decorativo: lo que dice ya está escrito abajo, en la ayuda. -->
      {#if detener && anchoGuia}
        <div class="guia-encuadre" style="width: {anchoGuia}px" aria-hidden="true"></div>
      {/if}
    </section>
    {#if errorCamara}<p class="error">{errorCamara}</p>{/if}
    <!--
      La ayuda manda al recuadro y no a una fracción, porque la fracción depende
      de la resolución que negocie cada cámara y el recuadro no: se dibuja del
      tamaño medido, sea cual sea. Ver `ANCHO_MINIMO_CODIGO` en `camara.ts`.

      Antes decía «el código dentro del recuadro» —cualquier tamaño servía—.
      Medido sobre capturas reales del escáner, ese encuadre deja el código en
      ~45 px de visor: unos 92 px nativos, 0,97 px por barra. Ahí no se lee
      NUNCA, y no por el decodificador: con menos de un píxel por barra la
      información no está en la imagen.
    -->
    <p class="ayuda">
      {m.escanear_camara_ayuda()}
    </p>

    {#if form?.paso === 'confirmar'}
      <h2>{m.escanear_confirmar_libro()}</h2>
      {#if form.yaEsta}<YaEnElCatalogo paradero={form.yaEsta} />{/if}
      <article class="tarjeta">
        <strong>{form.libro.titulo}</strong>
        {#if form.libro.autores.length}<span class="autores">{form.libro.autores.join(', ')}</span>{/if}
        <span class="subtitulo">{form.libro.idioma}{#if form.libro.anio} · {form.libro.anio}{/if}{#if form.libro.editorial} · {form.libro.editorial}{/if}{#if form.libro.paginas} · {form.libro.paginas} pág.{/if}</span>
        {#if form.tienePortada}<span class="sello">{m.escanear_portada_disponible()}</span>{/if}
      </article>
      {@const repetido = sesion.some((item) => item.isbn === form.isbn)}
      <form method="POST" action="?/confirmar" use:enhance>
        <input type="hidden" name="isbn" value={form.isbn} />
        <input type="hidden" name="metadatos" value={JSON.stringify(form.resultado)} />
        <input type="hidden" name="sitioId" value={sitioId} />
        {#if repetido}
          <p class="error">{m.escanear_repetido()}</p>
          <div class="campo">
            <label for="nota-duplicado">{m.escanear_nota_segunda_copia()}</label>
            <input id="nota-duplicado" name="notaEjemplar" required />
          </div>
        {/if}
        <div class="fila">
          <button type="submit">{m.escanear_agregar_ejemplar()}</button>
          <button type="button" class="secundario" onclick={volverCamara}>{m.escanear_volver_camara()}</button>
        </div>
      </form>
    {:else if form?.paso === 'sin-datos'}
      {#if form.yaEsta}<YaEnElCatalogo paradero={form.yaEsta} />{/if}
      <p class="vacio">{m.escanear_sin_ficha()}</p>
      <p>{m.escanear_sin_ficha_ayuda()}</p>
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
            <label for="titulo-provisional">{m.escanear_que_libro_es()}</label>
            <input id="titulo-provisional" name="tituloProvisional" type="text" maxlength="300"
              placeholder={m.escanear_nombre_tapa()} />
            <small class="subtitulo">
              {m.escanear_provisional()}
            </small>
          </div>
        {/if}
        {#if repetido}
          <p class="error">{m.escanear_repetido()}</p>
          <div class="campo">
            <label for="nota-duplicado">{m.escanear_nota_segunda_copia()}</label>
            <input id="nota-duplicado" name="notaEjemplar" required />
          </div>
        {/if}
        <div class="fila">
          <button type="submit">{m.escanear_guardar_sin_ficha()}</button>
          <button type="button" class="secundario" onclick={volverCamara}>{m.escanear_volver_camara()}</button>
        </div>
      </form>
    {:else if form?.paso === 'revision'}
      <p class="error">{m.escanear_para_revisar()}</p>
    {/if}
  </div>

  <!-- La sesión: el estado que se consulta a cada rato mientras se escanea. En qué
       sitio están entrando, cuántos van, y deshacer el último. -->
  <div class="sesion">
    <Rotulo contador={sesion.length}>{m.escanear_esta_sesion()}</Rotulo>

    <!--
      DÓNDE estoy escaneando, antes de en qué estante.

      Se elige y se recuerda, igual que el sitio. Antes no se elegía: la lista de
      estantes salía de la localización a la que PERTENECE la cuenta, así que
      quien creaba una localización nueva no tenía cómo cargar libros en ella
      —seguía viendo los estantes de la vieja— y el «Crear nuevo sitio…» le
      dejaba el estante nuevo en la localización equivocada, sin avisar.

      Formulario propio y no un `$state`: la lista de sitios la pinta el
      servidor, que es lo mismo que justifica la cookie del sitio.
    -->
    <form method="POST" action="?/elegirLocalizacion" use:enhance>
      <ul class="ops">
        <li class="op">
          <span class="rotulo-op">{m.escanear_donde()}</span>
          <select
            name="localizacionId"
            aria-label={m.escanear_localizacion_aria()}
            value={data.localizacionElegida}
            onchange={alElegirDonde}
          >
            {#each data.localizaciones as l (l.id)}
              <option value={String(l.id)}>{l.nombre}</option>
            {/each}
            <option value="nueva">{m.escanear_crear_localizacion()}</option>
          </select>
        </li>
      </ul>
    </form>

    {#if creando === 'localizacion'}
      <ul class="ops">
        <li class="op">
          <label class="rotulo-op" for="nueva-localizacion">{m.escanear_nueva()}</label>
          <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
          <form
            method="POST" action="?/crearLocalizacion" class="en-linea" use:enhance
            onfocusout={alSalirDelCampo}
          >
            <input
              id="nueva-localizacion" name="nombre" bind:value={nombreNuevo}
              placeholder={m.escanear_ejemplo_localizacion()} required use:enfocar
            />
            <button type="submit" class="chico">OK</button>
          </form>
        </li>
      </ul>
    {/if}

    <form bind:this={formularioConsulta} method="POST" action="?/consultar" use:enhance>
      <ul class="ops">
        <li class="op">
          <!-- El rótulo visible es corto porque la columna es angosta; el nombre
               accesible es la pregunta entera. -->
          <span class="rotulo-op">{m.importar_sitio()}</span>
          <select
            id="sitioId"
            name="sitioId"
            aria-label={m.escanear_sitio_sesion_aria()}
            bind:value={sitioId}
            onchange={cambiarSitio}
          >
            <option value="">{m.escanear_elegi_sitio()}</option>
            {#each sitios as sitio (sitio.id)}<option value={String(sitio.id)}>{sitio.nombre}</option>{/each}
            <option value="nueva">{m.escanear_crear_sitio()}</option>
          </select>
          <!-- Una localización recién creada no tiene estantes, y ahí el selector
               vacío no explica nada: dice qué falta y por qué. El formulario de
               crear está justo debajo, ya abierto. -->
          {#if sitios.length === 0}
            <p class="ayuda">
              {m.escanear_sin_sitios_localizacion()}
            </p>
          {:else}
            <p class="ayuda">{m.escanear_sitio_ayuda()}</p>
          {/if}
        </li>

        <!-- El campo va DENTRO de la misma lista y pegado al renglón que lo pidió.
             Antes colgaba al final de la pantalla, cuatro renglones más abajo del
             selector que lo abría. -->
        {#if creando === 'sitio'}
          <li class="op">
            <label class="rotulo-op" for="nueva-sitio">{m.escanear_nuevo_sitio()}</label>
            <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
            <span class="cuerpo" onfocusout={alSalirDelCampo}>
              <input
                id="nueva-sitio" form="alta-sitio" name="nombre" bind:value={nombreNuevo}
                placeholder={m.sitios_ejemplo_nombre()} required use:enfocar
              />
              <button type="submit" form="alta-sitio" class="chico">OK</button>
            </span>
          </li>
        {/if}

        <li class="op">
          <label class="rotulo-op" for="isbn">ISBN</label>
          <input id="isbn" name="isbn" bind:value={isbn} inputmode="numeric" placeholder="9788499180304" required />
          <span class="acciones"><button type="submit" class="chico">{m.escanear_buscar_isbn()}</button></span>
        </li>
        {#if form?.error}<li class="op"><p class="error">{form.error}</p></li>{/if}
      </ul>
    </form>

    <!--
      El formulario de alta de sitio vive ACÁ, vacío, y sus controles están
      arriba pegados al selector, atados por `form="alta-sitio"`.

      No se puede anidar: el campo tiene que salir debajo del renglón «Sitio», y
      ese renglón está dentro del formulario de consulta —que necesita el
      `sitioId` en su propio cuerpo—. Un `<form>` dentro de otro no es HTML
      válido, y el atributo `form` es exactamente para esto.
    -->
    <form id="alta-sitio" method="POST" action="?/crearSitio" use:enhance>
      <!-- En la localización ELEGIDA. Sin esto el estante nuevo cae en la de la
           cuenta, que es el defecto que trajo todo esto. -->
      <input type="hidden" name="localizacionId" value={data.localizacionElegida} />
    </form>

    {#if sesion.length === 0}
      <p class="vacio">{m.escanear_sesion_vacia()}</p>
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
              <span class="subtitulo">{m.escanear_agregado({
                cuando: fechaYHora(item.creado, { dateStyle: 'short', timeStyle: 'short' })
              })}</span>
            </span>
            <form method="POST" action="?/editarEjemplar" use:enhance class="en-linea">
              <input type="hidden" name="ejemplarId" value={item.id} />
              <select name="sitioId" value={item.sitioId} aria-label={m.escanear_sitio_ejemplar_aria()}>
                {#each sitios as sitio (sitio.id)}<option value={sitio.id}>{sitio.nombre}</option>{/each}
              </select>
              <input name="notaEjemplar" value={item.notaEjemplar ?? ''} placeholder={m.escanear_nota()} aria-label={m.escanear_nota_ejemplar_aria()} />
              <button type="submit" class="secundario chico">{m.accion_guardar()}</button>
            </form>
            <span class="acciones">
              <form method="POST" action="?/borrarEjemplar" use:enhance>
                <input type="hidden" name="ejemplarId" value={item.id} />
                <button type="submit" class="secundario chico">{m.escanear_borrar_copia()}</button>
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
    /* Ancla de la guía de encuadre. */
    position: relative;
  }

  /* El mínimo que tiene que ocupar el código, dibujado sobre el vídeo. Un filete
     y nada más: el sistema no tiene sombras ni velos, y encima de una imagen en
     movimiento el acento sólido es lo único que se ve siempre. La proporción es
     la de un EAN-13 impreso, 37 x 26 mm. */
  .guia-encuadre {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    aspect-ratio: 37 / 26;
    border: 2px solid var(--acento);
    border-radius: var(--radio-chico);
    pointer-events: none;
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
