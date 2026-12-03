import { describe, expect, it } from 'vitest';

import type { EventoSalud, Mascota } from '../models';

import { COLUMNAS_CSV, csvAPerfil, leerCsv, perfilACsv } from './perfil-csv';

const toby: Mascota = {
  id: 'm1',
  nombre: 'Toby',
  especie: 'perro',
  raza: 'Criollo',
  sexo: 'macho',
  fechaNacimiento: '2023-10-31',
  fotoUrl: 'fotos/x.jpeg',
};

const eventos: EventoSalud[] = [
  {
    id: 'e2',
    mascotaId: 'm1',
    tipo: 'vacuna',
    fecha: '2025-11-24',
    notas: 'Antirrábica, lote "A-12"\nDra. Gómez',
    lugar: 'Clínica San Francisco; sede norte',
    recordatorio: { fecha: '2026-11-24', repetirCadaMeses: 12, notificacionId: 99 },
    fotoCarneUrl: 'fotos/c.jpeg',
  },
  { id: 'e1', mascotaId: 'm1', tipo: 'peso', fecha: '2025-10-01', pesoKg: 12.4 },
];

describe('Perfil en CSV (RF12)', () => {
  it('exporta la cabecera, la mascota y los eventos del más antiguo al más reciente', () => {
    const filas = leerCsv(perfilACsv(toby, eventos));
    expect(filas[0]).toEqual([...COLUMNAS_CSV]);
    expect(filas[1].slice(0, 6)).toEqual(['mascota', 'Toby', 'perro', 'Criollo', 'macho', '2023-10-31']);
    expect(filas[2][6]).toBe('peso');
    expect(filas[3][6]).toBe('vacuna');
  });

  it('ida y vuelta conserva los datos (sin fotos ni ids de notificación)', () => {
    const perfil = csvAPerfil(perfilACsv(toby, eventos));
    expect(perfil.mascota).toEqual({
      nombre: 'Toby',
      especie: 'perro',
      raza: 'Criollo',
      sexo: 'macho',
      fechaNacimiento: '2023-10-31',
    });
    expect(perfil.eventos).toEqual([
      { tipo: 'peso', fecha: '2025-10-01', pesoKg: 12.4, notas: undefined, lugar: undefined, recordatorio: undefined },
      {
        tipo: 'vacuna',
        fecha: '2025-11-24',
        notas: 'Antirrábica, lote "A-12"\nDra. Gómez',
        lugar: 'Clínica San Francisco; sede norte',
        pesoKg: undefined,
        recordatorio: { fecha: '2026-11-24', repetirCadaMeses: 12 },
      },
    ]);
  });

  it('acepta archivos guardados con punto y coma por Excel', () => {
    const csv = perfilACsv(toby, []).replace(/,/g, ';');
    expect(csvAPerfil(csv).mascota.nombre).toBe('Toby');
  });

  it('rechaza archivos que no son de Huellitas', () => {
    expect(() => csvAPerfil('nombre,edad\nToby,3\n')).toThrow('no es un perfil exportado por Huellitas');
  });

  it('rechaza datos no válidos con un mensaje claro', () => {
    const csv = perfilACsv(toby, eventos).replace('mascota,Toby,perro', 'mascota,Toby,dragon');
    expect(() => csvAPerfil(csv)).toThrow('Especie no válida');
    const peso = perfilACsv(toby, [{ id: 'x', mascotaId: 'm1', tipo: 'peso', fecha: '2025-01-01', pesoKg: 0 }]);
    expect(() => csvAPerfil(peso)).toThrow('Evento 1: el peso no es válido.');
  });
});

describe('BOM del CSV', () => {
  it('el archivo empieza con el BOM de UTF-8 y se lee igual sin él', () => {
    const csv = perfilACsv(toby, []);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csvAPerfil(csv.slice(1)).mascota.nombre).toBe('Toby');
  });
});
