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
   * `aria-hidden` SIEMPRE. Cuando el icono viaja al lado de una palabra —que es
   * el caso corriente— anunciar las dos cosas leería el nombre del control dos
   * veces. Y cuando viaja SOLO, como en los tres botones del diálogo de reseña,
   * la palabra no desaparece: se muda al `aria-label` del BOTÓN, que es donde
   * tiene que estar. Un `<svg>` con nombre propio dentro de un botón con nombre
   * propio vuelve a leer dos veces; un botón sin ninguno de los dos es un
   * cuadrado mudo. Por eso la regla es del icono y la etiqueta es del control.
   */
  const TRAZOS = {
    // Un libro ABIERTO, no uno cerrado: lo que se ofrece es leer, no poseer.
    'libro-abierto': [
      'M12 7v14',
      'M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z'
    ],
    descargar: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M7 10l5 5 5-5', 'M12 15V3'],
    // Lucide Mail: el contorno del sobre y su solapa. El rectángulo se expresa
    // como path, igual que en monitor, para compartir el render del sistema.
    mail: [
      'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
      'm22 7-8.991 5.727a1.94 1.94 0 0 1-2.009 0L2 7'
    ],
    // Agrupa marcapáginas, subrayados y notas del lector: es el contador de
    // todas las marcas, no del tipo «marcapágina».
    marca: ['m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z'],
    // Las notas se ESCRIBEN. Un lápiz, no un papel: distingue del marcador.
    nota: [
      'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z',
      'm15 5 4 4'
    ],

    // Los tres del selector de tema. Estaban sueltos dentro de
    // `InterruptorTema` con el mismo `<svg>` copiado tres veces — el precedente
    // que este componente cita como origen y no había absorbido, así que el
    // sistema tenía dos mecanismos de icono y cambiar el grosor de trazo pedía
    // editar cuatro sitios.
    //
    // El `rect` de `monitor` y el `circle` de `sun` van como trazado: este
    // componente pinta `<path>` y nada más, y sostener tres tipos de elemento
    // por dos formas no valía la pena. Comprobados a ojo contra los originales.
    monitor: [
      'M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z',
      'M8 21h8M12 17v4'
    ],
    sol: [
      'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
      'M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41'
    ],
    luna: ['M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z'],

    // Pantalla completa del lector, en el escritorio. Entra por la misma regla
    // que la lupa y los tres del tema: «Ver a pantalla completa» es la etiqueta
    // más larga de una barra que ya lleva cinco controles, y no cabe. El nombre
    // no desaparece, se muda al `aria-label`.
    maximizar: [
      'M8 3H5a2 2 0 0 0-2 2v3',
      'M21 8V5a2 2 0 0 0-2-2h-3',
      'M3 16v3a2 2 0 0 0 2 2h3',
      'M16 21h3a2 2 0 0 0 2-2v-3'
    ],
    minimizar: [
      'M8 3v3a2 2 0 0 1-2 2H3',
      'M21 8h-3a2 2 0 0 1-2-2V3',
      'M3 16h3a2 2 0 0 1 2 2v3',
      'M16 21v-3a2 2 0 0 1 2-2h3'
    ],

    // Los tres del diálogo de reseña. Entran por la misma puerta que `maximizar`
    // —la etiqueta se muda al `aria-label`— pero por un motivo distinto: ahí no
    // cabía la palabra, y acá el diálogo pide tres botones que se reconozcan de
    // un vistazo sin leer, porque son los mismos tres de siempre.
    check: ['M20 6 9 17l-5-5'],
    equis: ['M18 6 6 18', 'm6 6 12 12'],
    papelera: [
      'M3 6h18',
      'M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2',
      'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6',
      'M10 11v6M14 11v6'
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
  /* `flex: none` y nada más. El alineado con la palabra lo resuelve `.con-icono`
     en app.css centrando por el alto de la caja; acá había además un
     `vertical-align: -0.2em` que no hacía nada, porque ningún sitio de llamada
     deja este svg como caja inline. */
  svg {
    flex: none;
  }
</style>
