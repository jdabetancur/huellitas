import type { Especie } from './mascota.model';

/**
 * Jornada de vacunación de una secretaría de salud (RF09).
 * El usuario la guarda una vez (desde el catálogo o desde cero) y luego la agrega con un toque
 * a una o varias mascotas: cada una recibe un evento de tipo 'vacuna' con la fecha y el lugar.
 */
export interface Jornada {
  id: string;
  nombre: string;
  /** Fecha de la jornada ('YYYY-MM-DD'). */
  fecha: string;
  /** Punto de vacunación, p. ej. «Parque principal de Suba». */
  lugar: string;
  /** Quién la organiza, p. ej. «Secretaría de Salud». */
  entidad: string;
  /** Especies que se vacunan en la jornada. */
  especies: Especie[];
  notas?: string;
  /** Id de la plantilla del catálogo de la que salió, si aplica. */
  plantillaId?: string;
}

/** Campaña conocida que el usuario usa como base: trae nombre, entidad y especies, pero no fecha ni lugar. */
export interface PlantillaJornada {
  id: string;
  nombre: string;
  entidad: string;
  especies: Especie[];
  descripcion: string;
}
