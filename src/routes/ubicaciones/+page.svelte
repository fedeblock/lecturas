<script lang="ts">
  import { enhance } from '$app/forms';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  // Qué ubicación tiene el formulario de renombrar abierto. null = ninguna.
  let renombrando = $state<number | null>(null);
</script>

<svelte:head><title>Ubicaciones · BlockReads</title></svelte:head>

<h1>Ubicaciones</h1>
<p class="subtitulo">
  Dónde está cada libro físico: «Living, estante 3», «Caja del altillo». Un ejemplar solo se puede
  mover a una ubicación que exista, así que esta pantalla es el primer paso antes de ordenar la
  biblioteca.
</p>

{#if form?.error}<p class="error">{form.error}</p>{/if}

{#if data.ubicaciones.length === 0}
  <p class="vacio">Todavía no hay ninguna ubicación. Creá la primera acá abajo.</p>
{:else}
  <ul class="lista-simple">
    {#each data.ubicaciones as u (u.id)}
      <li class="tarjeta">
        {#if renombrando === u.id}
          <form method="POST" action="?/renombrar" class="en-linea" use:enhance={() => async ({ update }) => {
            await update();
            renombrando = null;
          }}>
            <input type="hidden" name="id" value={u.id} />
            <label for="nombre-{u.id}">Nuevo nombre</label>
            <input id="nombre-{u.id}" name="nombre" type="text" value={u.nombre} required />
            <button type="submit">Guardar</button>
            <button type="button" class="secundario" onclick={() => (renombrando = null)}>Cancelar</button>
          </form>
        {:else}
          <div class="fila">
            <span>
              <strong>{u.nombre}</strong>
              <span class="subtitulo">
                {u.ejemplares} {u.ejemplares === 1 ? 'ejemplar' : 'ejemplares'}
              </span>
            </span>
            <button type="button" class="secundario" onclick={() => (renombrando = u.id)}>
              Renombrar {u.nombre}
            </button>
          </div>
        {/if}
      </li>
    {/each}
  </ul>
{/if}

<hr class="separador" />

<h2>Nueva ubicación</h2>
<form method="POST" action="?/crear" use:enhance>
  <div class="campo">
    <label for="nombre-nueva">Nombre</label>
    <input
      id="nombre-nueva"
      name="nombre"
      type="text"
      placeholder="Living, estante 3"
      required
    />
  </div>
  <button type="submit">Crear</button>
</form>
