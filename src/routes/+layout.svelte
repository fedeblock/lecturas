<script lang="ts">
  // Las tres voces del sistema de diseño, autoalojadas. Van acá y no en un
  // @import de app.css a propósito: un @import de CSS bloquea el evento
  // `load` de la página, y con el CDN de Google inalcanzable —cosa que pasa
  // en un servidor sin salida a internet— la aplicación no llegaba a renderizar.
  //
  // Solo los pesos que el sistema declara: 400/500/600/700 en la interfaz,
  // 400/500/600 en el catálogo. Literata es variable, así que un fichero
  // cubre 400..700, más la cursiva, que existe solo para los estados vacíos.
  //
  // NO METER IMPORTS DE JAVASCRIPT EN MEDIO DE ESTA LISTA. El orden de estos
  // imports es el orden en que Vite emite el CSS, y `../app.css` tiene que
  // quedar al final: un módulo intercalado reordena la cascada y el riel se
  // queda sin sus estilos. Pasó, y se ve en el acto.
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
  import { m } from '$lib/paraglide/messages.js';
  import { page } from '$app/state';
  import InterruptorTema from '$lib/componentes/InterruptorTema.svelte';
  import Marca from '$lib/componentes/Marca.svelte';
  import type { LayoutProps } from './$types';

  let { data, children }: LayoutProps = $props();

  // Un formulario de 76rem de ancho es tan ilegible como un párrafo: el ojo
  // recorre media pantalla entre la etiqueta y el campo.
  //
  // `/sitios` SALIÓ de esta lista: era un formulario con una lista corta al lado y
  // ahora es un listado agrupado por localización, con fichas. La regla del sistema
  // es prosa y formularios en la medida de lectura, catálogo a 76rem — y esto es
  // catálogo.
  const ANGOSTAS = ['/obra/nueva', '/importar', '/entrar'];

  // El lector se queda con la pantalla entera: sin barra, sin tope de ancho y
  // sin relleno. No es una excepción de estilo por capricho — mientras se lee
  // un libro no hay ningún otro destino al que ir, y la barra le comería alto
  // a la caja de texto, que es la pantalla. La salida es su propio «Volver».
  const esLector = $derived(page.url.pathname.startsWith('/leer/'));
</script>

