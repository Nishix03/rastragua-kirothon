# Piero André Vélez Suárez · Reglas, contrato y pruebas de integración

Piero prepara el contrato que conecta frontend y backend, verifica las reglas de parcelas y coordina la aceptación. Su rama `piero/api` (`c99f712`) ya está incluida en `main` (`7e11c1b`). La API v1 y sus pruebas son el punto de partida. Los reportes de campo y la actualización de prioridades figuran como cambios locales pendientes de integrar. [Contrato actual](../../../contracts/api-v1.md) · [Pruebas de aceptación existentes](../../../services/api/test/acceptance/REPORTE.md)

## Trabajo

1. **Cerrar el contrato de Surco.** Acordar con Álvaro e Iván las rutas de chat, transcripción y audio. Definir formatos, límites, errores, tiempos de espera e identificadores de solicitud. Entregar ejemplos sintéticos para pregunta sobre una parcela, falta de contexto, error de proveedor y límite de uso. El frontend debe poder trabajar con estos ejemplos desde el primer día.
2. **Validar las reglas y los datos.** Revisar con el equipo la integración de los reportes de campo ya iniciados. Comprobar en modo `live` que un reporte enviado desde otro dispositivo con el enlace de la misma sesión actualiza la prioridad, las razones y el orden. Verificar que se aplica el reporte válido más reciente, que otra sesión queda aislada y que repetir la programación conserva una sola inspección. [Reglas del escenario](../../../services/api/src/domain/catalog.ts) · [Contrato de inspecciones](../../../contracts/api-v1.md)
3. **Preparar aceptación de chat, voz y avisos.** Verificar con proveedores simulados que el chat se basa en el escenario autorizado y que cualquier inspección sigue su confirmación normal. Cubrir grabación inválida, error de transcripción, cuota agotada y uso del chat por texto. Para WhatsApp, acordar con Álvaro el evento inicial y sus estados. Probar una inspección nueva, la repetición de la misma operación y un fallo de entrega que deja registrada la inspección.

## Entrega verificable

- Contrato revisado por los tres y ejemplos utilizables por frontend y backend. Queda explícito qué datos entran al agente, qué muestra la interfaz y qué acción exige confirmación.
- Resultados reproducibles del flujo de reportes, inspecciones y proveedores simulados. La evidencia identifica el SHA, el modo de prueba y los casos comprobados.

## Coordinación

Piero escribe el contrato y las pruebas de dominio en `contracts/` y `services/api/`. Álvaro entrega las API nuevas de AgentCore, ElevenLabs y WhatsApp. Iván implementa la experiencia en el navegador. El punto de enlace con la API existente se acuerda antes de editar archivos compartidos. [Acuerdos del repositorio](../../../AGENTS.md) · [Álvaro](alvaro-mendoza.md) · [Iván](ivan-rodas.md)
