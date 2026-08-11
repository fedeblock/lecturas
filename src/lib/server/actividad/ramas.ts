/*
 * i18n-resuelto: acá no hay interfaz.
 *
 * Lo que el contador ve son fragmentos de SQL y claves del `jsonb` de `extra`
 * —`aUsuarioId`, `listaId`—. El texto del muro lo arma `actividad-frase.ts`,
 * que sí está traducido.
 */
import { sql, type SQL } from 'drizzle-orm';
import type { TipoEvento } from '../../actividad-tipos';

/** A quién se acota el muro. Vacío es la casa entera. */
export type Filtro = { usuarioId?: number };

/**
 * El filtro por actor, EN CADA RAMA y no una vez al final.
 *
 * Por rama porque cada una tiene su propia columna de actor —`usuario_id`,
 * `propietario_id`, `agregado_por`— y porque es lo que deja que los índices
 * compuestos `(actor, fecha)` de la migración 0033 sirvan de algo: filtrar
 * después del UNION obliga al motor a construir el muro entero para descartarlo.
 */
export function porActor(columna: SQL, filtro: Filtro): SQL {
  return filtro.usuarioId === undefined ? sql`true` : sql`${columna} = ${filtro.usuarioId}`;
}

/**
 * LA FORMA QUE TODA RAMA DEBE PROYECTAR, en este orden:
 *
 *   fecha, tipo, actor_id, obra_id, edicion_id, titulo, ref_id, extra
 *
 * Ocho columnas, siempre las ocho, siempre en el mismo orden: un `UNION ALL` las
 * une por POSICIÓN y no por nombre, así que una rama que se saltee una columna
 * no falla — mete el dato en el sitio de otro. Los `::` explícitos están por lo
 * mismo: sin ellos, una rama con `null` pelado hace que Postgres infiera el tipo
 * de la primera rama y las demás choquen.
 */

export function ramaResena(filtro: Filtro): SQL {
  return sql`
    select
      r.creada                                as fecha,
      'resena'                                as tipo,
      r.usuario_id                            as actor_id,
      r.obra_id                               as obra_id,
      null::int                               as edicion_id,
      o.titulo_canonico                       as titulo,
      r.id::text                              as ref_id,
      jsonb_build_object('puntaje', r.puntaje) as extra
    from resena r
    join obra o on o.id = r.obra_id
    where ${porActor(sql`r.usuario_id`, filtro)}
  `;
}

/**
 * El tronco común de las cuatro ramas de `lectura`.
 *
 * Las cuatro leen la misma fila y se diferencian en DOS cosas: qué columna es la
 * fecha, y qué filtro las hace excluyentes. Escribirlas como cuatro `select`
 * completos repetiría el join a `edicion` cuatro veces y dejaría que se
 * separaran con el primer arreglo.
 */
function ramaLectura(tipo: TipoEvento, fecha: SQL, condicion: SQL, filtro: Filtro): SQL {
  return sql`
    select
      ${fecha}          as fecha,
      ${tipo}           as tipo,
      l.usuario_id      as actor_id,
      e.obra_id         as obra_id,
      e.id              as edicion_id,
      e.titulo          as titulo,
      l.id::text        as ref_id,
      '{}'::jsonb       as extra
    from lectura l
    join edicion e on e.id = l.edicion_id
    where ${condicion} and ${porActor(sql`l.usuario_id`, filtro)}
  `;
}

/**
 * «Lo puso en pendientes»: la lectura se registró y NUNCA se empezó.
 *
 * El filtro es `inicio is null` y no `estado = 'pendiente'`, y no es lo mismo:
 * `inicio` no se borra nunca —«Se estrena si la lectura venía sin él; nunca se
 * borra», `lecturas/index.ts:85`— mientras que el estado va y viene, así que un
 * filtro por estado haría PARPADEAR el evento.
 *
 * Sin filtro alguno, `creada` la tienen TODAS las lecturas, también las que
 * nacen «leyendo» (línea 100: `inicio: estado === 'pendiente' ? null : ahora`),
 * y una lectura abierta desde la ficha emitiría «lo puso en pendientes» y
 * «empezó a leer» con segundos de diferencia: dos eventos para un solo acto.
 *
 * Lo que cuesta, y es el ÚNICO evento del muro que desaparece: un libro puesto
 * en pendientes en enero y empezado en marzo deja de mostrar el de enero. La
 * alternativa —conservar los dos— pide distinguir «nació pendiente» de «nació
 * leyendo» comparando `creada` con `inicio`, y esas dos fechas vienen de relojes
 * distintos: `creada` es `now()` del motor e `inicio` un `new Date()` de Node.
 * Un filtro que depende de qué reloj va adelante no es un filtro.
 */
