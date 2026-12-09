// Rutas API REST de SentinelOS

import { Router } from 'express';
import { state, ESTADOS_VALIDOS, inicializarEstado } from './state.js';
import {
  obtenerEstadoMemoria,
  asignarMemoria,
  liberarMemoriaPorPid,
} from './modules/memory.js';
import { ejecutarPlanificacion } from './modules/scheduler.js';
import {
  obtenerEstadoArchivos,
  crearArchivoFAT,
  eliminarArchivoFAT,
  corromperArchivoFAT,
  repararArchivoFAT,
} from './modules/filesystem.js';
import { detectarAlertas, evaluarProcesosSospechosos } from './modules/alerts.js';
import { enviarCorreoAlertas, notificarNuevasAlertas } from './modules/mailer.js';

const router = Router();

// ==========================================
// Salud del servicio
// ==========================================
router.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'aria API',
    uptime_seconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

// ==========================================
// 1. PROCESOS (POST /procesos, GET /procesos)
// ==========================================
router.get('/procesos', (_req, res) => {
  evaluarProcesosSospechosos(state.procesos);
  res.json({
    total: state.procesos.length,
    sospechosos: state.procesos.filter((p) => p.estado === 'Sospechoso').length,
    procesos: state.procesos,
  });
});

router.post('/procesos', (req, res) => {
  const {
    pid: pidRecibido,
    nombre,
    prioridad = 3,
    tiempo_rafaga,
    tiempo_llegada = 0,
    memoria_bloques = 4,
    estado = 'Listo',
    algoritmo_memoria,
  } = req.body || {};

  const rafagaNum = Number(tiempo_rafaga);
  if (!Number.isFinite(rafagaNum) || rafagaNum <= 0) {
    return res.status(400).json({
      error: 'El campo "tiempo_rafaga" es obligatorio y debe ser un número mayor a 0.',
    });
  }

  const prioridadNum = Number(prioridad);
  if (!Number.isFinite(prioridadNum) || prioridadNum < 1 || prioridadNum > 10) {
    return res.status(400).json({
      error: 'El campo "prioridad" debe estar entre 1 y 10.',
    });
  }

  let pid = pidRecibido !== undefined && pidRecibido !== '' && pidRecibido !== null
    ? Number(pidRecibido)
    : state.siguiente_pid++;

  if (!Number.isInteger(pid) || pid <= 0) {
    return res.status(400).json({ error: 'El PID debe ser un entero positivo.' });
  }

  if (state.procesos.some((p) => p.pid === pid)) {
    return res.status(409).json({ error: `Ya existe un proceso con PID ${pid}.` });
  }

  if (pid >= state.siguiente_pid) {
    state.siguiente_pid = pid + 1;
  }

  const estadoFinal = ESTADOS_VALIDOS.includes(estado) ? estado : 'Listo';
  const nombreFinal = (nombre && String(nombre).trim()) || `proc-${pid}`;
  const bloquesMem = Math.max(0, Number(memoria_bloques) || 0);

  let asignacion = null;
  let advertenciaMemoria = null;
  let estadoCalculado = estadoFinal;

  if (bloquesMem > 0) {
    asignacion = asignarMemoria(state.memoria, {
      pid,
      nombre: nombreFinal,
      cantidadBloques: bloquesMem,
      algoritmo: algoritmo_memoria,
    });
    if (!asignacion.ok) {
      advertenciaMemoria = asignacion.error;
      // Si no hay memoria suficiente, el proceso queda en espera/bloqueado
      estadoCalculado = 'Bloqueado';
    }
  }

  const nuevoProceso = {
    pid,
    nombre: nombreFinal,
    prioridad: prioridadNum,
    tiempo_rafaga: Math.round(rafagaNum),
    tiempo_llegada: Math.max(0, Math.round(Number(tiempo_llegada) || 0)),
    memoria_bloques: asignacion?.ok ? bloquesMem : 0,
    estado: estadoCalculado,
    tiempo_bloqueado: estadoCalculado === 'Sospechoso' ? 45 : 0,
    bloqueado_desde:
      estadoCalculado === 'Bloqueado'
        ? Date.now()
        : estadoCalculado === 'Sospechoso'
          ? Date.now() - 45000
          : null,
    tiempo_espera: null,
    tiempo_retorno: null,
    creado_en: new Date().toISOString(),
  };

  state.procesos.push(nuevoProceso);
  notificarNuevasAlertas(state, detectarAlertas);

  return res.status(201).json({
    mensaje: 'Proceso creado correctamente.',
    proceso: nuevoProceso,
    memoria_asignada: asignacion?.ok ? asignacion : null,
    advertencia: advertenciaMemoria,
  });
});

