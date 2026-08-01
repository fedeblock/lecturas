import type { FetchExterno } from './tipos';

export type DerivacionBibliografica = {
  idiomaOrigen: string;
  sinopsisEspanol: string | null;
  resumenBreve: string | null;
  temas: Array<{ nombre: string; confianza: number }>;
  advertencias: string[];
};

export type EntradaDerivacion = {
  titulo: string;
  autores: string[];
  idioma: string;
  sinopsis: string[];
  temas: string[];
};

export type ClienteDerivaciones = {
  derivar(entrada: EntradaDerivacion): Promise<DerivacionBibliografica>;
};

const MODELO = 'openai/gpt-oss-120b';
const TIMEOUT_MS = 30_000;
const SISTEMA = `Sos un normalizador bibliográfico. Usá exclusivamente los datos delimitados
como FUENTES. No inventes hechos. Conservá nombres propios. Si las fuentes no
alcanzan para una sinopsis o un tema, devolvé null o una lista vacía. La salida
se revisará antes de incorporarse al catálogo.`;

const ESQUEMA_DERIVACION = {
  type: 'object',
  additionalProperties: false,
  properties: {
    idiomaOrigen: { type: 'string' },
    sinopsisEspanol: { type: ['string', 'null'] },
    resumenBreve: { type: ['string', 'null'] },
    temas: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          nombre: { type: 'string' },
          confianza: { type: 'number', minimum: 0, maximum: 1 }
        },
        required: ['nombre', 'confianza']
      }
    },
    advertencias: { type: 'array', items: { type: 'string' } }
  },
  required: ['idiomaOrigen', 'sinopsisEspanol', 'resumenBreve', 'temas', 'advertencias']
};

function esObjetoExacto(valor: unknown, claves: string[]): valor is Record<string, unknown> {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) return false;
  const presentes = Object.keys(valor);
  return presentes.length === claves.length && presentes.every((clave) => claves.includes(clave));
}

function esTextoONull(valor: unknown): valor is string | null {
  return valor === null || typeof valor === 'string';
}

function esDerivacion(valor: unknown): valor is DerivacionBibliografica {
  if (!esObjetoExacto(valor, [
    'idiomaOrigen', 'sinopsisEspanol', 'resumenBreve', 'temas', 'advertencias'
  ])) return false;
  return typeof valor.idiomaOrigen === 'string'
    && esTextoONull(valor.sinopsisEspanol)
    && esTextoONull(valor.resumenBreve)
    && Array.isArray(valor.temas)
    && valor.temas.every((tema) => esObjetoExacto(tema, ['nombre', 'confianza'])
      && typeof tema.nombre === 'string'
      && typeof tema.confianza === 'number'
      && Number.isFinite(tema.confianza)
      && tema.confianza >= 0
      && tema.confianza <= 1)
    && Array.isArray(valor.advertencias)
    && valor.advertencias.every((advertencia) => typeof advertencia === 'string');
}

function errorHttp(estado: number) {
  if (estado === 401) return new Error('OpenRouter rechazó la credencial (401).');
  if (estado === 402) return new Error('OpenRouter no tiene saldo suficiente (402).');
  if (estado === 429) return new Error('OpenRouter alcanzó el límite temporal de solicitudes (429).');
  return new Error(`OpenRouter no pudo generar la derivación (${estado}).`);
}

export function crearClienteGptOss(opciones: {
  apiKey?: string;
  fetchExterno?: FetchExterno;
} = {}): ClienteDerivaciones {
  const apiKey = opciones.apiKey ?? process.env.OPENROUTER_API_KEY ?? '';
  const modelo = process.env.DERIVATION_MODEL ?? MODELO;
  const fetchExterno = opciones.fetchExterno ?? fetch;
  if (modelo !== MODELO) throw new Error('Configurá el modelo de derivación permitido.');

  return {
    async derivar(entrada) {
      if (!apiKey) throw new Error('Falta OPENROUTER_API_KEY para generar derivaciones.');
      const controlador = new AbortController();
      const temporizador = setTimeout(() => controlador.abort(), TIMEOUT_MS);
      try {
        let respuesta: Response;
        try {
          respuesta = await fetchExterno('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model: modelo,
              temperature: 0,
              provider: { data_collection: 'deny' },
              messages: [
                { role: 'system', content: SISTEMA },
                { role: 'user', content: JSON.stringify({ FUENTES: entrada }) }
              ],
              response_format: {
                type: 'json_schema',
                json_schema: {
                  name: 'derivacion_bibliografica',
                  strict: true,
                  schema: ESQUEMA_DERIVACION
                }
              }
            }),
            signal: controlador.signal
          });
        } catch (error) {
          if (controlador.signal.aborted) throw error;
          const detalle = error instanceof Error ? `: ${error.message}` : '';
          throw new Error(`No se pudo consultar OpenRouter${detalle}`);
        }

        if (!respuesta.ok) throw errorHttp(respuesta.status);
        let envoltorio: unknown;
        try {
          envoltorio = await respuesta.json();
        } catch (error) {
          if (controlador.signal.aborted) throw error;
          throw new Error('OpenRouter devolvió una respuesta no JSON.');
        }
        const contenido = (envoltorio as {
          choices?: Array<{ message?: { content?: unknown } }>;
        })?.choices?.[0]?.message?.content;
        if (typeof contenido !== 'string') throw new Error('OpenRouter devolvió una respuesta inválida.');

        let derivacion: unknown;
        try {
          derivacion = JSON.parse(contenido);
        } catch {
          throw new Error('OpenRouter devolvió una respuesta no JSON.');
        }
        if (!esDerivacion(derivacion)) throw new Error('OpenRouter devolvió una derivación inválida.');
        return derivacion;
      } catch (error) {
        if (controlador.signal.aborted) throw new Error('OpenRouter no respondió en 30 segundos.');
        throw error;
      } finally {
        clearTimeout(temporizador);
      }
    }
  };
}
