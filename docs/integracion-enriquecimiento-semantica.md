# Integrar enriquecimiento y búsqueda semántica

Español · [English](integracion-enriquecimiento-semantica.en.md)

Los puntos de entrada descritos aquí son funciones de servidor bajo
`src/lib/server/`. Las rutas deben autorizar cada escritura; las cargas de
página sólo consultan estado local y nunca disparan proveedores externos.

## Fuentes bibliográficas

El servicio para enriquecer una edición concreta es:

```ts
import { enriquecerEdicionConFuentes } from '$lib/server/enriquecimiento/fuentes';

await enriquecerEdicionConFuentes(edicionId);
```

La función lee el ISBN, consulta BNE, Google Books y Wikidata, y
guarda respuestas en `propuesta_enriquecimiento`. No modifica la edición. Una
edición sin ISBN devuelve `0` sin consultar la red.

El proceso operativo real recorre ediciones con ISBN mediante:

```bash
npm run enriquecer:fuentes
```

El recorrido pagina por ID hasta agotar el catálogo; no usa `OFFSET` ni vuelve
a empezar en cada tanda. Repetirlo actualiza la misma propuesta por fuente y
clave externa, sin duplicarla ni volver a ofrecer campos ya aceptados.

La carga de una ficha que necesite mostrar el estado usa únicamente la lectura
local:

```ts
import { propuestasDeEdicion } from '$lib/server/enriquecimiento/propuestas';

const propuestas = await propuestasDeEdicion(edicionId);
```

No se llama a `enriquecerEdicionConFuentes`, al modelo generativo ni al
indexador desde `load`. `/admin/catalogo` sólo lee propuestas pendientes con
`propuestasPendientes`; la acción POST `?/aplicarPropuesta`, protegida para el
rol administrador, es el único punto de revisión que escribe campos elegidos.
Los autores sugeridos se muestran como contexto y no cambian automáticamente
la autoría compartida de una obra. La persona puede aplicar los campos de
edición disponibles o rechazar la propuesta completa para retirarla de la
cola.

## Derivaciones generativas revisables

El proceso generativo crea sinopsis y temas propuestos mediante:

```ts
import { crearClienteGptOss } from '$lib/server/enriquecimiento/gpt-oss';
import { generarPropuestaDerivada } from '$lib/server/enriquecimiento/derivaciones';

const cliente = crearClienteGptOss();
await generarPropuestaDerivada(edicionId, cliente);
```

La entrada reúne sólo metadatos bibliográficos: título, autores, idioma,
sinopsis y temas canónicos o propuestos, más descripción y géneros
bibliográficos ya guardados. La salida queda pendiente de revisión y no cambia
la ficha canónica.

`generarPropuestaDerivada` calcula primero una clave SHA-256 versionada de toda
la entrada. Si esa propuesta ya existe, devuelve su ID sin llamar al modelo.
El comando `npm run enriquecer:derivaciones` recorre todos los candidatos por
ID, en páginas de 25, y los procesa de forma secuencial. Así avanza más allá de
la primera página y volver a encontrar una entrada idéntica no consume tokens.

## Aceptación humana e indexación

La aceptación explícita usa:

```ts
import { aplicarCamposPropuesta } from '$lib/server/enriquecimiento/propuestas';

await aplicarCamposPropuesta(propuestaId, ['editorial', 'anio', 'sinopsis']);
```

`aplicarCamposPropuesta` escribe únicamente los campos elegidos y deja el resto
pendiente. No llama a OpenRouter ni reindexa de inmediato. Al cambiar un campo
canónico cambia la huella esperada de sus fragmentos; la próxima ejecución
incremental detecta esa diferencia y reconstruye sólo los fragmentos afectados:

```ts
import { crearClienteEmbeddings } from '$lib/server/busqueda/cliente-embeddings';
import { indexarEdicion } from '$lib/server/busqueda/indice-semantico';

await indexarEdicion(edicionId, crearClienteEmbeddings());
```

El backfill batch recorre todas las ediciones con paginación por ID y omite los
fragmentos cuya huella no cambió. El worker incremental reclama sólo las
ediciones encoladas por un cambio bibliográfico:

```bash
npm run indexar:semantica      # one-time/reconciliation backfill
npm run indexar:pendientes     # normal incremental worker
```

