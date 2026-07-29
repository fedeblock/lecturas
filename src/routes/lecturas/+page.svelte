<script lang="ts">
  import FilaLibro from '$lib/componentes/FilaLibro.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const ESTADOS = [
    { valor: 'leyendo', etiqueta: 'Leyendo' },
    { valor: 'pendiente', etiqueta: 'Pendiente' },
    { valor: 'terminado', etiqueta: 'Terminado' },
    { valor: 'abandonado', etiqueta: 'Abandonado' }
  ] as const;

  // Cada vacío dice qué hacer, no solo que no hay nada. El de «leyendo»
  // importa más que los otros: es el que se ve al abrir la pantalla.
  const VACIOS: Record<string, string> = {
    leyendo: 'No estás leyendo nada ahora. Marcá un libro como «Leyendo» desde su ficha.',
    pendiente: 'No tenés nada pendiente. Marcá un libro como «Pendiente» desde su ficha.',
    terminado: 'Todavía no terminaste ningún libro.',
    abandonado: 'No abandonaste ninguno.'
  };
</script>

<svelte:head><title>Lecturas · BlockReads</title></svelte:head>

<h1>Lecturas</h1>

<!-- Enlaces y no botones: cambiar de estado es navegar, no enviar nada. El
     estado viaja en la URL, así que la pantalla se puede compartir y funciona
     sin JavaScript. -->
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

<ul class="rejilla-libros">
  {#each data.libros as l (l.edicionId)}
    <li>
      <FilaLibro
        libro={l}
        progreso={l.estado === 'leyendo' ? l.progresoPct : null}
        valoracion={l.estado === 'terminado' ? l.valoracion : null}
      />
    </li>
  {:else}
    <li class="vacio">{VACIOS[data.estado]}</li>
  {/each}
</ul>
