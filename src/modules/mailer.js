// Servicio de envío de alertas por correo usando Resend

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resend } from 'resend';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGO_PATH = path.resolve(__dirname, '../assets/aria-logo.png');
const TIMEZONE = process.env.APP_TIMEZONE || 'America/Tegucigalpa';

let logoBufferCache = null;
function obtenerLogoBuffer() {
  if (logoBufferCache !== null) return logoBufferCache;
  try {
    logoBufferCache = fs.readFileSync(LOGO_PATH);
  } catch {
    logoBufferCache = false;
  }
  return logoBufferCache;
}

function escaparHtml(texto) {
  return String(texto ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatearFechaLocal(fecha = new Date()) {
  return new Intl.DateTimeFormat('es-HN', {
    timeZone: TIMEZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(fecha);
}

export function formatearHoraLocal(fecha = new Date()) {
  return new Intl.DateTimeFormat('es-HN', {
    timeZone: TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(fecha);
}

const ETIQUETA_SEVERIDAD = {
  critica: 'Crítica',
  alta: 'Alta',
  media: 'Media',
};

function construirHtmlCorreo(alertas, tieneLogo) {
  const fecha = formatearFechaLocal();

  const items = alertas
    .map((a) => {
      const sev = ETIQUETA_SEVERIDAD[a.severidad] || a.severidad;
      return `
        <div style="padding:14px 0;border-bottom:1px solid #e5e7eb;">
          <p style="margin:0 0 6px 0;font-size:15px;font-weight:600;color:#111111;line-height:1.4;">
            ${escaparHtml(a.titulo)}
          </p>
          <p style="margin:0 0 8px 0;font-size:14px;color:#111111;line-height:1.55;">
            ${escaparHtml(a.descripcion)}
          </p>
          <p style="margin:0;font-size:12px;color:#555555;">
            Severidad: ${escaparHtml(sev)} &nbsp;&middot;&nbsp; Módulo: ${escaparHtml(a.modulo)} &nbsp;&middot;&nbsp; Entidad: ${escaparHtml(a.entidad)}
          </p>
        </div>
      `;
    })
    .join('');

  const bloqueLogo = tieneLogo
    ? `<img src="cid:aria-logo" alt="aria" width="84" style="display:block;height:auto;border:0;margin:0 0 12px 0;" />`
    : `<p style="margin:0 0 12px 0;font-size:20px;font-weight:700;color:#111111;">aria</p>`;

  return `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;max-width:600px;margin:0;padding:8px 0;color:#111111;text-align:left;">
      <div style="padding-bottom:12px;border-bottom:1px solid #d4d4d8;">
        ${bloqueLogo}
        <p style="margin:0;font-size:13px;color:#555555;">
          Reporte de alertas &middot; ${escaparHtml(fecha)}
        </p>
      </div>

      <div>
        ${items}
      </div>

      <p style="margin:16px 0 0 0;font-size:12px;color:#737373;">
        Notificación del monitor de sistema aria.
      </p>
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

  const destinatario =
    (para && String(para).trim()) ||
    process.env.RESEND_TO ||
    'david.duartejdcd@gmail.com';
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
      ? `aria: ${alertas[0].titulo}`
      : `aria: ${alertas.length} alertas activas detectadas`;

  const logoBuf = obtenerLogoBuffer();
  const payload = {
    from: remitente,
    to: destinatario,
    subject: asunto,
    html: construirHtmlCorreo(alertas, Boolean(logoBuf)),
  };

  if (logoBuf) {
    payload.attachments = [
      {
        filename: 'aria-logo.png',
        content: logoBuf,
        contentId: 'aria-logo',
      },
    ];
  }

  const resend = new Resend(apiKey);

  try {
    const { data, error } = await resend.emails.send(payload);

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

/**
 * Revisa si surgieron alertas nuevas desde la última verificación y las envía
 * automáticamente por correo sin bloquear la petición HTTP.
 */
export function notificarNuevasAlertas(state, detectarAlertasFn) {
  const activas = detectarAlertasFn(state);
  const idsActivos = new Set(activas.map((a) => a.id));

  // Limpiar alertas que ya fueron resueltas para que vuelvan a notificar si reaparecen
  for (const idPrevio of state.alertas_notificadas) {
    if (!idsActivos.has(idPrevio)) {
      state.alertas_notificadas.delete(idPrevio);
    }
  }

  const nuevas = activas.filter((a) => !state.alertas_notificadas.has(a.id));
  if (nuevas.length === 0) return;

  // Marcar inmediatamente antes del envío asíncrono para evitar duplicados
  for (const a of nuevas) {
    state.alertas_notificadas.add(a.id);
  }

  if (!process.env.RESEND_API_KEY) return;

  enviarCorreoAlertas({ alertas: nuevas })
    .then((res) => {
      const hora = formatearHoraLocal();
      if (res.ok) {
        console.log(
          `[${hora}] [AUTO-MAIL] Enviado a ${res.para} (${res.cantidad} nueva${res.cantidad === 1 ? '' : 's'}: ${nuevas.map((a) => a.id).join(', ')})`
        );
      } else {
        console.error(`[${hora}] [AUTO-MAIL ERROR] ${res.error}`);
      }
    })
    .catch((err) => {
      console.error(`[${formatearHoraLocal()}] [AUTO-MAIL ERROR]`, err.message);
    });
}
