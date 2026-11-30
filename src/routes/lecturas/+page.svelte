<script lang="ts">
  import { page } from '$app/state';
  import Rotulo from '$lib/componentes/Rotulo.svelte';
  import { m } from '$lib/paraglide/messages.js';
  import FichaLibro from '$lib/componentes/FichaLibro.svelte';
  import AccionesLector from '$lib/componentes/AccionesLector.svelte';
  import Estante from '$lib/componentes/Estante.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  // El tipo de `valor` va escrito y ya no sale de `as const`: la etiqueta ahora
  // es una llamada, así que `as const` no puede congelar el objeto entero. Sin
  // esto `valor` se ensancha a `string` y deja de indexar los contadores.
  const ESTADOS: { valor: 'leyendo' | 'pendiente' | 'terminado' | 'abandonado'; etiqueta: string }[] = [
    { valor: 'leyendo', etiqueta: m.estado_leyendo() },
    { valor: 'pendiente', etiqueta: m.estado_pendiente() },
    { valor: 'terminado', etiqueta: m.estado_terminado() },
    { valor: 'abandonado', etiqueta: m.estado_abandonado() }
  ];

  const etiquetaDe = (v: string) => ESTADOS.find((e) => e.valor === v)!.etiqueta.toLowerCase();

  // El editorial y el año van como dato extra de la ficha única, en vez de
  // componer un subtítulo propio: la ficha es la misma en las siete pantallas.
  const edicionDe = (l: (typeof data.libros)[number]) =>
    [l.editorial, l.anio].filter(Boolean).join(', ');
</script>

<svelte:head><title>{m.lecturas_titulo()} · {page.data.nombreApp}</title></svelte:head>

<div class="cabecera-pantalla">
  <div class="titulo">
    <h1>{m.lecturas_titulo()}</h1>
    <p class="bajada">
      {m.lecturas_bajada()}
    </p>
  </div>
  <div class="acciones">
  <!--
    Enlaces y no botones: cambiar de estado es navegar, no enviar nada. El
    estado viaja en la URL, así que la pantalla se comparte y anda sin JS.
  -->
  <nav class="segmentado" aria-label={m.lecturas_nav_estado()}>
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
  <p class="vacio">{m.lecturas_vacio({ estado: etiquetaDe(data.estado) })}</p>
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
          datos={edicionDe(l) ? [{ etiqueta: m.dato_edicion(), valor: edicionDe(l) }] : []}
          progreso={l.estado === 'leyendo' ? l.progresoPct : null}
          resena={l.resena}
          nota={l.estado === 'abandonado' ? `Abandonado al ${l.progresoPct}%` : null}
          acciones={resumen ? accionesDeLector : undefined}
        />
      </li>
    {/each}
  </ul>
{/if}

{#if data.estado === 'terminado'}
  <Rotulo contador={data.terminados.length}>{m.lecturas_este_anio()}</Rotulo>
  {#if data.terminados.length === 0}
    <p class="vacio">{m.lecturas_sin_terminados()}</p>
  {:else}
    <Estante libros={data.terminados} alto={110} />
  {/if}
{/if}
