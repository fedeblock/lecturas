<script lang="ts">
  import { enhance } from '$app/forms';
  import Lomo from '$lib/componentes/Lomo.svelte';
  import { formatearTamano } from '$lib/tamano';
  import { nombreDeIdioma } from '$lib/idiomas';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  // Un ebook sin tamaño conocido sigue siendo descargable: lo que no se sabe
  // es cuánto ocupa, así que se dice, en vez de callarlo o inventar un 0 B.
  const etiquetaTamano = (bytes: number | null) =>
    formatearTamano(bytes) ?? 'tamaño desconocido';

  // Ver la nota de /buscar: si el fichero desapareció de Calibre desde el
  // último sync, el navegador dibujaría su icono de imagen rota. Caemos al
  // lomo, como si nunca hubiera habido portada.
  let sinPortada = $state<number[]>([]);

  const ESTADOS: { valor: string; etiqueta: string }[] = [
    { valor: 'pendiente', etiqueta: 'Pendiente' },
    { valor: 'leyendo', etiqueta: 'Leyendo' },
    { valor: 'terminado', etiqueta: 'Terminado' },
    { valor: 'abandonado', etiqueta: 'Abandonado' }
  ];
</script>

<svelte:head><title>{data.ficha.titulo} · BlockReads</title></svelte:head>

