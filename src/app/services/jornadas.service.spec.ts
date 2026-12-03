import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { EventoSalud, Jornada, Mascota } from '../models';

import { JornadasService } from './jornadas.service';
import type { DatosEvento } from './mascotas.service';
import { MascotasService } from './mascotas.service';
import { NotificacionesService, textoAviso } from './notificaciones.service';

vi.mock('@capacitor/preferences', () => ({
  Preferences: { get: vi.fn(async () => ({ value: null })), set: vi.fn(async () => undefined) },
}));

const mascota = (id: string, especie: Mascota['especie']): Mascota => ({
  id,
  nombre: id,
  especie,
  raza: 'Criollo',
  sexo: 'macho',
  fechaNacimiento: '2023-01-01',
});

class DatosFalsos {
  readonly mascotas = signal<Mascota[]>([mascota('Toby', 'perro'), mascota('Mishi', 'gato'), mascota('Kiwi', 'otro')]);
  readonly eventos = signal<EventoSalud[]>([]);
  obtenerMascota(id: string): Mascota | undefined {
    return this.mascotas().find((m) => m.id === id);
  }
  readonly agregarEvento = vi.fn(async (datos: DatosEvento) => {
    const nuevo: EventoSalud = { ...datos, id: `e${this.eventos().length + 1}` };
    this.eventos.update((lista) => [...lista, nuevo]);
    return nuevo;
  });
  readonly actualizarEvento = vi.fn(async (id: string, cambios: Partial<DatosEvento>) => {
    const editado = { ...this.eventos().find((e) => e.id === id)!, ...cambios, id };
    this.eventos.update((lista) => lista.map((e) => (e.id === id ? editado : e)));
    return editado;
  });
}

describe('JornadasService (RF09)', () => {
  let servicio: JornadasService;
  let datos: DatosFalsos;
  const notificaciones = { programarRecordatorio: vi.fn(async () => 42) };

  const jornada: Jornada = {
    id: 'j1',
    nombre: 'Vacunación antirrábica gratuita',
    fecha: '2026-12-12',
    lugar: 'Parque principal',
    entidad: 'Secretaría de Salud',
    especies: ['perro', 'gato'],
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 3, 10, 0));
    datos = new DatosFalsos();
    notificaciones.programarRecordatorio.mockClear();
    TestBed.configureTestingModule({
      providers: [
        { provide: MascotasService, useValue: datos },
        { provide: NotificacionesService, useValue: notificaciones },
      ],
    });
    servicio = TestBed.inject(JornadasService);
  });

  afterEach(() => vi.useRealTimers());

  it('solo propone las mascotas de las especies de la jornada', () => {
    expect(servicio.mascotasPara(jornada).map((m) => m.id)).toEqual(['Toby', 'Mishi']);
  });

  it('agrega una vacuna con fecha, lugar y recordatorio a cada mascota elegida', async () => {
    const r = await servicio.agregarAMascotas(jornada, ['Toby', 'Mishi']);
    expect(r.agregadas.map((m) => m.id)).toEqual(['Toby', 'Mishi']);
    expect(r.conAviso).toBe(2);
    expect(datos.eventos().map((e) => [e.mascotaId, e.tipo, e.fecha, e.lugar, e.jornadaId, e.recordatorio])).toEqual([
      ['Toby', 'vacuna', '2026-12-12', 'Parque principal', 'j1', { fecha: '2026-12-12', notificacionId: 42 }],
      ['Mishi', 'vacuna', '2026-12-12', 'Parque principal', 'j1', { fecha: '2026-12-12', notificacionId: 42 }],
    ]);
  });

  it('no duplica la jornada en una mascota que ya la tiene', async () => {
    await servicio.agregarAMascotas(jornada, ['Toby']);
    const r = await servicio.agregarAMascotas(jornada, ['Toby', 'Mishi']);
    expect(r.repetidas.map((m) => m.id)).toEqual(['Toby']);
    expect(r.agregadas.map((m) => m.id)).toEqual(['Mishi']);
    expect(datos.eventos()).toHaveLength(2);
  });

  it('una jornada de hoy se registra sin recordatorio', async () => {
    await servicio.agregarAMascotas({ ...jornada, fecha: '2026-12-03' }, ['Toby']);
    expect(datos.eventos()[0].recordatorio).toBeUndefined();
    expect(notificaciones.programarRecordatorio).not.toHaveBeenCalled();
  });

  it('las próximas jornadas excluyen las pasadas y van en orden', async () => {
    await servicio.guardar({ ...jornada, id: 'a', fecha: '2026-12-20' });
    await servicio.guardar({ ...jornada, id: 'b', fecha: '2026-11-20' });
    await servicio.guardar({ ...jornada, id: 'c', fecha: '2026-12-05' });
    expect(servicio.proximas().map((j) => j.id)).toEqual(['c', 'a']);
  });

  it('el aviso incluye el lugar de la jornada', () => {
    expect(textoAviso({ tipo: 'vacuna', notas: jornada.nombre, lugar: jornada.lugar }, { nombre: 'Toby' })).toEqual({
      titulo: 'Mañana: Vacuna de Toby',
      cuerpo: 'Vacunación antirrábica gratuita · Parque principal. Toca para ver el perfil de Toby.',
    });
  });
});
