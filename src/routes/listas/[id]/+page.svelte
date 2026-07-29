<script lang="ts">
  import { enhance } from '$app/forms';
  import FichaLibro from '$lib/componentes/FichaLibro.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
</script>

<svelte:head><title>{data.lista.nombre} · BlockReads</title></svelte:head>

{#if data.lista.imagenRuta}
  <!-- La caja 2:3 del sistema, la misma que una portada: una lista se ve como
       un libro más y no necesita CSS propio. -->
  <img
    class="portada portada-destacada"
    src="/listas/{data.lista.id}/imagen"
    alt=""
    width="120"
    height="180"
    decoding="async"
  />
{/if}

<h1>{data.lista.nombre}</h1>
<p class="subtitulo">
  {data.lista.visibilidad === 'familia' ? 'Familiar' : 'Privada'}
  {#if data.lista.colaborativa} · Colaborativa{/if}
</p>
{#if data.lista.descripcion}<p class="subtitulo">{data.lista.descripcion}</p>{/if}

{#if data.etiquetas.length > 0}
  <p class="etiquetas">
    {#each data.etiquetas as e (e.id)}<span class="sello">{e.nombre}</span>{/each}
  </p>
{/if}

{#if form?.error}<p class="error">{form.error}</p>{/if}

{#if data.items.length === 0}
  <p class="vacio">Esta lista todavía no tiene libros.</p>
{:else}
  <!-- Lo que una lista muestra de un libro es LA ficha del sistema, no una
       versión propia: antes acá había un renglón con el título y nada más, sin
       tapa, sin autor y sin sellos. -->
  <ul class="rejilla">
    {#each data.items as item (item.obraId)}
      <li>
        <FichaLibro
          libro={item}
          nota={`Agregado por ${item.agregadoPor}${item.comentario ? ` · ${item.comentario}` : ''}`}
        >
          {#snippet acciones()}
            <form method="POST" action="?/quitar" use:enhance>
              <input type="hidden" name="obraId" value={item.obraId} />
              <button type="submit" class="secundario">Quitar</button>
            </form>
          {/snippet}
        </FichaLibro>
      </li>
    {/each}
  </ul>
{/if}

{#if data.esDuenio}
  <hr class="separador" />

  <details>
    <summary>Editar lista</summary>
    <!-- `enctype` es obligatorio para que el fichero viaje: sin él el navegador
         manda solo el nombre y `datos.get('imagen')` llega como cadena. -->
    <form method="POST" action="?/editar" enctype="multipart/form-data" use:enhance>
      <div class="campo">
        <label for="nombre">Nombre</label>
        <input id="nombre" name="nombre" type="text" value={data.lista.nombre} required />
      </div>
      <div class="campo">
        <label for="descripcion">Descripción (opcional)</label>
        <input id="descripcion" name="descripcion" type="text" value={data.lista.descripcion ?? ''} />
      </div>
      <div class="campo">
        <label for="etiquetas">Etiquetas</label>
        <input
          id="etiquetas"
          name="etiquetas"
          type="text"
          value={data.etiquetas.map((e) => e.nombre).join(', ')}
        />
        <span class="subtitulo">Separadas por coma. Por ejemplo: playa, regalos.</span>
      </div>
      <div class="campo">
        <label for="imagen">Imagen (opcional)</label>
        <input id="imagen" name="imagen" type="file" accept="image/*" />
        <span class="subtitulo">Se guarda reducida. Si ya había una, la reemplaza.</span>
      </div>
      <label class="campo-check">
        <input name="visibleFamilia" type="checkbox" checked={data.lista.visibilidad === 'familia'} />
        <span>Visible para la familia</span>
      </label>
      <label class="campo-check">
        <input name="colaborativa" type="checkbox" checked={data.lista.colaborativa} />
        <span>Colaborativa</span>
      </label>
      <button type="submit">Guardar cambios</button>
    </form>
  </details>

  <details class="aviso-destructivo">
    <summary>Borrar esta lista</summary>
    <!-- El aviso dice qué se destruye con números concretos: en una lista
         colaborativa lo que se pierde es trabajo de otra persona, y decirlo en
         abstracto no da con qué decidir. -->
    <p>
      {#if data.borrado.items === 0}
        La lista está vacía: se borra solo la lista.
      {:else if data.borrado.deOtros === 0}
        Se {data.borrado.items === 1 ? 'borra el libro' : `borran los ${data.borrado.items} libros`}
        de la lista.
      {:else}
        Se borran los {data.borrado.items} libros de la lista, incluidos
        {data.borrado.deOtros}
        {data.borrado.deOtros === 1 ? 'que agregó' : 'que agregaron'}
        {data.borrado.nombresDeOtros.join(', ')} y sus comentarios.
      {/if}
      Esto no se puede deshacer.
    </p>
    <form method="POST" action="?/borrar" use:enhance>
      <button type="submit" class="peligro">Borrar «{data.lista.nombre}»</button>
    </form>
  </details>
{/if}
