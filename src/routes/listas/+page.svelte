<script lang="ts">
  import { enhance } from '$app/forms';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Listas · Lecturas</title></svelte:head>

<h1>Listas</h1>

{#if form?.error}<p class="error">{form.error}</p>{/if}

{#if data.listas.length === 0}
  <p class="vacio">Todavía no hay listas.</p>
{:else}
  <ul class="lista-simple">
    {#each data.listas as l (l.id)}
      <li>
        <a class="tarjeta" href="/listas/{l.id}">
          <strong>{l.nombre}</strong>
          <span class="subtitulo">
            {l.visibilidad === 'familia' ? 'Familiar' : 'Privada'}
            {#if l.colaborativa} · Colaborativa{/if}
          </span>
        </a>
      </li>
    {/each}
  </ul>
{/if}

<hr class="separador" />

<h2>Crear lista</h2>
<form method="POST" action="?/crear" use:enhance>
  <div class="campo">
    <label for="nombre">Nombre</label>
    <input id="nombre" name="nombre" type="text" required />
  </div>
  <div class="campo">
    <label for="descripcion">Descripción (opcional)</label>
    <input id="descripcion" name="descripcion" type="text" />
  </div>
  <div class="campo">
    <label for="visibilidad">Quién la ve</label>
    <select id="visibilidad" name="visibilidad">
      <option value="privada">Solo yo</option>
      <option value="familia">Toda la familia</option>
    </select>
  </div>
  <label>
    <input name="colaborativa" type="checkbox" /> Colaborativa (la familia puede agregar libros)
  </label>
  <button type="submit">Crear</button>
</form>
