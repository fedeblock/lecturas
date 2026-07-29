<script lang="ts">
  import FilaLibro from '$lib/componentes/FilaLibro.svelte';
  import { nombreDeIdioma } from '$lib/idiomas';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  // Dos facetas no se leen solas: el valor de «título» es una letra suelta, y
  // el de «idioma» es un código ISO de Calibre. Las demás ya vienen legibles.
  const encabezado = $derived(
    data.clave === 'titulo'
      ? `Títulos con ${data.nombre}`
      : data.clave === 'idioma'
        ? nombreDeIdioma(data.nombre)
        : data.nombre
  );
</script>

<svelte:head><title>{encabezado} · BlockReads</title></svelte:head>

{#if data.iniciales.length > 0}
  <!-- En títulos la fila de letras vive acá, con los libros debajo: la letra
       es el filtro, no un paso previo a los resultados. -->
  <p class="conteo"><a href="/explorar">← Explorar</a></p>
  <h1>{data.rotuloCorto}</h1>
  <nav class="letras" aria-label="Iniciales">
    {#each data.iniciales as i (i.valor)}
      <a
        href="/explorar/titulo/{encodeURIComponent(i.valor)}"
        class:activo={i.valor === data.inicial}
        aria-current={i.valor === data.inicial ? 'page' : undefined}
      >{i.etiqueta}</a>
    {/each}
  </nav>
  <p class="conteo">{data.total} {data.total === 1 ? 'libro' : 'libros'} con {data.nombre}</p>
{:else}
  <p class="conteo"><a href="/explorar/{data.clave}">← {data.rotuloCorto}</a></p>
  <h1>{encabezado}</h1>
  <p class="conteo">{data.total} {data.total === 1 ? 'libro' : 'libros'}</p>
{/if}

<ul class="rejilla-libros">
  {#each data.libros as l (l.edicionId)}
    <li><FilaLibro libro={l} /></li>
  {:else}
    <li class="vacio">No hay ningún libro acá.</li>
  {/each}
</ul>

{#if data.totalPaginas > 1}
  <div class="paginacion">
    {#if data.pagina > 1}
      <a href="?pagina={data.pagina - 1}">← Anterior</a>
    {:else}<span></span>{/if}
    <span class="conteo">Página {data.pagina} de {data.totalPaginas}</span>
    {#if data.pagina < data.totalPaginas}
      <a href="?pagina={data.pagina + 1}">Siguiente →</a>
    {:else}<span></span>{/if}
  </div>
{/if}
