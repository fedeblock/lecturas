<script lang="ts">
  // Las tres voces del sistema de diseño, autoalojadas. Van acá y no en un
  // @import de app.css a propósito: un @import de CSS bloquea el evento
  // `load` de la página, y con el CDN de Google inalcanzable —cosa que pasa
  // en un servidor sin salida a internet— la aplicación no llegaba a renderizar.
  //
  // Solo los pesos que el sistema declara: 400/500/600/700 en la interfaz,
  // 400/500/600 en el catálogo. Literata es variable, así que un fichero
  // cubre 400..700, más la cursiva, que existe solo para los estados vacíos.
  import '@fontsource-variable/literata';
  import '@fontsource-variable/literata/wght-italic.css';
  import '@fontsource/ibm-plex-sans/400.css';
  import '@fontsource/ibm-plex-sans/500.css';
  import '@fontsource/ibm-plex-sans/600.css';
  import '@fontsource/ibm-plex-sans/700.css';
  import '@fontsource/ibm-plex-mono/400.css';
  import '@fontsource/ibm-plex-mono/500.css';
  import '@fontsource/ibm-plex-mono/600.css';
  import '../app.css';
  import { page } from '$app/state';
  import type { LayoutProps } from './$types';

  let { data, children }: LayoutProps = $props();
</script>

<div class="app">
  <main class="contenido">{@render children()}</main>

  {#if data.usuario}
    <!-- Cuatro destinos, los de §6 del handout. Buscar no es pestaña: su campo
         vive arriba del inicio, que es donde se lo necesita estando de pie
         frente al estante. Admin tampoco: es para una persona y de vez en
         cuando, así que queda como enlace en la cabecera del inicio. -->
    <nav aria-label="Principal">
      <a href="/" class:activo={page.url.pathname === '/'}>Inicio</a>
      <a href="/lecturas" class:activo={page.url.pathname.startsWith('/lecturas')}>Lecturas</a>
      <a href="/listas" class:activo={page.url.pathname.startsWith('/listas')}>Listas</a>
      <a href="/prestamos" class:activo={page.url.pathname.startsWith('/prestamos')}>Préstamos</a>
    </nav>
  {/if}
</div>
