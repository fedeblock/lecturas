<script lang="ts">
  import { page } from '$app/state';
  import { enhance } from '$app/forms';
  import { m } from '$lib/paraglide/messages.js';
  import FichaLibro from '$lib/componentes/FichaLibro.svelte';
  import AccionesLector from '$lib/componentes/AccionesLector.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  /* Editar una lista era un formulario de seis campos apilados a lo alto —cada
     uno con su etiqueta arriba, su ayuda abajo y su campo a ancho completo— más
     dos casillas, «Guardar cambios» y un <details> «Borrar esta lista». Ocupaba
     dos pantallas para cambiar un nombre, y el desplegable de borrado estaba
     SIEMPRE debajo de los libros, así que el contenido de la lista —que es lo
     que se viene a ver— quedaba arriba de un muro de formulario.
     Ahora la edición es un renglón por campo y se abre desde la cabecera.
     Ningún campo se saca: se saca el alto. */
  type Modo = 'editar' | 'borrar';
  let modo = $state<Modo | null>(null);
  const alternar = (m: Modo) => (modo = modo === m ? null : m);

  // Cuando el servidor contesta, la operación ya pasó: el renglón se cierra.
  $effect(() => {
    if (form) modo = null;
  });
</script>

<svelte:head><title>{data.lista.nombre} · {page.data.nombreApp}</title></svelte:head>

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

