<script lang="ts">
  import { enhance } from '$app/forms';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Préstamos · BlockReads</title></svelte:head>

<h1>Préstamos</h1>

{#if form?.error}<p class="error">{form.error}</p>{/if}

{#if data.prestamos.length === 0}
  <p class="vacio">No hay ejemplares prestados ahora mismo.</p>
{:else}
  <ul class="lista-simple">
    {#each data.prestamos as p (p.prestamoId)}
      <li class="tarjeta">
        <strong>{p.titulo}</strong>
        <span class="subtitulo">
          A {p.aUsuario ?? p.aTexto} · desde {new Date(p.desde).toLocaleDateString('es-AR')}
        </span>
        <form method="POST" action="?/devolver" use:enhance>
          <input type="hidden" name="ejemplarId" value={p.ejemplarId} />
          <button type="submit" class="secundario">Devolver</button>
        </form>
      </li>
    {/each}
  </ul>
{/if}