export function ramaPendiente(filtro: Filtro): SQL {
  return ramaLectura('pendiente', sql`l.creada`, sql`l.inicio is null`, filtro);
}

/**
 * «Empezó a leer». Filtra las lecturas que NACIERON cerradas.
 *
 * `marcarEstado` pone `inicio: ahora` para todo estado que no sea «pendiente»
 * (línea 100), también para «terminado» y «abandonado». Así que registrar un
 * libro que leíste hace diez años —o marcarlo abandonado de una— escribe
 * `inicio` y `fin` con EL MISMO objeto `ahora`, y el muro decía «Fede empezó a
 * leer Dune» y «Fede abandonó Dune» en el mismo segundo. El primero no es un
 * hecho: es una consecuencia de cómo `marcarEstado` rellena la fila.
 *
 * **Este filtro es una HEURÍSTICA, y la primera versión afirmaba que no lo era.**
 * Decía que `inicio == fin` solo puede pasar si las dos las escribió la misma
 * llamada. Es falso: `fijarFin` (`lecturas/index.ts:459`) corre
 * `ultima.inicio && ultima.inicio > fin ? fin : ultima.inicio`, es decir asigna
 * `inicio := fin` cuando se corrige la fecha de fin hacia atrás — que es
 * exactamente para lo que existe ese campo en la ficha. Con el filtro de antes,
 * corregir a mano la fecha de un libro terminado BORRABA su «empezó a leer» del
 * muro para siempre, en silencio y sin forma de recuperarlo.
 *
 * Lo que distingue de verdad los dos casos es `creada`:
 *
 *   - Nació cerrada: `marcarEstado` escribe `inicio` y `fin` con el mismo `ahora`,
 *     y la fila se crea en ese momento, así que las tres fechas caen juntas.
 *   - Corregida con `fijarFin`: `inicio` y `fin` pasan a una fecha VIEJA, meses o
 *     años anterior a `creada`.
 *
 * De ahí el margen. No es cero porque `creada` la pone el motor con `now()` y
 * `inicio` es un `new Date()` de Node: son dos relojes, y comparar por igualdad
 * exacta fallaría con cualquier desfase de milisegundos. Cinco minutos está tres
 * órdenes de magnitud por encima de ese desfase y tres por debajo de la
 * separación —días— del caso que hay que preservar.
 */
const MARGEN_NACIDA_CERRADA = sql`interval '5 minutes'`;

export function ramaEmpezo(filtro: Filtro): SQL {
  return ramaLectura(
    'empezo', sql`l.inicio`,
    sql`
      l.inicio is not null
      and not coalesce(
        l.fin = l.inicio
        and l.inicio between l.creada - ${MARGEN_NACIDA_CERRADA}
                         and l.creada + ${MARGEN_NACIDA_CERRADA},
        false
      )
    `,
    filtro
  );
}

/**
 * «Terminó» y «abandonó» salen de la MISMA columna, y los distingue `estado`.
 *
 * `marcarEstado` escribe `fin` en los dos casos —línea 87, `fin: cierra ?
 * (ultima.fin ?? ahora) : null`, con `CERRADOS = ['terminado', 'abandonado']`—,
 * así que un filtro por `fin is not null` a secas diría «Fede terminó Dune» de
 * un libro abandonado. Es falso, y es el error que este par de funciones existe
 * para no cometer.
 *
 * De paso, «abandonó» NO usa `actualizada`: esa columna se pisa en cada cambio
 * de estado, y un evento fechado ahí se movería solo. `fin` se conserva una vez
 * puesto (`ultima.fin ?? ahora`). Con esto, ningún evento del muro flota.
 */
export function ramaTermino(filtro: Filtro): SQL {
  return ramaLectura('termino', sql`l.fin`, sql`l.estado = 'terminado' and l.fin is not null`, filtro);
}

