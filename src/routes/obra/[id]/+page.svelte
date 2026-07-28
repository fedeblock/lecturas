<script lang="ts">
  import { enhance } from '$app/forms';
  import { formatearTamano } from '$lib/tamano';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  // Un ebook sin tamaño conocido sigue siendo descargable: lo que no se sabe
  // es cuánto ocupa, así que se dice, en vez de callarlo o inventar un 0 B.
  const etiquetaTamano = (bytes: number | null) =>
    formatearTamano(bytes) ?? 'tamaño desconocido';

  const ESTADOS: { valor: string; etiqueta: string }[] = [
    { valor: 'pendiente', etiqueta: 'Pendiente' },
    { valor: 'leyendo', etiqueta: 'Leyendo' },
    { valor: 'terminado', etiqueta: 'Terminado' },
    { valor: 'abandonado', etiqueta: 'Abandonado' }
  ];
</script>

<svelte:head><title>{data.ficha.titulo} · Lecturas</title></svelte:head>

<h1>{data.ficha.titulo}</h1>
<p class="subtitulo">{data.ficha.autores.join(', ') || 'Autor desconocido'}</p>

{#if form?.error}<p class="error">{form.error}</p>{/if}

{#each data.ficha.ediciones as e (e.id)}
  <section class="tarjeta" style="margin-bottom:1rem">
    {#if e.tienePortada}
      <!-- 400px, no 150: acá la portada se mira, no se ojea. -->
      <img
        class="portada-ficha"
        src="/portada/{e.id}/400"
        alt="Portada de {e.titulo}"
        width="120"
        height="180"
        decoding="async"
      />
    {/if}
    <h2>{e.titulo}</h2>
    <p class="subtitulo">
      {e.idioma}{#if e.anio} · {e.anio}{/if}{#if e.editorial} · {e.editorial}{/if}
    </p>
    {#if e.sinopsis}<p class="sinopsis">{e.sinopsis}</p>{/if}

    <h3>Ejemplares</h3>
    {#if e.ejemplares.length === 0}
      <p class="vacio">No hay ejemplares de esta edición.</p>
    {:else}
      <ul class="lista-simple">
        {#each e.ejemplares as ej (ej.id)}
          <li>
            <div class="fila">
              <span>
                <span class="chip">{ej.tipo === 'fisico' ? 'Físico' : 'Ebook'}</span>
                <span class="chip">{ej.estado === 'prestado' ? 'Prestado' : 'Disponible'}</span>
                {#if ej.estado === 'prestado' && ej.prestadoA}
                  <span class="subtitulo">Prestado a {ej.prestadoA}</span>
                {/if}
                {#if ej.ubicacionNombre}<span class="subtitulo">{ej.ubicacionNombre}</span>{/if}
              </span>
            </div>

            {#if ej.tipo === 'digital'}
              {@const formatos = ej.formatos ?? []}
              <!--
                Los 2004 libros de un solo formato son el caso común, y ahí un
                desplegable estorba: se ofrece el enlace directo. El <details>
                solo aparece cuando hay algo que elegir, y es el mismo idioma
                que usa "Prestar" más abajo — sin JavaScript.
              -->
              {#if formatos.length === 1}
                <a href="/ebook/{ej.id}/{formatos[0].formato}">
                  Descargar {formatos[0].formato} ({etiquetaTamano(formatos[0].bytes)})
                </a>
              {:else if formatos.length > 1}
                <details>
                  <summary>Descargar</summary>
                  <ul class="lista-simple">
                    {#each formatos as f (f.formato)}
                      <li>
                        <a href="/ebook/{ej.id}/{f.formato}">
                          {f.formato} ({etiquetaTamano(f.bytes)})
                        </a>
                      </li>
                    {/each}
                  </ul>
                </details>
              {/if}
            {:else}
              <div class="fila">
                {#if ej.estado === 'prestado'}
                  <form method="POST" action="?/devolver" use:enhance>
                    <input type="hidden" name="ejemplarId" value={ej.id} />
                    <button type="submit" class="secundario">Devolver</button>
                  </form>
                {:else}
                  <details>
                    <summary>Prestar</summary>
                    <form method="POST" action="?/prestar" use:enhance>
                      <input type="hidden" name="ejemplarId" value={ej.id} />
                      <div class="campo">
                        <label for="destino-{ej.id}">¿A quién?</label>
                        <select id="destino-{ej.id}" name="destinoUsuarioId">
                          <option value="">— Otra persona —</option>
                          {#each data.miembros as m (m.id)}
                            <option value={m.id}>{m.nombre}</option>
                          {/each}
                        </select>
                        <span class="subtitulo">De la familia, o escribí un nombre abajo</span>
                      </div>
                      <div class="campo">
                        <label for="destino-texto-{ej.id}">O escribí un nombre</label>
                        <input id="destino-texto-{ej.id}" name="destinoTexto" type="text" />
                      </div>
                      <div class="campo">
                        <label for="nota-prestamo-{ej.id}">Nota (opcional)</label>
                        <input id="nota-prestamo-{ej.id}" name="nota" type="text" />
                      </div>
                      <button type="submit">Confirmar préstamo</button>
                    </form>
                  </details>
                {/if}

                <details>
                  <summary>Mover</summary>
                  {#if data.ubicaciones.length === 0}
                    <!-- Sin ubicaciones el desplegable quedaba vacío pero
                         `required`: el formulario no se podía enviar y no
                         había ninguna pista de por qué. Mejor decir a dónde
                         ir que ofrecer un control que no funciona. -->
                    <p class="vacio">
                      Todavía no hay ninguna ubicación en tu casa.
                      <a href="/ubicaciones">Creá la primera en «Ubicaciones»</a> y volvé acá.
                    </p>
                  {:else}
                    <form method="POST" action="?/mover" use:enhance>
                      <input type="hidden" name="ejemplarId" value={ej.id} />
                      <div class="campo">
                        <label for="ubicacion-{ej.id}">Nueva ubicación</label>
                        <select id="ubicacion-{ej.id}" name="ubicacionId" required>
                          {#each data.ubicaciones as ub (ub.id)}
                            <option value={ub.id}>{ub.nombre}</option>
                          {/each}
                        </select>
                      </div>
                      <button type="submit" class="secundario">Mover</button>
                    </form>
                  {/if}
                </details>
              </div>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}

    <h3>Tu lectura</h3>
    <form method="POST" action="?/marcarLectura" class="en-linea" use:enhance>
      <input type="hidden" name="edicionId" value={e.id} />
      {#each ESTADOS as opcion (opcion.valor)}
        <button
          type="submit"
          name="estado"
          value={opcion.valor}
          class="secundario"
          class:activo={data.lecturas[e.id]?.estado === opcion.valor}
        >
          {opcion.etiqueta}
        </button>
      {/each}
    </form>

    {#if data.lecturas[e.id]}
      <form method="POST" action="?/valorar" class="en-linea" use:enhance>
        <input type="hidden" name="edicionId" value={e.id} />
        <label for="valoracion-{e.id}">Valoración</label>
        <select id="valoracion-{e.id}" name="valoracion">
          <option value="0" selected={!data.lecturas[e.id]?.valoracion}>Sin valorar</option>
          {#each [1, 2, 3, 4, 5] as n (n)}
            <option value={n} selected={data.lecturas[e.id]?.valoracion === n}>
              {'★'.repeat(n)} ({n})
            </option>
          {/each}
        </select>
        <button type="submit" class="secundario">Guardar valoración</button>
      </form>
      {#if data.lecturas[e.id]?.valoracion}
        <p class="subtitulo">Tu valoración: {'★'.repeat(data.lecturas[e.id]!.valoracion!)}</p>
      {/if}
    {/if}

    {#if data.lecturas[e.id] && data.lecturas[e.id]?.estado === 'leyendo'}
      <form method="POST" action="?/progreso" class="en-linea" use:enhance>
        <input type="hidden" name="edicionId" value={e.id} />
        <label for="pct-{e.id}">Progreso (%)</label>
        <input
          id="pct-{e.id}"
          name="pct"
          type="number"
          min="0"
          max="100"
          value={data.lecturas[e.id]?.progresoPct ?? 0}
        />
        <button type="submit" class="secundario">Guardar</button>
      </form>
    {/if}

    <h3>Notas</h3>
    <form method="POST" action="?/nota" use:enhance>
      <input type="hidden" name="edicionId" value={e.id} />
      <div class="campo">
        <label for="texto-nota-{e.id}">Nueva nota</label>
        <textarea id="texto-nota-{e.id}" name="texto" required></textarea>
      </div>
      <div class="campo">
        <label for="visibilidad-{e.id}">Quién la ve</label>
        <select id="visibilidad-{e.id}" name="visibilidad">
          <option value="privada">Solo yo</option>
          <option value="familia">Toda la familia</option>
        </select>
      </div>
      <button type="submit">Guardar nota</button>
    </form>

    {#if data.notas[e.id]?.length}
      <ul class="lista-simple">
        {#each data.notas[e.id] ?? [] as n (n.id)}
          <li class="tarjeta">
            <p>{n.texto}</p>
            <span class="subtitulo">
              {n.visibilidad === 'familia' ? 'Familia' : 'Privada'}
              {#if n.pagina}· pág. {n.pagina}{/if}
            </span>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="vacio">Todavía no hay notas.</p>
    {/if}
  </section>
{/each}

<hr class="separador" />

<h2>Agregar a una lista</h2>
{#if data.listas.length === 0}
  <p class="vacio">No tenés listas todavía. Creá una desde «Listas».</p>
{:else}
  <form method="POST" action="?/agregarLista" class="en-linea" use:enhance>
    <select name="listaId" aria-label="Elegir lista">
      {#each data.listas as l (l.id)}
        <option value={l.id}>{l.nombre}</option>
      {/each}
    </select>
    <input name="comentario" type="text" placeholder="Comentario (opcional)" />
    <button type="submit">Agregar</button>
  </form>
{/if}
