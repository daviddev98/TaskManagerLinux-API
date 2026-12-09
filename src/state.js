// Estado global en memoria de SentinelOS con datos iniciales (seed) realistas

import {
  crearMemoriaInicial,
  asignarMemoria,
  liberarMemoriaPorPid,
} from './modules/memory.js';
import {
  crearSistemaArchivosInicial,
  crearArchivoFAT,
} from './modules/filesystem.js';
import { detectarAlertas, evaluarProcesosSospechosos } from './modules/alerts.js';

export const ESTADOS_VALIDOS = [
  'Nuevo',
  'Listo',
  'Ejecución',
  'Bloqueado',
  'Terminado',
  'Sospechoso',
];

export const state = {
  procesos: [],
  siguiente_pid: 106,
  memoria: null,
  archivos: null,
  ultima_planificacion: null,
  alertas_notificadas: new Set(),
};

export function inicializarEstado() {
  const ahora = Date.now();
  const memoria = crearMemoriaInicial();
  const archivos = crearSistemaArchivosInicial();

  const procesos = [
    {
      pid: 101,
      nombre: 'systemd-journal',
      prioridad: 1,
      tiempo_rafaga: 5,
      tiempo_llegada: 0,
      memoria_bloques: 8,
      estado: 'Listo',
      tiempo_bloqueado: 0,
      bloqueado_desde: null,
      tiempo_espera: null,
      tiempo_retorno: null,
      creado_en: new Date(ahora - 120000).toISOString(),
    },
    {
      pid: 102,
      nombre: 'nginx-worker',
      prioridad: 2,
      tiempo_rafaga: 3,
      tiempo_llegada: 1,
      memoria_bloques: 6,
      estado: 'Listo',
      tiempo_bloqueado: 0,
      bloqueado_desde: null,
      tiempo_espera: null,
      tiempo_retorno: null,
      creado_en: new Date(ahora - 95000).toISOString(),
    },
    {
      pid: 103,
      nombre: 'node-api',
      prioridad: 2,
      tiempo_rafaga: 6,
      tiempo_llegada: 2,
      memoria_bloques: 10,
      estado: 'Listo',
      tiempo_bloqueado: 0,
      bloqueado_desde: null,
      tiempo_espera: null,
      tiempo_retorno: null,
      creado_en: new Date(ahora - 80000).toISOString(),
    },
    {
      pid: 104,
      nombre: 'backup-tar',
      prioridad: 4,
      tiempo_rafaga: 4,
      tiempo_llegada: 3,
      memoria_bloques: 5,
      estado: 'Nuevo',
      tiempo_bloqueado: 0,
      bloqueado_desde: null,
      tiempo_espera: null,
      tiempo_retorno: null,
      creado_en: new Date(ahora - 60000).toISOString(),
    },
    {
      pid: 105,
      nombre: 'io-spooler',
      prioridad: 5,
      tiempo_rafaga: 7,
      tiempo_llegada: 2,
      memoria_bloques: 4,
      estado: 'Bloqueado',
      tiempo_bloqueado: 48,
      bloqueado_desde: ahora - 48000, // Lleva 48s bloqueado -> alerta sospechosa inicial
      tiempo_espera: null,
      tiempo_retorno: null,
      creado_en: new Date(ahora - 55000).toISOString(),
    },
  ];

  // Asignar memoria dejando un par de huecos intermedios para demostrar Primer Ajuste vs Mejor Ajuste
  asignarMemoria(memoria, { pid: 101, nombre: 'systemd-journal', cantidadBloques: 8 });
  asignarMemoria(memoria, { pid: 999, nombre: 'tmp-init', cantidadBloques: 4 }); // Hueco temporal 1
  asignarMemoria(memoria, { pid: 102, nombre: 'nginx-worker', cantidadBloques: 6 });
  asignarMemoria(memoria, { pid: 998, nombre: 'tmp-cache', cantidadBloques: 6 }); // Hueco temporal 2
  asignarMemoria(memoria, { pid: 103, nombre: 'node-api', cantidadBloques: 10 });
  asignarMemoria(memoria, { pid: 104, nombre: 'backup-tar', cantidadBloques: 5 });
  asignarMemoria(memoria, { pid: 105, nombre: 'io-spooler', cantidadBloques: 4 });
  liberarMemoriaPorPid(memoria, 999);
  liberarMemoriaPorPid(memoria, 998);

  // Crear archivos FAT con bloques no contiguos para visualizar cadenas enlazadas
  crearArchivoFAT(archivos, {
    nombre: 'kernel.log',
    indicesPersonalizados: [0, 4, 9],
  });
  crearArchivoFAT(archivos, {
    nombre: 'config.yaml',
    indicesPersonalizados: [1, 6],
  });
  crearArchivoFAT(archivos, {
    nombre: 'usuarios.db',
    indicesPersonalizados: [2, 7, 12, 18],
  });
  crearArchivoFAT(archivos, {
    nombre: 'backup_vm.img',
    indicesPersonalizados: [3, 10, 15, 21, 25],
  });

  evaluarProcesosSospechosos(procesos);

  state.procesos = procesos;
  state.siguiente_pid = 106;
  state.memoria = memoria;
  state.archivos = archivos;
  state.ultima_planificacion = null;

  // Registrar alertas iniciales del seed para solo enviar correo automático ante alertas nuevas
  state.alertas_notificadas = new Set(detectarAlertas(state).map((a) => a.id));
}

// Inicializar al arrancar
inicializarEstado();
