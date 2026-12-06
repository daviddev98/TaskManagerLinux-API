// Motor de detección de anomalías y alertas de SentinelOS

import { obtenerEstadoMemoria } from './memory.js';
import { obtenerEstadoArchivos } from './filesystem.js';

export const UMBRAL_BLOQUEO_SEGUNDOS = 30;
export const UMBRAL_MEMORIA_ALTA = 85;
export const UMBRAL_FRAGMENTACION = 40;

/**
 * Actualiza el tiempo de bloqueo real de los procesos bloqueados y marca como
 * 'Sospechoso' a los que superen el umbral configurado.
 */
export function evaluarProcesosSospechosos(procesos) {
  const ahora = Date.now();
  for (const proc of procesos) {
    if (proc.estado === 'Bloqueado' || proc.estado === 'Sospechoso') {
      if (proc.bloqueado_desde) {
        proc.tiempo_bloqueado = Math.floor((ahora - proc.bloqueado_desde) / 1000);
      }
      if (proc.tiempo_bloqueado >= UMBRAL_BLOQUEO_SEGUNDOS) {
        proc.estado = 'Sospechoso';
      }
    } else {
      proc.tiempo_bloqueado = 0;
      proc.bloqueado_desde = null;
    }
  }
}

/**
 * Analiza Procesos, Memoria y Sistema de Archivos FAT para generar las alertas activas.
 */
export function detectarAlertas(state) {
  const alertas = [];
  const ahoraIso = new Date().toISOString();

  // 1. Verificar procesos bloqueados demasiado tiempo (posibles zombies/colgados)
  evaluarProcesosSospechosos(state.procesos);

  for (const proc of state.procesos) {
    if (proc.estado === 'Sospechoso') {
      alertas.push({
        id: `proc-zombie-${proc.pid}`,
        modulo: 'procesos',
        tipo: 'proceso_zombie',
        severidad: 'alta',
        titulo: `Proceso sospechoso detectado: ${proc.nombre} (PID ${proc.pid})`,
        descripcion: `El proceso lleva ${proc.tiempo_bloqueado}s bloqueado (umbral: ${UMBRAL_BLOQUEO_SEGUNDOS}s). Posible proceso zombie o colgado esperando E/S.`,
        entidad: `PID ${proc.pid}`,
        detectado_en: ahoraIso,
      });
    }
  }

  // 2. Verificar anomalías de memoria (sin espacio libre / fuga o fragmentación)
  const mem = obtenerEstadoMemoria(state.memoria);

  if (mem.bloques_libres === 0 || mem.porcentaje_uso >= UMBRAL_MEMORIA_ALTA) {
    const critica = mem.porcentaje_uso >= 95 || mem.bloques_libres === 0;
    alertas.push({
      id: 'mem-saturada',
      modulo: 'memoria',
      tipo: 'fuga_memoria',
      severidad: critica ? 'critica' : 'alta',
      titulo: critica
        ? 'Memoria agotada: sin espacio libre disponible'
        : `Uso crítico de memoria (${mem.porcentaje_uso}%)`,
      descripcion: `Ocupados ${mem.bloques_ocupados}/${mem.total_bloques} bloques (${mem.mb_ocupados} MB de ${mem.total_mb} MB). Posible fuga de memoria (memory leak).`,
      entidad: `${mem.porcentaje_uso}% usada`,
      detectado_en: ahoraIso,
    });
  }

  if (mem.huecos_libres >= 4 && mem.indice_fragmentacion >= UMBRAL_FRAGMENTACION) {
    alertas.push({
      id: 'mem-fragmentada',
      modulo: 'memoria',
      tipo: 'memoria_fragmentada',
      severidad: 'media',
      titulo: `Memoria altamente fragmentada (${mem.indice_fragmentacion}%)`,
      descripcion: `Existen ${mem.huecos_libres} huecos libres dispersos (${mem.bloques_libres} bloques libres en total, pero el mayor bloque contiguo es de solo ${mem.mayor_hueco_libre}).`,
      entidad: `${mem.huecos_libres} huecos`,
      detectado_en: ahoraIso,
    });
  }

  // 3. Verificar integridad del sistema de archivos FAT (cadena rota o bucle)
  const fsInfo = obtenerEstadoArchivos(state.archivos);

  for (const archivo of fsInfo.archivos) {
    if (archivo.estado === 'Bucle detectado') {
      alertas.push({
        id: `fat-bucle-${archivo.id}`,
        modulo: 'archivos',
        tipo: 'fat_bucle',
        severidad: 'critica',
        titulo: `Bucle infinito en FAT: ${archivo.nombre}`,
        descripcion: `${archivo.detalle_error} Posible corrupción severa del sistema de archivos.`,
        entidad: archivo.nombre,
        detectado_en: ahoraIso,
      });
    } else if (archivo.estado === 'Cadena rota') {
      alertas.push({
        id: `fat-rota-${archivo.id}`,
        modulo: 'archivos',
        tipo: 'fat_cadena_rota',
        severidad: 'critica',
        titulo: `Cadena de bloques rota: ${archivo.nombre}`,
        descripcion: `${archivo.detalle_error} Posible pérdida de datos o corrupción en disco.`,
        entidad: archivo.nombre,
        detectado_en: ahoraIso,
      });
    }
  }

  return alertas;
}
