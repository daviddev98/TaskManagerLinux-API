// Simulación de Sistema de Archivos estilo FAT (File Allocation Table)

export const TOTAL_BLOQUES_FAT = 32;
export const EOF = -1;
export const BLOQUE_CORRUPTO = -2;

export function crearSistemaArchivosInicial() {
  return {
    total_bloques: TOTAL_BLOQUES_FAT,
    // null = libre, -1 = EOF, 0..31 = siguiente bloque, -2 = puntero roto/corrupto
    tabla_fat: Array(TOTAL_BLOQUES_FAT).fill(null),
    archivos: [],
    siguiente_id: 1,
  };
}

/**
 * Recorre la cadena de bloques de un archivo desde `bloque_inicial` en la tabla FAT.
 * Detecta cadenas rotas (puntero a libre/inválido/fuera de rango) y bucles (ciclos).
 */
export function analizarCadenaArchivo(tablaFat, archivo) {
  const cadena = [];
  const visitados = new Set();
  let actual = archivo.bloque_inicial;
  let estado = 'Saludable';
  let detalle_error = null;
  let bloque_bucle = null;

  // Caso base: bloque inicial inválido
  if (actual === null || actual === undefined || actual < 0 || actual >= tablaFat.length) {
    return {
      cadena: [],
      estado: 'Cadena rota',
      detalle_error: `El bloque inicial (${actual}) está fuera de rango o es inválido.`,
      bloque_bucle: null,
    };
  }

  let pasos = 0;
  const maxPasos = tablaFat.length + 2;

  while (pasos < maxPasos) {
    pasos++;

    if (visitados.has(actual)) {
      estado = 'Bucle detectado';
      bloque_bucle = actual;
      detalle_error = `Ciclo infinito en la tabla FAT: la cadena vuelve al bloque ${actual}.`;
      cadena.push(actual);
      break;
    }

    const siguiente = tablaFat[actual];

    if (siguiente === null || siguiente === undefined) {
      cadena.push(actual);
      estado = 'Cadena rota';
      detalle_error = `El bloque ${actual} está marcado como libre (null) en la tabla FAT sin terminar en EOF.`;
      break;
    }

    visitados.add(actual);
    cadena.push(actual);

    if (siguiente === EOF) {
      break;
    }

    if (
      siguiente === BLOQUE_CORRUPTO ||
      !Number.isInteger(siguiente) ||
      siguiente < 0 ||
      siguiente >= tablaFat.length
    ) {
      estado = 'Cadena rota';
      detalle_error = `El bloque ${actual} apunta a un bloque inválido (${siguiente}).`;
      break;
    }

    actual = siguiente;
  }

  return {
    cadena,
    estado,
    detalle_error,
    bloque_bucle,
  };
}

/**
 * Crea un archivo en la tabla FAT asignando `numBloques` libres y enlazándolos.
 */
export function crearArchivoFAT(fsState, { nombre, bloques = 3, indicesPersonalizados = null }) {
  const cantidad = Number(bloques);
  if (!nombre || !nombre.trim()) {
    return { ok: false, error: 'El nombre del archivo es requerido.' };
  }

  let seleccionados = [];
  if (Array.isArray(indicesPersonalizados) && indicesPersonalizados.length > 0) {
    for (const idx of indicesPersonalizados) {
      if (idx < 0 || idx >= fsState.total_bloques || fsState.tabla_fat[idx] !== null) {
        return { ok: false, error: `El bloque ${idx} no está disponible.` };
      }
    }
    seleccionados = indicesPersonalizados;
  } else {
    if (!Number.isInteger(cantidad) || cantidad <= 0) {
      return { ok: false, error: 'La cantidad de bloques debe ser un entero positivo.' };
    }
    for (let i = 0; i < fsState.total_bloques && seleccionados.length < cantidad; i++) {
      if (fsState.tabla_fat[i] === null) {
        seleccionados.push(i);
      }
    }
    if (seleccionados.length < cantidad) {
      return { ok: false, error: `Espacio insuficiente en disco FAT. Disponibles: ${seleccionados.length} bloques.` };
    }
  }

  // Enlazar los bloques en la tabla FAT
  for (let i = 0; i < seleccionados.length; i++) {
    const actual = seleccionados[i];
    const siguiente = i < seleccionados.length - 1 ? seleccionados[i + 1] : EOF;
    fsState.tabla_fat[actual] = siguiente;
  }

  const archivo = {
    id: fsState.siguiente_id++,
    nombre: nombre.trim(),
    bloque_inicial: seleccionados[0],
    tamano_bloques: seleccionados.length,
    bloques_originales: [...seleccionados],
    creado_en: new Date().toISOString(),
  };

  fsState.archivos.push(archivo);

  return { ok: true, archivo };
}

/**
 * Elimina un archivo y libera sus bloques en la tabla FAT.
 */
