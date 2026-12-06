// Algoritmos de planificación de CPU: FCFS y Round Robin

/**
 * Ejecuta planificación FCFS (First-Come, First-Served).
 * Calcula orden de ejecución, diagrama de Gantt, tiempo de espera y tiempo de retorno.
 */
function planificarFCFS(listaProcesos) {
  const ordenados = [...listaProcesos].sort(
    (a, b) => (a.tiempo_llegada ?? 0) - (b.tiempo_llegada ?? 0) || a.pid - b.pid
  );

  let tiempoActual = 0;
  const gantt = [];
  const resultados = [];

  for (const proc of ordenados) {
    const llegada = proc.tiempo_llegada ?? 0;
    if (tiempoActual < llegada) {
      tiempoActual = llegada;
    }

    const inicio = tiempoActual;
    const fin = inicio + proc.tiempo_rafaga;
    const tiempoRetorno = fin - llegada;
    const tiempoEspera = tiempoRetorno - proc.tiempo_rafaga;

    gantt.push({
      pid: proc.pid,
      nombre: proc.nombre,
      inicio,
      fin,
      duracion: proc.tiempo_rafaga,
    });

    resultados.push({
      pid: proc.pid,
      nombre: proc.nombre,
      prioridad: proc.prioridad,
      tiempo_llegada: llegada,
      tiempo_rafaga: proc.tiempo_rafaga,
      tiempo_inicio: inicio,
      tiempo_fin: fin,
      tiempo_espera: tiempoEspera,
      tiempo_retorno: tiempoRetorno,
    });

    tiempoActual = fin;
  }

  return { gantt, resultados, tiempoTotal: tiempoActual };
}

/**
 * Ejecuta planificación Round Robin con un quantum dado.
 */
function planificarRoundRobin(listaProcesos, quantum = 2) {
  const q = Math.max(1, Number(quantum) || 2);
  const ordenados = [...listaProcesos].sort(
    (a, b) => (a.tiempo_llegada ?? 0) - (b.tiempo_llegada ?? 0) || a.pid - b.pid
  );

  const restante = new Map();
  const primerInicio = new Map();
  const tiempoFin = new Map();

  for (const p of ordenados) {
    restante.set(p.pid, p.tiempo_rafaga);
  }

  let tiempoActual = 0;
  let indiceLlegada = 0;
  const cola = [];
  const gantt = [];

  const encolarLlegados = () => {
    while (
      indiceLlegada < ordenados.length &&
      (ordenados[indiceLlegada].tiempo_llegada ?? 0) <= tiempoActual
    ) {
      cola.push(ordenados[indiceLlegada]);
      indiceLlegada++;
    }
  };

  encolarLlegados();

  while (cola.length > 0 || indiceLlegada < ordenados.length) {
    if (cola.length === 0) {
      tiempoActual = ordenados[indiceLlegada].tiempo_llegada ?? 0;
      encolarLlegados();
    }

    const actual = cola.shift();
    const rem = restante.get(actual.pid);
    const ejecutado = Math.min(q, rem);

    if (!primerInicio.has(actual.pid)) {
      primerInicio.set(actual.pid, tiempoActual);
    }

    const inicio = tiempoActual;
    const fin = inicio + ejecutado;

    gantt.push({
      pid: actual.pid,
      nombre: actual.nombre,
      inicio,
      fin,
      duracion: ejecutado,
    });

    tiempoActual = fin;
    restante.set(actual.pid, rem - ejecutado);

    // Encolar procesos nuevos que llegaron durante este quantum
    encolarLlegados();

    if (restante.get(actual.pid) > 0) {
      cola.push(actual);
    } else {
      tiempoFin.set(actual.pid, tiempoActual);
    }
  }

  const resultados = ordenados.map((p) => {
    const llegada = p.tiempo_llegada ?? 0;
    const fin = tiempoFin.get(p.pid) ?? 0;
    const retorno = fin - llegada;
    const espera = retorno - p.tiempo_rafaga;
    return {
      pid: p.pid,
      nombre: p.nombre,
      prioridad: p.prioridad,
      tiempo_llegada: llegada,
      tiempo_rafaga: p.tiempo_rafaga,
      tiempo_inicio: primerInicio.get(p.pid) ?? 0,
      tiempo_fin: fin,
      tiempo_espera: espera,
      tiempo_retorno: retorno,
    };
  });

  return { gantt, resultados, tiempoTotal: tiempoActual, quantum: q };
}

/**
 * Punto de entrada para ejecutar un algoritmo de planificación.
 */
export function ejecutarPlanificacion(procesos, { algoritmo = 'FCFS', quantum = 2 } = {}) {
  const algNormalizado = String(algoritmo).trim().toLowerCase();
  const esRR = algNormalizado === 'round robin' || algNormalizado === 'rr' || algNormalizado === 'round_robin';
  const nombreAlgoritmo = esRR ? 'Round Robin' : 'FCFS';

  // Priorizar procesos ejecutables (Nuevo, Listo, Ejecución).
  // Si no quedan en esos estados, simular con todos los no bloqueados/sospechosos para permitir re-ejecuciones en la demo.
  let elegibles = procesos.filter((p) => ['Nuevo', 'Listo', 'Ejecución'].includes(p.estado));
  let reSimulado = false;

  if (elegibles.length === 0) {
    elegibles = procesos.filter((p) => !['Bloqueado', 'Sospechoso'].includes(p.estado));
    reSimulado = true;
  }

  if (elegibles.length === 0) {
    return {
      ok: false,
      error: 'No hay procesos elegibles para planificar (todos están bloqueados o sospechosos, o la cola está vacía).',
    };
  }

  const salida = esRR
    ? planificarRoundRobin(elegibles, quantum)
    : planificarFCFS(elegibles);

  const n = salida.resultados.length;
  const promedioEspera = Number(
    (salida.resultados.reduce((acc, r) => acc + r.tiempo_espera, 0) / n).toFixed(2)
  );
  const promedioRetorno = Number(
    (salida.resultados.reduce((acc, r) => acc + r.tiempo_retorno, 0) / n).toFixed(2)
  );

  // Actualizar métricas y estado en los procesos planificados
  for (const res of salida.resultados) {
    const proc = procesos.find((p) => p.pid === res.pid);
    if (proc) {
      proc.estado = 'Terminado';
      proc.tiempo_espera = res.tiempo_espera;
      proc.tiempo_retorno = res.tiempo_retorno;
    }
  }

  return {
    ok: true,
    algoritmo: nombreAlgoritmo,
    quantum: esRR ? salida.quantum : null,
    re_simulado: reSimulado,
    ejecutado_en: new Date().toISOString(),
    tiempo_total: salida.tiempoTotal,
    orden_ejecucion: salida.gantt.map((g) => g.pid),
    gantt: salida.gantt,
    resultados: salida.resultados,
    promedios: {
      tiempo_espera: promedioEspera,
      tiempo_retorno: promedioRetorno,
    },
  };
}
