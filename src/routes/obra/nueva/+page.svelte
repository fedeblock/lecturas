<script lang="ts">
  import { enhance } from '$app/forms';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Nuevo libro · BlockReads</title></svelte:head>

<h1>Nuevo libro</h1>
<p class="subtitulo">Alta manual: para lo que no viene de Calibre ni de un CSV.</p>

{#if form?.error}<p class="error">{form.error}</p>{/if}

<form method="POST" use:enhance>
  <div class="campo">
    <label for="titulo">Título</label>
    <input id="titulo" name="titulo" type="text" value={form?.titulo ?? ''} required />
  </div>

  <div class="campo">
    <label for="autor">Autor</label>
    <input id="autor" name="autor" type="text" value={form?.autorNombre ?? ''} required />
  </div>

  <div class="campo">
    <label for="idioma">Idioma</label>
    <input
      id="idioma"
      name="idioma"
      type="text"
      value={form?.idioma ?? 'spa'}
      placeholder="spa"
    />
  </div>

  <div class="campo">
    <label for="isbn">ISBN (opcional)</label>
    <input id="isbn" name="isbn" type="text" value={form?.isbn ?? ''} />
  </div>

  <div class="campo">
    <label for="ubicacionId">Ubicación (opcional)</label>
    <select id="ubicacionId" name="ubicacionId">
      <option value="">— Sin asignar —</option>
      {#each data.ubicaciones as u (u.id)}
        <option value={u.id}>{u.nombre}</option>
      {/each}
    </select>
    {#if data.ubicaciones.length === 0}
      <!-- Este formulario SÍ se puede enviar sin ubicaciones (la opción «Sin
           asignar» siempre está), así que acá alcanza con decir dónde se
           crean; no hace falta ocultar el control. -->
      <span class="subtitulo">
        Todavía no hay ninguna. Se crean en <a href="/ubicaciones">Ubicaciones</a>.
      </span>
    {/if}
  </div>

  <button type="submit">Guardar</button>
</form>
