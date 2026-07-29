<script lang="ts">
  import Rotulo from '$lib/componentes/Rotulo.svelte';
  import Progreso from '$lib/componentes/Progreso.svelte';
  import Estante from '$lib/componentes/Estante.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const ESTADOS = [
    { valor: 'leyendo', etiqueta: 'Leyendo' },
    { valor: 'pendiente', etiqueta: 'Pendiente' },
    { valor: 'terminado', etiqueta: 'Terminado' },
    { valor: 'abandonado', etiqueta: 'Abandonado' }
  ] as const;

  const etiquetaDe = (v: string) => ESTADOS.find((e) => e.valor === v)!.etiqueta.toLowerCase();

  // La ficha de esta pantalla NO lleva portada: acá se compara estado y
  // progreso entre libros, no se los reconoce de un vistazo. Para eso está el
  // estante de abajo, que es la vista de conjunto.
  const subtitulo = (l: (typeof data.libros)[number]) =>
    [l.autores, [l.editorial, l.anio].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
</script>

<svelte:head><title>Mis lecturas · BlockReads</title></svelte:head>

<h1>Mis lecturas</h1>

<!--
  Enlaces y no botones: cambiar de estado es navegar, no enviar nada. El
  estado viaja en la URL, así que la pantalla se comparte y anda sin JS.
-->
<nav class="segmentado" aria-label="Estado de lectura">
  {#each ESTADOS as e (e.valor)}
    <a
      href="?estado={e.valor}"
      class:activo={data.estado === e.valor}
      aria-current={data.estado === e.valor ? 'page' : undefined}
    >
      {e.etiqueta} <span class="conteo">{data.conteo[e.valor]}</span>
    </a>
  {/each}
</nav>

{#if data.libros.length === 0}
  <p class="vacio">Nada en «{etiquetaDe(data.estado)}» por ahora.</p>
{:else}
  <ul class="lista-simple">
    {#each data.libros as l (l.edicionId)}
      <li>
        <a class="tarjeta" href="/obra/{l.obraId}">
          <strong>{l.titulo}</strong>
          <span class="subtitulo">{subtitulo(l)}</span>

          {#if l.estado === 'leyendo'}
            <Progreso pct={l.progresoPct} paginas={l.paginas} />
          {/if}

          {#if l.estado === 'terminado' && l.valoracion}
            <span class="sello estrellas" aria-label="Valoración: {l.valoracion} de 5">
              {'★'.repeat(l.valoracion)}
            </span>
          {/if}

          <!-- Dónde se abandonó dice más que el hecho de abandonarlo: a la
               página 12 es una cosa y al 80% es otra muy distinta. -->
          {#if l.estado === 'abandonado'}
            <span class="sello">Abandonado al {l.progresoPct}%</span>
          {/if}
        </a>
      </li>
    {/each}
  </ul>
{/if}

{#if data.estado === 'terminado'}
  <Rotulo contador={data.terminados.length}>Este año, en el estante</Rotulo>
  {#if data.terminados.length === 0}
    <p class="vacio">Todavía no terminaste ninguno este año.</p>
  {:else}
    <Estante libros={data.terminados} alto={110} />
  {/if}
{/if}

<style>
  /* El título y el subtítulo son bloques dentro de la ficha: sin esto quedan
     en la misma línea, porque `.tarjeta` no impone dirección. */
  .tarjeta strong,
  .tarjeta .subtitulo {
    display: block;
  }
</style>
