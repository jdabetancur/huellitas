/**
 * RF12 · Perfil de una mascota en CSV (exportar e importar).
 *
 * Formato: UTF-8 con BOM (para que Excel muestre bien las tildes), separado por comas y con esta cabecera.
 * La primera fila de datos es la mascota (`registro = mascota`); las siguientes, sus eventos de salud
 * (`registro = evento`). Las fotos no viajan en el CSV (son archivos del celular).
 */
import type { EventoSalud, Especie, Mascota, Sexo, TipoEvento } from '../models';

export const COLUMNAS_CSV = [
  'registro',
  'nombre',
  'especie',
  'raza',
  'sexo',
  'fecha_nacimiento',
  'tipo',
  'fecha',
  'notas',
  'lugar',
  'peso_kg',
  'recordatorio_fecha',
  'repetir_cada_meses',
] as const;

type Columna = (typeof COLUMNAS_CSV)[number];
type Fila = Record<Columna, string>;

export type DatosMascotaCsv = Omit<Mascota, 'id' | 'fotoUrl'>;
export type DatosEventoCsv = Omit<EventoSalud, 'id' | 'mascotaId' | 'fotoCarneUrl' | 'jornadaId' | 'origenPlantilla'>;

export interface PerfilCsv {
  mascota: DatosMascotaCsv;
  eventos: DatosEventoCsv[];
}

const ESPECIES: Especie[] = ['perro', 'gato', 'otro'];
const SEXOS: Sexo[] = ['macho', 'hembra'];
const TIPOS: TipoEvento[] = ['vacuna', 'desparasitacion', 'cita', 'peso'];
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
/** Marca de orden de bytes de UTF-8: le indica a Excel que el archivo es UTF-8. */
const BOM = String.fromCharCode(0xfeff);

function celda(valor: string | number | undefined): string {
  const texto = valor === undefined ? '' : String(valor);
  return /[",;\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

/** Convierte la mascota y sus eventos (del más antiguo al más reciente) en el texto del CSV. */
export function perfilACsv(mascota: Mascota, eventos: EventoSalud[]): string {
  const filas: (string | number | undefined)[][] = [
    [...COLUMNAS_CSV],
    ['mascota', mascota.nombre, mascota.especie, mascota.raza, mascota.sexo, mascota.fechaNacimiento],
  ];
  for (const e of [...eventos].sort((a, b) => a.fecha.localeCompare(b.fecha))) {
    filas.push([
      'evento',
      '',
      '',
      '',
      '',
      '',
      e.tipo,
      e.fecha,
      e.notas,
      e.lugar,
      e.pesoKg,
      e.recordatorio?.fecha,
      e.recordatorio?.repetirCadaMeses,
    ]);
  }
  return BOM + filas.map((f) => f.map(celda).join(',')).join('\r\n') + '\r\n';
}

/** Separa el texto CSV en filas y celdas (admite comillas, comas y saltos de línea dentro de una celda). */
export function leerCsv(texto: string): string[][] {
  const filas: string[][] = [];
  let fila: string[] = [];
  let actual = '';
  let entreComillas = false;
  const t = texto.startsWith(BOM) ? texto.slice(1) : texto;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (entreComillas) {
      if (c === '"' && t[i + 1] === '"') {
        actual += '"';
        i++;
      } else if (c === '"') {
        entreComillas = false;
      } else {
        actual += c;
      }
    } else if (c === '"') {
      entreComillas = true;
    } else if (c === ',' || c === ';') {
      fila.push(actual);
      actual = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      fila.push(actual);
      if (fila.some((v) => v.trim() !== '')) filas.push(fila);
      fila = [];
      actual = '';
    } else {
      actual += c;
    }
  }
  fila.push(actual);
  if (fila.some((v) => v.trim() !== '')) filas.push(fila);
  return filas;
}

/**
 * Lee un CSV exportado por Huellitas. Si el archivo no tiene el formato esperado, lanza un Error con un
 * mensaje en español que se le puede mostrar al usuario.
 */
export function csvAPerfil(texto: string): PerfilCsv {
  const filas = leerCsv(texto);
  if (filas.length < 2) throw new Error('El archivo está vacío o no tiene datos de una mascota.');
  const cabecera = filas[0].map((c) => c.trim().toLowerCase());
  const faltantes = COLUMNAS_CSV.filter((c) => !cabecera.includes(c));
  if (faltantes.length) {
    throw new Error('Este archivo no es un perfil exportado por Huellitas (faltan columnas).');
  }
  const registros: Fila[] = filas.slice(1).map((valores) => {
    const fila = {} as Fila;
    COLUMNAS_CSV.forEach((col) => (fila[col] = (valores[cabecera.indexOf(col)] ?? '').trim()));
    return fila;
  });

  const filaMascota = registros.find((r) => r.registro === 'mascota');
  if (!filaMascota) throw new Error('El archivo no tiene la fila de la mascota.');
  const especie = filaMascota.especie as Especie;
  const sexo = filaMascota.sexo as Sexo;
  if (!filaMascota.nombre) throw new Error('La mascota del archivo no tiene nombre.');
  if (!ESPECIES.includes(especie)) throw new Error(`Especie no válida: «${filaMascota.especie}».`);
  if (!SEXOS.includes(sexo)) throw new Error(`Sexo no válido: «${filaMascota.sexo}».`);
  if (!FECHA.test(filaMascota.fecha_nacimiento)) throw new Error('La fecha de nacimiento no es válida.');

  const eventos: DatosEventoCsv[] = registros
    .filter((r) => r.registro === 'evento')
    .map((r, i) => {
      const n = i + 1;
      const tipo = r.tipo as TipoEvento;
      if (!TIPOS.includes(tipo)) throw new Error(`Evento ${n}: tipo no válido «${r.tipo}».`);
      if (!FECHA.test(r.fecha)) throw new Error(`Evento ${n}: la fecha no es válida.`);
      const peso = r.peso_kg ? Number(r.peso_kg.replace(',', '.')) : undefined;
      if (tipo === 'peso' && !(peso && peso > 0)) throw new Error(`Evento ${n}: el peso no es válido.`);
      const repetir = r.repetir_cada_meses ? Number(r.repetir_cada_meses) : undefined;
      if (r.recordatorio_fecha && !FECHA.test(r.recordatorio_fecha)) {
        throw new Error(`Evento ${n}: la fecha del recordatorio no es válida.`);
      }
      return {
        tipo,
        fecha: r.fecha,
        notas: r.notas || undefined,
        lugar: r.lugar || undefined,
        pesoKg: tipo === 'peso' ? peso : undefined,
        recordatorio: r.recordatorio_fecha
          ? { fecha: r.recordatorio_fecha, repetirCadaMeses: repetir && repetir > 0 ? repetir : undefined }
          : undefined,
      };
    });

  return {
    mascota: {
      nombre: filaMascota.nombre,
      especie,
      raza: filaMascota.raza || 'Sin raza',
      sexo,
      fechaNacimiento: filaMascota.fecha_nacimiento,
    },
    eventos,
  };
}
