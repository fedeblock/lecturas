import { nombreDeInstalacion } from '../nombre';

/** Se lee en cada uso, como el resto de la configuración que viene del entorno. */
export const nombreApp = () => nombreDeInstalacion(process.env.NOMBRE_APP);
