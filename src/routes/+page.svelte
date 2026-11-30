<script lang="ts">
  import { page } from '$app/state';
  import { enhance } from '$app/forms';
  import { m } from '$lib/paraglide/messages.js';
  import { fecha as formatearFecha, decimal } from '$lib/formatos';
  import Rotulo from '$lib/componentes/Rotulo.svelte';
  import Actividad from '$lib/componentes/Actividad.svelte';
  import Progreso from '$lib/componentes/Progreso.svelte';
  import Estante from '$lib/componentes/Estante.svelte';
  import Lomo from '$lib/componentes/Lomo.svelte';
  import AccionesLector from '$lib/componentes/AccionesLector.svelte';
  import Estrellas from '$lib/componentes/Estrellas.svelte';
  import SelectorTema from '$lib/componentes/SelectorTema.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  // Si la portada desapareció de Calibre desde el último sync, la ruta da 404
  // y el navegador dibujaría su icono de imagen rota. Caemos al lomo.
  let sinPortada = $state<number[]>([]);

  const fecha = (d: Date | string) =>
    formatearFecha(d, { day: 'numeric', month: 'short' });
</script>

<svelte:head><title>{page.data.nombreApp}</title></svelte:head>

<!-- Toda pantalla abre igual: nombre, una línea de qué es y la raya. Acá el
     nombre es el saludo y la bajada, el resumen del catálogo — que es lo que
     contesta «¿de qué tamaño es esto?» antes de tocar nada. -->
<div class="cabecera-pantalla">
  <div class="titulo">
    <h1>{m.inicio_saludo({ nombre: data.usuario?.nombre ?? '' })}</h1>
    <p class="bajada dato">
      {m.inicio_resumen({ obras: data.resumen.obras, fisicos: data.resumen.fisicos, ebooks: data.resumen.ebooks })}
    </p>
  </div>
</div>

<!-- El buscador vive acá y no en una pestaña: es lo primero que se necesita
     estando de pie frente al estante. Manda a /buscar por GET, que sigue
     siendo la pantalla de resultados. -->
<form method="GET" action="/buscar" role="search" class="buscador medida">
  <input
    name="q"
    type="search"
    placeholder={m.buscar_placeholder()}
    autocomplete="off"
    aria-label={m.buscar_aria_campo()}
  />
  <button type="submit">{m.buscar_boton()}</button>
</form>

