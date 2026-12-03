import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  IonButton,
  IonButtons,
  IonCard,
  IonCardContent,
  IonChip,
  IonContent,
  IonFab,
  IonFabButton,
  IonHeader,
  IonIcon,
  IonItem,
  IonItemOption,
  IonItemOptions,
  IonItemSliding,
  IonLabel,
  IonList,
  IonRouterLink,
  IonTitle,
  IonToolbar,
  NavController,
} from '@ionic/angular';

import { AvatarComponent } from '../../components/avatar/avatar.component';
import type { Mascota } from '../../models';
import { ESPECIES, tituloEvento } from '../../models';
import { AvisosService } from '../../services/avisos.service';
import { DetalleEventoService } from '../../services/detalle-evento.service';
import { ExportarService } from '../../services/exportar.service';
import { MascotasService } from '../../services/mascotas.service';
import { NotificacionesService } from '../../services/notificaciones.service';
import type { ProximoRecordatorio } from '../../services/recordatorios.service';
import { RecordatoriosService } from '../../services/recordatorios.service';
import { cuandoTexto, edadTexto, hoyISO, patronFecha } from '../../utils/fechas';

/** P1 · Mis mascotas (RF02 listar/editar/eliminar, RF08 próximo recordatorio, RF12 importar CSV). */
@Component({
  selector: 'app-mis-mascotas',
  templateUrl: 'mis-mascotas.page.html',
  styleUrls: ['mis-mascotas.page.scss'],
  imports: [
    DatePipe,
    RouterLink,
    IonRouterLink,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonIcon,
    IonContent,
    IonCard,
    IonCardContent,
    IonList,
    IonItemSliding,
    IonItem,
    IonLabel,
    IonChip,
    IonItemOptions,
    IonItemOption,
    IonFab,
    IonFabButton,
    AvatarComponent,
  ],
})
export class MisMascotasPage {
  private readonly datos = inject(MascotasService);
  private readonly recordatorios = inject(RecordatoriosService);
  private readonly avisos = inject(AvisosService);
  private readonly exportador = inject(ExportarService);
  private readonly notificaciones = inject(NotificacionesService);
  private readonly detalleEvento = inject(DetalleEventoService);
  private readonly nav = inject(NavController);

  protected readonly mascotas = this.datos.mascotas;
  protected readonly errorCarga = this.datos.errorCarga;
  protected readonly cargandoEjemplo = signal(false);
  protected readonly proximo = computed(() => this.recordatorios.proximos()[0]);
  protected readonly estaSemana = computed(() => this.recordatorios.proximos().filter((r) => r.dias <= 7).length);
  protected readonly especies = ESPECIES;
  protected readonly titulo = tituloEvento;
  protected readonly edad = edadTexto;
  protected readonly cuando = cuandoTexto;
  protected readonly patron = patronFecha;

  protected proximoDe(id: string): ProximoRecordatorio | undefined {
    return this.recordatorios.proximoDe(id);
  }

  /** Bienvenida: carga a Toby, Mishi y Lola para conocer la app (útil en la demostración). */
  protected async probarEjemplo(): Promise<void> {
    if (this.cargandoEjemplo()) return;
    this.cargandoEjemplo.set(true);
    try {
      await this.datos.cargarDatosEjemplo();
      // Si ya hay permiso de notificaciones, los recordatorios de ejemplo reciben su aviso (RF07).
      void this.recordatorios.reprogramarRecurrentes();
      await this.avisos.mensaje('Listo: estas son mascotas de ejemplo. Puedes eliminarlas cuando quieras.', 'success');
    } finally {
      this.cargandoEjemplo.set(false);
    }
  }

  protected verRecordatorio(eventoId: string): Promise<void> {
    return this.detalleEvento.abrir(eventoId, { mostrarPerfil: true });
  }

  /** RF12 · Importar el perfil de una mascota desde un CSV exportado por Huellitas. */
  protected async importarCsv(): Promise<void> {
    let perfil;
    try {
      perfil = await this.exportador.leerPerfilCsv();
    } catch (error) {
      await this.avisos.alerta('No se pudo importar', (error as Error).message, [{ text: 'Entendido' }]);
      return;
    }
    if (!perfil) return;
    const { mascota, eventos } = perfil;
    const repetida = this.datos
      .mascotas()
      .some(
        (m) => m.nombre.toLowerCase() === mascota.nombre.toLowerCase() && m.fechaNacimiento === mascota.fechaNacimiento,
      );
    const ok = await this.avisos.confirmar(
      `¿Importar a ${mascota.nombre}?`,
      `${ESPECIES[mascota.especie]} · ${mascota.raza} con ${eventos.length} ${eventos.length === 1 ? 'evento' : 'eventos'} de salud. ` +
        (repetida ? `Ya tienes una mascota igual: se creará otra copia. ` : '') +
        'Las fotos no vienen en el archivo.',
      'Importar',
    );
    if (!ok) return;
    const hoy = hoyISO();
    if (eventos.some((e) => e.recordatorio && e.recordatorio.fecha > hoy)) await this.notificaciones.asegurarPermiso();
    try {
      const nueva = await this.exportador.importarPerfil(perfil);
      await this.avisos.mensaje(`Se importó a ${nueva.nombre}.`, 'success');
      await this.nav.navigateForward(['/mascota', nueva.id]);
    } catch (error) {
      console.error('[RF12] No se pudo importar', error);
      await this.avisos.mensaje('No se pudo guardar la mascota importada.', 'danger');
    }
  }

  protected async editar(mascota: Mascota, deslizable: IonItemSliding): Promise<void> {
    await deslizable.close();
    await this.nav.navigateForward(['/mascota', mascota.id, 'editar']);
  }

  protected async eliminar(mascota: Mascota, deslizable: IonItemSliding): Promise<void> {
    await deslizable.close();
    const ok = await this.avisos.confirmar(
      `¿Eliminar a ${mascota.nombre}?`,
      'Se borrarán su perfil, su historial de salud y sus recordatorios. Esta acción no se puede deshacer.',
    );
    if (!ok) return;
    await this.datos.eliminarMascota(mascota.id);
    await this.avisos.mensaje(`Se eliminó a ${mascota.nombre}.`);
  }
}
