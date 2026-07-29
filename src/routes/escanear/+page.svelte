<script lang="ts">
  import { enhance } from '$app/forms';
  import { browser } from '$app/environment';
  import { goto } from '$app/navigation';
  import { onDestroy, onMount, tick } from 'svelte';
  import { iniciarCamara, type DetenerCamara } from '$lib/client/escaneo/camara';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  let isbn = $state('');
  let video = $state<HTMLVideoElement>();
  let formularioConsulta = $state<HTMLFormElement>();
  let detener = $state<DetenerCamara | null>(null);
  let errorCamara = $state<string | null>(null);
  let camaraSolicitada = $state(false);
  let ubicacionId = $state('');
  let ubicacionDeFormularioProcesada = $state<string | null>(null);
  let isbnDeFormularioProcesado = $state<string | null>(null);
  let ubicaciones = $state<typeof data.ubicaciones>([]);
  let sesion = $state<Array<{ id: number; isbn: string; ubicacionId: number; notaEjemplar: string | null; creado: string }>>([]);
  const CLAVE_UBICACION = 'lecturas.escanear.ubicacion';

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

  async function volverCamara() {
    cerrarCamara();
    isbn = '';
    await goto('/escanear');
    await tick();
    void abrirCamara();
  }

  onDestroy(cerrarCamara);
  onMount(() => {
    const guardada = sessionStorage.getItem(CLAVE_UBICACION);
    if (guardada) ubicacionId = guardada;
  });

  function seleccionarUbicacion(elegida: string) {
    ubicacionId = elegida;
    if (browser && elegida && elegida !== 'nueva') sessionStorage.setItem(CLAVE_UBICACION, elegida);
  }

  function cambiarUbicacion(evento: Event) {
    seleccionarUbicacion((evento.currentTarget as HTMLSelectElement).value);
  }

  $effect(() => {
    if (ubicaciones.length === 0 && data.ubicaciones.length > 0) ubicaciones = data.ubicaciones;
    const isbnDeResultado = form && 'isbn' in form ? form.isbn : undefined;
    if (isbnDeResultado && isbnDeResultado !== isbnDeFormularioProcesado) {
      isbnDeFormularioProcesado = isbnDeResultado;
      isbn = isbnDeResultado;
    }
    const ubicacionDeResultado = form && 'ubicacionId' in form ? form.ubicacionId : undefined;
    if (ubicacionDeResultado && ubicacionDeResultado !== ubicacionDeFormularioProcesada) {
      ubicacionDeFormularioProcesada = ubicacionDeResultado;
      seleccionarUbicacion(ubicacionDeResultado);
    }
    const nuevo = form?.ejemplar;
    if (nuevo && !sesion.some((item) => item.id === nuevo.id)) sesion.unshift(nuevo);
    if (form?.ejemplarActualizado) {
      sesion = sesion.map((item) => item.id === form.ejemplarActualizado.id ? { ...item, ...form.ejemplarActualizado } : item);
    }
    if (form?.ejemplarBorradoId) sesion = sesion.filter((item) => item.id !== form.ejemplarBorradoId);
    const creada = form?.ubicacionCreada;
    if (creada && !ubicaciones.some((item) => item.id === creada.id)) {
      ubicaciones = [...ubicaciones, creada];
      seleccionarUbicacion(String(creada.id));
    }
  });

  $effect(() => {
    if (form?.paso === 'esperando' && camaraSolicitada && !detener) void abrirCamara();
  });
</script>

<svelte:head><title>Escanear libros · BlockReads</title></svelte:head>

<h1>Escanear libros</h1>
<p class="subtitulo">Mostrá el código de barras. También podés escribir el ISBN.</p>

