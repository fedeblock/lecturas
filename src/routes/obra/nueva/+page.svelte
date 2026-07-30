<script lang="ts">
  import Rotulo from '$lib/componentes/Rotulo.svelte';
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
    <label for="sitioId">Sitio (opcional)</label>
    <select id="sitioId" name="sitioId">
      <option value="">— Sin asignar —</option>
      {#each data.sitios as u (u.id)}
        <option value={u.id}>{u.nombre}</option>
      {/each}
    </select>
    {#if data.sitios.length === 0}
      <!-- Este formulario SÍ se puede enviar sin sitios (la opción «Sin
           asignar» siempre está), así que acá alcanza con decir dónde se
           crean; no hace falta ocultar el control. -->
      <span class="subtitulo">
        Todavía no hay ninguno. Se crean en <a href="/sitios">Sitios</a>.
      </span>
    {/if}
  </div>

  <button type="submit">Guardar</button>
</form>

<hr class="separador" />

<!--
  Escanear es OTRA FORMA DE AGREGAR UN LIBRO, no una función aparte: por eso vive
  acá y ya no cuelga del inicio por su cuenta. Quien viene a dar de alta un libro
  físico con código de barras no tiene por qué saber de antemano que hay dos
  pantallas — encuentra la segunda desde la primera.
-->
<Rotulo>Con el código de barras</Rotulo>
<p class="subtitulo">
  Si el libro tiene ISBN impreso, la cámara lo lee y trae título, autor y portada
  sin escribir nada. Sirve para varios seguidos: la sesión de escaneo los va
  sumando.
</p>
<p><a href="/escanear">Escanear libros con la cámara →</a></p>
