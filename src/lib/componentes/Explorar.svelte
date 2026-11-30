<script lang="ts">
  import { page } from '$app/state';
  import FichaLibro from './FichaLibro.svelte';
  import { cifra } from '$lib/formatos';
  import { m } from '$lib/paraglide/messages.js';
  import Rotulo from './Rotulo.svelte';
  import { nombreDeIdioma } from '$lib/idiomas';
  import type { DatosExplorar } from '$lib/server/explorar/pantalla';

  let { datos }: { datos: DatosExplorar } = $props();

  // Dos facetas no se leen solas: el valor de «título» es una letra suelta y el
  // de «idioma» es un código ISO de Calibre. Las demás ya vienen legibles.
  const comoSeLee = (clave: string, texto: string) =>
    clave === 'idioma' ? nombreDeIdioma(texto) : texto;

  // El h1 nombra el valor cuando hay UNO de esa faceta. Con varios no se puede
  // titular con uno solo sin mentir —«Realismo mágico» cuando además está puesta
  // «Ficción»— así que se dice cuántos y los sellos de abajo dicen cuáles.
  //
  // «Filtrando por N <plural>» y no «N <plural> elegidas»: el adjetivo obliga a
  // concordar en género —etiqueta y editorial son femeninas, autor y año
  // masculinos— y la primera versión decía «2 etiquetas elegidos». Sin adjetivo la
  // frase sirve para las ocho facetas con solo el plural bien escrito.
  //
  // Esa restricción es del CASTELLANO y ahora está donde le corresponde, dentro
  // del mensaje `explorar_filtrando_por` de `es.json`. El inglés no la hereda: no
  // concuerda en género, así que su frase se puede escribir como convenga sin
  // que este archivo tenga que saberlo.
  const propios = $derived(datos.filtros.filter((f) => f.clave === datos.clave));
  const encabezado = $derived(
    propios.length > 1
      ? m.explorar_filtrando_por({ cuantos: propios.length, plural: datos.plural })
      : datos.nombre === null
        ? m.explorar_titulo()
        : datos.clave === 'titulo'
          ? m.explorar_titulos_con({ letra: datos.nombre })
          : comoSeLee(datos.clave, datos.nombre)
  );
</script>

<svelte:head><title>{encabezado} · {m.explorar_titulo()} · {page.data.nombreApp}</title></svelte:head>

<div class="cabecera-pantalla">
  <div class="titulo">
    <h1>{encabezado}</h1>
    <p class="bajada">{m.explorar_bajada()}</p>
  </div>
</div>

<!--
  La faceta es un CONTROL, no una pantalla: antes el primer nivel de Explorar era
  un menú de seis facetas que no mostraba ni un título —un menú de menús—.
  Etiqueta va primera porque es la respuesta a «no sé qué leer». Título va
  tercero: un recorrido alfabético sirve cuando ya se sabe qué se busca, y para
  eso está el buscador.
  Cambiar de faceta CONSERVA los filtros — el href de cada una los lleva puestos.

  Va como BLOQUE a ancho completo y no dentro de las acciones de la cabecera:
  `.facetas` es una rejilla `auto-fit` que reparte el ancho que le den, y las
  acciones son `flex: none` —se encogen al contenido—, así que ahí dentro la
  rejilla colapsaba a UNA columna y las seis facetas se apilaban en vertical.
  A ancho completo se reparten en una fila, o en dos en un teléfono, pero
  ninguna se esconde: una opción que no se ve es una opción que no existe.