// Cambiar estado de un proceso (útil para simular bloqueo o recuperación)
router.patch('/procesos/:pid/estado', (req, res) => {
  const pid = Number(req.params.pid);
  const { estado, segundos_bloqueado } = req.body || {};
  const proc = state.procesos.find((p) => p.pid === pid);

  if (!proc) {
    return res.status(404).json({ error: `Proceso PID ${pid} no encontrado.` });
  }
  if (!ESTADOS_VALIDOS.includes(estado)) {
    return res.status(400).json({
      error: `Estado inválido. Permitidos: ${ESTADOS_VALIDOS.join(', ')}`,
    });
  }

  proc.estado = estado;
  if (estado === 'Bloqueado' || estado === 'Sospechoso') {
    const segs = Number(segundos_bloqueado) || (estado === 'Sospechoso' ? 45 : 0);
    proc.bloqueado_desde = Date.now() - segs * 1000;
    proc.tiempo_bloqueado = segs;
  } else {
    proc.bloqueado_desde = null;
    proc.tiempo_bloqueado = 0;
  }

  if (estado === 'Terminado') {
    liberarMemoriaPorPid(state.memoria, pid);
    proc.memoria_bloques = 0;
  }

  evaluarProcesosSospechosos(state.procesos);
  notificarNuevasAlertas(state, detectarAlertas);
  return res.json({ mensaje: 'Estado actualizado.', proceso: proc });
});

// Eliminar un proceso y liberar su memoria
router.delete('/procesos/:pid', (req, res) => {
  const pid = Number(req.params.pid);
  const idx = state.procesos.findIndex((p) => p.pid === pid);
  if (idx === -1) {
    return res.status(404).json({ error: `Proceso PID ${pid} no encontrado.` });
  }

  const [eliminado] = state.procesos.splice(idx, 1);
  const bloquesLiberados = liberarMemoriaPorPid(state.memoria, pid);
  notificarNuevasAlertas(state, detectarAlertas);

  return res.json({
    mensaje: `Proceso PID ${pid} eliminado.`,
    proceso: eliminado,
    bloques_liberados: bloquesLiberados,
  });
});

// ==========================================
// 2. PLANIFICACIÓN (POST /planificar)
// ==========================================
router.post('/planificar', (req, res) => {
  const { algoritmo = 'FCFS', quantum = 2 } = req.body || {};
  evaluarProcesosSospechosos(state.procesos);

  const resultado = ejecutarPlanificacion(state.procesos, { algoritmo, quantum });
  if (!resultado.ok) {
    return res.status(400).json({ error: resultado.error });
  }

  state.ultima_planificacion = resultado;
  return res.json(resultado);
});

router.get('/planificar', (_req, res) => {
  return res.json({
    ultima_planificacion: state.ultima_planificacion,
  });
});

// ==========================================
// 3. MEMORIA (GET /memoria + helpers)
// ==========================================
router.get('/memoria', (_req, res) => {
  res.json(obtenerEstadoMemoria(state.memoria));
});

router.patch('/memoria/algoritmo', (req, res) => {
  const { algoritmo } = req.body || {};
  if (!['primer_ajuste', 'mejor_ajuste'].includes(algoritmo)) {
    return res.status(400).json({
      error: 'Algoritmo inválido. Usa "primer_ajuste" o "mejor_ajuste".',
    });
  }
  state.memoria.algoritmo = algoritmo;
  res.json({
    mensaje: `Algoritmo de memoria actualizado a ${algoritmo}.`,
    memoria: obtenerEstadoMemoria(state.memoria),
  });
});