export function ramaAbandono(filtro: Filtro): SQL {
  return ramaLectura('abandono', sql`l.fin`, sql`l.estado = 'abandonado' and l.fin is not null`, filtro);
}

/**
 * Cuánto silencio separa una ráfaga de altas de la siguiente.
 *
 * NO sale de ninguna medición: es una convención, como `DIAS_LARGO` en
 * `Antiguedad.svelte`. Con los datos que había al escribirlo, cualquier valor
 * entre 2 minutos y 12 horas da el mismo resultado —la ráfaga del espejo de
 * Calibre duró 56 segundos y lo demás está a días—, así que no hay evidencia
 * para afinarlo. Cambiarlo es cambiar este número y nada más.
 */
export const RAFAGA_MINUTOS = 10;

/** Cuántos títulos lleva una ráfaga para que se la pueda reconocer al abrirla. */
export const RAFAGA_MUESTRA = 12;

/**
 * «Agregó libros»: las altas seguidas de una misma cuenta, colapsadas.
 *
 * **No se agrupa por `lote_id`, y se intentó.** `lote_import` está vacía —los
 * lotes son para importaciones de CSV/Goodreads, que nunca se usaron— y el
 * espejo de Calibre deja `lote_id` en `null` en sus 1854 filas. Agrupar por lote
 * no habría agrupado nada.
 *
 * Se agrupa por CERCANÍA en el tiempo, con el patrón de huecos e islas:
 * `lag(creado)` marca dónde empieza una isla —cuando el hueco supera el
 * umbral— y un `sum()` acumulado le da identificador a cada una. Con una sola
 * regla quedan cubiertos el espejo de Calibre, una futura importación de CSV y
 * «escaneé cinco libros esta tarde».
 *
 * En SQL y no en JavaScript: agrupar en memoria obligaría a traer las 1857 filas
 * para poder pedir cinco.
 *
 * Va con subconsultas anidadas y no con `with`: esta rama se pega dentro del
 * `with ev as (…)` que arma `actividad()`, y Postgres no admite un `with` dentro
 * de una rama de ese `union all`.
 *
 * `fecha` es la PRIMERA alta de la isla y `ref_id` el menor id, porque una
 * ráfaga no tiene fila de origen y el orden necesita una terna estable.
 * Consecuencia aceptada: agregar un libro dentro de una ventana abierta mueve la
 * fecha y la cifra de esa ráfaga, así que un cursor emitido a mitad de ventana
 * puede saltearla. Son diez minutos de exposición en una pantalla que nadie está
 * paginando justo entonces.
 */
export function ramaAlta(filtro: Filtro): SQL {
  return sql`
    select
      a.fecha          as fecha,
      'alta'           as tipo,
      a.propietario_id as actor_id,
      -- El título y la obra SOLO cuando la ráfaga es de una: así el componente
      -- dibuja «Fede agregó Dune» en vez de «Fede agregó 1 libro».
      case when a.cuantos = 1 then a.obra_sola   end as obra_id,
      null::int        as edicion_id,
      case when a.cuantos = 1 then a.titulo_solo end as titulo,
      a.ref_id::text   as ref_id,
      jsonb_build_object('cuantos', a.cuantos, 'muestra', a.muestra) as extra
    from (
      select
        i.propietario_id,
        min(i.creado) as fecha,
        min(i.id)     as ref_id,
        count(*)      as cuantos,
        (array_agg(e.titulo  order by i.id))[1] as titulo_solo,
        (array_agg(e.obra_id order by i.id))[1] as obra_sola,
        -- Cada elemento lleva el id del EJEMPLAR, y no solo el de la obra.
        --
        -- Es lo que le da al each de la plantilla una clave única: la muestra se
        -- agrega sobre filas de ejemplar, así que agregar el físico y el epub del
        -- mismo libro dentro de la misma ventana mete el mismo obraId dos veces.
        -- Con la clave en obraId, Svelte lanza each_key_duplicate —también en
        -- producción— y se cae la página entera, no el renglón.
        to_jsonb(
          (array_agg(jsonb_build_object('id', i.id, 'obraId', e.obra_id, 'titulo', e.titulo)
                     order by i.id))[1:${RAFAGA_MUESTRA}]
        ) as muestra
      from (
        select
          propietario_id, edicion_id, creado, id,
          sum(nueva) over (partition by propietario_id order by creado, id) as isla
        from (
          select
            propietario_id, edicion_id, creado, id,
            case
              when lag(creado) over (partition by propietario_id order by creado, id) is null
                or creado - lag(creado) over (partition by propietario_id order by creado, id)
                   > make_interval(mins => ${RAFAGA_MINUTOS})
              then 1 else 0
            end as nueva
          from ejemplar
          where ${porActor(sql`propietario_id`, filtro)}
        ) t
      ) i
      join edicion e on e.id = i.edicion_id
      group by i.propietario_id, i.isla
    ) a
  `;
}

