import { DatePipe } from '@angular/common';
import { Component, Input, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  AlertController,
  IonButton,
  IonButtons,
  IonCheckbox,
  IonContent,
  IonHeader,
  IonIcon,
  IonInput,
  IonTextarea,
  IonTitle,
  IonToolbar,
  ModalController,
} from '@ionic/angular';

import type { Especie, Jornada, PlantillaJornada } from '../../models';
import { ESPECIES } from '../../models';
import { AvisosService } from '../../services/avisos.service';
import { JornadasService } from '../../services/jornadas.service';
import { MascotasService } from '../../services/mascotas.service';
import { NotificacionesService } from '../../services/notificaciones.service';
import { hoyISO, patronFecha } from '../../utils/fechas';
import { textoRequerido } from '../../utils/validadores';

/**
 * RF09 · Jornadas de vacunación de la secretaría de salud.
 * - Desde Recordatorios (P5): ver, crear y agregar jornadas a varias mascotas a la vez.
 * - Desde Nuevo evento (P3), con `mascotaId`: elegir una jornada para esa mascota; la hoja se cierra
 *   devolviendo la jornada y P3 llena el formulario.
 */
@Component({
  selector: 'app-jornadas',
  imports: [
    DatePipe,
    ReactiveFormsModule,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonContent,
    IonIcon,
    IonInput,
    IonTextarea,
    IonCheckbox,
  ],
  templateUrl: 'jornadas.component.html',
  styleUrls: ['jornadas.component.scss'],
})
export class JornadasComponent {
  private readonly jornadas = inject(JornadasService);
  private readonly datos = inject(MascotasService);
  private readonly notificaciones = inject(NotificacionesService);
  private readonly avisos = inject(AvisosService);
  private readonly alertas = inject(AlertController);
  private readonly controladorModal = inject(ModalController);

  /** Si viene de Nuevo evento: la mascota para la que se elige la jornada. */
  @Input() mascotaId?: string;

  protected readonly proximas = this.jornadas.proximas;
  protected readonly catalogo = this.jornadas.catalogo;
  protected readonly especies = Object.entries(ESPECIES) as [Especie, string][];
  protected readonly hoy = hoyISO();
  protected readonly patron = patronFecha;
  protected readonly creando = signal(false);
  protected readonly guardando = signal(false);
  protected readonly intentoGuardar = signal(false);
  private plantilla?: PlantillaJornada;

  protected readonly mascota = computed(() => (this.mascotaId ? this.datos.obtenerMascota(this.mascotaId) : undefined));

  protected readonly form = inject(FormBuilder).nonNullable.group({
    nombre: ['', [textoRequerido, Validators.maxLength(80)]],
    fecha: ['', Validators.required],
    lugar: ['', [textoRequerido, Validators.maxLength(120)]],
    entidad: ['Secretaría de Salud', [textoRequerido, Validators.maxLength(80)]],
    perro: [true],
    gato: [true],
    otro: [false],
    notas: ['', Validators.maxLength(200)],
  });

  protected nueva(plantilla?: PlantillaJornada): void {
    this.plantilla = plantilla;
    this.intentoGuardar.set(false);
    this.form.reset({
      nombre: plantilla?.nombre ?? '',
      fecha: '',
      lugar: '',
      entidad: plantilla?.entidad ?? 'Secretaría de Salud',
      perro: plantilla ? plantilla.especies.includes('perro') : true,
      gato: plantilla ? plantilla.especies.includes('gato') : true,
      otro: plantilla ? plantilla.especies.includes('otro') : false,
      notas: '',
    });
    this.creando.set(true);
  }

  protected cancelarNueva(): void {
    this.creando.set(false);
  }

  protected error(campo: 'nombre' | 'fecha' | 'lugar' | 'entidad'): boolean {
    const control = this.form.controls[campo];
    return (this.intentoGuardar() || control.touched) && control.invalid;
  }

  protected fechaPasada(): boolean {
    const fecha = this.form.controls.fecha.value;
    return !!fecha && fecha < this.hoy;
  }

