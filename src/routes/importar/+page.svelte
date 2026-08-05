<script lang="ts">
  import { enhance } from '$app/forms';
  import type { PageProps } from './$types';
  import Aviso from '$lib/componentes/Aviso.svelte';

  let { data, form }: PageProps = $props();

  // Duplicado a propósito: CAMPOS_DESTINO vive en $lib/server/importacion/mapeo,
  // y los módulos de $lib/server no se pueden importar desde un componente
  // (SvelteKit los saca del bundle de cliente). Es solo la lista de
  // etiquetas para el <select>, no lógica de negocio.
  const CAMPOS: { valor: string; etiqueta: string }[] = [
    { valor: 'titulo', etiqueta: 'Título' },
    { valor: 'autores', etiqueta: 'Autores' },
    { valor: 'isbn', etiqueta: 'ISBN' },
    { valor: 'idioma', etiqueta: 'Idioma' },
    { valor: 'editorial', etiqueta: 'Editorial' },
    { valor: 'anio', etiqueta: 'Año' },
    { valor: 'paginas', etiqueta: 'Páginas' },
    { valor: 'ignorar', etiqueta: 'Ignorar' }
  ];

  let mapeoEditable = $state<Record<string, string>>({});

  $effect(() => {
    if (form && 'paso' in form && form.paso === 'mapear') {
      mapeoEditable = { ...form.mapeo };
    }
  });
</script>

<svelte:head><title>Importar · BlockReads</title></svelte:head>

<div class="cabecera-pantalla">
  <div class="titulo">
    <h1>Importar catálogo</h1>
    <p class="bajada">
      Un CSV de Goodreads, StoryGraph o similar, en cuatro pasos. El lote queda
      registrado y se puede revertir entero.
    </p>
  </div>
</div>

{#if !form || !('paso' in form)}
  {#if form && 'error' in form && form.error}<p class="error">{form.error}</p>{/if}

  <p>
    Subí un CSV exportado de Goodreads, StoryGraph o similar. En el siguiente paso vas a poder
    revisar qué columna es cada cosa antes de importar nada.
  </p>

  <form method="POST" action="?/subir" enctype="multipart/form-data" use:enhance>
    <div class="campo">
      <label for="archivo">Fichero CSV</label>
      <input id="archivo" name="archivo" type="file" accept=".csv,text/csv" required />
    </div>
    <button type="submit">Subir</button>
  </form>
{:else if form.paso === 'mapear'}
  <h2>Elegí qué es cada columna</h2>

  {#if 'errores' in form}
    <ul class="lista-simple">
      {#each form.errores as e (e)}<li class="error">{e}</li>{/each}
    </ul>
  {/if}

  <form method="POST" action="?/previsualizar" use:enhance>
    <input type="hidden" name="nombreArchivo" value={form.nombreArchivo} />
    <input type="hidden" name="cabeceras" value={JSON.stringify(form.cabeceras)} />
    <input type="hidden" name="filas" value={JSON.stringify(form.filas)} />
    <input type="hidden" name="mapeo" value={JSON.stringify({ ...form.mapeo, ...mapeoEditable })} />

    <div class="tabla-scroll">
      <table>
        <thead>
          <tr><th>Columna del CSV</th><th>Campo</th></tr>
        </thead>
        <tbody>
          {#each form.cabeceras as columna (columna)}
            <tr>
              <td>{columna}</td>
              <td>
                <select
                  value={mapeoEditable[columna] ?? form.mapeo[columna] ?? 'ignorar'}
                  onchange={(e) => (mapeoEditable[columna] = e.currentTarget.value)}
                >
                  {#each CAMPOS as c (c.valor)}
                    <option value={c.valor}>{c.etiqueta}</option>
                  {/each}
                </select>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>

    <button type="submit">Previsualizar</button>
  </form>
{:else if form.paso === 'confirmar'}
  <h2>Confirmar importación</h2>
  <p class="subtitulo">Fichero: {form.nombreArchivo}</p>

  <ul class="lista-simple">
    <li>Total de filas: {form.previsualizacion.total}</li>
    <li>Nuevas: {form.previsualizacion.nuevos}</li>
    <li>Ya en el catálogo: {form.previsualizacion.existentes}</li>
    <li>Para revisar a mano: {form.previsualizacion.enRevision}</li>
    <li>Inválidas: {form.previsualizacion.invalidas}</li>
  </ul>

  <h3>Muestra</h3>
  <div class="tabla-scroll">
    <table>
      <thead>
        <tr><th>Fila</th><th>Título</th><th>Destino</th></tr>
      </thead>
      <tbody>
        {#each form.previsualizacion.muestra as m (m.fila)}
          <tr><td>{m.fila}</td><td>{m.titulo}</td><td>{m.destino}</td></tr>
        {/each}
      </tbody>
    </table>
  </div>

  <form method="POST" action="?/confirmar" use:enhance>
    <input type="hidden" name="nombreArchivo" value={form.nombreArchivo} />
    <input type="hidden" name="filas" value={JSON.stringify(form.filas)} />
    <input type="hidden" name="mapeo" value={JSON.stringify(form.mapeo)} />
    <button type="submit">Confirmar importación</button>
  </form>
{:else if form.paso === 'hecho'}
  <Aviso clave={form}>Importación completa — lote #{form.loteId}.</Aviso>
  <ul class="lista-simple">
    <li>Nuevas: {form.resumen.nuevos}</li>
    <li>Ya en el catálogo: {form.resumen.existentes}</li>
    <li>Para revisar a mano: {form.resumen.enRevision}</li>
    <li>Inválidas: {form.resumen.invalidas}</li>
  </ul>

  <h2>¿Dónde quedan estos libros?</h2>
  <p class="subtitulo">
    Ningún CSV exporta en qué estante está cada libro, así que el lote entró sin sitio. Acá se
    le puede poner una a todo el lote de una vez; después se ajustan los casos sueltos desde la
    ficha de cada libro.
  </p>

  {#if data.sitios.length === 0}
    <p class="vacio">
      Todavía no hay ningún sitio en tu casa.
      <a href="/sitios">Creá la primera en «Sitios»</a> y volvé a esta pantalla desde el
      lote #{form.loteId}.
    </p>
  {:else}
    <form method="POST" action="?/ubicar" class="en-linea" use:enhance>
      <input type="hidden" name="loteId" value={form.loteId} />
      <label for="sitio-lote">Sitio</label>
      <select id="sitio-lote" name="sitioId" required>
        {#each data.sitios as u (u.id)}
          <option value={u.id}>{u.nombre}</option>
        {/each}
      </select>
      <button type="submit">Ubicar todo el lote</button>
    </form>
  {/if}

  <p><a href="/importar">Importar otro fichero</a></p>
{:else if form.paso === 'ubicado'}
  <Aviso clave={form}>
    {form.movidos} de {form.deLote} ejemplar{form.deLote === 1 ? '' : 'es'} del lote
    #{form.loteId} quedaron ubicados.
  </Aviso>
  {#if form.movidos < form.deLote}
    <p class="subtitulo">
      Los que no se movieron son ejemplares digitales, o de otra persona: solo se puede ubicar lo
      propio y lo físico.
    </p>
  {/if}
  <p><a href="/importar">Importar otro fichero</a></p>
{/if}