/**
 * «Dio de baja un libro».
 *
 * Aparece POCO a propósito, y no es un fallo: `ejemplar.retirado_en` solo se
 * escribe «cuando el ejemplar tiene préstamos… Sin historia, se borra de verdad»
 * (comentario de la columna). La mayoría de las bajas no dejan fila, y una fila
 * borrada no deja nada que derivar. Es la consecuencia directa de derivar el
 * muro en vez de registrarlo.
 */
export function ramaBaja(filtro: Filtro): SQL {
  return sql`
    select
      ej.retirado_en    as fecha,
      'baja'            as tipo,
      ej.propietario_id as actor_id,
      e.obra_id         as obra_id,
      e.id              as edicion_id,
      e.titulo          as titulo,
      ej.id::text       as ref_id,
      '{}'::jsonb       as extra
    from ejemplar ej
    join edicion e on e.id = ej.edicion_id
    where ej.retirado_en is not null and ${porActor(sql`ej.propietario_id`, filtro)}
  `;
}

/** «Creó una lista». Solo las familiares: una privada no es un hecho público. */
export function ramaLista(filtro: Filtro): SQL {
  return sql`
    select
      li.creada          as fecha,
      'lista'            as tipo,
      li.propietario_id  as actor_id,
      null::int          as obra_id,
      null::int          as edicion_id,
      null::text         as titulo,
      li.id::text        as ref_id,
      jsonb_build_object('lista', li.nombre, 'listaId', li.id) as extra
    from lista li
    where li.visibilidad = 'familia' and ${porActor(sql`li.propietario_id`, filtro)}
  `;
}

/**
 * «Agregó un libro a una lista».
 *
 * **El actor es `agregado_por`, NO `lista.propietario_id`.** Las listas
 * colaborativas existen: en una lista de Ana puede haber ítems que puso Fede, y
 * atribuírselos a Ana sería contar mal un hecho de otra persona.
 *
 * `ref_id` es `'listaId:obraId'` porque `lista_item` tiene clave compuesta y
 * ningún `id`. Es el motivo por el que `ref_id` es texto en todo el muro.
 */
export function ramaListaItem(filtro: Filtro): SQL {
  return sql`
    select
      it.agregado                                      as fecha,
      'lista_item'                                     as tipo,
      it.agregado_por                                  as actor_id,
      it.obra_id                                       as obra_id,
      null::int                                        as edicion_id,
      o.titulo_canonico                                as titulo,
      it.lista_id || ':' || it.obra_id                 as ref_id,
      jsonb_build_object('lista', li.nombre, 'listaId', li.id) as extra
    from lista_item it
    join lista li on li.id = it.lista_id
    join obra o on o.id = it.obra_id
    where li.visibilidad = 'familia' and ${porActor(sql`it.agregado_por`, filtro)}
  `;
}

/**
 * «Escribió una nota».
 *
 * **NO copiar `notasVisibles`.** Esa función es `or(eq(lectura.usuarioId,
 * paraUsuarioId), eq(nota.visibilidad, 'familia'))`: te muestra a propósito tus
 * PROPIAS notas privadas, porque estás mirando tu ficha de un libro tuyo. Acá el
 * filtro es `visibilidad = 'familia'` a secas, sin el `or` — un muro es para los
 * demás por definición, y copiar la función de al lado publicaría tus notas
 * privadas en tu propia página.
 *
 * `nota` no tiene columna de autor: cuelga de `lectura`, y el actor sale de ahí.
 */