<h1>{data.ficha.titulo}</h1>
<p class="subtitulo">
  {#each data.ficha.autores as a, i (a.id)}
    <a href="/explorar/autor/{a.id}">{a.nombre}</a>{#if i < data.ficha.autores.length - 1}, {/if}
  {:else}
    Autor desconocido
  {/each}
</p>

{#if form?.error}<p class="error">{form.error}</p>{/if}

{#each data.ficha.ediciones as e (e.id)}
  <!--
    `.dos-columnas` es `row-reverse`, así que el marcado va `.lateral` primero y
    `.principal` después: al envolverse en un teléfono el costado queda ARRIBA,
    y ahí es donde tiene que estar el estado de lectura — es lo primero que se
    toca al abrir un libro.
  -->
  <section class="tarjeta dos-columnas" style="margin-bottom:1rem">
    <div class="lateral">
    <h3>Tu lectura</h3>
    <!-- Un control segmentado que POR DENTRO sigue siendo cuatro botones de
         envío en un mismo form: eso es lo que lo hace funcionar sin
         JavaScript. `use:enhance` solo evita la recarga cuando hay JS; sin él
         el navegador manda el POST igual. No convertirlo en otra cosa. -->
    <form method="POST" action="?/marcarLectura" class="segmentado" use:enhance>
      <input type="hidden" name="edicionId" value={e.id} />
      {#each ESTADOS as opcion (opcion.valor)}
        <button
          type="submit"
          name="estado"
          value={opcion.valor}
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
    </div>

    <div class="principal">
    <div class="cabecera-edicion">
      {#if e.tienePortada && !sinPortada.includes(e.id)}
        <!-- Caja destacada, 120×180: la ficha abre con la portada, que acá se
             mira en vez de ojearse (§8 del handout). -->
        <img
          class="portada portada-destacada"
          src="/portada/{e.id}/288"
          alt="Portada de {e.titulo}"
          width="120"
          height="180"
          decoding="async"
          onerror={() => (sinPortada = [...sinPortada, e.id])}
        />
      {:else}
        <Lomo titulo={e.titulo} autor={data.ficha.autores.map((a) => a.nombre).join(', ')} alto={180} />
      {/if}
      <div class="datos-edicion">
        <h2>{e.titulo}</h2>
        <!-- Cada metadato entra a su lista de Explorar. El «·» es uno de los
             cinco caracteres Unicode que el sistema admite (§7). -->
        <p class="subtitulo">
          <a href="/explorar/idioma/{e.idioma}">{nombreDeIdioma(e.idioma)}</a>{#if e.anio} ·
            <a href="/explorar/anio/{e.anio}">{e.anio}</a>{/if}{#if e.editorial} ·
            <a href="/explorar/editorial/{encodeURIComponent(e.editorial)}">{e.editorial}</a>{/if}
        </p>
      </div>
    </div>
    {#if e.sinopsis}<p class="sinopsis">{e.sinopsis}</p>{/if}

    {#if e.etiquetas.length > 0}
      <!-- Las etiquetas vienen crudas de Calibre: no hay entidad «género»
           todavía, así que acá conviven «Novela» con «Verificados» y con
           `prose_contemporary`. La curaduría es trabajo aparte. -->
      <p class="etiquetas">
        {#each e.etiquetas as t (t.id)}
          <a class="sello" href="/explorar/etiqueta/{t.id}">{t.nombre}</a>
        {/each}
      </p>
    {/if}

    <h3>Ejemplares</h3>
    {#if e.ejemplares.length === 0}
      <p class="vacio">No hay ejemplares de esta edición.</p>
    {:else}
      <ul class="lista-simple">
        {#each e.ejemplares as ej (ej.id)}
          <li>
            <div class="fila">
              <span>
                <!--
                  El formato es un dato: sello neutro. La disponibilidad es la
                  respuesta que se buscaba —alguien mira esto de pie frente al
                  estante— y es lo único que se colorea. El color nunca va
                  solo: al lado siempre está la palabra.
                -->
                <span class="sello">{ej.tipo === 'fisico' ? 'Físico' : 'Ebook'}</span>
                <span class="sello" class:prestado={ej.estado === 'prestado'}
                  class:disponible={ej.estado !== 'prestado'}
                >{ej.estado === 'prestado' ? 'Prestado' : 'Disponible'}</span>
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

    <h3>Notas</h3>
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

    <!-- Las notas que ya existen van arriba porque leerlas es lo frecuente;
         escribir una es lo ocasional. El formulario va colapsado: abierto,
         el textarea se comía media pantalla de teléfono. `<details>` es el
         único patrón de revelación del sistema y no lleva JavaScript. -->
    <details>
      <summary>Escribir una nota</summary>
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
    </details>
    </div>
  </section>
{/each}

<hr class="separador" />

<!-- Se puede agregar un libro a una lista y después, desde el libro, no había
     forma de saberlo. Los nombres van como sellos enlazados, cada uno a su
     lista. -->
<h3>En listas</h3>
{#if data.enListas.length === 0}
  <p class="vacio">Este libro no está en ninguna lista tuya.</p>
{:else}
  <p class="etiquetas">
    {#each data.enListas as l (l.id)}
      <a class="sello" href="/listas/{l.id}">{l.nombre}</a>
    {/each}
  </p>
{/if}

<h3>Agregar a una lista</h3>
{#if data.listas.length === 0}
  <p class="vacio">
    {#if data.enListas.length > 0}
      Ya está en todas tus listas.
    {:else}
      No tenés listas todavía. Creá una desde «Listas».
    {/if}
  </p>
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

<style>
  /* La portada (o el lomo) y los datos de la edición van uno al lado del
     otro. Antes la portada iba flotada, que rompía el flujo de la sinopsis
     cuando el texto era más corto que la imagen.

     `flex-wrap` con un `flex-basis` en los datos es lo que hace que a 320px
     —donde 120px de portada dejarían unos 170px de texto— la portada pase
     arriba y los metadatos abajo, sin declarar ningún punto de quiebre: este
     sistema no tiene media queries de ancho. */
  .cabecera-edicion {
    display: flex;
    flex-wrap: wrap;
    gap: 1rem;
    align-items: flex-start;
    margin-bottom: 0.75rem;
  }

  .datos-edicion {
    flex: 1 1 12rem;
    min-width: 0;
  }

  .datos-edicion :global(h2) {
    margin-bottom: 0.25rem;
  }
</style>
