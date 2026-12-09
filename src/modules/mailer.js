// Servicio de envío de alertas por correo usando Resend

import { Resend } from 'resend';

function escaparHtml(texto) {
  return String(texto ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const COLOR_SEVERIDAD = {
  critica: { bg: '#fee2e2', border: '#ef4444', text: '#991b1b', label: 'CRÍTICA' },
  alta: { bg: '#ffedd5', border: '#f97316', text: '#9a3412', label: 'ALTA' },
  media: { bg: '#fef3c7', border: '#f59e0b', text: '#92400e', label: 'MEDIA' },
};

function construirHtmlCorreo(alertas) {
  const fecha = new Date().toLocaleString('es-HN', {
    dateStyle: 'medium',
    timeStyle: 'medium',
  });

  const tarjetas = alertas
    .map((a) => {
      const col = COLOR_SEVERIDAD[a.severidad] || COLOR_SEVERIDAD.media;
      return `
        <div style="border:1px solid ${col.border};border-left:4px solid ${col.border};background:${col.bg};border-radius:8px;padding:12px 14px;margin-bottom:12px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
            <strong style="color:#111827;font-size:14px;">${escaparHtml(a.titulo)}</strong>
            <span style="display:inline-block;background:${col.border};color:#ffffff;font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;margin-left:8px;">${col.label}</span>
          </div>
          <p style="margin:0 0 6px 0;color:#374151;font-size:13px;line-height:1.45;">${escaparHtml(a.descripcion)}</p>
          <div style="font-size:11px;color:${col.text};font-family:monospace;">
            Módulo: ${escaparHtml(a.modulo)} · Entidad: ${escaparHtml(a.entidad)}
          </div>
        </div>
      `;
    })
    .join('');

  return `
    <div style="font-family:Segoe UI,Arial,sans-serif;max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;">
      <div style="background:#18181b;color:#f3f4f6;padding:16px 20px;">
        <h2 style="margin:0;font-size:18px;letter-spacing:-0.01em;">aria — Reporte de Alertas</h2>
        <p style="margin:4px 0 0 0;font-size:12px;color:#9ca3af;">Generado el ${escaparHtml(fecha)} · ${alertas.length} alerta(s) activa(s)</p>
      </div>
      <div style="padding:18px 20px;">
        ${tarjetas}
      </div>
      <div style="background:#f9fafb;border-top:1px solid #e5e7eb;padding:12px 20px;font-size:11px;color:#6b7280;">
        Notificación enviada automáticamente desde el monitor de sistema aria en VM Linux.
      </div>
    </div>
  `;
}

export async function enviarCorreoAlertas({ alertas, para }) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return {
      ok: false,
      status: 500,
      error: 'Falta configurar RESEND_API_KEY en el archivo .env del backend.',
    };
  }

  const destinatario = (para && String(para).trim()) || process.env.RESEND_TO || 'david.duartejdcd@gmail.com';
  const remitente = process.env.RESEND_FROM || 'aria <onboarding@resend.dev>';

  if (!Array.isArray(alertas) || alertas.length === 0) {
    return {
      ok: false,
      status: 400,
      error: 'No hay alertas activas para enviar por correo.',
    };
  }

  const asunto =
    alertas.length === 1
      ? `[aria] Alerta ${alertas[0].severidad.toUpperCase()}: ${alertas[0].titulo}`
      : `[aria] ${alertas.length} alertas activas detectadas en el sistema`;

  const resend = new Resend(apiKey);

  try {
    const { data, error } = await resend.emails.send({
      from: remitente,
      to: destinatario,
      subject: asunto,
      html: construirHtmlCorreo(alertas),
    });

    if (error) {
      return {
        ok: false,
        status: 502,
        error: error.message || 'Resend rechazó el envío del correo.',
      };
    }

    return {
      ok: true,
      id: data?.id || null,
      para: destinatario,
      cantidad: alertas.length,
    };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message : 'Error de red al conectar con Resend.',
    };
  }
}
