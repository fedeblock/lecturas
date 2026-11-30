<script lang="ts">
  import { enhance } from '$app/forms';
  import { m } from '$lib/paraglide/messages.js';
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

<svelte:head><title>{m.nueva_titulo()} · {page.data.nombreApp}</title></svelte:head>

<div class="cabecera-pantalla">
  <div class="titulo">
    <h1>{m.nueva_titulo()}</h1>
    <p class="bajada">
      {m.nueva_bajada()}
    </p>
  </div>
  <div class="acciones">
    <div class="segmentado">
      <a href="/obra/nueva" class:activo={modo === 'camara'} aria-current={modo === 'camara' ? 'page' : undefined}>
        {m.nueva_con_camara()}
      </a>
      <a href="/obra/nueva?modo=mano" class:activo={modo === 'mano'} aria-current={modo === 'mano' ? 'page' : undefined}>
        {m.nueva_a_mano()}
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
      <span class="rotulo-op">{m.nueva_camara()}</span>
      <span class="cuerpo">
        <span class="subtitulo">
          {m.nueva_camara_ayuda()}
        </span>
      </span>
      <!-- Enlace y no botón: es una navegación, y el sistema ya tiene su idioma
           para eso —la flecha al final de un enlace de continuación—. Un enlace
           disfrazado de botón sería una primitiva nueva que el sistema no tiene. -->
      <span class="acciones">
        <a href="/escanear">{m.nueva_escanear()}</a>
      </span>
      <p class="ayuda">
        {m.nueva_sitio_sesion()}
      </p>
    </li>
  </ul>

  <p class="ayuda ayuda-csv">
    {m.nueva_csv_antes()}
    <a href="/importar">{m.importar_titulo()}</a>{m.nueva_csv_despues()}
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
        <label class="rotulo-op" for="isbn">{m.nueva_isbn_opcional()}</label>
        <input id="isbn" name="isbn" type="text" inputmode="numeric" value={form?.isbn ?? ''} />
        <p class="ayuda">
          {m.nueva_isbn_ayuda_antes()}
          <a href="/escanear">{m.nueva_isbn_escanearlo()}</a>{m.nueva_isbn_ayuda_despues()}
        </p>
      </li>

      <li class="op">
        <label class="rotulo-op" for="titulo">{m.obra_campo_titulo()}</label>
        <input id="titulo" name="titulo" type="text" value={form?.titulo ?? ''} required />
      </li>

      <li class="op">
        <label class="rotulo-op" for="autor">{m.nueva_autor()}</label>
        <input id="autor" name="autor" type="text" value={form?.autorNombre ?? ''} required />
      </li>

      <li class="op">
        <label class="rotulo-op" for="idioma">{m.obra_campo_idioma()}</label>
        <input id="idioma" name="idioma" type="text" value={form?.idioma ?? 'spa'} placeholder="spa" />
        <p class="ayuda">{m.obra_idioma_ayuda()}</p>
      </li>

      <li class="op">
        <label class="rotulo-op" for="sitioId">{m.nueva_sitio_opcional()}</label>
        <select id="sitioId" name="sitioId">
          <option value="">{m.nueva_sin_asignar()}</option>
          {#each data.sitios as u (u.id)}
            <option value={u.id}>{u.nombre}</option>
          {/each}
        </select>
        {#if data.sitios.length === 0}
          <!-- Este formulario SÍ se puede enviar sin sitios (la opción «Sin
               asignar» siempre está), así que acá alcanza con decir dónde se
               crean; no hace falta ocultar el control. -->
          <p class="ayuda">{m.nueva_sin_sitios_antes()} <a href="/sitios">{m.sitios_titulo()}</a>.</p>
        {/if}
      </li>

      <li class="op">
        <span class="acciones sin-empujar"><button type="submit" class="chico">{m.accion_guardar()}</button></span>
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