export function eliminarArchivoFAT(fsState, id) {
  const index = fsState.archivos.findIndex((a) => a.id === id);
  if (index === -1) return { ok: false, error: 'Archivo no encontrado.' };

  const archivo = fsState.archivos[index];
  const analisis = analizarCadenaArchivo(fsState.tabla_fat, archivo);
  const bloquesALiberar = new Set([...(archivo.bloques_originales || []), ...analisis.cadena]);

  for (const b of bloquesALiberar) {
    if (b >= 0 && b < fsState.total_bloques) {
      fsState.tabla_fat[b] = null;
    }
  }

  fsState.archivos.splice(index, 1);
  return { ok: true };
}

/**
 * Corrompe deliberadamente la cadena de bloques de un archivo (para la demo).
 * tipo: 'bucle' | 'rota'
 */
export function corromperArchivoFAT(fsState, id, tipo = 'rota') {
  const archivo = fsState.archivos.find((a) => a.id === id);
  if (!archivo) return { ok: false, error: 'Archivo no encontrado.' };

  // Primero asegurar que tenemos sus bloques base
  const bloques = archivo.bloques_originales?.length
    ? archivo.bloques_originales
    : analizarCadenaArchivo(fsState.tabla_fat, archivo).cadena;

  if (bloques.length === 0) {
    return { ok: false, error: 'El archivo no tiene bloques válidos para corromper.' };
  }

  if (tipo === 'bucle') {
    // Hacer que el último bloque apunte de vuelta al primero (o al penúltimo si hay >=2)
    const ultimo = bloques[bloques.length - 1];
    const destino = bloques.length > 1 ? bloques[0] : ultimo;
    fsState.tabla_fat[ultimo] = destino;
    return {
      ok: true,
      mensaje: `Bucle inyectado en ${archivo.nombre}: bloque ${ultimo} → bloque ${destino}.`,
    };
  } else {
    // Cadena rota: hacer que un bloque intermedio o final apunte a BLOQUE_CORRUPTO (-2) o dejar un bloque libre en medio
    const objetivo = bloques.length > 1 ? bloques[Math.floor(bloques.length / 2) - 1] : bloques[0];
    fsState.tabla_fat[objetivo] = BLOQUE_CORRUPTO;
    return {
      ok: true,
      mensaje: `Cadena rota inyectada en ${archivo.nombre}: bloque ${objetivo} apunta a dirección corrupta (${BLOQUE_CORRUPTO}).`,
    };
  }
}

/**
 * Repara la cadena FAT de un archivo usando sus bloques originales registrados.
 */
export function repararArchivoFAT(fsState, id) {
  const archivo = fsState.archivos.find((a) => a.id === id);
  if (!archivo) return { ok: false, error: 'Archivo no encontrado.' };

  const bloques = archivo.bloques_originales;
  if (!bloques || bloques.length === 0) {
    return { ok: false, error: 'No se pueden recuperar los bloques originales del archivo.' };
  }

  archivo.bloque_inicial = bloques[0];
  for (let i = 0; i < bloques.length; i++) {
    fsState.tabla_fat[bloques[i]] = i < bloques.length - 1 ? bloques[i + 1] : EOF;
  }

  return { ok: true, mensaje: `Archivo ${archivo.nombre} reparado correctamente.` };
}

/**
 * Genera el reporte completo del sistema de archivos FAT para GET /archivos.
 */
export function obtenerEstadoArchivos(fsState) {
  // Mapa auxiliar para saber a qué archivo pertenece cada bloque
  const propietarioPorBloque = Array(fsState.total_bloques).fill(null);

  const archivosAnalizados = fsState.archivos.map((archivo) => {
    const analisis = analizarCadenaArchivo(fsState.tabla_fat, archivo);
    for (const b of archivo.bloques_originales || []) {
      if (b >= 0 && b < fsState.total_bloques) {
        propietarioPorBloque[b] = archivo.nombre;
      }
    }
    return {
      id: archivo.id,
      nombre: archivo.nombre,
      bloque_inicial: archivo.bloque_inicial,
      tamano_bloques: archivo.tamano_bloques,
      cadena: analisis.cadena,
      estado: analisis.estado,
      detalle_error: analisis.detalle_error,
      bloque_bucle: analisis.bloque_bucle,
      creado_en: archivo.creado_en,
    };
  });

  const tablaDetallada = fsState.tabla_fat.map((siguiente, indice) => {
    let tipo = 'libre';
    if (siguiente === EOF) tipo = 'eof';
    else if (siguiente === BLOQUE_CORRUPTO) tipo = 'corrupto';
    else if (siguiente !== null) tipo = 'enlace';

    return {
      bloque: indice,
      siguiente,
      tipo,
      archivo: propietarioPorBloque[indice],
    };
  });

  const bloquesUsados = fsState.tabla_fat.filter((v) => v !== null).length;

  return {
    total_bloques: fsState.total_bloques,
    bloques_usados: bloquesUsados,
    bloques_libres: fsState.total_bloques - bloquesUsados,
    archivos: archivosAnalizados,
    tabla_fat: tablaDetallada,
  };
}
