<script lang="ts">
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<svelte:head><title>BlockReads</title></svelte:head>

<div class="cabecera-inicio">
  <h1>BlockReads</h1>
  {#if data.usuario?.rol === 'admin'}
    <!-- Admin sale de la barra: es para una persona y de vez en cuando. §6. -->
    <a class="conteo" href="/admin">Admin</a>
  {/if}
</div>

<!-- El buscador vive acá y no en una pestaña: es lo primero que se necesita
     estando de pie frente al estante. Manda a /buscar por GET, que sigue
     siendo la pantalla de resultados — no se duplica la lógica de búsqueda. -->
<form method="GET" action="/buscar" role="search">
  <input
    name="q"
    type="search"
    placeholder="Título, autor o palabra de la sinopsis"
    autocomplete="off"
    aria-label="Buscar libros"
  />
  <button type="submit">Buscar</button>
</form>

<h2 style="margin-top:1.5rem">Explorar</h2>
<p class="subtitulo">¿No sabés qué leer? Hojeá el catálogo por acá.</p>
<ul class="lista-simple">
  {#each data.facetas as f (f.clave)}
    <li>
      <a class="tarjeta fila-faceta" href="/explorar/{f.clave}">
        <strong>{f.rotulo}</strong>
        <span class="conteo">{f.total} {f.total === 1 ? 'entrada' : 'entradas'}</span>
      </a>
    </li>
  {/each}
</ul>

{#if data.totalPrestamos > 0}
  <h2 style="margin-top:1.5rem">Prestado ahora</h2>
  <ul class="lista-simple">
    {#each data.prestamosAbiertos as p (p.prestamoId)}
      <li class="tarjeta">
        <strong>{p.titulo}</strong>
        <span class="subtitulo">A {p.aUsuario ?? p.aTexto}</span>
      </li>
    {/each}
  </ul>
  {#if data.totalPrestamos > data.prestamosAbiertos.length}
    <p><a href="/prestamos">Ver los {data.totalPrestamos} préstamos abiertos →</a></p>
  {/if}
{/if}

<hr class="separador" />

<!-- El único acceso a /obra/nueva en toda la aplicación: al desaparecer la
     lista de enlaces de arriba, sin esto la pantalla queda inalcanzable.
     /importar no lo necesita: ya cuelga de /admin, que es donde corresponde. -->
<p><a href="/obra/nueva">Agregar un libro a mano →</a></p>