router.post('/memoria/asignar', (req, res) => {
  const { pid, nombre, bloques, algoritmo } = req.body || {};
  const pidFinal = pid !== undefined ? Number(pid) : state.siguiente_pid++;
  const resAsign = asignarMemoria(state.memoria, {
    pid: pidFinal,
    nombre: nombre || `mem-${pidFinal}`,
    cantidadBloques: bloques,
    algoritmo,
  });

  if (!resAsign.ok) {
    return res.status(409).json({
      error: resAsign.error,
      memoria: obtenerEstadoMemoria(state.memoria),
    });
  }

  notificarNuevasAlertas(state, detectarAlertas);

  return res.status(201).json({
    mensaje: 'Memoria asignada correctamente.',
    asignacion: resAsign,
    memoria: obtenerEstadoMemoria(state.memoria),
  });
});

router.post('/memoria/liberar', (req, res) => {
  const { pid } = req.body || {};
  const liberados = liberarMemoriaPorPid(state.memoria, Number(pid));
  const proc = state.procesos.find((p) => p.pid === Number(pid));
  if (proc) proc.memoria_bloques = 0;
  notificarNuevasAlertas(state, detectarAlertas);

  return res.json({
    mensaje: `Se liberaron ${liberados} bloques del PID ${pid}.`,
    bloques_liberados: liberados,
    memoria: obtenerEstadoMemoria(state.memoria),
  });
});

// ==========================================
// 4. ARCHIVOS FAT (GET /archivos + helpers)
// ==========================================
router.get('/archivos', (_req, res) => {
  res.json(obtenerEstadoArchivos(state.archivos));
});

router.post('/archivos', (req, res) => {
  const { nombre, bloques = 3 } = req.body || {};
  const resultado = crearArchivoFAT(state.archivos, { nombre, bloques });
  if (!resultado.ok) {
    return res.status(400).json({ error: resultado.error });
  }
  return res.status(201).json({
    mensaje: 'Archivo creado en tabla FAT.',
    archivo: resultado.archivo,
    sistema_archivos: obtenerEstadoArchivos(state.archivos),
  });
});

router.delete('/archivos/:id', (req, res) => {
  const id = Number(req.params.id);
  const resultado = eliminarArchivoFAT(state.archivos, id);
  if (!resultado.ok) {
    return res.status(404).json({ error: resultado.error });
  }
  notificarNuevasAlertas(state, detectarAlertas);
  return res.json({
    mensaje: 'Archivo eliminado y bloques liberados.',
    sistema_archivos: obtenerEstadoArchivos(state.archivos),
  });
});

router.post('/archivos/:id/corromper', (req, res) => {
  const id = Number(req.params.id);
  const { tipo = 'rota' } = req.body || {};
  const resultado = corromperArchivoFAT(state.archivos, id, tipo);
  if (!resultado.ok) {
    return res.status(400).json({ error: resultado.error });
  }
  notificarNuevasAlertas(state, detectarAlertas);
  return res.json({
    mensaje: resultado.mensaje,
    sistema_archivos: obtenerEstadoArchivos(state.archivos),
  });
});

router.post('/archivos/:id/reparar', (req, res) => {
  const id = Number(req.params.id);
  const resultado = repararArchivoFAT(state.archivos, id);
  if (!resultado.ok) {
    return res.status(400).json({ error: resultado.error });
  }
  notificarNuevasAlertas(state, detectarAlertas);
  return res.json({
    mensaje: resultado.mensaje,
    sistema_archivos: obtenerEstadoArchivos(state.archivos),
  });
});

// ==========================================
// 5. ALERTAS (GET /alertas)
// ==========================================
router.get('/alertas', (_req, res) => {
  const alertas = detectarAlertas(state);
  res.json({
    total: alertas.length,
    criticas: alertas.filter((a) => a.severidad === 'critica').length,
    altas: alertas.filter((a) => a.severidad === 'alta').length,
    medias: alertas.filter((a) => a.severidad === 'media').length,
    alertas,
  });
});

router.post('/alertas/enviar-correo', async (req, res) => {
  const { alerta_id, para } = req.body || {};
  const todas = detectarAlertas(state);

  let seleccionadas = todas;
  if (alerta_id) {
    seleccionadas = todas.filter((a) => a.id === alerta_id);
    if (seleccionadas.length === 0) {
      return res.status(404).json({
        error: 'La alerta seleccionada ya no está activa.',
      });
    }
  }

  const resultado = await enviarCorreoAlertas({ alertas: seleccionadas, para });
  if (!resultado.ok) {
    return res.status(resultado.status || 500).json({ error: resultado.error });
  }

  return res.json({
    ok: true,
    id: resultado.id,
    para: resultado.para,
    cantidad: resultado.cantidad,
    mensaje: `Correo enviado a ${resultado.para} (${resultado.cantidad} alerta${resultado.cantidad === 1 ? '' : 's'}).`,
  });
});

