import { validarCredencial } from './credenciales';

export const esRutaOpds = (pathname: string) => pathname === '/opds' || pathname.startsWith('/opds/');
export async function autenticarOpds(request: Request) {
  const cabecera = request.headers.get('authorization');
  if (!cabecera || cabecera.length > 2048) return null;
  const coincidencia = /^Basic ([A-Za-z0-9+/]+={0,2})$/i.exec(cabecera);
  if (!coincidencia) return null;
  const bytes = Buffer.from(coincidencia[1], 'base64');
  if (bytes.toString('base64').replace(/=+$/, '') !== coincidencia[1].replace(/=+$/, '')) return null;
  const texto = bytes.toString('utf8');
  if (texto.includes('\uFFFD')) return null;
  const separador = texto.indexOf(':');
  if (separador < 1) return null;
  return validarCredencial(texto.slice(0, separador), texto.slice(separador + 1));
}