<!-- 1. ¿En qué iba? -->
<Rotulo contador={data.leyendo.length}>{m.inicio_leyendo()}</Rotulo>
{#if data.leyendo.length === 0}
  <p class="vacio">{m.inicio_leyendo_vacio()}</p>
{:else}
  <ul class="lista-simple">
    {#each data.leyendo as l (l.edicionId)}
      <li>
        <!--
          «Leer» va debajo del autor, dentro de la columna de datos, y eso obliga
          a PARTIR el enlace a la obra en dos: uno sobre la portada y otro sobre
          título y autor. Un `<a>` que envolviera los tres bloques tendría a
          «Leer» —que también es `<a>`— dentro, y eso es anidamiento inválido.

          El de la portada va `aria-hidden` y fuera del tabulador: lleva al mismo
          sitio que el del título, y sin eso un lector de pantalla anunciaría dos
          enlaces al mismo destino y el tabulador pararía dos veces en cada
          libro. El nombre accesible lo pone el del título.

          Se pierde el clic sobre la barra de progreso, que no era un destino
          que nadie buscara.
        -->
        <div class="tarjeta">
          <div class="cabecera-leyendo">
            <a
              class="tapa-leyendo"
              href="/obra/{l.obraId}"
              tabindex="-1"
              aria-hidden="true"
            >
              {#if l.tienePortada && !sinPortada.includes(l.edicionId)}
                <!-- Caja destacada 120×180: es el libro que estás leyendo, se
                     mira. El fichero servido es el de 288px, que ya cubre esta
                     caja a 2,4× (ver portadas.ts). -->
                <img
                  class="portada portada-destacada"
                  src="/portada/{l.edicionId}/288"
                  alt=""
                  width="120"
                  height="180"
                  decoding="async"
                  onerror={() => (sinPortada = [...sinPortada, l.edicionId])}
                />
              {:else}
                <Lomo titulo={l.titulo} autor={l.autores} paginas={l.paginas} alto={180} />
              {/if}
            </a>

            <div class="datos-leyendo">
              <a class="titulo-leyendo" href="/obra/{l.obraId}">
                <strong>{l.titulo}</strong>
                <span class="subtitulo"
                  >{[l.autores, l.editorial].filter(Boolean).join(' · ')}</span>
              </a>
              <!-- Las estrellas de la casa. Esta tarjeta no es `FichaLibro` —es
                   la caja destacada de 120×180 del escritorio— pero es una ficha
                   de libro igual, y las estrellas van en todas. Fuera del enlace
                   del título: llevan a otro sitio. -->
              {#if l.resena}
                <a class="resenas-leyendo" href="/obra/{l.obraId}#resenas">
                  <Estrellas
                    valor={l.resena.media}
                    etiqueta={m.ficha_resenas_casa({
                      media: decimal(l.resena.media),
                      cuantas: m.ficha_resenas({ cantidad: l.resena.cuantas })
                    })}
                  />
                  <span class="conteo"
                    >{decimal(l.resena.media)} · {l.resena.cuantas}</span>
                </a>
              {/if}
              <!-- Un libro solo físico no tiene lector: `AccionesLector` no
                   pinta nada y la fila no aparece. -->
              {#if data.lector[l.edicionId]}
                <div class="acciones-leyendo">
                  <AccionesLector resumen={data.lector[l.edicionId]} />
                </div>
              {/if}
            </div>
          </div>
          <Progreso pct={l.progresoPct} paginas={l.paginas} />
        </div>
      </li>
    {/each}
  </ul>
{/if}

<!--
  2. ¿Qué me recomendaron? Solo aparece si hay algo sin ver — es el criterio del
  kit, y el correcto: un rótulo «Te recomendaron 0» no responde ninguna pregunta,
  ocupa un renglón y empuja hacia abajo lo que sí.

  Cada ficha es un ENLACE a la obra, con el comentario de quien la mandó como cita
  —es el contenido de la recomendación, no un adorno— y un botón «Visto» que la
  saca. El botón va en su propio formulario y fuera del enlace: un `<button>`
  dentro de un `<a>` es anidamiento inválido, y además tocarlo abriría el libro.
-->
{#if data.recomendaciones.length > 0}
  <Rotulo contador={data.recomendaciones.length}>{m.inicio_recomendaciones()}</Rotulo>
  <ul class="rejilla angosta">
    {#each data.recomendaciones as r (r.id)}
      <li>
        <div class="tarjeta recomendacion">
          <a class="titulo-recomendado" href="/obra/{r.obraId}">
            {#if r.tienePortada && !sinPortada.includes(r.edicionId)}
              <img
                class="portada"
                src="/portada/{r.edicionId}/288"
                alt=""
                width="60"
                height="90"
                decoding="async"
                onerror={() => (sinPortada = [...sinPortada, r.edicionId])}
              />
            {:else}
              <Lomo titulo={r.titulo} autor={r.autor} alto={90} />
            {/if}
            <span>
              <strong>{r.titulo}</strong>
              {#if r.autor}<span class="subtitulo">{r.autor}</span>{/if}
            </span>
          </a>

          <p class="nota-recomendacion">«{r.mensaje}»</p>

          <div class="fila">
            <span class="subtitulo dato">{m.inicio_recomendacion_de({ quien: r.de })}</span>
            <form method="POST" action="?/vista" use:enhance>
              <input type="hidden" name="recomendacionId" value={r.id} />
              <button type="submit" class="secundario">{m.inicio_recomendacion_visto()}</button>
            </form>
          </div>
        </div>
      </li>
    {/each}
  </ul>
{/if}

<!-- 3. ¿Qué falta en casa? En filas compactas con filete, no en fichas: son
     un recordatorio, no algo que se abra. -->
<Rotulo
  contador={data.totalPrestamos === 0 ? 0 : null}
  accionHref={data.totalPrestamos ? '/prestamos' : null}
  accionTexto={data.totalPrestamos ? 'Ver todos →' : null}
>{m.inicio_prestado()}</Rotulo>
{#if data.totalPrestamos === 0}
  <p class="vacio">{m.inicio_prestado_vacio()}</p>
{:else}
  <div>
    {#each data.prestamosAbiertos as p (p.prestamoId)}
      <div class="fila fila-prestamo">
        <span>
          <strong class="titulo-prestamo">{p.titulo}</strong>
          <span class="subtitulo">{m.inicio_prestado_a({ quien: p.aUsuario ?? p.aTexto ?? '', cuando: fecha(p.desde) })}</span>
        </span>
        <span class="sello prestado">{m.inicio_sello_prestado()}</span>
      </div>
    {/each}
  </div>
{/if}

<!-- 4. No sé qué leer. Los temas son, según §6, el activo más desaprovechado
     del catálogo: van crudos de Calibre, con el ruido que eso trae. -->
<!-- Directo a la faceta, no a /explorar, que ya solo redirige. -->
<Rotulo accionHref="/explorar/etiqueta" accionTexto={m.inicio_temas_accion()}>{m.inicio_temas()}</Rotulo>
<div class="temas">
  {#each data.temas as t (t.id)}
    <a class="tema" href="/explorar/etiqueta/{t.id}">
      {t.nombre} <span class="n">{t.n}</span>
    </a>
  {/each}
</div>

<Rotulo contador={data.terminados.length}>{m.inicio_terminados()}</Rotulo>
{#if data.terminados.length === 0}
  <p class="vacio">{m.inicio_terminados_vacio()}</p>
{:else}
  <!-- Sin leyenda: el estante se explica solo. Que una tapa se vea de frente y un
       lomo de canto no hace falta decirlo — es lo que hace un estante. -->
  <Estante libros={data.terminados} />
{/if}

<!--
  Lo que pasó: los últimos cinco hechos de todas las cuentas, la propia incluida.

  «En la biblioteca» y NO «En la casa», que es como se llamó primero. La familia son
  las cuentas, y algunas viven en la casa y otras en sus ciudades por trabajo o
  estudio — la localización agrupa SITIOS y decide a quién se le puede dar un
  libro en la mano, no quién es de los tuyos. Un rótulo que dijera «la casa»
  contradiría al muro, que a propósito no filtra por localización.

  Se esconde entero si no hay nada, que es la regla que este inicio ya tiene
  escrita para las recomendaciones: «un rótulo con un cero no responde ninguna
  pregunta». Va al final y no arriba porque es la quinta pregunta del escritorio
  —«¿qué pasó?»— y no la primera.
-->
{#if data.actividad.length > 0}
  <Rotulo>{m.inicio_muro()}</Rotulo>
  <Actividad eventos={data.actividad} />
{/if}

<hr class="separador" />

<!--
  El menú del inicio: todo lo que el producto sabe hacer y no es un destino de la
  barra.

  Existe porque la barra tiene sitio para cinco palabras más la lupa —medido: a
  320px ya se recorta la más larga— y el resto tenía que vivir en algún lado. Lo
  que NO puede pasar es que viva solo en el riel: los `secundarios` están ocultos
  en un teléfono, así que «Sitios» quedó sin ninguna forma de alcanzarse desde un
  móvil. Una pantalla construida a la que no se llega es una pantalla borrada.

  La regla, entonces: si el producto tiene una pantalla y la barra no la lleva,
  aparece acá. Con la estética del sistema —una lista de enlaces de continuación
  con su flecha— y no como un menú aparte.
-->
<div class="solo-sin-riel">
  <Rotulo>{m.inicio_ademas()}</Rotulo>
  <ul class="lista-simple menu-inicio">
  <!-- Escanear ya no está acá: es otra forma de agregar un libro, así que vive
       dentro de «Agregar un libro» y no como una función paralela. -->
  <li><a href="/obra/nueva">{m.inicio_ademas_libro()}</a></li>
  <li><a href="/sitios">{m.inicio_ademas_sitios()}</a></li>
  <li><a href="/perfil">{m.inicio_ademas_cuenta()}</a></li>
  <li><a href="/ayuda">{m.ayuda_titulo()}</a></li>
    {#if data.usuario?.rol === 'admin'}
      <li><a href="/admin">{m.inicio_ademas_admin()}</a></li>
    {/if}
  </ul>

<!--
  El tema también acá y no solo en «Tu cuenta»: es lo que se quiere cambiar justo
  al abrir la app de noche, y hacer dos toques para llegar a una preferencia que
  se usa a diario es un toque de más.
-->
  <Rotulo>{m.inicio_como_se_ve()}</Rotulo>
  <p class="subtitulo">
    {m.inicio_tema_bajada()}
  </p>
  {#if data.usuario}
    <SelectorTema actual={data.usuario.tema} volver="/" />
  {/if}
</div>

<style>
  /* El buscador va en línea: el campo se estira y el botón ocupa el ancho de
     su texto. `form` es una columna en app.css, así que esta pantalla lo pisa
     — un buscador apilado parte en dos lo que es un solo gesto. */
  .buscador {
    flex-direction: row;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }

  .buscador input {
    flex: 1;
    min-width: 10rem;
  }

  .cabecera-leyendo {
    display: flex;
    flex-wrap: wrap;
    gap: 1rem;
    align-items: flex-start;
    margin-bottom: 0.875rem;
  }

  /* Debajo de la barra de progreso: primero cuánto llevás, después con qué
     seguir. El mismo hueco que `FichaLibro` le da a sus acciones. */
  .acciones-leyendo {
    display: flex;
    flex-wrap: wrap;
    gap: var(--espacio-4);
    margin-top: 0.5rem;
  }

  .datos-leyendo {
    flex: 1 1 12rem;
    min-width: 0;
  }

  /* Las estrellas quedan entre el autor y «Leer», con el mismo aire que separa
     esos dos. No llevan el subrayado del enlace: lo que se ve es la fila de
     estrellas, y una raya debajo la leería como texto. */
  .resenas-leyendo {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    margin-top: 0.375rem;
    color: inherit;
    text-decoration: none;
  }

  .resenas-leyendo:hover .conteo {
    color: var(--acento);
  }

  /* El enlace envuelve título y autor, y nada más: «Leer» va debajo y no puede
     quedar dentro de otro `<a>`. `block` para que ocupe el ancho de la columna
     y el clic no se limite al largo del texto. */
  .titulo-leyendo {
    display: block;
  }

  .datos-leyendo strong,
  .datos-leyendo .subtitulo {
    display: block;
  }

  /* La tapa no es un bloque de texto: sin esto, un `<a>` en línea le suma el
     descenso de la caja de línea y la portada queda con unos píxeles muertos
     abajo que desalinean la columna de datos. */
  .tapa-leyendo {
    display: block;
    flex: none;
  }

  /* La ficha de una recomendación: el libro, el motivo y quién lo mandó.
     -------------------------------------------------------------------------
     Es la única tarjeta del producto que NO es toda ella un enlace, y tiene que
     ser así: lleva un botón dentro. Un `<button>` dentro de un `<a>` es
     anidamiento inválido, y aun si el navegador lo tolerara, tocar «Visto»
     abriría el libro. Así que el enlace es solo la parte de arriba —la tapa y el
     título— y la tarjeta es un `<div>`. */
  .recomendacion {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .titulo-recomendado {
    display: flex;
    gap: 0.75rem;
    align-items: flex-start;
    text-decoration: none;
    color: inherit;
  }

  .titulo-recomendado strong,
  .titulo-recomendado .subtitulo {
    display: block;
  }

  /* El motivo es una CITA, con la misma voz que una nota de lectura: es lo que
     escribió una persona, no un dato del catálogo. */
  .nota-recomendacion {
    margin: 0;
    font-family: var(--fuente-titulo);
    font-style: italic;
    color: var(--texto-cuerpo);
  }

  /* «De Fede» a la izquierda y «Visto» a la derecha, en el mismo renglón: el
     `form` de app.css es una columna, así que acá se suelta — un formulario de un
     solo botón no necesita apilarse. */
  .recomendacion .fila form {
    display: contents;
  }

  /* Filas, no fichas: el filete alcanza para separarlas y ocupan la mitad. */
  .fila-prestamo {
    padding: 0.625rem 0;
    border-bottom: var(--borde);
  }

  .titulo-prestamo {
    display: block;
    font-family: var(--fuente-titulo);
  }

  .temas {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }

  /* Un tema es un sello que además navega: rectangular, mono, versalitas. */
  .tema {
    border: var(--borde-marcado);
    border-radius: var(--radio-sello);
    color: var(--texto-cuerpo);
    font-family: var(--fuente-catalogo);
    font-size: var(--texto-sello);
    letter-spacing: var(--letra-sello);
    text-transform: uppercase;
    text-decoration: none;
    padding: 0.3rem 0.45rem;
    transition: var(--transicion-props);
  }

  .tema:hover {
    background: var(--superficie-hundida);
    border-color: var(--acento);
  }

  .tema .n {
    color: var(--texto-apagado);
    font-variant-numeric: tabular-nums;
  }

  /* El menú del inicio: enlaces de continuación, uno por renglón. `gap` propio
     porque `.lista-simple` separa tarjetas y acá son solo enlaces. */
  .menu-inicio {
    gap: var(--espacio-4);
  }



</style>