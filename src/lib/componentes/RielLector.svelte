<script lang="ts">
  import { untrack } from 'svelte';
  import { m } from '$lib/paraglide/messages.js';
  /**
   * El riel del lector: el índice del libro y las marcas de quien lee.
   *
   * Un solo componente para las dos colocaciones. A partir de 60rem —el único
   * punto de quiebre del sistema— ocupa una columna de la rejilla y EMPUJA el
   * texto, que es la razón de que sea un riel: se puede leer y consultar a la
   * vez. Por debajo se pone encima, como una lámina, porque en 390px no hay
   * sitio para las dos cosas.
   *
   * La diferencia la hace el CSS del lector, no este fichero: acá solo se
   * decide qué se muestra.
   */
  /** Ya viene aplanado del lector: `nivel` sangra los hijos, `clave` es única. */
  type ItemIndice = { clave: string; label: string; href: string; nivel: number };

  /** La forma de una fila de `marca`, declarada acá para no atar un componente
      del navegador al esquema del servidor. */
  type MarcaEnRiel = {
    id: number;
    tipo: 'marcapagina' | 'subrayado' | 'nota';
    cfi: string;
    fraccion: number;
    extracto: string | null;
    texto: string | null;
    /** El capítulo de donde salió. Falta en las marcas anteriores a guardarlo. */
    capitulo: string | null;
    /** El arranque de la página, sólo en los marcapáginas. */
    extractoPagina: string | null;
  };

  /** Un grupo de coincidencias por sección. `pre`/`match`/`post` ya vienen
      partidos de `search.js`: es lo que permite resaltar solo lo que casó. */
  type GrupoResultados = {
    rotulo: string;
    items: { cfi: string; pre: string; match: string; post: string }[];
  };

  let {
    indice,
    indiceDerivado,
    seccionActual,
    marcas,
    resultados,
    buscando,
    buscado,
    consulta,
    onIr,
    onBorrar,
    onCopiar,
    onEditar,
    onBuscar,
    onLimpiarBusqueda,
    onCerrar,
    solapa = $bindable('indice')
  }: {
    indice: ItemIndice[];
    /** El EPUB no traía índice: éste se dedujo de sus secciones, y se avisa. */
    indiceDerivado: boolean;
    /** Sección del spine que se está leyendo, para ubicar la entrada actual. */
    seccionActual: number;
    marcas: MarcaEnRiel[];
    resultados: GrupoResultados[];
    /** Sigue recorriendo el libro: la lista se llena mientras tanto. */
    buscando: boolean;
    /** Ya se buscó algo alguna vez, para distinguir «sin resultados» de «todavía
        no buscaste» — un «Nada» de entrada sería mentira. */
    buscado: boolean;
    consulta: string;
    /**
     * `cerrar` es si en el teléfono hay que retirar el riel al saltar. Con una
     * entrada del índice, sí: se eligió un destino y se acabó. Con una marca,
     * no —ver el comentario de la lista de marcas—, porque el panel es donde se
     * la copia, se la corrige y se la borra.
     */
    onIr: (destino: string, cerrar?: boolean) => void;
    onBorrar: (id: number) => void;
    /** Deja la cita con su procedencia en el portapapeles. */
    onCopiar: (id: number) => void;
    /** Corrige el texto de una nota. Devuelve si el servidor lo aceptó. */
    onEditar: (id: number, texto: string) => Promise<boolean>;
    onBuscar: (texto: string) => void;
    onLimpiarBusqueda: () => void;
    /**
     * Retira el riel.
     *
     * El panel tiene su propio cierre y no sólo el botón «Índice» de la barra:
     * en el teléfono el riel es una lámina a pantalla completa y la barra queda
     * DEBAJO, así que sin esto no hay forma de salir salvo Escape. Es además el
     * `✕` del que habla el criterio de aceptación del riel.
     */
    onCerrar: () => void;
    /**
     * Qué solapa se ve. La posee `Lector` y no este componente: el riel se
     * monta dentro de un `{#if rielAbierto}`, así que se DESTRUYE al cerrarlo y
     * un estado local se re-sembraba en cada reapertura. Con eso, llegar por
     * `?ver=marcas` dejaba el riel abriendo en Marcas el resto de la sesión, y
     * quien quisiera el índice tenía que tocar la solapa cada vez.
     */
    solapa?: 'indice' | 'marcas';
  } = $props();

  const SELLO: Record<string, () => string> = {
    marcapagina: () => m.lector_marca_titulo(),
    subrayado: () => m.lector_marca_subrayado(),
    nota: () => m.lector_marca_nota()
  };

  // Lo que hay escrito en el campo, que NO es lo que se buscó: se envía al
  // enviar el formulario, no en cada tecla. Buscar en un libro entero recorre
  // todas las secciones, y hacerlo por pulsación sería insostenible.
  //
  // `untrack` porque es el valor INICIAL: siembra el campo con lo último que se
  // buscó al reabrir el riel, y a partir de ahí lo manda quien escribe. Sin él
  // Svelte avisa, con razón, de que leer un prop dentro de un `$state` suele
  // ser un error.
  let escrito = $state(untrack(() => consulta));

  const totalResultados = $derived(resultados.reduce((n, g) => n + g.items.length, 0));

  /*
    Todo · Subrayados · Notas.

    Con veinte marcas la lista mezcla tres cosas distintas: «volvé acá», «esto lo
    subrayé» y «acá dije algo». Tres pastillas sobre la MISMA lista y no tres
    listas: sigue ordenada por posición en el libro, que es como se recorre.

    Vive acá y no en `Lector` —al revés que `solapa`— a propósito: la solapa se
    hoistó porque llegar por `?ver=marcas` la dejaba pegada el resto de la
    sesión, y esto no llega de ninguna parte. Es una lente de este rato, y abrir
    el panel en «Todo» es lo que uno espera.
  */
  type Filtro = 'todo' | 'subrayados' | 'notas';
  const FILTROS: [Filtro, string][] = [
    ['todo', m.riel_filtro_todo()],
    ['subrayados', m.riel_filtro_subrayados()],
    ['notas', m.riel_filtro_notas()]
  ];
  let filtro = $state<Filtro>('todo');

  const marcasVisibles = $derived(
    marcas.filter((marca) =>
      filtro === 'todo'
      || (filtro === 'subrayados' && marca.tipo === 'subrayado')
      || (filtro === 'notas' && marca.tipo === 'nota')
    )
  );

  /**
   * Qué marca tiene sus acciones a la vista, y cuál se está corrigiendo.
   *
   * «Borrar» no puede estar siempre a la vista: tres marcas eran tres botones
   * «Borrar», y el renglón se toca para IR, no para borrar. Con ratón y con
   * teclado las acciones salen al pasar por encima o al enfocar —eso lo hace el
   * CSS—; en táctil no hay ninguna de las dos cosas, y por eso además se abren
   * al tocar la marca.
   */
  let abierta = $state<number | null>(null);
  let editando = $state<number | null>(null);
  let textoEdit = $state('');
  // Cambiar de filtro cierra lo que estuviera abierto: si no, al volver a
  // «Todo» la marca reaparece con sus tres botones desplegados sin que nadie la
  // haya tocado, y con la caja de corregir a medio escribir en el peor caso.

  function tocarMarca(marca: MarcaEnRiel) {
    // Se va al sitio Y se abren las acciones. Sin cerrar el riel en el teléfono:
    // si se cerrara, «en táctil al abrir la marca» no ocurriría nunca y copiar
    // o corregir una nota sería imposible sin un ratón.
    onIr(marca.cfi, false);
    abierta = abierta === marca.id ? null : marca.id;
    if (editando !== marca.id) cancelarEdicion();
  }

  function empezarEdicion(marca: MarcaEnRiel) {
    editando = marca.id;
    textoEdit = marca.texto ?? '';
  }

  function cancelarEdicion() {
    editando = null;
    textoEdit = '';
  }

  async function guardarEdicion(id: number) {
    // El servidor manda: si se niega —una nota vacía, una sesión caída— la caja
    // se queda abierta con lo escrito dentro en vez de tragarse la corrección.
    if (await onEditar(id, textoEdit)) cancelarEdicion();
  }

  /**
   * Al abrir el panel, la lista se coloca en la entrada actual.
   *
   * `offsetTop` sobre el contenedor con scroll y NO `scrollIntoView`: éste
   * desplaza a TODOS los antepasados con scroll, así que en el teléfono —donde
   * el riel es una lámina sobre el texto— arrastraría también la página de
   * debajo.
   */
  let listaIndice = $state<HTMLUListElement | null>(null);
  $effect(() => {
    if (solapa !== 'indice' || !listaIndice) return;
    const actual = listaIndice.querySelector<HTMLElement>('[aria-current="true"]');
    if (!actual) return;
    const caja = listaIndice.parentElement;
    if (caja) caja.scrollTop = Math.max(0, actual.offsetTop - caja.clientHeight / 3);
  });
