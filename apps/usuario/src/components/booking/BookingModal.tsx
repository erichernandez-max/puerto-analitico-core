import React, { useState, useEffect } from 'react';
import { Modal } from '../common/Modal';
import { useDisponibilidadStore } from '../../store/useDisponibilidadStore';
import { useConsultoriosStore } from '../../store/useConsultoriosStore';
import { useReservasStore } from '../../store/useReservasStore';
import { useAuthStore } from '../../store/useAuthStore';
import { useUiStore } from '../../store/useUiStore';
import { CrearReservaPayload } from '../../types/reserva';
import { Producto } from '../../types/producto';
import { fetchProductos } from '../../api/productosApi';
import {
  fetchMisPermisos,
  solicitarPermisoReserva,
  fetchPagosConfig,
  subirTransferencia,
  crearStripeCheckout,
  PermisoReservaItem,
  PagosConfig,
} from '../../api/pagosApi';
import { formatCurrency } from '../../utils/formatters';
import {
  Clock,
  Info,
  AlertTriangle,
  CheckCircle,
  CalendarPlus,
  Download,
  ArrowRight,
  ShieldAlert,
  Send,
  CreditCard,
  Building2,
  Upload,
  Sparkles,
} from 'lucide-react';
import { generateGoogleCalendarUrl, downloadIcsFile } from '../../utils/calendarUtils';
import { formatHumanDate, isSlotWithin24Hours } from '../../utils/dateUtils';