// ==========================================
// 6. SIMULADOR DE ANOMALÍAS Y RESET (DEMO)
// ==========================================
router.post('/simular/anomalia', (req, res) => {
  const { tipo } = req.body || {};
  let detalle = '';

  switch (tipo) {
    case 'zombie': {
      const pid = state.siguiente_pid++;
      const proc = {
        pid,
        nombre: `zombie-worker-${pid}`,
        prioridad: 5,
        tiempo_rafaga: 6,
        tiempo_llegada: 0,
        memoria_bloques: 2,
        estado: 'Bloqueado',
        tiempo_bloqueado: 65,
        bloqueado_desde: Date.now() - 65000,
        tiempo_espera: null,
        tiempo_retorno: null,
        creado_en: new Date().toISOString(),
      };
      asignarMemoria(state.memoria, {
        pid,
        nombre: proc.nombre,
        cantidadBloques: 2,
      });
      state.procesos.push(proc);
      evaluarProcesosSospechosos(state.procesos);
      detalle = `Se simuló el proceso colgado ${proc.nombre} (PID ${pid}) bloqueado por 65s.`;
      break;
    }

    case 'memoria_llena': {
      // Simular una fuga de memoria llenando casi todos los bloques libres
      let asignados = 0;
      const pidLeak = state.siguiente_pid++;
      for (const b of state.memoria.bloques) {
        if (!b.ocupado && state.memoria.bloques.filter((x) => x.ocupado).length < 62) {
          b.ocupado = true;
          b.pid = pidLeak;
          b.proceso = `leak-daemon-${pidLeak}`;
          asignados++;
        }
      }
      detalle = `Fuga de memoria simulada: se consumieron ${asignados} bloques adicionales (PID ${pidLeak}).`;
      break;
    }

    case 'memoria_fragmentada': {
      // Crear patrón intercalado ocupado/libre para producir alta fragmentación externa
      for (let i = 0; i < state.memoria.bloques.length; i++) {
        if (i % 4 === 0 || i % 4 === 1) {
          state.memoria.bloques[i].ocupado = true;
          state.memoria.bloques[i].pid = 700 + Math.floor(i / 4);
          state.memoria.bloques[i].proceso = `frag-${Math.floor(i / 4)}`;
        } else {
          state.memoria.bloques[i].ocupado = false;
          state.memoria.bloques[i].pid = null;
          state.memoria.bloques[i].proceso = null;
        }
      }
      detalle = 'Se simuló memoria altamente fragmentada con múltiples huecos dispersos de 2 bloques.';
      break;
    }

    case 'fat_rota': {
      const candidato =
        state.archivos.archivos.find((a) => a.nombre === 'usuarios.db') ||
        state.archivos.archivos[0];
      if (!candidato) {
        return res.status(400).json({ error: 'No hay archivos disponibles para corromper.' });
      }
      const r = corromperArchivoFAT(state.archivos, candidato.id, 'rota');
      detalle = r.mensaje;
      break;
    }

    case 'fat_bucle': {
      const candidato =
        state.archivos.archivos.find((a) => a.nombre === 'backup_vm.img') ||
        state.archivos.archivos[state.archivos.archivos.length - 1];
      if (!candidato) {
        return res.status(400).json({ error: 'No hay archivos disponibles para corromper.' });
      }
      const r = corromperArchivoFAT(state.archivos, candidato.id, 'bucle');
      detalle = r.mensaje;
      break;
    }

    default:
      return res.status(400).json({
        error:
          'Tipo de anomalía inválido. Usa: zombie, memoria_llena, memoria_fragmentada, fat_rota o fat_bucle.',
      });
  }

  notificarNuevasAlertas(state, detectarAlertas);

  return res.json({
    mensaje: detalle,
    alertas: detectarAlertas(state),
  });
});

router.post('/sistema/reset', (_req, res) => {
  inicializarEstado();
  res.json({
    mensaje: 'Estado de aria restablecido a los valores iniciales.',
    alertas: detectarAlertas(state),
  });
});

export default router;