</script>

<aside class="riel" aria-label={m.riel_aria()}>
  <!--
    La cabecera del panel: de qué es y cómo se cierra.

    «EL LIBRO» en la voz del catálogo, como todo rótulo de sección del sistema.
    El `✕` no es decorativo: en el teléfono el riel se pone ENCIMA de la barra,
    así que el botón «Índice» con el que se abrió queda tapado y sin esto no hay
    salida más que `Escape` — que no existe en un teléfono.
  -->
  <div class="cabecera-riel">
    <span class="titulo-riel">{m.riel_el_libro()}</span>
    <button type="button" class="cerrar-riel" onclick={onCerrar} aria-label={m.riel_cerrar()}
    >✕</button>
  </div>

  <!--
    Buscar es un CAMPO anclado arriba, no una tercera solapa.

    Tres solapas con contador no entran en el ancho del riel —«Buscar 2» quedaba
    cortado por el borde— y el arreglo de encogerlas era tratar el síntoma. Pero
    el motivo de fondo es otro: buscar es «ya sé qué quiero» y hojear es «no sé»,
    así que no son tres opciones del mismo tipo. Mientras el campo tenga texto,
    los resultados reemplazan el cuerpo y las solapas se ocultan.
  -->
  <!-- `en-linea` es el modificador del sistema para un formulario en fila: el
       `form` de `app.css` es `flex-direction: column` por defecto, y sin él la
       base de 8rem del campo se aplicaba al ALTO y salía un óvalo de 128px. -->
  <form
    class="buscador-libro en-linea"
    role="search"
    onsubmit={(e) => { e.preventDefault(); onBuscar(escrito); }}
  >
    <!-- `aria-label` y no un `<label>` oculto: es como etiqueta el buscador del
         riel de navegación, y un placeholder no es un nombre accesible.

         Sin botón «Limpiar» al lado: un `type="search"` ya trae su propia aspa
         en cuanto hay texto, y dos formas de hacer lo mismo en una franja de
         13rem es una de más. Pero el aspa nativa sólo vacía el CAMPO —los
         resultados los manda `consulta`, que sólo cambia al enviar—, así que
         vaciar el campo limpia también la lista: sin esto, borrar con el aspa
         dejaba los resultados puestos y sin forma de quitarlos.

         Se mira `e.currentTarget.value` y no `escrito` porque el orden entre el
         escucha de `bind:value` y este no está garantizado. Y va en `oninput` y
         no en el evento `search`, que Firefox no dispara porque ni siquiera
         dibuja el aspa: ahí se vacía a mano y funciona igual. -->
    <input
      type="search"
      bind:value={escrito}
      oninput={(e) => { if (!e.currentTarget.value.trim()) onLimpiarBusqueda(); }}
      placeholder={m.riel_buscar()}
      aria-label={m.riel_buscar()}
      autocomplete="off"
    />
  </form>

  <!-- Dos pastillas con hueco, y NO la clase `.segmentado` del sistema.

       Aquella es un control de una pieza: una pastilla exterior con
       `--borde-marcado` y los botones a hueso dentro, sin hueco. Acá la banda
       ocupa el ancho del riel y lleva su propio filete abajo, así que la pastilla
       exterior dibujaba un borde redondeado suelto alrededor de las dos solapas.
       Tomar prestada la clase y luego apagarle el borde era pelearse con ella.

       Lo que sí se conserva es la regla: una sola opción elegida, en tinta plena,
       para que no quede duda de cuál está activa. Se ocultan mientras hay una
       búsqueda: el panel es de los resultados. -->
  <div class="solapas-riel" role="tablist" hidden={Boolean(consulta)}>
    <button
      type="button" role="tab" id="solapa-indice" aria-controls="panel-riel"
      aria-selected={solapa === 'indice'}
      class:elegida={solapa === 'indice'} onclick={() => (solapa = 'indice')}
    >{m.riel_indice()}</button>
    <button
      type="button" role="tab" id="solapa-marcas" aria-controls="panel-riel"
      aria-selected={solapa === 'marcas'}
      class:elegida={solapa === 'marcas'} onclick={() => (solapa = 'marcas')}
    >{m.riel_marcas()}{#if marcas.length > 0}<span class="cuenta">{marcas.length}</span>{/if}</button>
  </div>

  <!-- UN solo panel para las tres solapas, y por eso `aria-labelledby` cambia
       con la elegida: no son tres regiones que se muestran y se ocultan, es la
       misma que cambia de contenido. -->
  <div
    class="cuerpo-riel"
    id="panel-riel"
    role={consulta ? 'region' : 'tabpanel'}
    aria-labelledby={consulta ? undefined : `solapa-${solapa}`}
    aria-label={consulta ? `Resultados de «${consulta}»` : undefined}
  >
    {#if consulta}
      <!-- Cuántos hay y si terminó, los dos a la vez: `search()` es incremental,
           así que mientras recorre ya hay resultados que mostrar. -->
      <p class="estado-busqueda">
        {#if buscando}
          Buscando en todo el libro…{#if totalResultados > 0}
            <span class="cuenta-resultados"
              >{m.riel_resultados({ cantidad: totalResultados })}</span>
          {/if}
        {:else if totalResultados > 0}
          {m.riel_resultados({ cantidad: totalResultados })}
        {/if}
      </p>

      {#if resultados.length > 0}
        {#each resultados as grupo (grupo.rotulo + grupo.items[0]?.cfi)}
          <p class="rotulo-seccion">{grupo.rotulo}</p>
          <ul class="lista-simple">
            {#each grupo.items as r (r.cfi)}
              <li>
                <button type="button" class="renglon" onclick={() => onIr(r.cfi)}>
                  <span class="extracto"
                    >{r.pre}<mark>{r.match}</mark>{r.post}</span>
                </button>
              </li>
            {/each}
          </ul>
        {/each}
      {:else if buscado && !buscando}
        <p class="vacio">{m.riel_nada_con({ consulta })}</p>
      {/if}
    {:else if solapa === 'indice'}
      {#if indice.length === 0}
        <p class="vacio">{m.riel_sin_indice()}</p>
      {:else}
        {#if indiceDerivado}
          <p class="aviso-derivado">
            {m.riel_indice_derivado()}
          </p>
        {/if}

        <!-- La clave es la posición y no el `href`: dos entradas del índice
             pueden apuntar al mismo fichero —el encabezado de una parte y su
             primer capítulo, muy común— y eso rompía la lista.

             Y el índice dice DÓNDE ESTÁS: 31 entradas del mismo color y ninguna
             señal es un muro. La actual va en tinta plena con el filete de la
             nav; lo leído, un paso más apagado; lo que falta, en color de
             enlace.

             El sangrado de los hijos SUMA al relleno de la clase, no lo
             sustituye: un `padding-inline-start` en línea gana a la hoja y, con
             `nivel` 0, lo dejaba en cero — todas las entradas de primer nivel
             quedaban pegadas al filete. -->
        <ul class="lista-simple" bind:this={listaIndice}>
          {#each indice as item, i (item.clave)}
            {@const esActual = indiceDerivado && i === seccionActual}
            <li>
              <button
                type="button"
                class="renglon entrada-indice"
                class:actual={esActual}
                class:leida={indiceDerivado && i < seccionActual}
                aria-current={esActual ? 'true' : undefined}
                style="padding-inline-start: calc(var(--espacio-5) + {item.nivel} * 0.9rem)"
                onclick={() => onIr(item.href)}
              >{item.label}</button>
            </li>
          {/each}
        </ul>
      {/if}
    <!-- Se ramifica por SOLAPA y no por contenido. Antes decía
         `{:else if marcas.length === 0}`, que funcionaba mientras hubo dos
         solapas —«no es índice, luego es marcas»— y con una tercera pasa a ser
         una trampa: cualquier rama nueva cae donde no debe. -->
    {:else if solapa === 'marcas'}
      {#if marcas.length === 0}
        <p class="vacio">
          {m.riel_sin_marcas()}
        </p>
      {:else}
        <!-- Tres pastillas sobre UNA lista, no tres listas. Es el patrón
             `.pastilla` del sistema, el mismo de los ajustes de «Aa». -->
        <div class="filtros" role="group" aria-label={m.riel_que_marcas_ver()}>
          {#each FILTROS as [valor, rotulo] (valor)}
            <!-- La elegida la pinta `aria-pressed`, que es como el sistema
                 marca una pastilla activa: el estado accesible y el visual son
                 el mismo atributo y no se pueden separar. -->
            <button
              type="button" class="pastilla"
              aria-pressed={filtro === valor}
              onclick={() => { filtro = valor; abierta = null; cancelarEdicion(); }}
            >{rotulo}</button>
          {/each}
        </div>

        {#if marcasVisibles.length === 0}
          <p class="vacio">{m.riel_sin_marcas_de_tipo()}</p>
        {:else}
          <!-- Una sola lista ordenada por posición en el libro. Se recorre como
               se lee. El sello dice de qué tipo es cada renglón. -->
          <ul class="lista-simple">
            {#each marcasVisibles as marca (marca.id)}
              {@const cita = marca.tipo === 'marcapagina' ? marca.extractoPagina : marca.extracto}
              <li class="marca" class:abierta={abierta === marca.id || editando === marca.id}>
                <button
                  type="button" class="renglon"
                  aria-expanded={abierta === marca.id || editando === marca.id}
                  onclick={() => tocarMarca(marca)}
                >
                  <span class="cabecera-marca">
                    <span class="sello">{SELLO[marca.tipo]?.()}</span>
                    <span class="pct">{marca.fraccion}%</span>
                  </span>
                  <!-- Todo esto puede faltar: las marcas de antes de que se
                       guardara el capítulo, y los marcapáginas de antes de que se
                       guardara el arranque de la página. Un rótulo vacío o unas
                       comillas con nada dentro serían peores que la ausencia. -->
                  {#if marca.capitulo}<span class="capitulo-marca">{marca.capitulo}</span>{/if}
                  {#if marca.texto}<span class="texto-marca">{marca.texto}</span>{/if}
                  {#if cita}<span class="extracto">«{cita}»</span>{/if}
                </button>

                {#if editando === marca.id}
                  <div class="edicion-nota">
                    <!-- svelte-ignore a11y_autofocus -->
                    <textarea
                      bind:value={textoEdit} rows="3" autofocus
                      aria-label={m.riel_corregir_nota()}
                      placeholder={m.lector_nota_placeholder()}
                    ></textarea>
                    <div class="acciones-marca">
                      <button
                        type="button" class="chico"
                        disabled={!textoEdit.trim()}
                        onclick={() => guardarEdicion(marca.id)}
                      >{m.lector_guardar_nota()}</button>
                      <button
                        type="button" class="secundario chico" onclick={cancelarEdicion}
                      >{m.accion_cancelar()}</button>
                    </div>
                  </div>
                {:else}
                  <!-- Las dos operaciones que justifican subrayar en digital y
                       que no existían, más el borrar que estaba de más. -->
                  <div class="acciones-marca">
                    <button
                      type="button" class="secundario chico" onclick={() => onCopiar(marca.id)}
                    >{m.riel_copiar_cita()}</button>
                    {#if marca.tipo === 'nota'}
                      <button
                        type="button" class="secundario chico" onclick={() => empezarEdicion(marca)}
                      >{m.riel_editar()}</button>
                    {/if}
                    <button
                      type="button" class="secundario chico" onclick={() => onBorrar(marca.id)}
                    >{m.riel_borrar()}</button>
                  </div>
                {/if}
              </li>
            {/each}
          </ul>
        {/if}
      {/if}
    {/if}
  </div>
</aside>

<style>
  .riel {
    display: flex;
    flex-direction: column;
    min-height: 0;
    background: var(--superficie-ficha);
    border-inline-start: var(--borde);
  }

  /* El riel se lee como BANDAS separadas por un filete, no como una lista
     continua: cabecera, buscador, solapas y cuerpo. Todas comparten el mismo
     relleno —vertical `--espacio-6`, horizontal `--espacio-7`— que es lo que le
     da el aire del prototipo. Con `--espacio-3` en todo, el panel quedaba
     apretado contra sus bordes. */
  .cabecera-riel {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--espacio-5);
    padding: var(--espacio-6) var(--espacio-7);
    border-bottom: var(--borde);
  }

  .titulo-riel {
    font-family: var(--fuente-catalogo);
    font-size: var(--texto-sello);
    letter-spacing: var(--letra-sello);
    text-transform: uppercase;
    color: var(--texto-apagado);
  }

  .cerrar-riel {
    display: flex;
    align-items: center;
    justify-content: center;
    /* 44px de blanco, aunque el aspa mida ocho: es el `--toque-min` de todo
       control, y este vive en la esquina, que es donde peor se acierta. */
    min-width: var(--toque-min);
    min-height: var(--toque-min);
    /* El relleno negativo lo devuelve al filo de la banda: sin esto el aspa
       queda flotando a media pulgada del borde por su propia zona de toque. */
    margin: calc(var(--espacio-6) * -1) calc(var(--espacio-7) * -1);
    border: 0;
    background: none;
    color: var(--texto-apagado);
    font-size: var(--texto-base);
    cursor: pointer;
  }

  .cerrar-riel:hover {
    color: var(--texto-cuerpo);
  }

  .solapas-riel {
    display: flex;
    gap: var(--espacio-3);
    padding: var(--espacio-6) var(--espacio-7);
    border-bottom: var(--borde);
    /* Con DOS solapas cabían en el ancho del riel. Con la tercera —y con
       contadores de hasta cuatro cifras— la fila se estiraba y empujaba todo el
       riel fuera de la pantalla, cortado por la izquierda. Se contiene acá: no
       puede crecer más que su columna. */
    min-width: 0;
  }

  .solapas-riel button {
    flex: 1 1 0;
    /* Sin esto un botón no baja de su contenido y `flex: 1` no reparte nada:
       es la mitad que faltaba para que las tres quepan. */
    min-width: 0;
    padding-inline: var(--espacio-4);
    min-height: var(--toque-min);
    border: 1px solid var(--accion-secundaria-borde);
    border-radius: var(--radio-pastilla);
    background: none;
    color: var(--texto-cuerpo);
    font-size: var(--texto-menor);
    cursor: pointer;
  }

  .solapas-riel button.elegida {
    background: var(--accion-elegida-fondo);
    color: var(--accion-elegida-texto);
    border-color: transparent;
  }

  .cuenta {
    font-family: var(--fuente-catalogo);
    font-size: var(--texto-sello);
    margin-inline-start: var(--espacio-2);
    font-variant-numeric: tabular-nums;
  }

  .cuerpo-riel {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior-y: contain;
    padding: var(--espacio-6) var(--espacio-7);
  }

  .renglon {
    display: flex;
    flex-direction: column;
    gap: var(--espacio-1);
    width: 100%;
    padding: var(--espacio-2) 0;
    min-height: var(--toque-min);
    background: none;
    border: none;
    text-align: start;
    color: var(--texto-enlace);
    font-family: var(--fuente-interfaz);
    font-size: var(--texto-secundario);
    cursor: pointer;
  }

  .marca {
    padding-block: var(--espacio-2);
    border-bottom: var(--borde);
  }

  .cabecera-marca {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--espacio-2);
  }

  .pct {
    font-family: var(--fuente-catalogo);
    font-size: var(--texto-sello);
    color: var(--texto-apagado);
    font-variant-numeric: tabular-nums;
  }

  .texto-marca {
    color: var(--texto-cuerpo);
  }

  /* De dónde salió. En la voz del catálogo, como el rótulo de sección de los
     resultados de búsqueda: es un dato del libro, no algo que se toque. */
  .capitulo-marca {
    font-family: var(--fuente-catalogo);
    font-size: var(--texto-sello);
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--texto-tenue);
  }

  /* Todo · Subrayados · Notas. En 13rem las tres tienen que repartirse el
     ancho: la pastilla del sistema es `inline-flex` con relleno propio, y
     sueltas se irían de la columna. */
  .filtros {
    display: flex;
    gap: var(--espacio-2);
    margin-bottom: var(--espacio-4);
  }

  .filtros .pastilla {
    flex: 1 1 0;
    min-width: 0;
    justify-content: center;
    padding-inline: var(--espacio-2);
    font-size: var(--texto-sello);
  }

  /*
    Las acciones de una marca no están siempre a la vista.

    Tres marcas eran tres botones «Borrar» compitiendo con el contenido, y el
    renglón se toca para IR. Salen al pasar por encima y al enfocar —esto último
    es lo que las hace alcanzables con el tabulador— y, en táctil, al abrir la
    marca, que es el estado `.abierta`: sin ratón no hay hover y el foco se va
    con el primer toque.
  */
  .acciones-marca {
    display: none;
    flex-wrap: wrap;
    gap: var(--espacio-2);
    margin-top: var(--espacio-2);
  }

  .marca:hover .acciones-marca,
  .marca:focus-within .acciones-marca,
  .marca.abierta .acciones-marca {
    display: flex;
  }

  /* La caja de corregir, en cambio, se queda: se está escribiendo dentro y
     perderla porque el puntero se fue a otro renglón sería tirar el texto. */
  .edicion-nota {
    display: flex;
    flex-direction: column;
    gap: var(--espacio-2);
    margin-top: var(--espacio-3);
  }

  .edicion-nota textarea {
    width: 100%;
    box-sizing: border-box;
    resize: vertical;
  }

  .edicion-nota .acciones-marca {
    display: flex;
    margin-top: 0;
  }

  /* El extracto es la cita del libro, no interfaz: va en la voz del contenido
     y apagado, para que la nota propia pese más que el párrafo que la motivó. */
  .extracto {
    font-family: var(--fuente-titulo);
    font-size: var(--texto-menor);
    color: var(--texto-apagado);
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  /* El aviso de índice derivado. Se dice una vez, arriba de la lista. */
  .aviso-derivado {
    margin: 0 0 var(--espacio-6);
    font-size: var(--texto-menor);
    line-height: 1.5;
    color: var(--texto-apagado);
    font-style: italic;
  }

  /* Lo que falta por leer, en color de enlace: es a donde se puede ir.

     El filete de 2px lo llevan TODAS, transparente salvo en la actual. Sin él,
     poner el borde sólo en la actual la empujaba 2px a la derecha y la columna
     de rótulos quedaba desalineada justo en el renglón que hay que encontrar de
     un vistazo.

     El relleno vertical y el `min-height` son los del prototipo: una entrada del
     índice es un destino, y un destino se toca. Con `--espacio-2` arriba y abajo
     las 31 entradas de un libro se leían como un muro. */
  .entrada-indice {
    padding-block: var(--espacio-4);
    padding-inline-end: var(--espacio-4);
    border-inline-start: 2px solid transparent;
    color: var(--texto-enlace);
  }

  /* Lo ya leído, un paso más apagado. */
  .entrada-indice.leida {
    color: var(--texto-tenue);
  }

  /* Donde estás: tinta plena y el filete de 2px del riel de navegación, que es
     la misma señal que marca la pestaña activa. */
  .entrada-indice.actual {
    color: var(--texto-cuerpo);
    font-weight: 600;
    border-inline-start: 2px solid var(--acento);
  }

  /* BUSCAR EN EL LIBRO -------------------------------------------------------
     Anclado arriba del riel, sobre las solapas, y con su propio filete: es una
     banda más, como la cabecera y las solapas, no el primer renglón de la
     lista. Sin el filete el campo flotaba sobre las solapas sin pertenecer a
     nada.

     `flex-wrap` con una base de 8rem y no `1 1 100%`: mientras «Limpiar» quepa
     al lado va en la misma fila —que es lo que hace el prototipo—, y cuando el
     riel se estrecha cae debajo solo, sin dejar el campo inservible. */
  .buscador-libro {
    gap: var(--espacio-4);
    padding: var(--espacio-6) var(--espacio-7);
    border-bottom: var(--borde);
  }

  /* Cuántos resultados y si terminó. En la voz del catálogo, como el resto de
     las cifras del sistema. */
  .estado-busqueda:not(:empty) {
    margin: 0 0 var(--espacio-4);
    font-family: var(--fuente-catalogo);
    font-size: var(--texto-sello);
    color: var(--texto-apagado);
  }

  .cuenta-resultados {
    margin-inline-start: var(--espacio-3);
  }

  .buscador-libro input {
    flex: 1 1 8rem;
    min-width: 0;
    min-height: var(--toque-min);
  }

  /* El capítulo donde cayeron las coincidencias. En la voz del catálogo, como
     el resto de los rótulos del sistema. */
  .rotulo-seccion {
    font-family: var(--fuente-catalogo);
    font-size: var(--texto-sello);
    color: var(--texto-apagado);
    text-transform: uppercase;
    letter-spacing: 0.04em;
    margin: var(--espacio-4) 0 var(--espacio-2);
  }

  /* Lo que casó, dentro del extracto. Sin fondo de resaltado: el sistema no
     tiene relleno de color para texto, y el subrayado ES su lenguaje —el mismo
     que usa una marca sobre la página. */
  .cuerpo-riel :global(mark) {
    background: none;
    color: var(--texto-base);
    border-bottom: 1.5px solid var(--acento);
  }
</style>