export function ramaNota(filtro: Filtro): SQL {
  return sql`
    select
      n.creada       as fecha,
      'nota'         as tipo,
      l.usuario_id   as actor_id,
      e.obra_id      as obra_id,
      e.id           as edicion_id,
      e.titulo       as titulo,
      n.id::text     as ref_id,
      '{}'::jsonb    as extra
    from nota n
    join lectura l on l.id = n.lectura_id
    join edicion e on e.id = l.edicion_id
    where n.visibilidad = 'familia' and ${porActor(sql`l.usuario_id`, filtro)}
  `;
}

/**
 * El tronco de «prestó» y «devolvió»: dos eventos de la misma fila, uno por
 * `desde` y otro por `hasta`. Misma forma que `inicio`/`fin` en `lectura`.
 *
 * **`prestamo` no tiene columna de prestamista.** `a_usuario_id` es quien
 * RECIBE; quien presta es el dueño del ejemplar, así que el actor sale del join a
 * `ejemplar`. Es el motivo por el que `prestamo_desde_idx` es el único índice
 * suelto de la migración 0033: no hay columna propia por la que componer.
 *
 * El destinatario va por LEFT JOIN. `prestamo_destinatario_ck` solo exige uno de
 * los dos —`a_usuario_id` o `a_texto`—, y un join a secas haría desaparecer del
 * muro los préstamos a gente de fuera de casa, que son préstamos igual.
 */
function ramaPrestamo(tipo: TipoEvento, fecha: SQL, condicion: SQL, filtro: Filtro): SQL {
  return sql`
    select
      ${fecha}          as fecha,
      ${tipo}           as tipo,
      ej.propietario_id as actor_id,
      e.obra_id         as obra_id,
      e.id              as edicion_id,
      e.titulo          as titulo,
      p.id::text        as ref_id,
      jsonb_build_object(
        'aUsuarioId', p.a_usuario_id,
        'aNombre',    u.nombre,
        'aTexto',     p.a_texto
      ) as extra
    from prestamo p
    join ejemplar ej on ej.id = p.ejemplar_id
    join edicion e on e.id = ej.edicion_id
    left join usuario u on u.id = p.a_usuario_id
    where ${condicion} and ${porActor(sql`ej.propietario_id`, filtro)}
  `;
}

export function ramaPresto(filtro: Filtro): SQL {
  return ramaPrestamo('presto', sql`p.desde`, sql`true`, filtro);
}

export function ramaDevolvio(filtro: Filtro): SQL {
  return ramaPrestamo('devolvio', sql`p.hasta`, sql`p.hasta is not null`, filtro);
}

/**
 * «Recomendó»: el hecho, y JAMÁS el mensaje.
 *
 * `recomendacion.mensaje` es `NOT NULL` y se escribió PARA UNA PERSONA —el kit
 * lo dibuja «entre comillas, como una cita» en el inicio de quien lo recibe—.
 * Ponerlo en un muro convertiría un envío dirigido en una publicación, que es
 * otra postura de privacidad. La columna no se selecciona: no está en el
 * `select`, así que no puede filtrarse por descuido a una plantilla.
 *
 * `vista_en` NO filtra. En el inicio de quien la recibe, marcarla como vista la
 * hace desaparecer; acá se queda. El inicio dice qué falta atender, el muro dice
 * qué pasó.
 */
export function ramaRecomendo(filtro: Filtro): SQL {
  return sql`
    select
      rc.creado         as fecha,
      'recomendo'       as tipo,
      rc.de_usuario_id  as actor_id,
      rc.obra_id        as obra_id,
      null::int         as edicion_id,
      o.titulo_canonico as titulo,
      rc.id::text       as ref_id,
      jsonb_build_object('aUsuarioId', rc.a_usuario_id, 'aNombre', u.nombre) as extra
    from recomendacion rc
    join obra o on o.id = rc.obra_id
    join usuario u on u.id = rc.a_usuario_id
    where ${porActor(sql`rc.de_usuario_id`, filtro)}
  `;
}

/** Los trece eventos del muro, en el orden en que se leen mejor. */
export function todasLasRamas(filtro: Filtro): SQL[] {
  return [
    ramaAlta(filtro), ramaBaja(filtro),
    ramaResena(filtro), ramaNota(filtro),
    ramaPendiente(filtro), ramaEmpezo(filtro), ramaTermino(filtro), ramaAbandono(filtro),
    ramaLista(filtro), ramaListaItem(filtro),
    ramaPresto(filtro), ramaDevolvio(filtro), ramaRecomendo(filtro)
  ];
}
