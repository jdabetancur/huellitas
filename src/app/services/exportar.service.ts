import { formatDate } from '@angular/common';
import { Injectable, LOCALE_ID, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

import type { EventoSalud, Mascota, TipoEvento } from '../models';
import { ESPECIES, OPCIONES_REPETIR, SEXOS } from '../models';
import { edadTexto, hoyISO } from '../utils/fechas';
import type { PerfilCsv } from '../utils/perfil-csv';
import { csvAPerfil, perfilACsv } from '../utils/perfil-csv';

import { FotoService } from './foto.service';
import { MascotasService } from './mascotas.service';
import { NotificacionesService } from './notificaciones.service';
import { RecordatoriosService } from './recordatorios.service';

const VERDE: [number, number, number] = [31, 138, 122];
const TEXTO: [number, number, number] = [30, 43, 47];
const GRIS: [number, number, number] = [107, 122, 127];

/** Exportaciones de la app: historial en PDF (RF11) y perfil en CSV para respaldarlo o pasarlo a otro celular (RF12). */
@Injectable({ providedIn: 'root' })
export class ExportarService {
  private readonly datos = inject(MascotasService);
  private readonly recordatorios = inject(RecordatoriosService);
  private readonly fotos = inject(FotoService);
  private readonly notificaciones = inject(NotificacionesService);
  private readonly locale = inject(LOCALE_ID);

  /**
   * RF11 · Genera el historial de salud de la mascota en PDF y abre el menú de compartir del celular
   * (WhatsApp, correo, Drive…) para enviárselo al veterinario. En el navegador lo descarga.
   */
  async exportarPdf(mascota: Mascota): Promise<void> {
    const base64 = await this.generarPdf(mascota);
    await this.compartir(this.nombreArchivo(mascota, 'pdf'), base64, 'application/pdf', {
      titulo: `Historial de salud de ${mascota.nombre}`,
      texto: `Historial de salud de ${mascota.nombre}, generado con Huellitas.`,
    });
  }

  /** RF12 · Exporta el perfil completo de la mascota (datos y eventos) en CSV y abre el menú de compartir. */
  async exportarCsv(mascota: Mascota): Promise<void> {
    const csv = perfilACsv(mascota, this.datos.listarEventos(mascota.id));
    await this.compartir(this.nombreArchivo(mascota, 'csv'), csv, 'text/csv', {
      titulo: `Perfil de ${mascota.nombre} (CSV)`,
      texto: `Respaldo del perfil de ${mascota.nombre} en Huellitas. Para restaurarlo: Mis mascotas › Importar.`,
      codificacion: 'utf8',
    });
  }

  /**
   * RF12 · Abre el selector de archivos y lee un perfil CSV. Devuelve undefined si el usuario cancela;
   * si el archivo no es válido, lanza un Error con un mensaje para mostrarle al usuario.
   */
  async leerPerfilCsv(): Promise<PerfilCsv | undefined> {
    const archivo = await this.elegirArchivo('.csv,text/csv,text/comma-separated-values,text/plain');
    if (!archivo) return undefined;
    if (archivo.size > 2_000_000) throw new Error('El archivo es demasiado grande para ser un perfil de Huellitas.');
    return csvAPerfil(await archivo.text());
  }

  /** RF12 · Crea la mascota y sus eventos a partir del CSV y programa los avisos de sus recordatorios futuros. */
  async importarPerfil(perfil: PerfilCsv): Promise<Mascota> {
    const mascota = await this.datos.crearMascota(perfil.mascota);
    const hoy = hoyISO();
    for (const datos of perfil.eventos) {
      const recordatorio = datos.recordatorio;
      const evento = await this.datos.agregarEvento({ ...datos, mascotaId: mascota.id });
      if (recordatorio && recordatorio.fecha > hoy) {
        const notificacionId = await this.notificaciones.programarRecordatorio(evento, mascota);
        if (notificacionId !== undefined) {
          await this.datos.actualizarEvento(evento.id, { recordatorio: { ...recordatorio, notificacionId } });
        }
      }
    }
    return mascota;
  }

  /** Construye el PDF y lo devuelve en base64 (sin el prefijo data:). */
  async generarPdf(mascota: Mascota): Promise<string> {
    // jsPDF se carga solo al exportar, para no pesar en el arranque de la app (RNF03).
    const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const ancho = doc.internal.pageSize.getWidth();
    const margen = 16;
    const fecha = (iso: string, patron = 'd MMM y'): string => formatDate(iso, patron, this.locale);

    // Encabezado
    doc.setFillColor(...VERDE);
    doc.rect(0, 0, ancho, 30, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(20);
    doc.text('Historial de salud', margen, 15);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text('Carné digital Huellitas', margen, 22);

    // Datos de la mascota (con su foto, si tiene)
    let y = 42;
    let x = margen;
    if (mascota.fotoUrl) {
      const foto = await this.fotos.base64De(mascota.fotoUrl);
      if (foto) {
        try {
          const imagen = `data:image/jpeg;base64,${foto}`;
          const { width, height } = doc.getImageProperties(imagen);
          // Cabe en un cuadro de 28 mm sin deformarse.
          const escala = 28 / Math.max(width, height);
          const w = width * escala;
          const h = height * escala;
          doc.addImage(imagen, 'JPEG', margen + (28 - w) / 2, 36 + (28 - h) / 2, w, h);
          x = margen + 34;
        } catch {
          // Si la imagen no se puede incrustar, el PDF sale sin foto.
        }
      }
    }
    const peso = this.datos.pesoActual(mascota.id);
    doc.setTextColor(...TEXTO);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.text(mascota.nombre, x, y);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    const lineas = [
      `${ESPECIES[mascota.especie]} · ${mascota.raza} · ${SEXOS[mascota.sexo]}`,
      `Nació el ${fecha(mascota.fechaNacimiento, "d 'de' MMMM 'de' y")} (${edadTexto(mascota.fechaNacimiento)})`,
      `Peso actual: ${peso !== undefined ? `${this.numero(peso)} kg` : 'sin registro'}`,
    ];
    lineas.forEach((l, i) => doc.text(l, x, y + 7 + i * 5.5));
    y = Math.max(y + 7 + lineas.length * 5.5, 68) + 4;

    const eventos = this.datos.listarEventos(mascota.id);
    const tabla = (titulo: string, cabecera: string[], filas: string[][], vacio: string): void => {
      if (y > 260) {
        doc.addPage();
        y = 20;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.setTextColor(...VERDE);
      doc.text(titulo, margen, y);
      y += 3;
      autoTable(doc, {
        startY: y,
        margin: { left: margen, right: margen, bottom: 20 },
        head: [cabecera],
        body: filas.length ? filas : [[{ content: vacio, colSpan: cabecera.length, styles: { textColor: GRIS } }]],
        theme: 'grid',
        styles: { font: 'helvetica', fontSize: 9.5, textColor: TEXTO, cellPadding: 2.2, lineColor: [230, 226, 218] },
        headStyles: { fillColor: [226, 242, 239], textColor: [23, 105, 93], fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [250, 249, 246] },
      });
      y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y) + 10;
    };
    const filasDe = (tipo: TipoEvento): string[][] =>
      eventos
        .filter((e) => e.tipo === tipo)
        .map((e) => [fecha(e.fecha), e.notas ?? '—', e.lugar ?? '—', this.repeticion(e)]);

    const proximos = this.recordatorios.proximos().filter((r) => r.mascota.id === mascota.id);
    tabla(
      'Próximos recordatorios',
      ['Fecha', 'Evento', 'Lugar', 'Repetición'],
      proximos.map((r) => [fecha(r.fecha), this.titulo(r.evento), r.evento.lugar ?? '—', this.repeticion(r.evento)]),
      'No hay recordatorios pendientes.',
    );
    tabla('Vacunas', ['Fecha', 'Vacuna', 'Lugar', 'Repetición'], filasDe('vacuna'), 'Sin vacunas registradas.');
    tabla(
      'Desparasitaciones',
      ['Fecha', 'Producto o notas', 'Lugar', 'Repetición'],
      filasDe('desparasitacion'),
      'Sin desparasitaciones registradas.',
    );
    tabla('Citas veterinarias', ['Fecha', 'Motivo', 'Lugar', 'Repetición'], filasDe('cita'), 'Sin citas registradas.');
    const pesos = this.datos.historialPeso(mascota.id);
    tabla(
      'Controles de peso',
      ['Fecha', 'Peso', 'Variación', 'Notas'],
      pesos.map((p, i) => {
        const anterior = pesos[i + 1]?.pesoKg;
        const dif =
          anterior !== undefined && p.pesoKg !== undefined ? Math.round((p.pesoKg - anterior) * 10) / 10 : undefined;
        return [
          fecha(p.fecha),
          `${this.numero(p.pesoKg ?? 0)} kg`,
          dif === undefined ? '—' : `${dif > 0 ? '+' : ''}${this.numero(dif)} kg`,
          p.notas ?? '—',
        ];
      }),
      'Sin controles de peso.',
    );

    // Pie de página en todas las hojas
    const paginas = doc.getNumberOfPages();
    const generado = fecha(hoyISO(), "d 'de' MMMM 'de' y");
    for (let i = 1; i <= paginas; i++) {
      doc.setPage(i);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(...GRIS);
      const alto = doc.internal.pageSize.getHeight();
      doc.text(
        `Generado con Huellitas el ${generado}. Datos registrados por el dueño de la mascota.`,
        margen,
        alto - 10,
      );
      doc.text(`Página ${i} de ${paginas}`, ancho - margen, alto - 10, { align: 'right' });
    }
    return doc.output('datauristring').split(',')[1];
  }

  /**
   * Guarda el archivo en la caché y abre el menú de compartir (Android/iOS), o lo descarga (navegador).
   * `contenido` va en base64, salvo que `codificacion` sea 'utf8' (texto plano, como el CSV).
   */
  async compartir(
    nombre: string,
    contenido: string,
    mime: string,
    opciones: { titulo: string; texto: string; codificacion?: 'base64' | 'utf8' },
  ): Promise<void> {
    if (!Capacitor.isNativePlatform()) {
      const blob =
        opciones.codificacion === 'utf8'
          ? new Blob([contenido], { type: mime })
          : new Blob([Uint8Array.from(atob(contenido), (c) => c.charCodeAt(0))], { type: mime });
      const url = URL.createObjectURL(blob);
      const enlace = document.createElement('a');
      enlace.href = url;
      enlace.download = nombre;
      enlace.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      return;
    }
    const { uri } = await Filesystem.writeFile({
      path: `exportes/${nombre}`,
      data: contenido,
      directory: Directory.Cache,
      recursive: true,
      encoding: opciones.codificacion === 'utf8' ? Encoding.UTF8 : undefined,
    });
    try {
      await Share.share({ title: opciones.titulo, text: opciones.texto, files: [uri], dialogTitle: opciones.titulo });
    } catch (error) {
      // Cerrar el menú de compartir sin elegir una app no es un error.
      if (!/cancel/i.test(String((error as Error)?.message ?? error))) throw error;
    }
  }

  /** Selector de archivos del sistema (funciona en Android, iOS y el navegador). */
  private elegirArchivo(accept: string): Promise<File | undefined> {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = accept;
      input.addEventListener('change', () => resolve(input.files?.[0] ?? undefined), { once: true });
      input.addEventListener('cancel', () => resolve(undefined), { once: true });
      input.click();
    });
  }

  nombreArchivo(mascota: Mascota, extension: string): string {
    const limpio = mascota.nombre
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    return `Huellitas-${limpio || 'mascota'}-${hoyISO()}.${extension}`;
  }

  private titulo(evento: EventoSalud): string {
    const tipo = { vacuna: 'Vacuna', desparasitacion: 'Desparasitación', cita: 'Cita', peso: 'Peso' }[evento.tipo];
    return evento.notas ? `${tipo}: ${evento.notas}` : tipo;
  }

  private repeticion(evento: EventoSalud): string {
    const meses = evento.recordatorio?.repetirCadaMeses;
    if (!evento.recordatorio) return '—';
    return OPCIONES_REPETIR.find((o) => o.meses === meses && meses)?.etiqueta ?? 'Una vez';
  }

  private numero(valor: number): string {
    return valor.toLocaleString('es-CO', { maximumFractionDigits: 1 });
  }
}
