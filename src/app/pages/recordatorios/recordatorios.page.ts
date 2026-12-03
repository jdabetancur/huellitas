import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import {
  ActionSheetController,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonItem,
  IonLabel,
  IonList,
  IonTitle,
  IonToolbar,
  ModalController,
  NavController,
} from '@ionic/angular';

import { JornadasComponent } from '../../components/jornadas/jornadas.component';
import { OPCIONES_REPETIR, TIPOS_EVENTO, tituloEvento } from '../../models';
import { AvisosService } from '../../services/avisos.service';
import { DetalleEventoService } from '../../services/detalle-evento.service';
import { JornadasService } from '../../services/jornadas.service';
import { MascotasService } from '../../services/mascotas.service';
import type { ProximoRecordatorio } from '../../services/recordatorios.service';
import { RecordatoriosService } from '../../services/recordatorios.service';
import { cuandoTexto } from '../../utils/fechas';

/**
 * P5 · Recordatorios de todas las mascotas (RF06, RF07, RF08) y jornadas de vacunación (RF09).
 */
@Component({
  selector: 'app-recordatorios',
  templateUrl: 'recordatorios.page.html',
  styleUrls: ['recordatorios.page.scss'],
  imports: [
    DatePipe,
    NgTemplateOutlet,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonIcon,
    IonContent,
    IonList,
    IonItem,
    IonLabel,
  ],
})
export class RecordatoriosPage {
  private readonly datos = inject(MascotasService);
  private readonly recordatorios = inject(RecordatoriosService);
  private readonly avisos = inject(AvisosService);
  private readonly detalleEvento = inject(DetalleEventoService);
  private readonly hojaAcciones = inject(ActionSheetController);
  private readonly nav = inject(NavController);
  private readonly modales = inject(ModalController);
  private readonly jornadas = inject(JornadasService);
  protected readonly textoJornadas = computed(() => {
    const n = this.jornadas.proximas().length;
    const base = 'Campañas gratuitas de la secretaría de salud';
    return n ? `${n} ${n === 1 ? 'jornada próxima' : 'jornadas próximas'} · ${base}` : base;
  });

  protected readonly hoy = new Date();
  protected readonly vencidos = this.recordatorios.vencidos;
  protected readonly estaSemana = computed(() => this.recordatorios.proximos().filter((r) => r.dias <= 7));
  protected readonly masAdelante = computed(() => this.recordatorios.proximos().filter((r) => r.dias > 7));
  protected readonly tipos = TIPOS_EVENTO;
  protected readonly titulo = tituloEvento;
  protected readonly cuando = cuandoTexto;

  protected repeticion(r: ProximoRecordatorio): string {
    const meses = r.evento.recordatorio?.repetirCadaMeses;
    return OPCIONES_REPETIR.find((o) => o.meses === meses && meses)?.etiqueta ?? 'Una vez';
  }

  /** "+" del encabezado: elegir la mascota y abrir P3 Nuevo evento. */
  protected async nuevoRecordatorio(): Promise<void> {
    const mascotas = this.datos.mascotas();
    if (!mascotas.length) {
      await this.avisos.mensaje('Primero registra una mascota.');
      return;
    }
    const hoja = await this.hojaAcciones.create({
      header: '¿Para qué mascota?',
      buttons: [
        ...mascotas.map((m) => ({ text: m.nombre, icon: 'paw', data: m.id })),
        { text: 'Cancelar', role: 'cancel' },
      ],
    });
    await hoja.present();
    const { data } = await hoja.onDidDismiss<string>();
    if (data) await this.nav.navigateForward(['/mascota', data, 'evento', 'nuevo']);
  }

  /** Muestra la información del recordatorio, con las opciones de editarlo, eliminarlo o ver el perfil. */
  protected verRecordatorio(r: ProximoRecordatorio): Promise<void> {
    return this.detalleEvento.abrir(r.evento.id, { mostrarPerfil: true, fechaRecordatorio: r.fecha });
  }

  /** RF09 · Jornadas de vacunación de la secretaría de salud. */
  protected async verJornadas(): Promise<void> {
    const modal = await this.modales.create({ component: JornadasComponent });
    await modal.present();
  }
}
