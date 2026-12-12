/**
 * Equipo KiroLab USAT: fuente única del panel de Créditos (la portada ya no tiene sección Equipo) (Requirement 13.2).
 * Cada ficha tiene un nombre, un acento de color y un enlace personal.
 * Enlaces tomados de la rama pierovelezzz/tarjetas-equipo.
 */
export type MemberTone = 'agua' | 'oliva' | 'tierra';

export interface TeamMember {
  name: string;
  artwork: string;
  linkedIn?: string;
  alias?: string;
  caption?: string;
  tone: MemberTone;
  /** Texto visible del enlace; «LinkedIn» elige el icono de LinkedIn, cualquier otro el de web. */
  label: string;
  url: string;
}

export const team: readonly TeamMember[] = [
  {
    name: 'Álvaro Mendoza Marín', caption: 'Dueño de Novvin', tone: 'agua', artwork: '/team/alvaro.jpg',
    label: 'LinkedIn', url: 'https://www.linkedin.com/in/alvaro-mendoza-mar%C3%ADn-4202a5327/',
  },
  {
    name: 'Iván Gabriel Rodas Nishio', alias: 'Nishix', tone: 'oliva', artwork: '/team/nx.png',
    linkedIn: 'https://www.linkedin.com/in/iv%C3%A1n-rodas-18b3503a1/',
    label: 'Portafolio personal', url: 'https://nishix.dev/es/',
  },
  {
    name: 'Piero André Vélez Suárez', alias: 'pierovelezzz', tone: 'tierra', artwork: '/team/piero.jpg',
    label: 'LinkedIn', url: 'https://www.linkedin.com/in/piero-velez/',
  },
];
