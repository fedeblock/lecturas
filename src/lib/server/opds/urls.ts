/** Una URL pública canónica; nunca se propagan credenciales ni queries del request. */
export function urlOpds(origen: URL, camino: string, consulta: Record<string, string | number> = {}): string {
  if (!/^\/opds(?:\/[a-zA-Z0-9._-]+)*$/.test(camino)) throw new Error('Invalid OPDS path');
  const url = new URL(camino, origen.origin);
  if (url.pathname !== camino) throw new Error('Invalid OPDS path');
  for (const [k, v] of Object.entries(consulta)) url.searchParams.set(k, String(v));
  return url.href;
}
export function origenOpds(url: URL): URL {
  return new URL(process.env.ORIGIN || url.origin);
}
