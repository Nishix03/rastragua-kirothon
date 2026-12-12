/**
 * Equipo KiroLab USAT: fuente única del panel de Créditos (la portada ya no tiene sección Equipo) (Requirement 13.2).
 * Cada ficha tiene un rol (texto), un acento de color (`tone`) y un icono propio del rol.
 * Enlaces tomados de la rama pierovelezzz/tarjetas-equipo.
 */
export type MemberTone = 'agua' | 'oliva' | 'tierra';
export type MemberIcon = 'nube' | 'consola' | 'contrato';

export interface TeamMember {
  name: string;
  alias?: string;
  role: string;
  tone: MemberTone;
  icon: MemberIcon;
  text: string;
  /** Texto visible del enlace; «LinkedIn» elige el icono de LinkedIn, cualquier otro el de web. */
  label: string;
  url: string;
}

export const team: readonly TeamMember[] = [
  {
    name: 'Álvaro Mendoza Marín', role: 'Backend e integraciones AWS', tone: 'agua', icon: 'nube',
    text: 'API, despliegue e integración con servicios de AWS: Bedrock para Surco, Amplify Hosting y CloudWatch.',
    label: 'LinkedIn', url: 'https://www.linkedin.com/in/alvaro-mendoza-mar%C3%ADn-4202a5327/',
  },
  {
    name: 'Iván Gabriel Rodas Nishio', alias: 'Nishix', role: 'Frontend y experiencia de Surco', tone: 'oliva', icon: 'consola',
    text: 'Interfaz web, consola de parcelas y el asistente Surco: bienvenida, voz y movimiento.',
    label: 'Portafolio personal', url: 'https://nishix.dev/es/',
  },
  {
    name: 'Piero André Vélez Suárez', alias: 'pierovelezzz', role: 'Reglas, contratos y pruebas', tone: 'tierra', icon: 'contrato',
    text: 'Reglas de prioridad, contrato HTTP y pruebas que comprueban la API.',
    label: 'LinkedIn', url: 'https://www.linkedin.com/in/piero-velez/',
  },
];
