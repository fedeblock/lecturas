<script lang="ts">
  import { enhance } from '$app/forms';
  import Rotulo from '$lib/componentes/Rotulo.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  // El sync tarda del orden de 45 segundos y no informa progreso a propósito.
  // Sin este estado el botón se queda igual que antes de pulsarlo y la pantalla
  // parece colgada.
  let sincronizando = $state(false);

  const fecha = new Intl.DateTimeFormat('es-AR', { dateStyle: 'short', timeStyle: 'short' });
</script>

<svelte:head><title>Catálogo · Administración · BlockReads</title></svelte:head>

<p class="conteo"><a href="/admin">← Administración</a></p>
<h1>Sincronizar y mantener</h1>

{#if form?.error}<p class="error">{form.error}</p>{/if}

<Rotulo>Sincronizar Calibre</Rotulo>
<p class="subtitulo">
  Lee <code>metadata.db</code> en solo lectura y da de alta como ejemplar digital cada libro que
  todavía no esté en el catálogo. Es idempotente: volver a lanzarla no duplica nada.
</p>
<p class="subtitulo">
  <strong>Tarda alrededor de 45 segundos</strong> con los ~2000 libros de esta biblioteca en un
  equipo de escritorio, y unos cuatro minutos y medio en el servidor. No muestra progreso mientras
  tanto: la página se queda esperando, no está colgada, no la recargues.
</p>

{#if !data.calibreConfigurado}
  <p class="error">
    Falta <code>CALIBRE_LIBRARY_PATH</code> en el entorno: el botón va a fallar hasta que esté.
  </p>
{/if}

<form
  method="POST"
  action="?/sincronizar"
  use:enhance={() => {
    sincronizando = true;
    return async ({ update }) => {
      await update();
      sincronizando = false;
    };
  }}
>
  <button type="submit" disabled={sincronizando}>
    {sincronizando ? 'Sincronizando… (puede tardar un minuto)' : 'Sincronizar ahora'}
  </button>
</form>

{#if form && 'resumen' in form && form.resumen}
  <p class="exito">Sincronización completa.</p>
  <ul class="lista-simple">
    <li>Libros leídos de Calibre: {form.resumen.leidos}</li>
    <li>Nuevos en el catálogo: {form.resumen.nuevos}</li>
    <li>Actualizados desde Calibre: {form.resumen.actualizados}</li>
    <li>Ya estaban: {form.resumen.existentes}</li>
    <li>A la cola de revisión: {form.resumen.enRevision}</li>
    <li class="subtitulo">
      Sin cambios desde la última corrida, no consultados: {form.resumen.omitidos}
    </li>
  </ul>
{/if}

<Rotulo>Revertir una importación</Rotulo>
<p class="subtitulo">
  Borra los ejemplares que creó un lote de CSV. Se niega si alguien ya registró una lectura sobre
  alguno de esos libros, o si alguno llegó a prestarse: en ese caso el dato dejó de ser «lo que
  trajo el CSV». Las obras y ediciones que creó el lote se conservan, y aparecen abajo como
  ediciones sin ejemplares.
</p>

{#if form && 'revertido' in form && form.revertido}
  <p class="exito">
    Lote #{form.revertido.loteId} revertido: {form.revertido.ejemplaresBorrados}
    ejemplar{form.revertido.ejemplaresBorrados === 1 ? '' : 'es'} borrado{form.revertido.ejemplaresBorrados === 1 ? '' : 's'}.
  </p>
{/if}

{#if data.lotes.length === 0}
  <p class="vacio">No hay lotes de importación sin revertir.</p>
{:else}
  <div class="tabla-scroll">
    <table>
      <thead>
        <tr><th>Lote</th><th>Fichero</th><th>Filas</th><th>Fecha</th><th></th></tr>
      </thead>
      <tbody>
        {#each data.lotes as l (l.id)}
          <tr>
            <td>#{l.id}</td>
            <td>{l.nombreArchivo}</td>
            <td>{l.filas}</td>
            <td>{fecha.format(new Date(l.creado))}</td>
            <td>
              <form method="POST" action="?/revertir" use:enhance>
                <input type="hidden" name="loteId" value={l.id} />
                <button type="submit" class="secundario">
                  Revertir lote #{l.id}
                </button>
              </form>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}

<Rotulo contador={data.huerfanas.length}>Ediciones sin ejemplares</Rotulo>
<p class="subtitulo">
  Quedan de un lote de importación revertido: la obra y la edición se conservan, pero ninguna
  copia les pertenece. Se muestran para que se sepa que están; esta pantalla no las borra.
</p>

{#if data.huerfanas.length === 0}
  <p class="vacio">No hay ediciones huérfanas.</p>
{:else}
  <div class="tabla-scroll">
    <table>
      <thead>
        <tr><th>Título</th><th>Idioma</th><th>Origen</th></tr>
      </thead>
      <tbody>
        {#each data.huerfanas as e (e.id)}
          <tr>
            <td>{e.titulo}</td>
            <td>{e.idioma}</td>
            <td>{e.fuenteMetadatos}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}