{#if form?.mensaje}<p class="exito">{form.mensaje}</p>{/if}

<section class="visor-escaneo" aria-label="Vista de la cámara"><video bind:this={video} autoplay muted playsinline></video></section>
<div class="fila">
  {#if detener}<button type="button" class="secundario" onclick={cerrarCamara}>Cerrar cámara</button>
  {:else}<button type="button" onclick={abrirCamara}>Abrir cámara</button>{/if}
</div>
{#if errorCamara}<p class="error">{errorCamara}</p>{/if}

<form bind:this={formularioConsulta} method="POST" action="?/consultar" use:enhance>
  <div class="campo"><label for="ubicacionId">Ubicación de esta sesión</label><select id="ubicacionId" name="ubicacionId" bind:value={ubicacionId} onchange={cambiarUbicacion}><option value="">Elegí una ubicación</option>{#each ubicaciones as ubicacion (ubicacion.id)}<option value={String(ubicacion.id)}>{ubicacion.nombre}</option>{/each}<option value="nueva">Crear nueva ubicación…</option></select></div>
  <div class="campo"><label for="isbn">ISBN</label><input id="isbn" name="isbn" bind:value={isbn} inputmode="numeric" placeholder="9788499180304" required /></div>
  {#if form?.error}<p class="error">{form.error}</p>{/if}
  <button type="submit">Buscar ISBN</button>
</form>

{#if ubicacionId === 'nueva'}
  <form method="POST" action="?/crearUbicacion" use:enhance class="en-linea"><label for="nueva-ubicacion">Nueva ubicación</label><input id="nueva-ubicacion" name="nombre" placeholder="Living, estante 3" required /><button type="submit" class="secundario">Crear ubicación</button></form>
{/if}

{#if form?.paso === 'confirmar'}
  <hr class="separador" />
  <h2>Confirmar libro</h2>
  <article class="tarjeta">
    <strong>{form.libro.titulo}</strong>
    {#if form.libro.autores.length}<span class="autores">{form.libro.autores.join(', ')}</span>{/if}
    <span class="subtitulo">{form.libro.idioma}{#if form.libro.anio} · {form.libro.anio}{/if}{#if form.libro.editorial} · {form.libro.editorial}{/if}{#if form.libro.paginas} · {form.libro.paginas} pág.{/if}</span>
    {#if form.tienePortada}<span class="sello">Portada disponible</span>{/if}
  </article>
  {@const repetido = sesion.some((item) => item.isbn === form.isbn)}
  <form method="POST" action="?/confirmar" use:enhance><input type="hidden" name="isbn" value={form.isbn} /><input type="hidden" name="metadatos" value={JSON.stringify(form.resultado)} /><input type="hidden" name="ubicacionId" value={ubicacionId} />{#if repetido}<p class="error">Este ISBN ya se escaneó en esta sesión. Para agregar otra copia, explicá por qué.</p><div class="campo"><label for="nota-duplicado">Nota de la segunda copia</label><input id="nota-duplicado" name="notaEjemplar" required /></div>{/if}<div class="fila"><button type="submit">Agregar ejemplar</button><button type="button" class="secundario" onclick={volverCamara}>Volver a la cámara</button></div></form>
{:else if form?.paso === 'sin-datos'}
  <hr class="separador" />
  <p class="vacio">No encontramos una ficha para este ISBN.</p>
  <p>Podés guardarlo igual y vamos a volver a buscar los datos después.</p>
  {@const repetido = sesion.some((item) => item.isbn === form.isbn)}
  <form method="POST" action="?/confirmar" use:enhance><input type="hidden" name="isbn" value={form.isbn} /><input type="hidden" name="sinDatos" value="1" /><input type="hidden" name="ubicacionId" value={ubicacionId} />{#if repetido}<p class="error">Este ISBN ya se escaneó en esta sesión. Para agregar otra copia, explicá por qué.</p><div class="campo"><label for="nota-duplicado">Nota de la segunda copia</label><input id="nota-duplicado" name="notaEjemplar" required /></div>{/if}<div class="fila"><button type="submit">Guardar ISBN sin ficha</button><button type="button" class="secundario" onclick={volverCamara}>Volver a la cámara</button></div></form>
{:else if form?.paso === 'revision'}
  <hr class="separador" />
  <p class="error">Este ISBN se parece a una edición existente y quedó para revisar.</p>
{/if}

{#if sesion.length}
  <hr class="separador" />
  <h2>Escaneados en esta sesión</h2>
  <ul class="lista-simple">
    {#each sesion as item (item.id)}
      <li><form method="POST" action="?/editarEjemplar" use:enhance class="en-linea"><input type="hidden" name="ejemplarId" value={item.id} /><strong>{item.isbn}</strong><span class="subtitulo">Agregado {new Date(item.creado).toLocaleString('es-ES')}</span><select name="ubicacionId" value={item.ubicacionId}>{#each ubicaciones as ubicacion (ubicacion.id)}<option value={ubicacion.id}>{ubicacion.nombre}</option>{/each}</select><input name="notaEjemplar" value={item.notaEjemplar ?? ''} placeholder="Nota" /><button type="submit" class="secundario">Guardar</button></form><form method="POST" action="?/borrarEjemplar" use:enhance><input type="hidden" name="ejemplarId" value={item.id} /><button type="submit" class="secundario">Borrar copia</button></form></li>
    {/each}
  </ul>
{/if}
