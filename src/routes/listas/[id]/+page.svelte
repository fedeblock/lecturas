<script lang="ts">
  import { enhance } from '$app/forms';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
</script>

<svelte:head><title>{data.lista.nombre} · BlockReads</title></svelte:head>

<h1>{data.lista.nombre}</h1>
<p class="subtitulo">
  {data.lista.visibilidad === 'familia' ? 'Familiar' : 'Privada'}
  {#if data.lista.colaborativa} · Colaborativa{/if}
</p>
{#if data.lista.descripcion}<p class="subtitulo">{data.lista.descripcion}</p>{/if}

{#if form?.error}<p class="error">{form.error}</p>{/if}

{#if data.items.length === 0}
  <p class="vacio">Esta lista todavía no tiene libros.</p>
{:else}
  <ul class="lista-simple">
    {#each data.items as item (item.obraId)}
      <li class="tarjeta">
        <div class="fila">
          <a href="/obra/{item.obraId}"><strong>{item.titulo}</strong></a>
        </div>
        <span class="subtitulo">
          Agregado por {item.agregadoPor}
          {#if item.comentario}· {item.comentario}{/if}
        </span>
        <form method="POST" action="?/quitar" use:enhance>
          <input type="hidden" name="obraId" value={item.obraId} />
          <button type="submit" class="secundario">Quitar</button>
        </form>
      </li>
    {/each}
  </ul>
{/if}
