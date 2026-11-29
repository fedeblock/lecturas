# Integrating enrichment and semantic search

[Español](integracion-enriquecimiento-semantica.md) · English

The entry points described here are server functions under `src/lib/server/`.
Routes must authorise every write; page loads only read local state and never
trigger external providers.

## Bibliographic sources

The service to enrich a specific edition is:

```ts
import { enriquecerEdicionConFuentes } from '$lib/server/enriquecimiento/fuentes';

await enriquecerEdicionConFuentes(edicionId);
```

The function reads the ISBN, queries BNE, Google Books and Wikidata, and stores
the responses in `propuesta_enriquecimiento`. It does not modify the edition. An
edition without an ISBN returns `0` without touching the network.

The actual operational process walks editions with an ISBN through:

```bash
npm run enriquecer:fuentes
```

The walk paginates by ID until the catalogue is exhausted; it does not use
`OFFSET` or start over on each batch. Repeating it updates the same proposal per
source and external key, without duplicating it or offering already accepted
fields again.

A page load that needs to show the state uses only the local read:

```ts
import { propuestasDeEdicion } from '$lib/server/enriquecimiento/propuestas';

const propuestas = await propuestasDeEdicion(edicionId);
```

Neither `enriquecerEdicionConFuentes`, the generative model nor the indexer are
called from `load`. `/admin/catalogo` only reads pending proposals with
`propuestasPendientes`; the POST action `?/aplicarPropuesta`, restricted to
administrators, is the only review point that writes chosen fields. Suggested
authors are shown as context and do not automatically change the shared
authorship of a work. The person can apply the available edition fields or reject
the whole proposal to remove it from the queue.

## Reviewable generative derivations

The generative process creates proposed synopses and topics through:

```ts
import { crearClienteGptOss } from '$lib/server/enriquecimiento/gpt-oss';
import { generarPropuestaDerivada } from '$lib/server/enriquecimiento/derivaciones';

const cliente = crearClienteGptOss();
await generarPropuestaDerivada(edicionId, cliente);
```

The input gathers only bibliographic metadata: title, authors, language, synopsis
and canonical or proposed topics, plus already stored description and
bibliographic genres. The output stays pending review and does not change the
canonical record.

`generarPropuestaDerivada` first computes a versioned SHA-256 key of the whole
input. If that proposal already exists, it returns its ID without calling the
model. The command `npm run enriquecer:derivaciones` walks all candidates by ID,
in pages of 25, and processes them sequentially. That way it gets past the first
page, and finding an identical input again consumes no tokens.

## Human acceptance and indexing

Explicit acceptance uses:

```ts
import { aplicarCamposPropuesta } from '$lib/server/enriquecimiento/propuestas';

await aplicarCamposPropuesta(propuestaId, ['editorial', 'anio', 'sinopsis']);
```

`aplicarCamposPropuesta` writes only the chosen fields and leaves the rest
pending. It does not call OpenRouter or reindex immediately. Changing a canonical
field changes the expected fingerprint of its fragments; the next incremental run
detects the difference and rebuilds only the affected fragments:

```ts
import { crearClienteOpenRouter } from '$lib/server/busqueda/openrouter-embeddings';
import { indexarEdicion } from '$lib/server/busqueda/indice-semantico';

await indexarEdicion(edicionId, crearClienteOpenRouter());
```

The batch backfill walks all editions paginating by ID and skips fragments whose
fingerprint has not changed. The incremental worker claims only editions queued by
a bibliographic change:

```bash
npm run indexar:semantica      # one-time/reconciliation backfill
npm run indexar:pendientes     # normal incremental worker
```

The backfill is for the initial load or an explicit reconciliation. Normal
operation uses `indexar:pendientes`; it is also available from `/admin/catalogo`
in batches of up to ten jobs and never starts the full walk by itself. Both the
backfill and the worker group texts by sending an array in `input`; "batch"
describes that payload, not a different model ID.

## Semantic and hybrid search

`buscarHibrida(texto, { filtros })` is the entry point of `/buscar`. It combines
text search and semantic matches per edition. If the OpenRouter key is missing or
the provider fails, it returns the textual part.

Isolated vector search receives only the query and a client:

```ts
import { buscarSemantica } from '$lib/server/busqueda/semantica';
import { crearClienteOpenRouter } from '$lib/server/busqueda/openrouter-embeddings';

const coincidencias = await buscarSemantica(
  'novelas breves sobre exilio',
  crearClienteOpenRouter()
);
```

The reader queries `fragmento_semantico` and returns the best fragment of each
edition within the client's vector space.

## Data sent and allowed models

No corpora, files, ebooks or notes are sent to OpenRouter. The provider only
receives the bibliographic metadata described above or the text of a search
query. Both chat and embeddings declare `provider.data_collection: "deny"`.

The only models enabled by this integration are:

- `openai/text-embedding-3-small` for queries, incremental indexing and batch
  backfill;
- `openai/gpt-oss-120b` for reviewable derivations.

The ID `openai/text-embedding-3-small:batch` does not exist and is rejected before
calling the provider. To process a batch, the model
`openai/text-embedding-3-small` is kept and several texts are sent in the `input`
array.

Embeddings have 1024 dimensions and share the space
`openai/text-embedding-3-small:dimensions=1024:chunks=v1`. All pending migrations
must be applied before indexing or searching semantically. In particular,
`0024_smart_puma.sql`, generated from the current `0023` snapshot, enables
`vector` and additively creates proposals, the legacy semantic store and
`fragmento_semantico` with its HNSW indexes. It does not replace or drop any
previous table of catalogue, users, places, loans, profiles or Goodreads.

The incremental queue is added in `0027_wooden_prowler.sql`, generated on top of
the `0026` snapshot that already holds the reader's position and bookmarks. The
claim is fenced with version, token and a live lease.

Acceptance with real OpenRouter is still operational and explicit: a synthetic
multi-input smoke test, the catalogue backfill and the authenticated check of
hybrid searches are still pending. No local suite sends data or replaces that
authorisation.

`GOOGLE_BOOKS_API_KEY` is optional. `OPENROUTER_API_KEY` is required for
derivations and embeddings; without it text search is still available.
