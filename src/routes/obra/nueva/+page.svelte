<script lang="ts">
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  /* Dos caminos, uno solo a la vez, y el segmentado son ENLACES de verdad.
     Podría ser estado del cliente —así está en la maqueta, que es React— pero
     esta es una app de formularios con mejora progresiva: con el JavaScript
     caído, un segmentado de `onclick` dejaría el alta manual sin forma de
     abrirse. Con enlaces, el camino elegido viaja en la URL, el servidor manda
     el HTML que corresponde y además se puede compartir o marcar. */
  const modo = $derived(page.url.searchParams.get('modo') === 'mano' ? 'mano' : 'camara');
</script>

<svelte:head><title>Agregar un libro · BlockReads</title></svelte:head>

<div class="cabecera-pantalla">
  <div class="titulo">
    <h1>Agregar un libro</h1>
    <p class="bajada">
      Para lo que no viene de Calibre ni de un CSV. Si tiene código de barras, la
      cámara es el camino corto.
    </p>
  </div>
  <div class="acciones">
    <div class="segmentado">
      <a href="/obra/nueva" class:activo={modo === 'camara'} aria-current={modo === 'camara' ? 'page' : undefined}>
        Con la cámara
      </a>
      <a href="/obra/nueva?modo=mano" class:activo={modo === 'mano'} aria-current={modo === 'mano' ? 'page' : undefined}>
        A mano
      </a>
    </div>
  </div>
</div>

{#if form?.error}<p class="error">{form.error}</p>{/if}

{#if modo === 'camara'}
  <!--
    Escanear es OTRA FORMA DE AGREGAR UN LIBRO, no una función aparte: por eso vive
    acá y ya no cuelga del inicio por su cuenta. Quien viene a dar de alta un libro
    físico con código de barras no tiene por qué saber de antemano que hay dos
    pantallas — encuentra la segunda desde la primera.
  -->
  <ul class="ops">
    <li class="op">
      <span class="rotulo-op">Cámara</span>
      <span class="cuerpo">
        <span class="subtitulo">
          La cámara lee el ISBN impreso y trae título, autor y portada sin escribir
          nada. Sirve para varios seguidos: la sesión los va sumando.
        </span>
      </span>
      <!-- Enlace y no botón: es una navegación, y el sistema ya tiene su idioma
           para eso —la flecha al final de un enlace de continuación—. Un enlace
           disfrazado de botón sería una primitiva nueva que el sistema no tiene. -->
      <span class="acciones">
        <a href="/escanear">Escanear con la cámara →</a>
      </span>
      <p class="ayuda">
        El sitio de la sesión se elige ahí: todo lo que se escanee entra en ese
        estante, y se puede cambiar después, libro por libro.
      </p>
    </li>
  </ul>

  <p class="ayuda ayuda-csv">
    Si son muchos y ya están en una planilla, el camino es importar un CSV:
    <a href="/importar">Importar</a>, en cuatro pasos y con lote revertible.
  </p>
{:else}
  <form method="POST" use:enhance>
    <ul class="ops">
      <!--
        El ISBN va PRIMERO aunque sea opcional: es el único campo que puede llenar
        los otros cuatro. Estaba cuarto, o sea que el camino corto quedaba debajo
        del largo y había que teclear el título antes de descubrir que no hacía
        falta.
      -->
      <li class="op">
        <label class="rotulo-op" for="isbn">ISBN (opcional)</label>
        <input id="isbn" name="isbn" type="text" inputmode="numeric" value={form?.isbn ?? ''} />
        <p class="ayuda">
          Si el libro tiene ISBN impreso, lo más rápido es
          <a href="/escanear">escanearlo</a>: la ficha viene sola. Lo de abajo es
          para cuando no lo tiene o no está en ningún catálogo.
        </p>
      </li>

      <li class="op">
        <label class="rotulo-op" for="titulo">Título</label>
        <input id="titulo" name="titulo" type="text" value={form?.titulo ?? ''} required />
      </li>

      <li class="op">
        <label class="rotulo-op" for="autor">Autor</label>
        <input id="autor" name="autor" type="text" value={form?.autorNombre ?? ''} required />
      </li>

      <li class="op">
        <label class="rotulo-op" for="idioma">Idioma</label>
        <input id="idioma" name="idioma" type="text" value={form?.idioma ?? 'spa'} placeholder="spa" />
        <p class="ayuda">Código de tres letras: spa, eng, fra.</p>
      </li>

      <li class="op">
        <label class="rotulo-op" for="sitioId">Sitio (opcional)</label>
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
          <p class="ayuda">Todavía no hay ninguno. Se crean en <a href="/sitios">Sitios</a>.</p>
        {/if}
      </li>

      <li class="op">
        <span class="acciones sin-empujar"><button type="submit" class="chico">Guardar</button></span>
      </li>
    </ul>
  </form>
{/if}

<style>
  /* El segmentado de la cabecera son enlaces, y un enlace no hereda el color de
     texto del control: sin esto la opción no elegida saldría en acento, como
     cualquier enlace, y las dos se leerían como dos acciones distintas. */
  .segmentado a {
    color: var(--texto-apagado);
    text-decoration: none;
  }

  .segmentado a.activo {
    color: var(--accion-elegida-texto);
  }

  .ayuda-csv {
    margin-top: var(--espacio-10);
  }

  /* El renglón de envío no tiene rótulo ni cuerpo: sus botones no necesitan el
     `margin-left: auto` que los empuja a la derecha. */
  .sin-empujar {
    margin-left: 0;
  }
</style>
