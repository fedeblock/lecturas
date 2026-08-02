<script lang="ts">
  /**
   * Los iconos del sistema: Lucide, a 1.5px de trazo y en `currentColor`.
   *
   * Inline y no `lucide-svelte` a propósito. Son menos de diez trazados; una
   * dependencia con novecientos —por más que el bundler pode— es más superficie
   * de la que hace falta, y el precedente que ya funcionaba en este código era
   * SVG inline: `InterruptorTema` lleva `monitor`, `sun` y `moon` así desde
   * antes de que existiera este componente. Esto lo generaliza, no lo inventa.
   *
   * `currentColor` no es un detalle de estilo: hace que el trazo herede el color
   * del control que lo lleva, así que el tema oscuro y los estados —`:hover`,
   * `.activo`, `.peligro`— funcionan sin una sola regla de color acá.
   *
   * `aria-hidden` SIEMPRE, porque el icono nunca viaja solo: al lado hay una
   * palabra. Anunciar las dos cosas leería el nombre del control dos veces.
   */
  const TRAZOS = {
    // Un libro ABIERTO, no uno cerrado: lo que se ofrece es leer, no poseer.
    'libro-abierto': [
      'M12 7v14',
      'M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z'
    ],
    descargar: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M7 10l5 5 5-5', 'M12 15V3'],
    // Agrupa marcapáginas, subrayados y notas del lector: es el contador de
    // todas las marcas, no del tipo «marcapágina».
    marca: ['m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z'],
    // Las notas se ESCRIBEN. Un lápiz, no un papel: distingue del marcador.
    nota: [
      'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z',
      'm15 5 4 4'
    ]
  } as const;

  let { nombre, tamano = 18 }: { nombre: keyof typeof TRAZOS; tamano?: number } = $props();
</script>

<svg
  width={tamano}
  height={tamano}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="1.5"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  {#each TRAZOS[nombre] as d (d)}<path {d} />{/each}
</svg>

<style>
  /* Baja el icono a la línea base óptica del texto que lo acompaña. Sin esto
     queda flotando por encima de la palabra: un SVG es `inline` y se alinea por
     la base de la caja, no por la del glifo. */
  svg {
    flex: none;
    vertical-align: -0.2em;
  }
</style>
