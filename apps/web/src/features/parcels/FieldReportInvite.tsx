import { useEffect, useState } from 'react';
import type { Parcel } from '../../lib/types';
import { padronCsv } from './field-report';
import './FieldReport.css';

/** Enlace al formulario del agricultor para esta sesión: /reportar/?s=<sessionId>. */
export function reportUrl(origin: string, sessionId: string): string {
  // Con barra final: el hosting estático sirve reportar/index.html sin redirección.
  const url = new URL('/reportar/', origin);
  url.searchParams.set('s', sessionId);
  return url.href;
}

/** Resultado de volver a pedir el escenario de la sesión (lo resuelve la consola). */
export type RefreshOutcome = 'updated' | 'same' | 'busy' | 'error';
export const refreshMessage: Record<RefreshOutcome, string> = {
  updated: 'Cola actualizada con los últimos reportes.',
  same: 'La cola ya está al día.',
  busy: 'La cola se está actualizando.',
  error: 'No se pudo actualizar la cola. Comprueba la conexión y vuelve a intentar.',
};

interface Props { sessionId: string; notice: string; parcels: Parcel[]; onRefresh?: () => Promise<RefreshOutcome> }

/**
 * Tarjeta de la consola con el código QR para que el agricultor reporte su parcela
 * desde el celular, y el padrón preliminar de lo reportado para la Agencia Agraria.
 */
export default function FieldReportInvite({ sessionId, notice, parcels, onRefresh }: Props) {
  const [link, setLink] = useState('');
  const [qr, setQr] = useState('');
  const [showQr, setShowQr] = useState(false);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const media = window.matchMedia?.('(min-width: 48rem)');
    const sync = () => setWide(media?.matches ?? true);
    sync();
    media?.addEventListener?.('change', sync);
    return () => media?.removeEventListener?.('change', sync);
  }, []);
  const [copied, setCopied] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  // Un aviso nuevo de la consola (llegó un reporte) sustituye al último mensaje local.
  useEffect(() => { setCopied(''); }, [notice]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const href = reportUrl(window.location.origin, sessionId);
    setLink(href);
    if (!showQr && !wide) return;
    let active = true;
    import('qrcode')
      .then(mod => (mod.default ?? mod).toString(href, {
        type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#1d2a24', light: '#fbf8f1' },
      }))
      .then(svg => { if (active) setQr(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`); })
      .catch(() => { if (active) setQr(''); });
    return () => { active = false; };
  }, [sessionId, showQr, wide]);

  async function copy() {
    try { await navigator.clipboard.writeText(link); setCopied('Enlace copiado.'); }
    catch { setCopied('No se pudo copiar. Mantén pulsado el enlace para copiarlo.'); }
  }

  async function refresh() {
    if (!onRefresh || refreshing) return;
    setRefreshing(true);
    try { setCopied(refreshMessage[await onRefresh()]); }
    finally { setRefreshing(false); }
  }

  const reported = parcels.filter(p => p.reportedAt);
  const urgent = reported.filter(p => p.priority === 'ALTA').length;
  const longWater = reported.filter(p => p.details?.waterDays === 'gt2' || p.details?.waterDays === '1to2').length;

  function download() {
    // BOM para que Excel lea bien las tildes.
    const blob = new Blob(['\uFEFF', padronCsv(parcels)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rastragua-padron-preliminar-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.append(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <section className="fr-invite" aria-labelledby="fr-invite-title">
    <div className="fr-invite__qr" data-open={showQr}>
      {qr ? <img src={qr} width="148" height="148" alt="Código QR para reportar una parcela en esta sesión" />
        : <span className="fr-invite__qr-wait" aria-hidden="true" />}
    </div>
    <div className="fr-invite__body">
      <p className="fr-kicker"><span className="fr-kicker__dot" aria-hidden="true" />Reporte desde el campo</p>
      <h3 id="fr-invite-title" className="fr-invite__title">El agricultor reporta su parcela desde el celular</h3>
      <p className="fr-invite__text">Escanea el QR o comparte el enlace. Las respuestas actualizan la lista de inspecciones.</p>
      {reported.length ? <p className="fr-invite__summary">
        {reported.length} {reported.length === 1 ? 'parcela reportada' : 'parcelas reportadas'}
        {urgent ? <> · <strong>{urgent} en prioridad alta</strong></> : null}
        {longWater ? <> · {longWater} con agua de más de un día</> : null}
      </p> : null}
      <div className="fr-invite__actions">
        <button type="button" className="fr-link fr-link--ghost fr-qr-toggle" aria-expanded={showQr} onClick={()=>setShowQr(!showQr)}>{showQr?'Ocultar QR':'Ver QR'}</button>
        {link ? <a className="fr-link" href={link} target="_blank" rel="noopener"><span className="fr-long">Abrir el formulario de reporte</span><span className="fr-short">Reportar</span><span className="pc-sr"> (se abre en otra pestaña)</span></a> : null}
        {link ? <button type="button" className="fr-link fr-link--ghost" onClick={copy}>Copiar enlace</button> : null}
        {/* La cola también se consulta sola cada pocos segundos y al volver a esta pestaña; esto lo fuerza. */}
        {onRefresh ? <button type="button" className="fr-link fr-link--ghost" onClick={refresh}
          aria-disabled={refreshing}>Actualizar la cola</button> : null}
        <button type="button" className="fr-link fr-link--ghost" onClick={download} disabled={!reported.length}
          title="Lista de parcelas reportadas para validar con la Agencia Agraria. No es un padrón oficial.">Descargar padrón preliminar (CSV)</button>
      </div>
      {/* aria-live sin role="status": la consola reserva su único estado para la confirmación de inspecciones. */}
      <p className="fr-invite__status" aria-live="polite">{copied || notice}</p>
    </div>
  </section>;
}
