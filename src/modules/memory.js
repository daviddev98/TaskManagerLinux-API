// Simulación de Memoria con bloques contiguos y algoritmos Primer Ajuste / Mejor Ajuste

export const TOTAL_BLOQUES = 64;
export const MB_POR_BLOQUE = 16; // 64 * 16 MB = 1024 MB

export function crearMemoriaInicial() {
  const bloques = Array.from({ length: TOTAL_BLOQUES }, (_, index) => ({
    indice: index,
    ocupado: false,
    pid: null,
    proceso: null,
  }));

  return {
    algoritmo: 'primer_ajuste', // 'primer_ajuste' | 'mejor_ajuste'
    mb_por_bloque: MB_POR_BLOQUE,
    bloques,
  };
}

/**
 * Encuentra todos los huecos libres contiguos en la memoria.
 * Retorna [{ inicio, tamano }]
 */
export function obtenerHuecosLibres(bloques) {
  const huecos = [];
  let inicio = -1;

  for (let i = 0; i < bloques.length; i++) {
    if (!bloques[i].ocupado) {
      if (inicio === -1) inicio = i;
    } else if (inicio !== -1) {
      huecos.push({ inicio, tamano: i - inicio });
      inicio = -1;
    }
  }
  if (inicio !== -1) {
    huecos.push({ inicio, tamano: bloques.length - inicio });
  }
  return huecos;
}

/**
 * Asigna `cantidadBloques` contiguos usando Primer Ajuste o Mejor Ajuste.
 */
export function asignarMemoria(memoria, { pid, nombre, cantidadBloques, algoritmo }) {
  const alg = algoritmo || memoria.algoritmo || 'primer_ajuste';
  const tamano = Number(cantidadBloques);

  if (!Number.isInteger(tamano) || tamano <= 0) {
    return { ok: false, error: 'La cantidad de bloques debe ser un entero positivo.' };
  }

  const huecos = obtenerHuecosLibres(memoria.bloques);
  const candidatos = huecos.filter((h) => h.tamano >= tamano);

  if (candidatos.length === 0) {
    return {
      ok: false,
      error: `No existe un hueco contiguo suficiente para ${tamano} bloques (${tamano * MB_POR_BLOQUE} MB) usando ${alg}.`,
    };
  }

  let elegido;
  if (alg === 'mejor_ajuste') {
    // Mejor ajuste: el hueco más pequeño que sea suficiente
    elegido = candidatos.reduce((mejor, actual) =>
      actual.tamano < mejor.tamano ? actual : mejor
    );
  } else {
    // Primer ajuste: el primer hueco disponible desde el inicio
    elegido = candidatos[0];
  }

  for (let i = elegido.inicio; i < elegido.inicio + tamano; i++) {
    memoria.bloques[i].ocupado = true;
    memoria.bloques[i].pid = pid;
    memoria.bloques[i].proceso = nombre || `PID-${pid}`;
  }

  return {
    ok: true,
    algoritmo: alg,
    inicio: elegido.inicio,
    fin: elegido.inicio + tamano - 1,
    bloques_asignados: tamano,
  };
}

/**
 * Libera todos los bloques asignados a un PID específico.
 */
export function liberarMemoriaPorPid(memoria, pid) {
  let liberados = 0;
  for (const bloque of memoria.bloques) {
    if (bloque.ocupado && bloque.pid === pid) {
      bloque.ocupado = false;
      bloque.pid = null;
      bloque.proceso = null;
      liberados++;
    }
  }
  return liberados;
}

/**
 * Agrupa bloques consecutivos en segmentos (libres u ocupados por el mismo PID)
 * para mostrar tanto tabla de particiones como mapa de bloques.
 */
export function obtenerSegmentos(bloques) {
  const segmentos = [];
  if (bloques.length === 0) return segmentos;

  let actual = {
    inicio: 0,
    fin: 0,
    tamano: 1,
    tamano_mb: MB_POR_BLOQUE,
    estado: bloques[0].ocupado ? 'Ocupado' : 'Libre',
    pid: bloques[0].pid,
    proceso: bloques[0].proceso,
  };

  for (let i = 1; i < bloques.length; i++) {
    const b = bloques[i];
    const estado = b.ocupado ? 'Ocupado' : 'Libre';
    if (estado === actual.estado && b.pid === actual.pid) {
      actual.fin = i;
      actual.tamano++;
      actual.tamano_mb = actual.tamano * MB_POR_BLOQUE;
    } else {
      segmentos.push(actual);
      actual = {
        inicio: i,
        fin: i,
        tamano: 1,
        tamano_mb: MB_POR_BLOQUE,
        estado,
        pid: b.pid,
        proceso: b.proceso,
      };
    }
  }
  segmentos.push(actual);
  return segmentos;
}

/**
 * Genera el resumen completo del estado de memoria.
 */
export function obtenerEstadoMemoria(memoria) {
  const totalBloques = memoria.bloques.length;
  const bloquesOcupados = memoria.bloques.filter((b) => b.ocupado).length;
  const bloquesLibres = totalBloques - bloquesOcupados;
  const porcentajeUso = Number(((bloquesOcupados / totalBloques) * 100).toFixed(1));

  const huecos = obtenerHuecosLibres(memoria.bloques);
  const mayorHuecoLibre = huecos.length > 0 ? Math.max(...huecos.map((h) => h.tamano)) : 0;

  // Índice de fragmentación externa: 0% si todo el espacio libre es un solo hueco contiguo
  const indiceFragmentacion =
    bloquesLibres > 0
      ? Number((((bloquesLibres - mayorHuecoLibre) / bloquesLibres) * 100).toFixed(1))
      : 0;

  return {
    algoritmo: memoria.algoritmo,
    mb_por_bloque: memoria.mb_por_bloque,
    total_bloques: totalBloques,
    total_mb: totalBloques * memoria.mb_por_bloque,
    bloques_ocupados: bloquesOcupados,
    bloques_libres: bloquesLibres,
    mb_ocupados: bloquesOcupados * memoria.mb_por_bloque,
    mb_libres: bloquesLibres * memoria.mb_por_bloque,
    porcentaje_uso: porcentajeUso,
    huecos_libres: huecos.length,
    mayor_hueco_libre: mayorHuecoLibre,
    indice_fragmentacion: indiceFragmentacion,
    segmentos: obtenerSegmentos(memoria.bloques),
    bloques: memoria.bloques,
  };
}
