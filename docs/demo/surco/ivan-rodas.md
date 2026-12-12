# Iván Gabriel Rodas Nishio · Frontend y experiencia de Surco

Iván implementa la bienvenida, la interacción por voz y el tratamiento visual de las tres fichas del equipo. La rama `ivan/frontend` (`8e69288`) ya está incluida en `main` (`7e11c1b`). La portada tiene tres fichas y una animación de saludo del personaje en la sección Equipo. La bienvenida del sistema se monta en el panel de Surco de la consola. [Portada y sección Equipo](../../../apps/web/src/pages/index.astro) · [Panel de Surco](../../../apps/web/src/features/assistant/AssistantDock.tsx)

## Trabajo

1. **Bienvenida en el primer ingreso.** Abrir una guía breve de Surco al entrar por primera vez a la consola. Recorrer la **Cola de parcelas**, el **Plano y sus capas** y la **Ficha de parcela** con el botón **Programar inspección**. Mostrar que programar requiere confirmación. Permitir **Saltar**, **Terminar** y volver a abrir la guía desde **Ayuda**. Recordar el cierre por navegador y, al cerrar, devolver a Surco a su lanzador habitual y el foco a un control visible.
2. **Agente por voz.** Añadir un botón de micrófono que grabe al activarlo, muestre la transcripción editable y permita enviarla al mismo chat. Añadir **Escuchar** a las respuestas del agente. Mostrar estados de grabación, transcripción y reproducción, con mensajes claros cuando falle el permiso o la conexión. El campo de texto queda disponible durante el recorrido. El frontend consume las rutas que entrega Álvaro.
3. **Identidad de las fichas del equipo.** Dar a cada ficha una señal visual propia, con un icono o detalle gráfico que corresponda al rol y un título que lo explique también en texto. Usar como contenido **Álvaro** para backend e integraciones AWS, **Iván** para frontend y experiencia de Surco, y **Piero** para reglas, contratos y pruebas. Reutilizar la tipografía y el sistema de espacios de la portada. [Datos de las fichas](../../../apps/web/src/pages/index.astro) · [Estilos de portada](../../../apps/web/src/styles/landing.css)

## Entrega verificable

- En un navegador limpio, la guía abre una vez. Se puede cerrar con teclado o pantalla táctil. El lanzador recupera su posición habitual al saltar o terminar, y **Ayuda** permite repetir la guía después de recargar.
- La guía y los controles de voz funcionan en móvil y escritorio, respetan `prefers-reduced-motion` y anuncian los estados de grabación y error. El texto se puede editar antes de enviarlo.
- Las tres fichas muestran a quién corresponde cada responsabilidad mediante nombre, título y un detalle visual identificable. Se comprueban en móvil y escritorio.

## Coordinación

Trabajar en `apps/web/` con los ejemplos de Piero mientras Álvaro implementa las rutas. Usar el contrato acordado para estados de carga, error y respuesta. Registrar la comprobación del primer ingreso, la voz y las fichas en la evidencia de demo. [Álvaro](alvaro-mendoza.md) · [Piero](piero-velez.md)
