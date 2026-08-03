<script lang="ts">
  import { untrack } from 'svelte';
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
    onBuscar,
    onLimpiarBusqueda,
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
    onIr: (destino: string) => void;
    onBorrar: (id: number) => void;
    onBuscar: (texto: string) => void;
    onLimpiarBusqueda: () => void;
    /**
     * Qué solapa se ve. La posee `Lector` y no este componente: el riel se
     * monta dentro de un `{#if rielAbierto}`, así que se DESTRUYE al cerrarlo y
     * un estado local se re-sembraba en cada reapertura. Con eso, llegar por
     * `?ver=marcas` dejaba el riel abriendo en Marcas el resto de la sesión, y
     * quien quisiera el índice tenía que tocar la solapa cada vez.
     */
    solapa?: 'indice' | 'marcas';
  } = $props();

  const SELLO: Record<string, string> = {
    marcapagina: 'Marca',
    subrayado: 'Subrayado',
    nota: 'Nota'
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

<aside class="riel" aria-label="Índice y marcas">
  <!--
    Buscar es un CAMPO anclado arriba, no una tercera solapa.

    Tres solapas con contador no entran en el ancho del riel —«Buscar 2» quedaba
    cortado por el borde— y el arreglo de encogerlas era tratar el síntoma. Pero
    el motivo de fondo es otro: buscar es «ya sé qué quiero» y hojear es «no sé»,
    así que no son tres opciones del mismo tipo. Mientras el campo tenga texto,
    los resultados reemplazan el cuerpo y las solapas se ocultan.
  -->
  <form
    class="buscador-libro"
    role="search"
    onsubmit={(e) => { e.preventDefault(); onBuscar(escrito); }}
  >
    <!-- `aria-label` y no un `<label>` oculto: es como etiqueta el buscador del
         riel de navegación, y un placeholder no es un nombre accesible. -->
    <input
      type="search"
      bind:value={escrito}
      placeholder="Buscar en el libro"
      aria-label="Buscar en el libro"
      autocomplete="off"
    />
    {#if consulta}
      <button
        type="button" class="secundario chico"
        onclick={() => { escrito = ''; onLimpiarBusqueda(); }}
      >Limpiar</button>
    {/if}
  </form>

  <!-- El segmentado del sistema: una sola opción elegida, en tinta plena. No
       dos botones sueltos que dejarían la duda de cuál está activo.
       Se oculta mientras hay una búsqueda en curso: el panel es de los
       resultados. -->
  <div class="segmentado" role="tablist" hidden={Boolean(consulta)}>
    <button
      type="button" role="tab" id="solapa-indice" aria-controls="panel-riel"
      aria-selected={solapa === 'indice'}
      class:elegida={solapa === 'indice'} onclick={() => (solapa = 'indice')}
    >Índice</button>
    <button
      type="button" role="tab" id="solapa-marcas" aria-controls="panel-riel"
      aria-selected={solapa === 'marcas'}
      class:elegida={solapa === 'marcas'} onclick={() => (solapa = 'marcas')}
    >Marcas{#if marcas.length > 0}<span class="cuenta">{marcas.length}</span>{/if}</button>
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
              >{totalResultados === 1 ? '1 resultado' : `${totalResultados} resultados`}</span>
          {/if}
        {:else if totalResultados > 0}
          {totalResultados === 1 ? '1 resultado' : `${totalResultados} resultados`}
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
        <p class="vacio">Nada con «{consulta}».</p>
      {/if}
    {:else if solapa === 'indice'}
      {#if indice.length === 0}
        <p class="vacio">Este libro no trae índice.</p>
      {:else}
        {#if indiceDerivado}
          <p class="aviso-derivado">
            Este EPUB no trae índice: el que sigue está derivado de sus secciones.
          </p>
        {/if}

        <!-- La clave es la posición y no el `href`: dos entradas del índice
             pueden apuntar al mismo fichero —el encabezado de una parte y su
             primer capítulo, muy común— y eso rompía la lista.

             Y el índice dice DÓNDE ESTÁS: 31 entradas del mismo color y ninguna
             señal es un muro. La actual va en tinta plena con el filete de la
             nav; lo leído, un paso más apagado; lo que falta, en color de
             enlace. -->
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
                style="padding-inline-start: {item.nivel * 0.9}rem"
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
          Todavía no marcaste nada. Seleccioná un texto para subrayarlo o anotarlo, o
          guardá esta página con «Marcar».
        </p>
      {:else}
        <!-- Una sola lista ordenada por posición en el libro, no tres. Se recorre
             como se lee. El sello dice de qué tipo es cada renglón. -->
        <ul class="lista-simple">
          {#each marcas as m (m.id)}
            <li class="marca">
              <button type="button" class="renglon" onclick={() => onIr(m.cfi)}>
                <span class="cabecera-marca">
                  <span class="sello">{SELLO[m.tipo]}</span>
                  <span class="pct">{m.fraccion}%</span>
                </span>
                {#if m.texto}<span class="texto-marca">{m.texto}</span>{/if}
                {#if m.extracto}<span class="extracto">{m.extracto}</span>{/if}
              </button>
              <button
                type="button" class="secundario chico borrar"
                onclick={() => onBorrar(m.id)}
              >Borrar</button>
            </li>
          {/each}
        </ul>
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
    border-inline-start: 1px solid var(--borde);
  }

  .segmentado {
    display: flex;
    gap: var(--espacio-2);
    padding: var(--espacio-3);
    border-bottom: 1px solid var(--borde);
    /* Con DOS solapas cabían en el ancho del riel. Con la tercera —y con
       contadores de hasta cuatro cifras— el segmentado se estiraba y empujaba
       todo el riel fuera de la pantalla, cortado por la izquierda. Se contiene
       acá: la fila no puede crecer más que su columna. */
    min-width: 0;
  }

  .segmentado button {
    flex: 1 1 0;
    /* Sin esto un botón no baja de su contenido y `flex: 1` no reparte nada:
       es la mitad que faltaba para que las tres quepan. */
    min-width: 0;
    padding-inline: var(--espacio-2);
    min-height: var(--toque-min);
    border: 1px solid var(--accion-secundaria-borde);
    border-radius: var(--radio-pastilla);
    background: none;
    color: var(--texto-cuerpo);
    font-size: var(--texto-menor);
    cursor: pointer;
  }

  .segmentado button.elegida {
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
    padding: var(--espacio-3);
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
    border-bottom: 1px solid var(--borde);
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

  .borrar {
    margin-top: var(--espacio-2);
  }

  /* El aviso de índice derivado. Se dice una vez, arriba de la lista. */
  .aviso-derivado {
    margin: 0 0 var(--espacio-4);
    font-size: var(--texto-menor);
    line-height: 1.5;
    color: var(--texto-apagado);
    font-style: italic;
  }

  /* Lo que falta por leer, en color de enlace: es a donde se puede ir. */
  .entrada-indice {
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
     El campo ocupa el ancho del riel y «Limpiar» cae debajo cuando hay algo que
     limpiar: en 13rem no entran los dos en una fila sin que el campo quede
     inservible. */
  /* Anclado arriba del riel, sobre las solapas. Se separa con el mismo filete
     que usa el segmentado, para que se lea como una franja y no como parte de
     la lista de abajo. */
  .buscador-libro {
    display: flex;
    flex-wrap: wrap;
    gap: var(--espacio-2);
    padding: var(--espacio-3) var(--espacio-3) 0;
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
    flex: 1 1 100%;
    min-width: 0;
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