  protected async guardarNueva(): Promise<void> {
    this.intentoGuardar.set(true);
    const v = this.form.getRawValue();
    const especies = (['perro', 'gato', 'otro'] as Especie[]).filter((e) => v[e]);
    if (this.form.invalid || this.fechaPasada() || !especies.length) {
      this.form.markAllAsTouched();
      await this.avisos.mensaje(
        !especies.length ? 'Elige al menos una especie.' : 'Revisa los campos marcados.',
        'danger',
      );
      return;
    }
    this.guardando.set(true);
    try {
      const jornada = await this.jornadas.guardar({
        nombre: v.nombre,
        fecha: v.fecha,
        lugar: v.lugar,
        entidad: v.entidad,
        especies,
        notas: v.notas,
        plantillaId: this.plantilla?.id,
      });
      this.creando.set(false);
      if (this.mascotaId) {
        await this.usar(jornada);
        return;
      }
      await this.avisos.mensaje('Jornada guardada.', 'success');
      await this.agregar(jornada);
    } finally {
      this.guardando.set(false);
    }
  }

  /** Desde Nuevo evento: devuelve la jornada a P3. */
  protected usar(jornada: Jornada): Promise<boolean> {
    return this.controladorModal.dismiss(jornada, 'usar');
  }

  protected yaAgregada(jornada: Jornada): boolean {
    return !!this.mascotaId && this.jornadas.yaAgregada(jornada.id, this.mascotaId);
  }

  protected especiesTexto(jornada: Jornada): string {
    return jornada.especies.map((e) => ESPECIES[e].toLowerCase() + 's').join(' y ');
  }

  /** «Agregar a mis mascotas»: elegir mascotas y crear su evento de vacuna con recordatorio. */
  protected async agregar(jornada: Jornada): Promise<void> {
    const candidatas = this.jornadas.mascotasPara(jornada);
    if (!candidatas.length) {
      await this.avisos.mensaje(`No tienes ${this.especiesTexto(jornada)} registrados para esta jornada.`);
      return;
    }
    const alerta = await this.alertas.create({
      header: '¿A qué mascotas?',
      message: `${jornada.nombre} · ${jornada.lugar}`,
      inputs: candidatas.map((m) => {
        const ya = this.jornadas.yaAgregada(jornada.id, m.id);
        return {
          type: 'checkbox' as const,
          label: ya ? `${m.nombre} (ya la tiene)` : m.nombre,
          value: m.id,
          checked: !ya,
          disabled: ya,
        };
      }),
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        { text: 'Agregar', role: 'confirm' },
      ],
    });
    await alerta.present();
    const { role, data } = await alerta.onDidDismiss<{ values: string[] }>();
    const ids = data?.values ?? [];
    if (role !== 'confirm' || !ids.length) return;

    // RF07: el permiso se pide una sola vez aquí, para que cada vacuna tenga su aviso del día anterior.
    if (jornada.fecha > this.hoy) await this.notificaciones.asegurarPermiso();
    const resultado = await this.jornadas.agregarAMascotas(jornada, ids);
    const nombres = resultado.agregadas.map((m) => m.nombre).join(', ');
    if (!resultado.agregadas.length) {
      await this.avisos.mensaje('Esas mascotas ya tenían esta jornada.');
      return;
    }
    const sinAviso = jornada.fecha > this.hoy && resultado.conAviso < resultado.agregadas.length;
    await this.avisos.mensaje(
      sinAviso
        ? `Jornada agregada a ${nombres}. Sin permiso de notificaciones no recibirás el aviso del día anterior.`
        : `Jornada agregada a ${nombres}.`,
      sinAviso ? 'dark' : 'success',
    );
    if (resultado.conAviso) await this.notificaciones.avisarSiAlarmaInexacta();
  }

  protected async eliminar(jornada: Jornada): Promise<void> {
    const ok = await this.avisos.confirmar(
      '¿Eliminar esta jornada?',
      `${jornada.nombre}. Las vacunas que ya agregaste a tus mascotas se conservan.`,
    );
    if (!ok) return;
    await this.jornadas.eliminar(jornada.id);
    await this.avisos.mensaje('Jornada eliminada.');
  }

  protected cerrar(): Promise<boolean> {
    return this.controladorModal.dismiss();
  }
}
