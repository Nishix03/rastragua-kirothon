# Rastragua para empresas agrícolas

## Primera venta propuesta

Empezaría por una agroexportadora o cooperativa que ya coordina cuadrillas y despachos en varios fundos. El piloto cubriría un fundo, un supervisor, una cuadrilla y un responsable comercial. La demostración debe poder seguir un lote desde el reporte de campo hasta su entrega y cobro.

| Prioridad | Función propuesta | Ejemplo de pedido a Surco | Indicador del piloto |
| --- | --- | --- | --- |
| 1 | Órdenes de trabajo con responsable, vencimiento, fotos y cierre validado | «Agrupa los reportes sin atender y prepara la ronda de hoy» | Tiempo entre el reporte y el cierre aceptado |
| 2 | Trazabilidad por QR, cosecha, pesaje, calidad y rechazo | «¿Qué parcelas aportaron al lote y cuántos kilos se descartaron?» | Porcentaje de lotes trazables y merma por parcela |
| 3 | Despacho y guía de remisión electrónica cuando corresponda | «Prepara la salida de este lote al centro de acopio» | Tiempo de preparación y errores de despacho |
| 4 | Facturación electrónica y cobranza | «Prepara las facturas de las entregas aceptadas y muéstrame las diferencias» | Tiempo de entrega a emisión, rechazos y saldo vencido |
| 5 | Costos y margen por lote | «¿Qué lote perdió más margen por descarte y transporte?» | Margen por kilo vendido y costo por hectárea |

## Cómo presentar la facturación

Una empresa ficticia recibe 1 000 kg. El comprador acepta 940 kg a S/ 2,50 por kg y observa 60 kg. Surco propone una base comercial de S/ 2 350 antes de ajustes e impuestos. Muestra el pedido, peso aceptado, precio pactado y diferencias. Si faltan datos o el precio difiere del contrato, pide resolverlo. Una inspección por sí sola nunca origina una venta.

1. Importar clientes, RUC, productos, unidades, precios, órdenes y condiciones de pago desde el ERP o un archivo acordado. Elegir un único sistema responsable de emitir y numerar comprobantes.
2. Calcular importes con reglas contables deterministas y precisión decimal. Validar con contabilidad el tratamiento tributario de cada operación. El modelo explica los datos y propone el borrador.
3. Mostrar al responsable comercial la empresa emisora, cliente, entrega, moneda, tributos y total. Vincular la aprobación a esa versión exacta. Cualquier cambio invalida el permiso.
4. Para el piloto, simular la emisión en un entorno separado sin validez tributaria. Para producción, evaluar la integración con el sistema de emisión existente o un proveedor de servicios electrónicos. Conservar XML, representación del comprobante y constancia de recepción. Ante un timeout consultar el estado antes de repetir. Bloquear duplicados por empresa, entrega y versión.
5. Separar la aceptación del comprobante del cobro. Conciliar abonos con cuentas por cobrar. Surco prepara recordatorios o correcciones y pide aprobación antes de enviarlos.

Consultar la información oficial del [Sistema de Emisión del Contribuyente de SUNAT](https://cpe.sunat.gob.pe/sistema_emision/see_contribuyente) y de la [Guía de Remisión Electrónica](https://cpe.sunat.gob.pe/landing/guia-de-remision-electronica-gre). Verificar con el responsable tributario qué documentos y flujo corresponden al emisor y al traslado.

## Antes de habilitar una empresa real

- Separar empresas y fundos, autenticar usuarios y comprobar permisos en servidor por rol. El UUID del QR de demostración solo es una etiqueta.
- Registrar quién propuso, aprobó y ejecutó cada operación. Limitar la duración de permisos, impedir reutilizarlos y mantener secretos de firma fuera del modelo y del navegador.
- Permitir capturar reportes sin conexión y sincronizar sin duplicar. Mostrar qué quedó pendiente y resolver conflictos antes de emitir documentos.
- Definir la retención de datos con el cliente. Mantener disponibles los documentos y evidencias conforme a sus obligaciones. La caducidad de la demo no sirve como archivo empresarial.

Estas funciones son una propuesta de producto. Ninguna emisión, transmisión a SUNAT ni gestión de cobro está activada en la demo.
