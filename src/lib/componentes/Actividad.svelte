<script lang="ts">
  /**
   * Lo que hizo la casa, un hecho por renglón.
   *
   * **No carga datos: los recibe.** El inicio pide 5 y `/perfil/[id]` pide 30 con
   * cursor, así que cuántos y de quién lo decide la ruta y no el dibujo. Es lo que
   * deja montar el mismo componente en las dos pantallas, que es lo que pedía el
   * roadmap (líneas 535-539).
   */
  import Avatar from './Avatar.svelte';
  import FraseActividad from './FraseActividad.svelte';
  import { diasEntre, haceCuanto } from '$lib/tiempo';
  import { fraseDe } from '$lib/actividad-frase';
  import { cifra } from '$lib/formatos';
  import type { Evento } from '$lib/actividad-tipos';

  let {
    eventos,
    /** En un perfil todos los renglones son de la misma persona: su cara sobra. */
    mostrarActor = true
  }: { eventos: Evento[]; mostrarActor?: boolean } = $props();

  /** El destinatario de un préstamo o una recomendación, en sus dos formas. */
  function destinatario(e: Evento) {
    return {
      id: e.extra.aUsuarioId as number | null,
      nombre: e.extra.aNombre as string | null,
      texto: e.extra.aTexto as string | null
    };
  }

  /**
   * Si hay algo que poner en el hueco del destino.
   *
   * Un ítem de lista siempre lo tiene —es la lista—. Un préstamo o una
   * recomendación lo tienen en una de sus dos formas, cuenta o texto suelto, y
   * `prestamo_destinatario_ck` solo exige una de las dos. Sin ninguna, el hueco
   * no se dibuja: ver `FraseActividad`, que explica en qué queda la frase.
   */
  function hayDestino(e: Evento, a: ReturnType<typeof destinatario>): boolean {
    if (e.tipo === 'lista_item') return true;
    return Boolean((a.id && a.nombre) || a.texto);
  }
</script>

<ul class="muro">
  {#each eventos as e (e.tipo + e.refId)}
    {@const f = fraseDe(e)}
    {@const a = destinatario(e)}
    {@const muestra = (e.extra.muestra ?? []) as { id: number; obraId: number; titulo: string }[]}
    {@const cuantos = Number(e.extra.cuantos ?? 0)}
    <li class:sin-cara={!mostrarActor}>
      {#if mostrarActor}
        <Avatar nombre={e.actorNombre} usuarioId={e.actorId} avatar={e.actorAvatar} tamano="fila" />
      {/if}

      <!--
        La frase la ARMA EL MENSAJE, no esta plantilla. Acá solo se dice qué
        marcado va en cada hueco; el orden de los huecos, el verbo y la
        preposición vienen del catálogo, que es lo que permite que el inglés
        diga «got Dune back from Tomás» sin que este archivo lo sepa.

        Antes se concatenaba por posición y la preposición la elegía `fraseDe`,
        con un comentario explicando que se recupera DE alguien y se presta A
        alguien. Esa regla no se perdió: se mudó adentro de cada frase, donde no
        se puede aplicar a la frase equivocada.

        Un préstamo tiene DOS formas de destinatario y las dos se dibujan:
        `prestamo_destinatario_ck` solo exige una, así que atender solo la de
        cuenta dejaría los préstamos a gente de fuera con el nombre en blanco.
      -->
      {#snippet elSujeto()}<a href="/perfil/{e.actorId}">{e.actorNombre}</a>{/snippet}
      {#snippet elObjeto()}{#if f.href}<a href={f.href}>{f.objeto}</a>{:else}<strong>{f.objeto}</strong>{/if}{/snippet}
      {#snippet elDestino()}{#if e.tipo === 'lista_item'}<a href="/listas/{e.extra.listaId}">{e.extra.lista}</a>{:else if a.id && a.nombre}<a href="/perfil/{a.id}">{a.nombre}</a>{:else}{a.texto}{/if}{/snippet}

      <p><FraseActividad
        plantilla={f.plantilla}
        sujeto={mostrarActor ? elSujeto : undefined}
        objeto={f.objeto === null ? undefined : elObjeto}
        destino={hayDestino(e, a) ? elDestino : undefined}
      /></p>

      <time datetime={e.fecha.toISOString()}>{haceCuanto(diasEntre(e.fecha))}</time>

      {#if e.tipo === 'alta' && cuantos > 1}
        <!--
          La ráfaga se abre en el sitio. No hay ruta de lote ni pantalla nueva:
          doce títulos alcanzan para reconocer de qué volcado se trata, y listar
          mil ochocientos sería el problema que la ráfaga vino a resolver.
        -->
        <details>
          <summary>Ver cuáles</summary>
          <ul class="muestra">
            {#each muestra as libro (libro.id)}
              <li><a href="/obra/{libro.obraId}">{libro.titulo}</a></li>
            {/each}
            {#if cuantos > muestra.length}
              <li class="resto">y {cifra(cuantos - muestra.length)} más</li>
            {/if}
          </ul>
        </details>
      {/if}
    </li>
  {/each}
</ul>

<style>
  .muro {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  /* Tres columnas: la cara, la frase, y cuándo. El `details` de una ráfaga
     cuelga debajo ocupando las tres. */
  .muro > li {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: baseline;
    gap: 0.35rem 0.75rem;
    padding: 0.5rem 0;
    border-bottom: 1px solid var(--linea);
  }

  /*
    Sin avatar hay DOS hijos, no tres, y la rejilla tiene que declararlo.

    Con las tres columnas puestas, la frase caía en la primera —`auto`, del
    ancho de su contenido— y la fecha en la segunda —`1fr`, que se estira—: la
    fecha quedaba flotando a media pantalla en vez de pegada a la derecha, y la
    tercera columna vacía. Solo se ve en `/perfil/[id]`, que es la única
    pantalla que pasa `mostrarActor={false}`.
  */
  .muro > li.sin-cara {
    grid-template-columns: 1fr auto;
  }

  /*
    Sin sujeto delante, el renglón empieza por el verbo —«agregó Dune»— y en
    minúscula, porque `VERBOS` los escribe para ir DETRÁS de un nombre. En el
    inicio se lee bien; en un perfil eran treinta fragmentos empezando a mitad de
    frase.

    Con `::first-letter` y no capitalizando en el texto: la plantilla no tiene por
    qué saber si va a ir con sujeto o sin él, y `text-transform` no toca el
    contenido, solo cómo se dibuja. Se salta los espacios de sangrado solo.
  */
  .muro > li.sin-cara p::first-letter {
    text-transform: uppercase;
  }

  .muro > li:last-child {
    border-bottom: none;
  }

  p {
    margin: 0;
  }

  time {
    flex: none;
    font-family: var(--fuente-catalogo);
    font-size: 0.75rem;
    color: var(--tinta-tenue);
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  details {
    grid-column: 1 / -1;
    font-size: 0.875rem;
  }

  /* Versalitas mono, como el resto de las acciones secundarias del sistema. */
  summary {
    cursor: pointer;
    font-family: var(--fuente-catalogo);
    font-size: 0.75rem;
    color: var(--tinta-tenue);
  }

  .muestra {
    list-style: none;
    margin: 0.5rem 0 0;
    padding: 0;
  }

  .resto {
    color: var(--tinta-tenue);
  }
</style>