-->
<nav class="facetas" aria-label={m.explorar_nav_facetas()}>
  {#each datos.facetas as f (f.clave)}
    <a href={f.href} class:activo={f.activa} aria-current={f.activa ? 'page' : undefined}>
      {f.rotuloCorto}
    </a>
  {/each}
</nav>

<!--
  Los filtros puestos, cada uno un sello que se saca. Explorar es angostar, no
  empezar de nuevo: acá se ve qué se acumuló y se deshace de a uno.
-->
{#if datos.filtros.length > 0}
  <div class="filtros">
    <!-- La clave es faceta+valor: con tres etiquetas puestas hay tres sellos, y
         con solo `f.clave` Svelte los tomaría por el mismo y dibujaría uno. -->
    {#each datos.filtros as f (`${f.clave}:${f.valor}`)}
      <a
        class="filtro"
        href={f.href}
        aria-label={m.explorar_quitar_filtro({ faceta: f.rotuloCorto, valor: comoSeLee(f.clave, f.nombre) })}
      >
        <span class="campo">{f.rotuloCorto}</span>
        <span>{comoSeLee(f.clave, f.nombre)}</span>
        <span class="cruz" aria-hidden="true">×</span>
      </a>
    {/each}
  </div>
{/if}

<div class="explorar">
  <div class="indice-col">
    {#if datos.porInicial}
      <!--
        Las letras SIN entradas se emiten en tenue en vez de esconderse: el hueco
        es información —«no hay ningún autor con W»— y la fila no cambia de largo
        al filtrar, así que la Q no se corre de sitio bajo el pulgar.
      -->
      <nav class="letras" aria-label={m.explorar_nav_iniciales()}>
        {#each datos.iniciales as i (i.valor)}
          {#if i.href === null}
            <span aria-disabled="true" title={m.explorar_sin_entradas()}>{i.etiqueta}</span>
          {:else}
            <a
              href={i.href}
              class:activo={i.valor === datos.inicial}
              aria-current={i.valor === datos.inicial ? 'page' : undefined}
            >{i.etiqueta}</a>
          {/if}
        {/each}
      </nav>
    {/if}

    {#if datos.entradas.length > 0}
      <Rotulo>{datos.rotuloCorto}</Rotulo>
      <ul class="indice">
        {#each datos.entradas as e, n (e.valor)}
          <!-- Las facetas que agrupan traen `grupo`, y solo se dibuja cuando
               cambia: «Años 1970», o el nombre de la casa. La frase entera
               viene de la faceta; acá no se sabe qué se está agrupando. -->
          {#if e.grupo && e.grupo !== datos.entradas[n - 1]?.grupo}
            <li class="encabezado-grupo"><h3>{e.grupo}</h3></li>
          {/if}
          <li>
            <!-- `aria-current="page"` ya no sirve: puede haber varias entradas
                 elegidas a la vez y `page` significa «esta es la página actual»,
                 una sola. Se dice con el texto del `aria-label`, que además
                 anuncia qué va a pasar al tocarla. -->
            <a
              href={e.href}
              class:activo={e.activa}
              aria-label={e.activa
                ? m.explorar_quitar_del_filtro({ valor: comoSeLee(datos.clave, e.etiqueta) })
                : m.explorar_agregar_al_filtro({ valor: comoSeLee(datos.clave, e.etiqueta) })}
            >
              <span class="nombre">{comoSeLee(datos.clave, e.etiqueta)}</span>
              <span class="conteo">{e.conteo}</span>
            </a>
          </li>
        {/each}
      </ul>

      <!--
        El índice pagina aparte de los libros, y hace falta de verdad: el
        catálogo tiene miles de etiquetas distintas y una sola letra reúne cientos de autores.
        Sin esto quedaban inalcanzables desde Explorar.
      -->
      {#if datos.hrefEntradasAnterior || datos.hrefEntradasSiguiente}
        <nav class="paginacion" aria-label={m.explorar_nav_paginas_indice()}>
          {#if datos.hrefEntradasAnterior}
            <a href={datos.hrefEntradasAnterior}>{m.explorar_anteriores()}</a>
          {:else}<span></span>{/if}
          <span class="conteo">{m.explorar_pagina({ n: datos.ipagina })}</span>
          {#if datos.hrefEntradasSiguiente}
            <a href={datos.hrefEntradasSiguiente}>{m.explorar_mas()}</a>
          {:else}<span></span>{/if}
        </nav>
      {/if}
    {/if}
  </div>

  <div class="resultados">
    <div class="fila">
      <span class="conteo">
        {m.explorar_libros({ cantidad: datos.total, texto: cifra(datos.total) })}
      </span>

      <!--
        El orden: dos enlaces, no un `<select>` con JavaScript. Conservan la faceta,
        los valores puestos, la letra y la página del índice, y vuelven a la página 1
        de libros — la 7 de un orden no tiene nada que ver con la 7 del otro.

        «Recién añadidos» ordena por cuándo entró la COPIA, no por el año del libro.
        Sirve para «¿qué acabo de escanear?» y para ver qué trajo la última
        importación. Ojo con el catálogo que vino de Calibre de una vez: todos esos
        libros entraron el mismo día, así que entre ellos el orden dice poco.
      -->
      <nav class="orden-resultados" aria-label={m.explorar_nav_orden()}>
        {#each datos.ordenes as o (o.clave)}
          <a
            href={o.href}
            class:activo={o.activo}
            aria-current={o.activo ? 'true' : undefined}
          >{o.rotulo}</a>
        {/each}
      </nav>
      <!--
        «Al azar» toma uno de los libros que QUEDARON —no del catálogo entero— y
        lo abre. Con miles de libros y ninguna gana en particular, es la salida más
        honesta del catálogo.
      -->
      <!--
        `data-sveltekit-reload` porque /explorar/azar es un endpoint y no una
        página: sin él, el router del cliente intercepta el clic, no encuentra
        ninguna ruta de página que coincida y dibuja su propio 404 en vez de
        dejar que el navegador siga la redirección del servidor.
        `preload-data="off"` para que pasar el mouse por encima no sortee un
        libro; `nofollow` por lo mismo con cualquier cosa que rastree enlaces.
      -->
      {#if datos.total > 1}
        <a
          href={datos.hrefAzar}
          data-sveltekit-reload
          data-sveltekit-preload-data="off"
          rel="nofollow"
        >{m.explorar_al_azar()}</a>
      {/if}
    </div>

    {#if datos.libros.length === 0}
      <p class="vacio">
        {datos.filtros.length > 0
          ? m.explorar_vacio_con_filtros()
          : m.explorar_vacio_sin_catalogo()}
      </p>
    {:else}
      <!--
        La clave es el EJEMPLAR cuando la lista es de copias: con un filtro de
        localización, el mismo título sale una vez por estante y `edicionId`
        estaría repetido. Cae en `edicionId` para las otras siete facetas, donde
        la unidad sigue siendo la edición.
      -->
      <ul class="rejilla">
        {#each datos.libros as libro ('ejemplarId' in libro ? `e${libro.ejemplarId}` : libro.edicionId)}
          <li>
            <!-- `nota` dice qué copia es ésta, que es lo único que la distingue de
                 la de al lado cuando el mismo libro sale dos veces. Va DENTRO de
                 la ficha: un hermano suyo en el `li`, que es flex, la aplasta. -->
            <FichaLibro
              {libro}
              resena={libro.resena}
              nota={'sitioNombre' in libro ? `${libro.localizacionNombre} · ${libro.sitioNombre}` : null}
            />
          </li>
        {/each}
      </ul>
    {/if}

    {#if datos.totalPaginas > 1}
      <nav class="paginacion" aria-label={m.explorar_nav_paginacion()}>
        {#if datos.hrefAnterior}
          <a href={datos.hrefAnterior}>{m.explorar_anterior()}</a>
        {:else}<span></span>{/if}
        <span class="conteo">{m.explorar_pagina_de({ n: datos.pagina, total: datos.totalPaginas })}</span>
        {#if datos.hrefSiguiente}
          <a href={datos.hrefSiguiente}>{m.explorar_siguiente()}</a>
        {:else}<span></span>{/if}
      </nav>
    {/if}
  </div>
</div>
