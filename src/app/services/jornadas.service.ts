import { Injectable, computed, inject, signal } from '@angular/core';
import { Preferences } from '@capacitor/preferences';

import type { Jornada, Mascota, PlantillaJornada } from '../models';
import { hoyISO } from '../utils/fechas';
import { nuevoId } from '../utils/ids';

import { MascotasService } from './mascotas.service';
import { NotificacionesService } from './notificaciones.service';

const CLAVE_JORNADAS = 'huellitas.jornadas';

/**
 * Catálogo de campañas públicas habituales. No trae fechas ni puntos de vacunación: cambian en cada
 * ciudad y en cada jornada, y la app no tiene servidor para mantenerlos al día. El usuario completa la
 * fecha y el lugar que anunció su secretaría de salud.
 */
export const CATALOGO_JORNADAS: PlantillaJornada[] = [
  {
    id: 'antirrabica',
    nombre: 'Vacunación antirrábica gratuita',
    entidad: 'Secretaría de Salud',
    especies: ['perro', 'gato'],
    descripcion: 'Campaña pública contra la rabia para perros y gatos, en puntos fijos o móviles.',
  },
  {
    id: 'antirrabica-barrio',
    nombre: 'Jornada de vacunación en el barrio',
    entidad: 'Secretaría de Salud · alcaldía local',
    especies: ['perro', 'gato'],
    descripcion: 'Jornada casa a casa o en un parque del barrio, normalmente un fin de semana.',
  },
];

export interface ResultadoJornada {
  /** Mascotas a las que se agregó el evento. */
  agregadas: Mascota[];
  /** Mascotas que ya tenían esta jornada en su historial. */
  repetidas: Mascota[];
  /** Cuántas quedaron con aviso del día anterior (RF07). */
  conAviso: number;
}

/** Jornadas de vacunación guardadas por el usuario (RF09). */
@Injectable({ providedIn: 'root' })
export class JornadasService {
  private readonly datos = inject(MascotasService);
  private readonly notificaciones = inject(NotificacionesService);

  private readonly _jornadas = signal<Jornada[]>([]);
  private carga?: Promise<void>;

  readonly catalogo = CATALOGO_JORNADAS;
  /** Jornadas de hoy en adelante, de la más cercana a la más lejana. */
  readonly proximas = computed(() =>
    this._jornadas()
      .filter((j) => j.fecha >= hoyISO())
      .sort((a, b) => a.fecha.localeCompare(b.fecha)),
  );

  iniciar(): Promise<void> {
    this.carga ??= Preferences.get({ key: CLAVE_JORNADAS }).then(({ value }) => {
      try {
        const lista = JSON.parse(value ?? '[]') as unknown;
        this._jornadas.set(Array.isArray(lista) ? (lista as Jornada[]) : []);
      } catch {
        this._jornadas.set([]);
      }
    });
    return this.carga;
  }

  obtener(id: string): Jornada | undefined {
    return this._jornadas().find((j) => j.id === id);
  }

  async guardar(datos: Omit<Jornada, 'id'> & { id?: string }): Promise<Jornada> {
    await this.iniciar();
    const jornada: Jornada = {
      ...datos,
      id: datos.id ?? nuevoId(),
      nombre: datos.nombre.trim(),
      lugar: datos.lugar.trim(),
      entidad: datos.entidad.trim(),
      notas: datos.notas?.trim() || undefined,
    };
    this._jornadas.update((lista) => [...lista.filter((j) => j.id !== jornada.id), jornada]);
    await this.persistir();
    return jornada;
  }

  async eliminar(id: string): Promise<void> {
    this._jornadas.update((lista) => lista.filter((j) => j.id !== id));
    await this.persistir();
  }

  /** ¿Esta mascota ya tiene la jornada en su historial? */
  yaAgregada(jornadaId: string, mascotaId: string): boolean {
    return this.datos.eventos().some((e) => e.jornadaId === jornadaId && e.mascotaId === mascotaId);
  }

  /** Mascotas de las especies que se vacunan en la jornada. */
  mascotasPara(jornada: Jornada): Mascota[] {
    return this.datos.mascotas().filter((m) => jornada.especies.includes(m.especie));
  }

  /**
   * RF09 · Agrega la jornada a las mascotas elegidas: cada una recibe una vacuna con la fecha y el lugar
   * de la jornada y un recordatorio, con su aviso el día anterior si hay permiso de notificaciones (RF07).
   */
  async agregarAMascotas(jornada: Jornada, mascotaIds: string[]): Promise<ResultadoJornada> {
    const resultado: ResultadoJornada = { agregadas: [], repetidas: [], conAviso: 0 };
    const conRecordatorio = jornada.fecha > hoyISO();
    for (const mascotaId of mascotaIds) {
      const mascota = this.datos.obtenerMascota(mascotaId);
      if (!mascota) continue;
      if (this.yaAgregada(jornada.id, mascotaId)) {
        resultado.repetidas.push(mascota);
        continue;
      }
      const recordatorio = conRecordatorio ? { fecha: jornada.fecha } : undefined;
      const evento = await this.datos.agregarEvento({
        mascotaId,
        tipo: 'vacuna',
        fecha: jornada.fecha,
        notas: jornada.nombre,
        lugar: jornada.lugar,
        jornadaId: jornada.id,
        recordatorio,
      });
      resultado.agregadas.push(mascota);
      if (recordatorio) {
        const notificacionId = await this.notificaciones.programarRecordatorio(evento, mascota);
        if (notificacionId !== undefined) {
          await this.datos.actualizarEvento(evento.id, { recordatorio: { ...recordatorio, notificacionId } });
          resultado.conAviso++;
        }
      }
    }
    return resultado;
  }

  private async persistir(): Promise<void> {
    await Preferences.set({ key: CLAVE_JORNADAS, value: JSON.stringify(this._jornadas()) });
  }
}
