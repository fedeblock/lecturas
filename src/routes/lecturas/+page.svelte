<script lang="ts">
  import Rotulo from '$lib/componentes/Rotulo.svelte';
  import FichaLibro from '$lib/componentes/FichaLibro.svelte';
  import AccionesLector from '$lib/componentes/AccionesLector.svelte';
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

  // El editorial y el año van como dato extra de la ficha única, en vez de
  // componer un subtítulo propio: la ficha es la misma en las siete pantallas.
  const edicionDe = (l: (typeof data.libros)[number]) =>
    [l.editorial, l.anio].filter(Boolean).join(', ');
</script>

<svelte:head><title>Mis lecturas · BlockReads</title></svelte:head>

<div class="cabecera-pantalla">
  <div class="titulo">
    <h1>Mis lecturas</h1>
    <p class="bajada">
      Lo tuyo, no lo de la casa: en qué ibas, qué dejaste a medias y qué terminaste.
    </p>
  </div>
  <div class="acciones">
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
  </div>
</div>

{#if data.libros.length === 0}
  <p class="vacio">Nada en «{etiquetaDe(data.estado)}» por ahora.</p>
{:else}
  <ul class="rejilla">
    {#each data.libros as l (l.edicionId)}
      {@const resumen = data.lector[l.edicionId]}
      <!--
        El snippet se pasa SOLO si hay algo que pintar, y no siempre.
        `FichaLibro` ramifica sobre la EXISTENCIA de `acciones`, no sobre su
        salida —no puede: un snippet es una función, y siempre es truthy—, así
        que con la ficha entera envuelta en `<div>` en vez de `<a>` la tarjeta
        dejaba de ser un enlace. Un libro solo físico o solo en PDF no tiene
        resumen de lector: `AccionesLector` no pintaba nada y la portada, los
        autores y la barra de progreso quedaban muertas al clic, con solo el
        título enlazado. La rama de `FichaLibro` es correcta —un `<a>` dentro de
        otro `<a>` es HTML inválido—; lo que estaba mal era pasarle el hueco
        vacío.
      -->
      {#snippet accionesDeLector()}
        <AccionesLector {resumen} />
      {/snippet}
      <li>
        <FichaLibro
          libro={l}
          datos={edicionDe(l) ? [{ etiqueta: 'Edición', valor: edicionDe(l) }] : []}
          progreso={l.estado === 'leyendo' ? l.progresoPct : null}
          valoracion={l.estado === 'terminado' ? l.valoracion : null}
          nota={l.estado === 'abandonado' ? `Abandonado al ${l.progresoPct}%` : null}
          acciones={resumen ? accionesDeLector : undefined}
        />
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
