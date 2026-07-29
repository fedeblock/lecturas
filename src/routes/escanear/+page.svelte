<script lang="ts">
  import { enhance } from '$app/forms';
  import { goto } from '$app/navigation';
  import { onDestroy, tick } from 'svelte';
  import { iniciarCamara, type DetenerCamara } from '$lib/client/escaneo/camara';
  import type { PageProps } from './$types';

  let { form }: PageProps = $props();
  let isbn = $state('');
  let video = $state<HTMLVideoElement>();
  let formularioConsulta = $state<HTMLFormElement>();
  let detener = $state<DetenerCamara | null>(null);
  let errorCamara = $state<string | null>(null);
  let camaraSolicitada = $state(false);

  async function abrirCamara() {
    if (!video || detener) return;
    errorCamara = null;
    camaraSolicitada = true;
    try {
      detener = await iniciarCamara(video, async (codigo) => {
        detener = null;
        isbn = codigo;
        await tick();
        formularioConsulta?.requestSubmit();
      });
    } catch {
      errorCamara = 'No pudimos abrir la cámara. Probá escribiendo el ISBN.';
      camaraSolicitada = false;
    }
  }

  function cerrarCamara() {
    detener?.();
    detener = null;
    camaraSolicitada = false;
  }

  function reintentar() {
    cerrarCamara();
    isbn = '';
    void goto('/escanear');
  }

  onDestroy(cerrarCamara);

  $effect(() => {
    if (form?.paso === 'esperando' && camaraSolicitada && !detener) void abrirCamara();
  });
</script>

<svelte:head><title>Escanear libros · BlockReads</title></svelte:head>

<h1>Escanear libros</h1>
<p class="subtitulo">Mostrá el código de barras. También podés escribir el ISBN.</p>

{#if form?.mensaje}<p class="exito">{form.mensaje}</p>{/if}
{#if form?.error}<p class="error">{form.error}</p>{/if}

<section class="visor-escaneo" aria-label="Vista de la cámara"><video bind:this={video} autoplay muted playsinline></video></section>
<div class="fila">
  {#if detener}<button type="button" class="secundario" onclick={cerrarCamara}>Cerrar cámara</button>
  {:else}<button type="button" onclick={abrirCamara}>Abrir cámara</button>{/if}
</div>
{#if errorCamara}<p class="error">{errorCamara}</p>{/if}

<form bind:this={formularioConsulta} method="POST" action="?/consultar" use:enhance>
  <div class="campo"><label for="isbn">ISBN</label><input id="isbn" name="isbn" bind:value={isbn} inputmode="numeric" placeholder="9788499180304" required /></div>
  <button type="submit">Buscar ISBN</button>
</form>

{#if form?.paso === 'confirmar'}
  <hr class="separador" />
  <h2>Confirmar libro</h2>
  <article class="tarjeta">
    <strong>{form.libro.titulo}</strong>
    {#if form.libro.autores.length}<span class="autores">{form.libro.autores.join(', ')}</span>{/if}
    <span class="subtitulo">{form.libro.idioma}{#if form.libro.anio} · {form.libro.anio}{/if}{#if form.libro.editorial} · {form.libro.editorial}{/if}{#if form.libro.paginas} · {form.libro.paginas} pág.{/if}</span>
    {#if form.tienePortada}<span class="sello">Portada disponible</span>{/if}
  </article>
  <form method="POST" action="?/confirmar" use:enhance><input type="hidden" name="isbn" value={form.isbn} /><input type="hidden" name="metadatos" value={JSON.stringify(form.resultado)} /><div class="fila"><button type="submit">Agregar ejemplar</button><button type="button" class="secundario" onclick={reintentar}>Reintentar</button></div></form>
{:else if form?.paso === 'sin-datos'}
  <hr class="separador" />
  <p class="vacio">No encontramos una ficha para este ISBN.</p>
  <p>Podés guardarlo igual y vamos a volver a buscar los datos después.</p>
  <form method="POST" action="?/confirmar" use:enhance><input type="hidden" name="isbn" value={form.isbn} /><input type="hidden" name="sinDatos" value="1" /><div class="fila"><button type="submit">Guardar ISBN sin ficha</button><button type="button" class="secundario" onclick={reintentar}>Reintentar</button></div></form>
{:else if form?.paso === 'revision'}
  <hr class="separador" />
  <p class="error">Este ISBN se parece a una edición existente y quedó para revisar.</p>
{/if}