El backfill sirve para la carga inicial o una reconciliación explícita. En la
operación normal se usa `indexar:pendientes`; también está disponible desde
`/admin/catalogo` en tandas de hasta diez trabajos y nunca inicia el recorrido
completo por sí solo. Tanto el backfill como el worker agrupan textos enviando
un array en `input`; «batch» describe ese payload, no un ID de modelo distinto.

## Búsqueda semántica e híbrida

`buscarHibrida(texto, { filtros })` es el punto de entrada de `/buscar`.
Combina la búsqueda textual y las coincidencias semánticas por edición. Si
falta la clave de OpenRouter, Ollama no responde o el proveedor falla, devuelve
la parte textual.

La búsqueda vectorial aislada recibe únicamente la consulta y un cliente:

```ts
import { buscarSemantica } from '$lib/server/busqueda/semantica';
import { crearClienteEmbeddings } from '$lib/server/busqueda/cliente-embeddings';

const coincidencias = await buscarSemantica(
  'novelas breves sobre exilio',
  crearClienteEmbeddings()
);
```

El lector consulta `fragmento_semantico` y devuelve el mejor fragmento de cada
edición dentro del espacio vectorial del cliente.

## Embeddings con Ollama

`EMBEDDING_PROVIDER` elige quién calcula los embeddings: `openrouter` (por
defecto) u `ollama`. Con `ollama` se usa `bge-m3` (1024 dimensiones) en
`OLLAMA_URL`, y ni los metadatos ni las consultas salen a OpenRouter. Las
derivaciones siguen usando OpenRouter.

```bash
ollama pull bge-m3             # en la máquina donde corre Ollama
npm run indexar:semantica      # con EMBEDDING_PROVIDER=ollama ya puesto
```

Cada proveedor escribe en su propio espacio
(`ollama/bge-m3:dimensions=1024:chunks=v1` para Ollama) y la búsqueda solo lee
el del proveedor activo, así que los dos índices conviven. La cola incremental
es una sola y la consume el proveedor activo: tras cada cambio de proveedor hay
que correr `indexar:semantica`, que calcula solo lo que falta o cambió en ese
índice.

En Docker, `OLLAMA_URL` apunta por defecto al anfitrión
(`http://host.docker.internal:11434`). En Linux, Ollama solo escucha en
`127.0.0.1` salvo que se cambie `OLLAMA_HOST`; como no pide autenticación, no lo
abras más allá de la red que necesites.

## Datos enviados y modelos permitidos

No se envían corpus, archivos, ebooks ni notas a OpenRouter. El proveedor sólo
recibe los metadatos bibliográficos descritos arriba o el texto de una consulta
de búsqueda. Tanto chat como embeddings declaran
`provider.data_collection: "deny"`.

Los únicos modelos habilitados por esta integración son:

- `openai/text-embedding-3-small` para consultas, indexación incremental y
  backfill por lotes;
- `bge-m3`, en Ollama, para lo mismo cuando `EMBEDDING_PROVIDER=ollama`;
- `openai/gpt-oss-120b` para derivaciones revisables.

El ID `openai/text-embedding-3-small:batch` no existe y se rechaza antes de
llamar al proveedor. Para procesar un lote se mantiene el modelo
`openai/text-embedding-3-small` y se envían varios textos en el array `input`.

Los embeddings tienen 1024 dimensiones. Los de OpenRouter comparten el espacio
`openai/text-embedding-3-small:dimensions=1024:chunks=v1`. Antes de indexar o
buscar semánticamente deben aplicarse todas las migraciones pendientes. En
particular, `0024_smart_puma.sql`, generado desde el snapshot actual `0023`,
habilita `vector` y crea de forma aditiva propuestas, el almacén semántico
heredado y `fragmento_semantico` con sus índices HNSW. No reemplaza ni elimina
ninguna tabla previa de catálogo, usuarios, localizaciones, préstamos,
perfiles o Goodreads.

La cola incremental se agrega en `0027_wooden_prowler.sql`, generado sobre el
snapshot `0026` que ya contiene la posición y las marcas del lector. El claim se
cerca con versión, token y lease vigente.

`GOOGLE_BOOKS_API_KEY` es opcional. `OPENROUTER_API_KEY` es necesaria para las
derivaciones y, con el proveedor `openrouter`, para los embeddings; sin ella la
búsqueda textual sigue disponible.
