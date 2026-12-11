import { useEffect, useState } from 'react';
import './FieldReport.css';

/** Enlace al formulario del agricultor para esta sesión: /reportar?s=<sessionId>. */
export function reportUrl(origin: string, sessionId: string): string {
  // Con barra final: el hosting estático sirve reportar/index.html sin redirección.
  const url = new URL('/reportar/', origin);
  url.searchParams.set('s', sessionId);
  return url.href;
}

interface Props { sessionId: string; notice: string }

/**
 * Tarjeta de la consola con el código QR para que el agricultor reporte su parcela
 * desde el celular. Los reportes llegan a la misma sesión y la cola se reordena sola.
 */
export default function FieldReportInvite({ sessionId, notice }: Props) {
  const [link, setLink] = useState('');
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState('');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const href = reportUrl(window.location.origin, sessionId);
    setLink(href);
    let active = true;
    import('qrcode')
      .then(mod => (mod.default ?? mod).toString(href, {
        type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#1d2a24', light: '#fbf8f1' },
      }))
      .then(svg => { if (active) setQr(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`); })
      .catch(() => { if (active) setQr(''); });
    return () => { active = false; };
  }, [sessionId]);

  async function copy() {
    try { await navigator.clipboard.writeText(link); setCopied('Enlace copiado.'); }
    catch { setCopied('No se pudo copiar. Mantén pulsado el enlace para copiarlo.'); }
  }

  return <section className="fr-invite" aria-labelledby="fr-invite-title">
    <div className="fr-invite__qr">
      {qr ? <img src={qr} width="148" height="148" alt="Código QR para reportar una parcela en esta sesión" />
        : <span className="fr-invite__qr-wait" aria-hidden="true" />}
    </div>
    <div className="fr-invite__body">
      <p className="fr-kicker"><span className="fr-kicker__dot" aria-hidden="true" />Reporte desde el campo</p>
      <h3 id="fr-invite-title" className="fr-invite__title">El agricultor reporta su parcela desde el celular</h3>
      <p className="fr-invite__text">Escanea el código, elige la parcela y responde tres preguntas: agua acumulada, lluvia fuerte y estado del canal o dren. La cola se reordena aquí en segundos.</p>
      <div className="fr-invite__actions">
        {link ? <a className="fr-link" href={link} target="_blank" rel="noopener">Abrir el formulario de reporte<span className="pc-sr"> (se abre en otra pestaña)</span></a> : null}
        {link ? <button type="button" className="fr-link fr-link--ghost" onClick={copy}>Copiar enlace</button> : null}
      </div>
      {/* aria-live sin role="status": la consola reserva su único estado para la confirmación de inspecciones. */}
      <p className="fr-invite__status" aria-live="polite">{copied || notice}</p>
    </div>
  </section>;
}
