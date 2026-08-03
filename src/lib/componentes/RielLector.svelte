<script lang="ts">
  /**
   * El riel del lector: el índice del libro y las marcas de quien lee.
   *
   * Un solo componente para las dos colocaciones. A partir de 60rem —el único
   * punto de quiebre del sistema— ocupa una columna de la rejilla y EMPUJA el
   * texto, que es la razón de que sea un riel: se puede leer y consultar a la
   * vez. Por debajo se pone encima, como una lámina, porque en 390px no hay
   * sitio para las dos cosas.
   *
   * La diferencia la hace el CSS del lector, no este fichero: acá solo se
   * decide qué se muestra.
   */
  /** Ya viene aplanado del lector: `nivel` sangra los hijos, `clave` es única. */
  type ItemIndice = { clave: string; label: string; href: string; nivel: number };

  /** La forma de una fila de `marca`, declarada acá para no atar un componente
      del navegador al esquema del servidor. */
  type MarcaEnRiel = {
    id: number;
    tipo: 'marcapagina' | 'subrayado' | 'nota';
    cfi: string;
    fraccion: number;
    extracto: string | null;
    texto: string | null;
  };

  let {
    indice,
    marcas,
    onIr,
    onBorrar,
    solapa = $bindable('indice')
  }: {
    indice: ItemIndice[];
    marcas: MarcaEnRiel[];
    onIr: (destino: string) => void;
    onBorrar: (id: number) => void;
    /**
     * Qué solapa se ve. La posee `Lector` y no este componente: el riel se
     * monta dentro de un `{#if rielAbierto}`, así que se DESTRUYE al cerrarlo y
     * un estado local se re-sembraba en cada reapertura. Con eso, llegar por
     * `?ver=marcas` dejaba el riel abriendo en Marcas el resto de la sesión, y
     * quien quisiera el índice tenía que tocar la solapa cada vez.
     */
    solapa?: 'indice' | 'marcas';
  } = $props();

  const SELLO: Record<string, string> = {
    marcapagina: 'Marca',
    subrayado: 'Subrayado',
    nota: 'Nota'
  };
</script>

<aside class="riel" aria-label="Índice y marcas">
  <!-- El segmentado del sistema: una sola opción elegida, en tinta plena. No
       dos botones sueltos que dejarían la duda de cuál está activo. -->
  <div class="segmentado" role="tablist">
    <button
      type="button" role="tab" id="solapa-indice" aria-controls="panel-riel"
      aria-selected={solapa === 'indice'}
      class:elegida={solapa === 'indice'} onclick={() => (solapa = 'indice')}
    >Índice</button>
    <button
      type="button" role="tab" id="solapa-marcas" aria-controls="panel-riel"
      aria-selected={solapa === 'marcas'}
      class:elegida={solapa === 'marcas'} onclick={() => (solapa = 'marcas')}
    >Marcas{#if marcas.length > 0}<span class="cuenta">{marcas.length}</span>{/if}</button>
  </div>

  <!-- UN solo panel para las dos solapas, y por eso `aria-labelledby` cambia
       con la elegida: no son dos regiones que se muestran y se ocultan, es la
       misma que cambia de contenido. -->
  <div
    class="cuerpo-riel"
    id="panel-riel"
    role="tabpanel"
    aria-labelledby={solapa === 'indice' ? 'solapa-indice' : 'solapa-marcas'}
  >
    {#if solapa === 'indice'}
      {#if indice.length === 0}
        <p class="vacio">Este libro no trae índice.</p>
      {:else}
        <!-- La clave es la posición y no el `href`: dos entradas del índice
             pueden apuntar al mismo fichero —el encabezado de una parte y su
             primer capítulo, muy común— y eso rompía la lista. -->
        <ul class="lista-simple">
          {#each indice as item (item.clave)}
            <li>
              <button
                type="button"
                class="renglon"
                style="padding-inline-start: {item.nivel * 0.9}rem"
                onclick={() => onIr(item.href)}
              >{item.label}</button>
            </li>
          {/each}
        </ul>
      {/if}
    {:else if marcas.length === 0}
      <p class="vacio">
        Todavía no marcaste nada. Seleccioná un texto para subrayarlo o anotarlo, o
        guardá esta página con «Marcar».
      </p>
    {:else}
      <!-- Una sola lista ordenada por posición en el libro, no tres. Se recorre
           como se lee. El sello dice de qué tipo es cada renglón. -->
      <ul class="lista-simple">
        {#each marcas as m (m.id)}
          <li class="marca">
            <button type="button" class="renglon" onclick={() => onIr(m.cfi)}>
              <span class="cabecera-marca">
                <span class="sello">{SELLO[m.tipo]}</span>
                <span class="pct">{m.fraccion}%</span>
              </span>
              {#if m.texto}<span class="texto-marca">{m.texto}</span>{/if}
              {#if m.extracto}<span class="extracto">{m.extracto}</span>{/if}
            </button>
            <button
              type="button" class="secundario chico borrar"
              onclick={() => onBorrar(m.id)}
            >Borrar</button>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</aside>

<style>
  .riel {
    display: flex;
    flex-direction: column;
    min-height: 0;
    background: var(--superficie-ficha);
    border-inline-start: 1px solid var(--borde);
  }

  .segmentado {
    display: flex;
    gap: var(--espacio-2);
    padding: var(--espacio-3);
    border-bottom: 1px solid var(--borde);
  }

  .segmentado button {
    flex: 1;
    min-height: var(--toque-min);
    border: 1px solid var(--accion-secundaria-borde);
    border-radius: var(--radio-pastilla);
    background: none;
    color: var(--texto-cuerpo);
    font-size: var(--texto-menor);
    cursor: pointer;
  }

  .segmentado button.elegida {
    background: var(--accion-elegida-fondo);
    color: var(--accion-elegida-texto);
    border-color: transparent;
  }

  .cuenta {
    font-family: var(--fuente-catalogo);
    font-size: var(--texto-sello);
    margin-inline-start: var(--espacio-2);
    font-variant-numeric: tabular-nums;
  }

  .cuerpo-riel {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior-y: contain;
    padding: var(--espacio-3);
  }

  .renglon {
    display: flex;
    flex-direction: column;
    gap: var(--espacio-1);
    width: 100%;
    padding: var(--espacio-2) 0;
    min-height: var(--toque-min);
    background: none;
    border: none;
    text-align: start;
    color: var(--texto-enlace);
    font-family: var(--fuente-interfaz);
    font-size: var(--texto-secundario);
    cursor: pointer;
  }

  .marca {
    padding-block: var(--espacio-2);
    border-bottom: 1px solid var(--borde);
  }

  .cabecera-marca {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--espacio-2);
  }

  .pct {
    font-family: var(--fuente-catalogo);
    font-size: var(--texto-sello);
    color: var(--texto-apagado);
    font-variant-numeric: tabular-nums;
  }

  .texto-marca {
    color: var(--texto-cuerpo);
  }

  /* El extracto es la cita del libro, no interfaz: va en la voz del contenido
     y apagado, para que la nota propia pese más que el párrafo que la motivó. */
  .extracto {
    font-family: var(--fuente-titulo);
    font-size: var(--texto-menor);
    color: var(--texto-apagado);
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .borrar {
    margin-top: var(--espacio-2);
  }
</style>