<div class="cabecera-pantalla">
  <div class="titulo">
    <h1>{data.lista.nombre}</h1>
    <!-- Lo que antes eran dos o tres párrafos sueltos —visibilidad, descripción,
         nada de la cifra— es una línea sola que dice qué es esta lista. -->
    <p class="bajada">
      {data.lista.visibilidad === 'familia' ? m.listas_familiar() : m.listas_privada()}{#if data.lista.colaborativa} · {m.listas_colaborativa()}{/if}
      · {m.lista_libros({ cantidad: data.items.length })}{#if data.lista.descripcion} · {data.lista.descripcion}{/if}
    </p>
  </div>
  {#if data.esDuenio}
    <div class="acciones">
      <button
        type="button"
        class="secundario chico"
        class:activo={modo === 'editar'}
        onclick={() => alternar('editar')}
      >{m.lista_editar()}</button>
      <button
        type="button"
        class="secundario chico"
        class:activo={modo === 'borrar'}
        onclick={() => alternar('borrar')}
      >{m.accion_borrar()}</button>
    </div>
  {/if}
</div>

{#if data.etiquetas.length > 0}
  <p class="etiquetas">
    {#each data.etiquetas as e (e.id)}<span class="sello">{e.nombre}</span>{/each}
  </p>
{/if}

{#if form?.error}<p class="error">{form.error}</p>{/if}

{#if data.esDuenio && modo === 'editar'}
  <!-- `enctype` es obligatorio para que el fichero viaje: sin él el navegador
       manda solo el nombre y `datos.get('imagen')` llega como cadena. -->
  <form method="POST" action="?/editar" enctype="multipart/form-data" class="edicion" use:enhance>
    <ul class="ops">
      <li class="op">
        <label class="rotulo-op" for="nombre">{m.campo_nombre()}</label>
        <input id="nombre" name="nombre" type="text" value={data.lista.nombre} required />
      </li>
      <li class="op">
        <label class="rotulo-op" for="descripcion">{m.listas_descripcion()}</label>
        <input id="descripcion" name="descripcion" type="text" value={data.lista.descripcion ?? ''} />
      </li>
      <li class="op">
        <label class="rotulo-op" for="etiquetas">{m.lista_etiquetas()}</label>
        <input
          id="etiquetas"
          name="etiquetas"
          type="text"
          value={data.etiquetas.map((e) => e.nombre).join(', ')}
        />
        <p class="ayuda">{m.lista_etiquetas_ayuda()}</p>
      </li>
      <li class="op">
        <label class="rotulo-op" for="imagen">{m.lista_imagen()}</label>
        <input id="imagen" name="imagen" type="file" accept="image/*" />
        <p class="ayuda">{m.lista_imagen_ayuda()}</p>
      </li>
      <li class="op">
        <span class="rotulo-op">{m.obra_quien_la_ve()}</span>
        <span class="cuerpo casillas">
          <label class="campo-check">
            <input name="visibleFamilia" type="checkbox" checked={data.lista.visibilidad === 'familia'} />
            <span>{m.listas_visible_familia()}</span>
          </label>
          <label class="campo-check">
            <input name="colaborativa" type="checkbox" checked={data.lista.colaborativa} />
            <span>{m.listas_colaborativa()}</span>
          </label>
        </span>
      </li>
      <li class="op">
        <span class="acciones sin-empujar">
          <button type="submit" class="chico">{m.lista_guardar_cambios()}</button>
          <button type="button" class="secundario chico" onclick={() => (modo = null)}>{m.accion_cancelar()}</button>
        </span>
      </li>
    </ul>
  </form>
{/if}

{#if data.esDuenio && modo === 'borrar'}
  <ul class="ops borrado">
    <li class="op">
      <span class="rotulo-op">{m.accion_borrar()}</span>
      <span class="cuerpo">
        <!-- El aviso dice qué se destruye con números concretos: en una lista
             colaborativa lo que se pierde es trabajo de otra persona, y decirlo
             en abstracto no da con qué decidir. -->
        <span class="subtitulo">
          {#if data.borrado.items === 0}
            {m.lista_borrar_vacia()}
          {:else if data.borrado.deOtros === 0}
            {m.lista_borrar_propios({ cantidad: data.borrado.items })}
          {:else}
            {m.lista_borrar_ajenos({
              cantidad: data.borrado.items,
              ajenos: data.borrado.deOtros,
              quienes: data.borrado.nombresDeOtros.join(', ')
            })}
          {/if}
          Esto no se puede deshacer.
        </span>
      </span>
      <span class="acciones">
        <form method="POST" action="?/borrar" use:enhance>
          <button type="submit" class="peligro chico">{m.lista_borrar_nombre({ nombre: data.lista.nombre })}</button>
        </form>
        <button type="button" class="secundario chico" onclick={() => (modo = null)}>{m.accion_cancelar()}</button>
      </span>
      <p class="ayuda">{m.lista_borrar_ayuda()}</p>
    </li>
  </ul>
{/if}

{#if data.items.length === 0}
  <p class="vacio">{m.lista_vacia()}</p>
{:else}
  <!-- Lo que una lista muestra de un libro es LA ficha del sistema, no una
       versión propia: antes acá había un renglón con el título y nada más, sin
       tapa, sin autor y sin sellos. -->
  <ul class="rejilla">
    {#each data.items as item (item.obraId)}
      <li>
        <FichaLibro
          libro={item}
          resena={item.resena}
          nota={`Agregado por ${item.agregadoPor}${item.comentario ? ` · ${item.comentario}` : ''}`}
        >
          {#snippet acciones()}
            <AccionesLector resumen={data.lector[item.edicionId]} />
            <form method="POST" action="?/quitar" use:enhance>
              <input type="hidden" name="obraId" value={item.obraId} />
              <button type="submit" class="secundario chico">{m.lista_quitar()}</button>
            </form>
          {/snippet}
        </FichaLibro>
      </li>
    {/each}
  </ul>
{/if}

<style>
  /* Los bloques de edición y de borrado se despegan de los libros de abajo. */
  .edicion,
  .borrado {
    margin-bottom: var(--espacio-10);
  }

  /* Las dos casillas comparten renglón: son la misma pregunta. */
  .casillas {
    display: flex;
    flex-wrap: wrap;
    gap: var(--espacio-4) var(--espacio-8);
  }

  /* El renglón de envío no tiene rótulo ni cuerpo, así que sus botones no
     necesitan el `margin-left: auto` que los empuja a la derecha. */
  .sin-empujar {
    margin-left: 0;
  }
</style>
