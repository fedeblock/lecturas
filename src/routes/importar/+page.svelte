<script lang="ts">
  import { page } from '$app/state';
  import { enhance } from '$app/forms';
  import { m } from '$lib/paraglide/messages.js';
  import type { PageProps } from './$types';
  import Aviso from '$lib/componentes/Aviso.svelte';

  let { data, form }: PageProps = $props();

  // Duplicado a propósito: CAMPOS_DESTINO vive en $lib/server/importacion/mapeo,
  // y los módulos de $lib/server no se pueden importar desde un componente
  // (SvelteKit los saca del bundle de cliente). Es solo la lista de
  // etiquetas para el <select>, no lógica de negocio.
  const CAMPOS: { valor: string; etiqueta: string }[] = [
    { valor: 'titulo', etiqueta: m.obra_campo_titulo() },
    { valor: 'autores', etiqueta: m.obra_campo_autores() },
    { valor: 'isbn', etiqueta: 'ISBN' },
    { valor: 'idioma', etiqueta: m.obra_campo_idioma() },
    { valor: 'editorial', etiqueta: m.obra_campo_editorial() },
    { valor: 'anio', etiqueta: m.obra_campo_anio() },
    { valor: 'paginas', etiqueta: m.obra_campo_paginas() },
    { valor: 'ignorar', etiqueta: m.importar_ignorar() }
  ];

  let mapeoEditable = $state<Record<string, string>>({});

  $effect(() => {
    if (form && 'paso' in form && form.paso === 'mapear') {
      mapeoEditable = { ...form.mapeo };
    }
  });
</script>

<svelte:head><title>{m.importar_titulo()} · {page.data.nombreApp}</title></svelte:head>

<div class="cabecera-pantalla">
  <div class="titulo">
    <h1>{m.importar_titulo()}</h1>
    <p class="bajada">
      {m.importar_bajada()}
    </p>
  </div>
</div>

{#if !form || !('paso' in form)}
  {#if form && 'error' in form && form.error}<p class="error">{form.error}</p>{/if}

  <p>
    {m.importar_subir_ayuda()}
  </p>

  <form method="POST" action="?/subir" enctype="multipart/form-data" use:enhance>
    <div class="campo">
      <label for="archivo">{m.importar_fichero()}</label>
      <input id="archivo" name="archivo" type="file" accept=".csv,text/csv" required />
    </div>
    <button type="submit">{m.importar_subir()}</button>
  </form>
{:else if form.paso === 'mapear'}
  <h2>{m.importar_elegir_columnas()}</h2>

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
          <tr><th>{m.importar_columna()}</th><th>{m.importar_campo()}</th></tr>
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

    <button type="submit">{m.importar_previsualizar()}</button>
  </form>
{:else if form.paso === 'confirmar'}
  <h2>{m.importar_confirmar()}</h2>
  <p class="subtitulo">{m.importar_fichero_es({ nombre: form.nombreArchivo })}</p>

  <ul class="lista-simple">
    <li>{m.importar_total_filas({ n: form.previsualizacion.total })}</li>
    <li>{m.importar_nuevas({ n: form.previsualizacion.nuevos })}</li>
    <li>{m.importar_existentes({ n: form.previsualizacion.existentes })}</li>
    <li>{m.importar_en_revision({ n: form.previsualizacion.enRevision })}</li>
    <li>{m.importar_invalidas({ n: form.previsualizacion.invalidas })}</li>
  </ul>

  <h3>{m.importar_muestra()}</h3>
  <div class="tabla-scroll">
    <table>
      <thead>
        <tr><th>{m.importar_fila()}</th><th>{m.obra_campo_titulo()}</th><th>{m.importar_destino()}</th></tr>
      </thead>
      <tbody>
        {#each form.previsualizacion.muestra as fila (fila.fila)}
          <tr><td>{fila.fila}</td><td>{fila.titulo}</td><td>{fila.destino}</td></tr>
        {/each}
      </tbody>
    </table>
  </div>

  <form method="POST" action="?/confirmar" use:enhance>
    <input type="hidden" name="nombreArchivo" value={form.nombreArchivo} />
    <input type="hidden" name="filas" value={JSON.stringify(form.filas)} />
    <input type="hidden" name="mapeo" value={JSON.stringify(form.mapeo)} />
    <button type="submit">{m.importar_confirmar()}</button>
  </form>
{:else if form.paso === 'hecho'}
  <Aviso clave={form}>{m.importar_completa({ lote: form.loteId })}</Aviso>
  <ul class="lista-simple">
    <li>{m.importar_nuevas({ n: form.resumen.nuevos })}</li>
    <li>{m.importar_existentes({ n: form.resumen.existentes })}</li>
    <li>{m.importar_en_revision({ n: form.resumen.enRevision })}</li>
    <li>{m.importar_invalidas({ n: form.resumen.invalidas })}</li>
  </ul>

  <h2>{m.importar_donde_quedan()}</h2>
  <p class="subtitulo">
    {m.importar_sin_sitio_ayuda()}
  </p>

  {#if data.sitios.length === 0}
    <p class="vacio">
      {m.importar_sin_sitios()}
      <a href="/sitios">{m.importar_crear_primera()}</a> {m.importar_volve_desde_lote({ lote: form.loteId })}
    </p>
  {:else}
    <form method="POST" action="?/ubicar" class="en-linea" use:enhance>
      <input type="hidden" name="loteId" value={form.loteId} />
      <label for="sitio-lote">{m.importar_sitio()}</label>
      <select id="sitio-lote" name="sitioId" required>
        {#each data.sitios as u (u.id)}
          <option value={u.id}>{u.nombre}</option>
        {/each}
      </select>
      <button type="submit">{m.importar_ubicar_lote()}</button>
    </form>
  {/if}

  <p><a href="/importar">{m.importar_otro()}</a></p>
{:else if form.paso === 'ubicado'}
  <Aviso clave={form}>
    {m.importar_ubicados({ cantidad: form.deLote, movidos: form.movidos, total: form.deLote, lote: form.loteId })}
  </Aviso>
  {#if form.movidos < form.deLote}
    <p class="subtitulo">
      {m.importar_no_se_movieron()}
    </p>
  {/if}
  <p><a href="/importar">{m.importar_otro()}</a></p>
{/if}