<div class="app">
  <!--
    Las pantallas que son un formulario o prosa se topan en la medida de
    lectura; el catálogo llega a 76rem. Se decide acá, en un solo sitio, en vez
    de que cada plantilla se acuerde de ponerse la clase.
  -->
  <main
    class="contenido"
    class:medida={!esLector && ANGOSTAS.some((r) => page.url.pathname.startsWith(r))}
    class:completa={esLector}
  >
    {@render children()}
  </main>

  {#if data.usuario && !esLector}
    <!-- Cuatro destinos, los de §6 del handout. Buscar no es pestaña: su campo
         vive arriba del inicio, que es donde se lo necesita estando de pie
         frente al estante. Admin tampoco: es para una persona y de vez en
         cuando, así que queda como enlace en la cabecera del inicio. -->
    <!--
      La clase `principal` es de dónde CUELGA EL CSS, y no un adorno: `app.css`
      estilaba este riel entero con `nav[aria-label='Principal']`, o sea colgado
      del texto castellano de una etiqueta de accesibilidad. Al traducir esa
      etiqueta a «Main», los veintidós selectores dejaron de coincidir y el riel
      apareció sin un solo estilo. Se vio en el acto y no lo atrapó ninguna
      prueba: las de e2e miran roles y texto, no si algo tiene estilos.

      El `aria-label` se queda porque hace falta —hay dos `nav` en la página— y
      ahora es lo que dice ser: un rótulo para lectores de pantalla, traducible,
      sin nada más colgando de él.
    -->
    <nav class="principal" aria-label={m.nav_principal()}>
      <!-- La marca y los secundarios están ocultos en el teléfono y aparecen
           en el riel a partir de 60rem: ahí sobra sitio y esconderlos sería
           desperdicio. Se emiten siempre para no depender de JavaScript ni
           duplicar el marcado. -->
      <a class="marca" href="/"><Marca /></a>

      <!-- El buscador vive en la barra, siempre. En el riel es un campo; en el
           teléfono, donde la barra son cuatro palabras y no cabe uno, queda la
           lupa, que lleva a /buscar. Los dos se emiten siempre y el CSS
           muestra el que corresponde: sin JavaScript de por medio. -->
      <form class="buscador-nav" method="GET" action="/buscar" role="search">
        <input name="q" type="search" placeholder={m.nav_buscar()} aria-label={m.nav_buscar()} />
      </form>

      <a href="/" class:activo={page.url.pathname === '/'}>{m.nav_inicio()}</a>
      <!-- Explorar estaba construido —seis facetas, índices, paginación— y no
           había forma de llegar salvo un enlace al costado del bloque de temas
           del inicio. Una función a la que solo se llega de casualidad no
           existe. Apunta a /explorar/etiqueta y no a /explorar para no pagar la
           redirección en cada visita. -->
      <a href="/explorar/etiqueta" class:activo={page.url.pathname.startsWith('/explorar')}>
        {m.explorar_titulo()}
      </a>
      <a href="/lecturas" class:activo={page.url.pathname.startsWith('/lecturas')}>
        <!-- En la barra del teléfono no hay marca con la que confundirla y la
             forma larga se partía en dos líneas. Solo una de las dos se muestra. -->
        <span class="solo-barra">{m.nav_lecturas_corto()}</span><span class="solo-riel">{m.nav_lecturas()}</span>
      </a>
      <a href="/listas" class:activo={page.url.pathname.startsWith('/listas')}>{m.nav_listas()}</a>
      <a href="/prestamos" class:activo={page.url.pathname.startsWith('/prestamos')}>{m.nav_prestamos()}</a>
      <!--
        Sitios sube de secundarios: es un destino, no un enlace de segunda. Va
        con `solo-riel` porque en la barra del teléfono no cabe — son cinco
        palabras más la lupa y a 320px ya se recorta «Préstamos», medido. En un
        móvil se llega por el bloque «Además» del inicio.
      -->
      <a
        class="solo-riel"
        href="/sitios"
        class:activo={page.url.pathname.startsWith('/sitios')}
      >{m.nav_sitios()}</a>
      <a
        class="lupa"
        href="/buscar"
        aria-label={m.nav_buscar()}
        class:activo={page.url.pathname.startsWith('/buscar')}
      >
        <!--
          El PRIMER icono del producto. §7 del handout decía «cero iconos» y
          designaba a Lucide como la sustitución coherente si alguna vez hacía
          falta; esto es esa vez, y el trazo va a 1.5px como pide.
          El path es el de `search` de Lucide (ISC), en línea para no sumar una
          dependencia entera por un icono.
        -->
        <svg
          width="20" height="20" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" stroke-width="1.5"
          stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"
        >
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.3-4.3" />
        </svg>
      </a>
      <!--
        Al pie del riel: lo que se hace de vez en cuando, más el interruptor de
        paleta. Es todo lo que el inicio ofrece en «Además» y «Cómo se ve», así
        que con riel no hace falta bajar a la pantalla de inicio para nada.
      -->
      <span class="secundarios">
        <a href="/obra/nueva" class:activo={page.url.pathname.startsWith('/obra/nueva')}>
          {m.nav_obra_nueva()}
        </a>
        <a href="/perfil" class:activo={page.url.pathname.startsWith('/perfil')}>{m.nav_tu_cuenta()}</a>
        <a href="/ayuda" class:activo={page.url.pathname.startsWith('/ayuda')}>{m.ayuda_titulo()}</a>
        {#if data.usuario.rol === 'admin'}
          <a href="/admin" class:activo={page.url.pathname.startsWith('/admin')}>{m.nav_admin()}</a>
        {/if}
        <!-- `volver` es dónde se está: cambiar la paleta no debe mover a nadie de
             pantalla. -->
        <InterruptorTema
          actual={data.usuario.tema}
          volver={page.url.pathname + page.url.search}
        />
      </span>
    </nav>
  {/if}
</div>