interface BookingModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const BookingModal: React.FC<BookingModalProps> = ({
  isOpen,
  onClose,
}) => {
  const { consultorios, consultorioSeleccionadoId } = useConsultoriosStore();
  const { perfil, saldos, cargarSaldos } = useAuthStore();
  const {
    tipoReserva,
    esRecurrente,
    semanasRecurrente,
    esIndefinida,
    slotsSeleccionados,
    getResumenSeleccion,
    limpiarSeleccion,
    cargarSemana,
  } = useDisponibilidadStore();
  const { crear } = useReservasStore();
  const { showToast, setActiveTab } = useUiStore();

  const [saldoSeleccionadoId, setSaldoSeleccionadoId] = useState<number | undefined>(undefined);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [motivoPermiso, setMotivoPermiso] = useState('');
  const [permisoEnviado, setPermisoEnviado] = useState(false);
  const [misPermisos, setMisPermisos] = useState<PermisoReservaItem[]>([]);
  const [productos, setProductos] = useState<Producto[]>([]);
  const [pagosConfig, setPagosConfig] = useState<PagosConfig | null>(null);
  const [selectedProductoId, setSelectedProductoId] = useState<number | null>(null);
  const [cantidadPago, setCantidadPago] = useState<number>(1);
  const [metodoPago, setMetodoPago] = useState<'transferencia' | 'stripe'>('transferencia');
  const [archivoComprobante, setArchivoComprobante] = useState<File | null>(null);
  const [referenciaPago, setReferenciaPago] = useState('');
  const [reservaExitosa, setReservaExitosa] = useState<{
    consultorio: string;
    fechaInicio: string;
    fechaFin: string;
    fecha: string;
    horaInicio: string;
    horaFin: string;
    tipo: string;
    esRecurrente: boolean;
    semanas?: number;
  } | null>(null);

  const consultorioActivo = consultorios.find(
    (c) => c.id === consultorioSeleccionadoId
  );
  const resumen = getResumenSeleccion();

  const productoTipoRequerido =
    tipoReserva === 'hora'
      ? 'hora_suelta'
      : tipoReserva === 'bloque'
      ? 'bloque'
      : tipoReserva === 'turno'
      ? 'turno'
      : 'consultorio_completo';

  const totalHorasDisponibles = saldos?.por_tipo
    ? (saldos.por_tipo[productoTipoRequerido] ?? 0)
    : (saldos?.horas_disponibles ?? saldos?.resumen?.total_horas_disponibles ?? 0);

  const tieneMembresiaCompatible =
    (tipoReserva === 'turno' && perfil?.tipo_membresia === 'turno') ||
    (tipoReserva === 'completo' && perfil?.tipo_membresia === 'completo');

  const paquetesCompatibles = (saldos?.saldos ?? []).filter(
    (p) => p.producto_tipo === productoTipoRequerido && p.horas_disponibles > 0
  );

  const totalHorasRequeridas = esRecurrente
    ? resumen.totalHoras * (esIndefinida ? 12 : semanasRecurrente)
    : resumen.totalHoras;
  const saldoInsuficiente = !tieneMembresiaCompatible && totalHorasDisponibles < totalHorasRequeridas;
  const horasFaltantes = Math.max(0, Number((totalHorasRequeridas - totalHorasDisponibles).toFixed(2)));
  const productosCompatibles = productos.filter((p) => p.tipo === productoTipoRequerido);
  const productoPagoActivo =
    productosCompatibles.find((p) => p.id === selectedProductoId) || productosCompatibles[0] || null;

  const esMenor24h = slotsSeleccionados.some((s) => isSlotWithin24Hours(s.fecha, s.hora_inicio));

  useEffect(() => {
    if (isOpen && esMenor24h) {
      setPermisoEnviado(false);
      fetchMisPermisos()
        .then(setMisPermisos)
        .catch(() => {});
    }
  }, [isOpen, esMenor24h]);

  useEffect(() => {
    if (isOpen && saldoInsuficiente && productos.length === 0) {
      Promise.all([
        fetchProductos().catch(() => []),
        fetchPagosConfig().catch(() => null),
      ]).then(([prods, cfg]) => {
        setProductos(prods);
        setPagosConfig(cfg);
      });
    }
  }, [isOpen, saldoInsuficiente, productos.length]);

  useEffect(() => {
    if (saldoInsuficiente && productosCompatibles.length > 0) {
      const mejor =
        productosCompatibles.find((p) => p.horas_incluidas >= horasFaltantes) ||
        productosCompatibles[0];
      if (mejor && selectedProductoId === null) {
        setSelectedProductoId(mejor.id);
        setCantidadPago(Math.max(1, Math.ceil(horasFaltantes / Math.max(1, mejor.horas_incluidas))));
      }
    }
  }, [saldoInsuficiente, productosCompatibles, horasFaltantes, selectedProductoId]);

  const fechaInicioActual = resumen.fecha && resumen.horaInicio ? `${resumen.fecha} ${resumen.horaInicio}:00` : '';
  const fechaFinActual = resumen.fecha && resumen.horaFin ? `${resumen.fecha} ${resumen.horaFin}:00` : '';

  const tienePermisoAprobado =
    !esMenor24h ||
    misPermisos.some(
      (p) =>
        p.estado === 'aprobada' &&
        p.consultorio_id === consultorioSeleccionadoId &&
        p.fecha_inicio === fechaInicioActual &&
        p.fecha_fin === fechaFinActual
    );

  const tienePermisoPendiente =
    esMenor24h &&
    misPermisos.some(
      (p) =>
        p.estado === 'pendiente' &&
        p.consultorio_id === consultorioSeleccionadoId &&
        p.fecha_inicio === fechaInicioActual &&
        p.fecha_fin === fechaFinActual
    );

  const handleSolicitarPermiso = async () => {
    if (!consultorioSeleccionadoId || !fechaInicioActual || !fechaFinActual) return;
    try {
      setIsSubmitting(true);
      setErrorMessage(null);
      const res = await solicitarPermisoReserva({
        consultorio_id: consultorioSeleccionadoId,
        fecha_inicio: fechaInicioActual,
        fecha_fin: fechaFinActual,
        tipo: tipoReserva,
        motivo: motivoPermiso,
      });
      setPermisoEnviado(true);
      showToast(res.mensaje || 'Solicitud enviada al administrador.', 'success');
      fetchMisPermisos().then(setMisPermisos).catch(() => {});
    } catch (err: any) {
      const msg = err.message || 'No se pudo enviar la solicitud de permiso.';
      setErrorMessage(msg);
      showToast(msg, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleModalClose = () => {
    if (reservaExitosa) {
      setReservaExitosa(null);
      setActiveTab('mis-reservas');
    }
    setErrorMessage(null);
    onClose();
  };

  const ejecutarCreacionReservas = async (permitirSinSaldo: boolean) => {
    if (!consultorioSeleccionadoId || slotsSeleccionados.length === 0) {
      return false;
    }

    if (tipoReserva === 'hora' && slotsSeleccionados.length > 1) {
      for (const slot of slotsSeleccionados) {
        const cId = slot.consultorio_id || consultorioSeleccionadoId;
        const payload: CrearReservaPayload = {
          consultorio_id: cId,
          fecha_inicio: `${slot.fecha} ${slot.hora_inicio}:00`,
          fecha_fin: `${slot.fecha} ${slot.hora_fin}:00`,
          tipo: 'hora',
          saldo_id: saldoSeleccionadoId,
          es_recurrente: esRecurrente,
          semanas: esRecurrente ? semanasRecurrente : undefined,
          es_indefinida: esRecurrente ? esIndefinida : undefined,
          permitir_sin_saldo: permitirSinSaldo,
        };
        await crear(payload);
      }

      const primerSlot = slotsSeleccionados[0];
      const ultimoSlot = slotsSeleccionados[slotsSeleccionados.length - 1];
      setReservaExitosa({
        consultorio: consultorioActivo?.nombre || 'Consultorio',
        fechaInicio: `${primerSlot.fecha} ${primerSlot.hora_inicio}:00`,
        fechaFin: `${ultimoSlot.fecha} ${ultimoSlot.hora_fin}:00`,
        fecha: `${slotsSeleccionados.length} horas sueltas seleccionadas`,
        horaInicio: primerSlot.hora_inicio,
        horaFin: ultimoSlot.hora_fin,
        tipo: `${slotsSeleccionados.length} horas sueltas`,
        esRecurrente,
        semanas: esRecurrente ? (esIndefinida ? undefined : semanasRecurrente) : undefined,
      });
    } else {
      if (!resumen.fecha || !resumen.horaInicio || !resumen.horaFin) return false;
      const fechaInicioStr = `${resumen.fecha} ${resumen.horaInicio}:00`;
      const fechaFinStr = `${resumen.fecha} ${resumen.horaFin}:00`;

      const payload: CrearReservaPayload = {
        consultorio_id: consultorioSeleccionadoId,
        fecha_inicio: fechaInicioStr,
        fecha_fin: fechaFinStr,
        tipo: tipoReserva,
        saldo_id: saldoSeleccionadoId,
        es_recurrente: esRecurrente,
        semanas: esRecurrente ? semanasRecurrente : undefined,
        es_indefinida: esRecurrente ? esIndefinida : undefined,
        permitir_sin_saldo: permitirSinSaldo,
      };
      await crear(payload);

      setReservaExitosa({
        consultorio: consultorioActivo?.nombre || 'Consultorio',
        fechaInicio: fechaInicioStr,
        fechaFin: fechaFinStr,
        fecha: resumen.fecha,
        horaInicio: resumen.horaInicio,
        horaFin: resumen.horaFin,
        tipo: tipoReserva,
        esRecurrente,
        semanas: esRecurrente ? (esIndefinida ? undefined : semanasRecurrente) : undefined,
      });
    }

    cargarSaldos();
    cargarSemana(consultorioSeleccionadoId);
    limpiarSeleccion();
    return true;
  };

  const handleConfirmar = async () => {
    if (!consultorioSeleccionadoId || slotsSeleccionados.length === 0) {
      return;
    }

    try {
      setIsSubmitting(true);
      setErrorMessage(null);

      await ejecutarCreacionReservas(saldoInsuficiente);

      showToast(
        saldoInsuficiente
          ? 'Reserva apartada como pendiente de pago.'
          : slotsSeleccionados.length > 1 && tipoReserva === 'hora'
          ? `${slotsSeleccionados.length} reservas creadas exitosamente.`
          : esRecurrente
          ? 'Serie recurrente creada correctamente.'
          : 'Reserva creada exitosamente.',
        'success'
      );
    } catch (err: any) {
      const msg = err.message || 'Error al procesar la reserva';
      setErrorMessage(msg);
      showToast(msg, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReservarYPagar = async () => {
    if (!productoPagoActivo) return;
    if (metodoPago === 'transferencia' && !archivoComprobante) {
      setErrorMessage('Adjunta el comprobante de transferencia para completar tu pago.');
      return;
    }

    try {
      setIsSubmitting(true);
      setErrorMessage(null);

      await ejecutarCreacionReservas(true);

      if (metodoPago === 'stripe') {
        const res = await crearStripeCheckout({
          producto_id: productoPagoActivo.id,
          cantidad: cantidadPago,
          modo: 'payment',
          success_url: window.location.href,
          cancel_url: window.location.href,
        });
        if (res.checkout_url) {
          window.location.href = res.checkout_url;
          return;
        }
      } else if (archivoComprobante) {
        const fd = new FormData();
        fd.append('producto_id', String(productoPagoActivo.id));
        fd.append('cantidad', String(cantidadPago));
        fd.append('referencia', referenciaPago);
        fd.append('notas_usuario', `Pago en línea al momento de reservar (${horasFaltantes}h faltantes)`);
        fd.append('comprobante', archivoComprobante);
        await subirTransferencia(fd);
      }

      showToast('Reserva apartada y comprobante enviado para validación.', 'success');
    } catch (err: any) {
      const msg = err.message || 'Error al procesar reserva y pago';
      setErrorMessage(msg);
      showToast(msg, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (reservaExitosa) {
    return (
      <Modal
        isOpen={isOpen}
        onClose={handleModalClose}
        title="¡Reserva Confirmada!"
        maxWidth="md"
      >
        <div className="space-y-4 py-2 text-center">
          <div className="w-12 h-12 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto mb-2">
            <CheckCircle className="w-7 h-7" />
          </div>

          <h3 className="text-lg font-bold text-slate-900 dark:text-neutral-100">
            Tu reserva ha sido confirmada con éxito
          </h3>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-neutral-400 max-w-sm mx-auto">
            Hemos registrado tu espacio en Puerto Analítico. Ya puedes integrarlo a tu agenda personal.
          </p>

          <div className="bg-slate-50 dark:bg-neutral-800 border border-slate-200 dark:border-neutral-700 rounded-xl p-4 text-left text-xs sm:text-sm space-y-2 max-w-md mx-auto my-3">
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-neutral-400">Consultorio:</span>
              <span className="font-semibold text-slate-900 dark:text-neutral-100">{reservaExitosa.consultorio}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-neutral-400">Fecha:</span>
              <span className="font-semibold text-slate-900 dark:text-neutral-100">{formatHumanDate(reservaExitosa.fechaInicio)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-neutral-400">Horario:</span>
              <span className="font-semibold text-slate-900 dark:text-neutral-100">{reservaExitosa.horaInicio} - {reservaExitosa.horaFin}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-neutral-400">Modalidad:</span>
              <span className="font-semibold text-slate-900 dark:text-neutral-100 capitalize">
                {reservaExitosa.tipo} {reservaExitosa.esRecurrente && `(${reservaExitosa.semanas} semanas)`}
              </span>
            </div>
          </div>

          {/* Botones de calendario dispuestos verticalmente (uno arriba del otro) */}
          <div className="flex flex-col items-stretch gap-2.5 pt-2 max-w-sm mx-auto w-full">
            <button
              type="button"
              onClick={() => {
                const url = generateGoogleCalendarUrl({
                  title: `Reserva: Consultorio ${reservaExitosa.consultorio} - Puerto Analítico`,
                  description: `Reserva confirmada en Puerto Analítico.\nConsultorio: ${reservaExitosa.consultorio}\nModalidad: ${reservaExitosa.tipo}\nHorario: ${reservaExitosa.horaInicio} - ${reservaExitosa.horaFin}`,
                  location: `Puerto Analítico - Consultorio ${reservaExitosa.consultorio}`,
                  startDate: reservaExitosa.fechaInicio,
                  endDate: reservaExitosa.fechaFin,
                });
                window.open(url, '_blank');
              }}
              className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs sm:text-sm shadow-md transition-all active:scale-95"
            >
              <CalendarPlus className="w-4 h-4" />
              <span>Añadir a Google Calendar</span>
            </button>

            <button
              type="button"
              onClick={() => {
                downloadIcsFile({
                  title: `Reserva: Consultorio ${reservaExitosa.consultorio} - Puerto Analítico`,
                  description: `Reserva confirmada en Puerto Analítico.\nConsultorio: ${reservaExitosa.consultorio}\nModalidad: ${reservaExitosa.tipo}\nHorario: ${reservaExitosa.horaInicio} - ${reservaExitosa.horaFin}`,
                  location: `Puerto Analítico - Consultorio ${reservaExitosa.consultorio}`,
                  startDate: reservaExitosa.fechaInicio,
                  endDate: reservaExitosa.fechaFin,
                }, 'reserva-puerto-analitico.ics');
              }}
              className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-neutral-700 hover:bg-slate-50 dark:hover:bg-neutral-800 text-slate-700 dark:text-neutral-200 font-semibold text-xs sm:text-sm transition-all active:scale-95"
            >
              <Download className="w-4 h-4" />
              <span>Descargar .ics (Apple Calendar)</span>
            </button>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-neutral-800 mt-4">
            <button
              type="button"
              onClick={handleModalClose}
              className="min-h-[44px] inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-neutral-100 font-semibold"
            >
              <span>Ir a Mis Reservas</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleModalClose}
      title={esRecurrente ? 'Confirmar Reserva Recurrente' : 'Confirmar Reserva'}
      maxWidth="md"
    >
      <div className="space-y-4">
        {/* Resumen del consultorio */}
        <div className="flex items-center justify-between p-3.5 bg-slate-50 dark:bg-neutral-800/60 rounded-xl border border-slate-200 dark:border-neutral-700/80">
          <div className="flex items-center space-x-3">
            <span
              className="w-4 h-4 rounded-full shadow-xs"
              style={{ backgroundColor: consultorioActivo?.color || '#2E7D32' }}
            />
            <div>
              <span className="block text-xs text-slate-500 dark:text-neutral-400 font-medium">Consultorio</span>
              <span className="text-sm font-bold text-slate-900 dark:text-neutral-100">
                {consultorioActivo?.nombre}
              </span>
            </div>
          </div>

          <div className="text-right">
            <span className="block text-xs text-slate-500 dark:text-neutral-400 font-medium">Modalidad</span>
            <span className="text-sm font-bold text-slate-900 dark:text-neutral-100 capitalize">
              {tipoReserva} {esRecurrente && `(${semanasRecurrente} sem)`}
            </span>
          </div>
        </div>

        {/* Fecha y horarios */}
        <div className="grid grid-cols-2 gap-3 text-xs sm:text-sm">
          <div className="p-3 bg-slate-50 dark:bg-neutral-800/60 rounded-xl border border-slate-200 dark:border-neutral-700/80">
            <span className="block text-slate-500 dark:text-neutral-400 text-xs">Fecha</span>
            <span className="font-bold text-slate-800 dark:text-neutral-200">{resumen.fecha}</span>
          </div>

          <div className="p-3 bg-slate-50 dark:bg-neutral-800/60 rounded-xl border border-slate-200 dark:border-neutral-700/80">
            <span className="block text-slate-500 dark:text-neutral-400 text-xs">Horario</span>
            <span className="font-bold text-slate-800 dark:text-neutral-200">
              {resumen.horaInicio} - {resumen.horaFin} ({resumen.totalHoras}h)
            </span>
          </div>
        </div>

        {/* Verificación de saldos por tipo de producto */}
        <div className="p-3.5 bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50 rounded-xl text-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-blue-900 dark:text-blue-300 font-semibold flex items-center gap-1">
              <Clock className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              Saldo disponible ({productoTipoRequerido.replace('_', ' ')}):
            </span>
            <span className="font-bold text-blue-900 dark:text-blue-200 text-sm">
              {tieneMembresiaCompatible ? 'Membresía activa' : `${totalHorasDisponibles} hrs`}
            </span>
          </div>

          {paquetesCompatibles.length > 1 && (
            <div className="pt-2 border-t border-blue-200/60 dark:border-blue-900/40">
              <label className="block text-blue-900 dark:text-blue-300 font-medium mb-1">
                Paquete de saldo a aplicar (Opcional - por defecto FIFO):
              </label>
              <select
                value={saldoSeleccionadoId || ''}
                onChange={(e) =>
                  setSaldoSeleccionadoId(
                    e.target.value ? Number(e.target.value) : undefined
                  )
                }
                className="w-full bg-white dark:bg-neutral-900 border border-blue-200 dark:border-blue-800 text-slate-800 dark:text-neutral-200 text-xs rounded-lg p-2 min-h-[44px] focus:ring-1 focus:ring-blue-600 focus:outline-none"
              >
                <option value="">Selección automática (paquete más próximo a vencer)</option>
                {paquetesCompatibles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.producto_nombre || 'Paquete'} - {p.horas_disponibles} hrs restantes (vence en {p.dias_para_vencer} días)
                  </option>
                ))}
              </select>
            </div>
          )}

          {saldoInsuficiente && (
            <div className="bg-amber-50 dark:bg-amber-950/30 p-3 rounded-xl border border-amber-200 dark:border-amber-800/70 mt-2 space-y-3">
              <div className="flex items-start gap-2 text-amber-900 dark:text-amber-200">
                <Sparkles className="w-4 h-4 flex-shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <div>
                  <p className="font-bold">
                    ¡No pierdas este horario! Reserva ahora y paga la diferencia ({horasFaltantes}h)
                  </p>
                  <p className="text-[11px] opacity-90 mt-0.5">
                    Dispones de {totalHorasDisponibles}h de {totalHorasRequeridas}h requeridas en{' '}
                    <span className="capitalize">{productoTipoRequerido.replace('_', ' ')}</span>.
                  </p>
                </div>
              </div>

              {productosCompatibles.length > 0 && productoPagoActivo && (
                <div className="bg-white dark:bg-neutral-900 p-3 rounded-xl border border-amber-200/80 dark:border-neutral-700 space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-neutral-400 mb-1">
                        Paquete compatible a adquirir:
                      </label>
                      <select
                        value={productoPagoActivo.id}
                        onChange={(e) => {
                          const pId = Number(e.target.value);
                          setSelectedProductoId(pId);
                          const p = productosCompatibles.find((x) => x.id === pId);
                          if (p) {
                            setCantidadPago(Math.max(1, Math.ceil(horasFaltantes / Math.max(1, p.horas_incluidas))));
                          }
                        }}
                        className="w-full rounded-lg border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-2.5 py-1.5 text-xs min-h-[40px]"
                      >
                        {productosCompatibles.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.nombre} ({p.horas_incluidas}h) - {formatCurrency(p.precio)}
                            {p.descuento_pct > 0 ? ` (${p.descuento_pct}% dto)` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-neutral-400 mb-1">
                        Cantidad:
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={cantidadPago}
                        onChange={(e) => setCantidadPago(Math.max(1, Number(e.target.value) || 1))}
                        className="w-full rounded-lg border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-2.5 py-1.5 text-xs min-h-[40px] font-bold text-center"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-100 dark:border-neutral-800">
                    <span className="text-slate-600 dark:text-neutral-400">
                      Total a acreditar: <strong>{productoPagoActivo.horas_incluidas * cantidadPago}h</strong>
                    </span>
                    <span className="font-black text-sm text-emerald-700 dark:text-emerald-400">
                      {formatCurrency(productoPagoActivo.precio * cantidadPago)}
                    </span>
                  </div>

                  {/* Carrusel / Selector de método de pago */}
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setMetodoPago('transferencia')}
                      className={`min-h-[40px] px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center justify-center gap-1.5 ${
                        metodoPago === 'transferencia'
                          ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                          : 'border-slate-200 dark:border-neutral-700 text-slate-600 dark:text-neutral-400'
                      }`}
                    >
                      <Building2 className="w-3.5 h-3.5" />
                      <span>Transferencia</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMetodoPago('stripe')}
                      disabled={!pagosConfig?.stripe_enabled}
                      className={`min-h-[40px] px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-40 ${
                        metodoPago === 'stripe'
                          ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300'
                          : 'border-slate-200 dark:border-neutral-700 text-slate-600 dark:text-neutral-400'
                      }`}
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      <span>{pagosConfig?.stripe_enabled ? 'Tarjeta' : 'Tarjeta (Pronto)'}</span>
                    </button>
                  </div>

                  {metodoPago === 'transferencia' && (
                    <div className="space-y-2 pt-1">
                      {pagosConfig?.banco_clabe && (
                        <p className="text-[11px] text-slate-600 dark:text-neutral-300">
                          CLABE: <strong className="font-mono">{pagosConfig.banco_clabe}</strong> ({pagosConfig.banco_nombre})
                        </p>
                      )}
                      <label className="flex items-center justify-center gap-2 w-full min-h-[42px] px-3 py-2 rounded-lg border border-dashed border-slate-300 dark:border-neutral-700 hover:border-emerald-500 cursor-pointer text-[11px] text-slate-600 dark:text-neutral-300">
                        <Upload className="w-3.5 h-3.5 text-emerald-600" />
                        <span>{archivoComprobante ? archivoComprobante.name : 'Adjuntar comprobante (JPG/PNG/PDF)'}</span>
                        <input
                          type="file"
                          accept=".jpg,.jpeg,.png,.webp,.pdf,image/*,application/pdf"
                          className="hidden"
                          onChange={(e) => setArchivoComprobante(e.target.files?.[0] || null)}
                        />
                      </label>
                      <input
                        type="text"
                        value={referenciaPago}
                        onChange={(e) => setReferenciaPago(e.target.value)}
                        placeholder="Referencia / clave de rastreo (opcional)"
                        className="w-full rounded-lg border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-2.5 py-1.5 text-[11px] min-h-[38px]"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* F7.1: Regla <24h - Solicitud de permiso al administrador */}
        {esMenor24h && (
          <div
            className={`p-3.5 rounded-xl border text-xs space-y-2.5 ${
              tienePermisoAprobado
                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
            }`}
          >
            <div className="flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">
                  {tienePermisoAprobado
                    ? 'Permiso especial (<24h) aprobado'
                    : 'Reserva con menos de 24 horas de anticipación'}
                </p>
                <p className="mt-0.5 opacity-90">
                  {tienePermisoAprobado
                    ? 'El administrador aprobó tu solicitud para este horario. Ya puedes confirmar tu reserva.'
                    : tienePermisoPendiente || permisoEnviado
                    ? 'Tu solicitud está pendiente de aprobación por el administrador. Recibirás un correo cuando sea aprobada.'
                    : 'Para reservar hoy o mañana necesitas solicitar permiso al administrador.'}
                </p>
              </div>
            </div>

            {!tienePermisoAprobado && !tienePermisoPendiente && !permisoEnviado && (
              <div className="space-y-2 pt-1">
                <textarea
                  value={motivoPermiso}
                  onChange={(e) => setMotivoPermiso(e.target.value)}
                  placeholder="Motivo breve de la urgencia (opcional)..."
                  rows={2}
                  className="w-full rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-neutral-900 text-slate-800 dark:text-neutral-100 p-2 text-xs focus:outline-none focus:ring-1 focus:ring-amber-500"
                />
              </div>
            )}
          </div>
        )}

        {/* Recordatorio de Regla R4 */}
        <div className="p-3 bg-slate-50 dark:bg-neutral-800/60 border border-slate-200 dark:border-neutral-700/80 rounded-xl text-[11px] text-slate-600 dark:text-neutral-400 flex items-start gap-2">
          <Info className="w-4 h-4 text-slate-500 dark:text-neutral-400 flex-shrink-0 mt-0.5" />
          <span>
            <strong>Regla R4 (Consumo a T-24h):</strong> El saldo no se descuenta de inmediato. Se consumirá automáticamente mediante proceso horario exactamente 24 horas antes del inicio de tu sesión.
          </span>
        </div>

        {/* Mensaje de error si la API falló */}
        {errorMessage && (
          <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 rounded-xl text-xs text-rose-800 dark:text-rose-400 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 flex-shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Acciones con min-h-[48px] */}
        <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-neutral-800">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="min-h-[48px] px-4 py-2 text-xs sm:text-sm font-semibold text-slate-600 dark:text-neutral-400 hover:text-slate-800 dark:hover:text-neutral-200 hover:bg-slate-100 dark:hover:bg-neutral-800 rounded-xl transition-colors active:scale-95"
          >
            Cancelar
          </button>
          {esMenor24h && !tienePermisoAprobado ? (
            <button
              type="button"
              onClick={handleSolicitarPermiso}
              disabled={isSubmitting || tienePermisoPendiente || permisoEnviado}
              className="min-h-[48px] flex items-center space-x-2 bg-amber-500 hover:bg-amber-400 text-slate-950 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all shadow-md disabled:opacity-50 active:scale-95"
            >
              <Send className="w-4 h-4" />
              <span>
                {tienePermisoPendiente || permisoEnviado
                  ? 'Permiso Solicitado'
                  : 'Solicitar permiso al administrador'}
              </span>
            </button>
          ) : saldoInsuficiente ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleConfirmar}
                disabled={isSubmitting}
                className="min-h-[48px] px-4 py-2 rounded-xl border border-slate-300 dark:border-neutral-700 text-xs font-semibold text-slate-700 dark:text-neutral-200 hover:bg-slate-100 dark:hover:bg-neutral-800 disabled:opacity-50"
              >
                Solo reservar (pagar después)
              </button>
              <button
                type="button"
                onClick={handleReservarYPagar}
                disabled={isSubmitting || !productoPagoActivo}
                className="min-h-[48px] flex items-center space-x-2 bg-emerald-600 hover:bg-emerald-500 text-white px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all shadow-md disabled:opacity-50 active:scale-95"
              >
                <CreditCard className="w-4 h-4" />
                <span>{isSubmitting ? 'Procesando...' : 'Reservar y Pagar ahora'}</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleConfirmar}
              disabled={isSubmitting}
              className="min-h-[48px] flex items-center space-x-2 bg-slate-900 dark:bg-neutral-100 text-white dark:text-neutral-900 hover:bg-slate-800 dark:hover:bg-neutral-200 px-6 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition-all shadow-md disabled:opacity-50 active:scale-95"
            >
              {isSubmitting ? (
                <span>Procesando...</span>
              ) : (
                <>
                  <CheckCircle className="w-4 h-4 text-emerald-400 dark:text-emerald-600" />
                  <span>Confirmar Reserva</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
};
