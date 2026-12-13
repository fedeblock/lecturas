import type { Filtros } from './consulta';
import { buscarPorEdicionIds, buscarTexto, type ResultadoBusqueda } from './texto';
import { fusionarRrf } from './ranking-hibrido';
import { buscarSemantica, type CoincidenciaSemantica } from './semantica';
import { crearClienteEmbeddings } from './cliente-embeddings';
import type { ClienteEmbeddings } from './openrouter-embeddings';

export type ResultadoBusquedaHibrida = ResultadoBusqueda & { extracto?: string };

type Opciones = {
  filtros?: Filtros;
  usuarioId?: number;
  cliente?: ClienteEmbeddings;
  buscarTexto?: (texto: string, opciones: { filtros?: Filtros }) => Promise<ResultadoBusqueda[]>;
  buscarSemantica?: (texto: string) => Promise<CoincidenciaSemantica[]>;
  buscarPorIds?: (ids: number[], filtros: Filtros) => Promise<ResultadoBusqueda[]>;
};

/** Fusiona texto y vectores; cualquier fallo externo deja intacto el buscador actual. */
export async function buscarHibrida(texto: string, opciones: Opciones = {}): Promise<ResultadoBusquedaHibrida[]> {
  const filtros = opciones.filtros ?? { texto };
  const textual = await (opciones.buscarTexto ?? ((q, o) => buscarTexto(q, o)))(texto, { filtros });
  if (!texto.trim()) return textual;
  try {
    const semanticos = await (opciones.buscarSemantica
      ?? ((q) => buscarSemantica(q, opciones.cliente ?? crearClienteEmbeddings())))(texto);
    const idsSemanticos = semanticos.map(({ edicionId }) => edicionId);
    const evidenciaPorEdicion = new Map(semanticos.map(({ edicionId, extracto }) => [edicionId, extracto]));
    const porIds = opciones.buscarPorIds ?? ((ids, filtrosVigentes) =>
      buscarPorEdicionIds(ids, filtrosVigentes));
    const tarjetasSemanticas = await porIds(idsSemanticos, filtros);
    const ordenSemantico = tarjetasSemanticas
      .map((tarjeta) => ({ ...tarjeta, extracto: evidenciaPorEdicion.get(tarjeta.edicionId) }))
      .sort((a, b) => idsSemanticos.indexOf(a.edicionId) - idsSemanticos.indexOf(b.edicionId));
    const tarjetas = new Map([...textual, ...ordenSemantico].map((r) => [r.edicionId, r]));
    return fusionarRrf(textual.map((r) => r.edicionId), ordenSemantico.map((r) => r.edicionId))
      .map(({ id, puntuacion }) => ({ ...tarjetas.get(id)!, puntuacion }));
  } catch {
    return textual;
  }
}
