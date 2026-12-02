import React, { useEffect, useState } from 'react';
import { useAuthStore } from '../../store/useAuthStore';
import { useUiStore } from '../../store/useUiStore';
import { useReservasStore } from '../../store/useReservasStore';
import { descargarHistorialCsv, fetchMisPagos, PagoItem } from '../../api/pagosApi';
import { formatCurrency } from '../../utils/formatters';
import {
  Wallet,
  Calendar,
  Sparkles,
  ShoppingBag,
  RefreshCw,
  Download,
  Clock,
  Layers,
  Sun,
  CalendarDays,
  Receipt,
  AlertTriangle,
} from 'lucide-react';

export const SaldosOverview: React.FC = () => {
  const { saldos, cargarSaldos, isLoading } = useAuthStore();
  const { setActiveTab, showToast } = useUiStore();
  const { reservas, cargarReservas } = useReservasStore();
  const [downloadingCsv, setDownloadingCsv] = useState(false);
  const [misPagos, setMisPagos] = useState<PagoItem[]>([]);

  useEffect(() => {
    cargarSaldos();
    cargarReservas();
    fetchMisPagos().then(setMisPagos).catch(() => {});
  }, []);

  const handleDescargarCsv = async () => {
    try {
      setDownloadingCsv(true);
      await descargarHistorialCsv();
      showToast('Historial descargado en CSV.', 'success');
    } catch (err: any) {
      showToast(err.message || 'Error al descargar historial', 'error');
    } finally {
      setDownloadingCsv(false);
    }
  };

  const horasCompradas = saldos?.horas_compradas ?? 0;
  const horasApartadas = saldos?.horas_apartadas ?? 0;
  const horasConsumidas = saldos?.horas_consumidas ?? 0;
  const horasDisponibles =
    saldos?.horas_disponibles ??
    Math.max(0, horasCompradas - horasConsumidas - horasApartadas);

  const total = horasCompradas > 0 ? horasCompradas : 0;
  const pctLibre = total > 0 ? Math.min(100, Math.max(0, (horasDisponibles / total) * 100)) : 0;
  const pctApartado = total > 0 ? Math.min(100, Math.max(0, (horasApartadas / total) * 100)) : 0;
  const pctConsumido = total > 0 ? Math.min(100, Math.max(0, (horasConsumidas / total) * 100)) : 0;

  const paquetes = saldos?.saldos ?? [];
  const reservasPrebloqueadas = reservas.filter((r) => r.estado === 'prebloqueado');
  const reservasPendientesPago = reservas.filter((r) => r.estado === 'pendiente_pago');
  const requiereRenovarRecurrente =
    reservasPrebloqueadas.length > 0 || reservasPendientesPago.length > 0;

  return (
    <div className="space-y-5">
      {requiereRenovarRecurrente && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm text-amber-900 dark:text-amber-200">
              <p className="font-bold">Recordatorio de renovación de créditos</p>
              <p className="opacity-90 mt-0.5">
                {reservasPendientesPago.length > 0
                  ? `Tienes ${reservasPendientesPago.length} reserva(s) pendiente(s) de pago. `
                  : ''}
                {reservasPrebloqueadas.length > 0
                  ? `Tienes ${reservasPrebloqueadas.length} sesión(es) recurrente(s) prebloqueada(s) al límite de 3 meses. Renueva tu pago al menos 4 semanas antes para conservarlas.`
                  : 'Adquiere un paquete compatible para confirmar tus próximas sesiones.'}
              </p>
            </div>
          </div>
          <button
            onClick={() => setActiveTab('productos')}
            className="min-h-[48px] px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold flex items-center justify-center gap-2 flex-shrink-0"
          >
            <ShoppingBag className="w-4 h-4" />
            <span>Pagar / Renovar ahora</span>
          </button>
        </div>
      )}
      {/* Tarjeta Principal de "Mi Saldo" */}
      <div className="bg-gradient-to-br from-slate-900 via-slate-850 to-slate-950 dark:from-neutral-900 dark:via-neutral-900 dark:to-neutral-950 text-white rounded-3xl p-5 sm:p-8 border border-slate-800/80 dark:border-neutral-800 relative overflow-hidden transition-colors">
        {/* Glow de fondo */}
        <div className="absolute top-0 right-0 -translate-y-12 translate-x-12 w-72 h-72 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-1/3 translate-y-12 w-64 h-64 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col gap-5 sm:gap-6">
          {/* Header de la tarjeta */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center space-x-2.5 text-slate-400 dark:text-neutral-400 text-xs sm:text-sm font-semibold tracking-wider uppercase">
              <span className="p-2 rounded-xl bg-slate-800/80 dark:bg-neutral-800 border border-slate-700/60 dark:border-neutral-700 text-emerald-400">
                <Wallet className="w-5 h-5" />
              </span>
              <span>Balance de Saldo de Horas</span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                onClick={handleDescargarCsv}
                disabled={downloadingCsv}
                className="inline-flex items-center justify-center space-x-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold text-slate-200 hover:text-white bg-slate-800/80 hover:bg-slate-700 border border-slate-700/60 transition-colors min-h-[48px] active:scale-95 disabled:opacity-50"
                title="Descargar historial de pagos y créditos (CSV)"
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" />
                <span>{downloadingCsv ? 'Descargando...' : 'Descargar historial (CSV)'}</span>
              </button>

              <button
                onClick={() => cargarSaldos()}
                disabled={isLoading}
                className="inline-flex items-center justify-center space-x-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold text-slate-300 hover:text-white bg-slate-800/60 hover:bg-slate-800 dark:bg-neutral-800 dark:hover:bg-neutral-700 border border-slate-700/60 dark:border-neutral-700 transition-colors min-h-[48px] active:scale-95"
                title="Actualizar saldo"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                <span>Actualizar</span>
              </button>

              <button
                onClick={() => setActiveTab('productos')}
                className="inline-flex items-center justify-center space-x-2 bg-emerald-600 hover:bg-emerald-500 text-white px-5 py-2.5 rounded-xl font-bold text-xs sm:text-sm transition-all shadow-md hover:shadow-lg min-h-[48px] active:scale-95"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>Comprar Horas</span>
              </button>
            </div>
          </div>

          {/* Gran número de Horas Disponibles */}
          <div>
            <span className="text-xs font-medium text-slate-400 dark:text-neutral-400 block mb-1">
              Horas Disponibles para Reservar
            </span>
            <div className="flex items-baseline space-x-3">
              <span className="text-5xl sm:text-6xl font-black text-white tracking-tight drop-shadow-sm">
                {horasDisponibles.toFixed(2)}
              </span>
              <span className="text-emerald-400 font-extrabold text-2xl sm:text-3xl">
                hrs
              </span>
            </div>

            {/* Desglose */}
            <p className="text-xs sm:text-sm text-slate-300 dark:text-neutral-300 mt-2 font-normal leading-relaxed">
              Tienes <strong className="text-white font-semibold">{horasCompradas.toFixed(2)}</strong> horas compradas.{' '}
              <strong className="text-amber-300 font-semibold">{horasApartadas.toFixed(2)}</strong> están apartadas en reservas y{' '}
              <strong className="text-slate-400 dark:text-neutral-400 font-semibold">{horasConsumidas.toFixed(2)}</strong> consumidas.
            </p>
          </div>

          {/* Indicador Visual */}
          <div className="bg-slate-950/60 dark:bg-neutral-950/80 p-4 sm:p-5 rounded-2xl border border-slate-800/90 dark:border-neutral-800 space-y-3">
            <div className="flex justify-between items-center text-xs font-semibold text-slate-400 dark:text-neutral-400">
              <span>Distribución del Saldo</span>
              {saldos?.fecha_vencimiento && (
                <span className="text-slate-400 dark:text-neutral-400 flex items-center gap-1 font-mono text-[11px]">
                  <Calendar className="w-3.5 h-3.5 text-slate-500" />
                  Vence: {saldos.fecha_vencimiento}
                </span>
              )}
            </div>

            {/* Barra segmentada */}
            <div className="w-full h-3.5 bg-slate-800 dark:bg-neutral-800 rounded-full overflow-hidden flex p-0.5 gap-0.5">
              {pctLibre > 0 && (
                <div
                  className="bg-emerald-500 h-full rounded-full transition-all duration-500 shadow-sm"
                  style={{ width: `${pctLibre}%` }}
                  title={`Libre: ${horasDisponibles}h (${pctLibre.toFixed(1)}%)`}
                />
              )}
              {pctApartado > 0 && (
                <div
                  className="bg-amber-500 h-full rounded-full transition-all duration-500 shadow-sm"
                  style={{ width: `${pctApartado}%` }}
                  title={`Apartado: ${horasApartadas}h (${pctApartado.toFixed(1)}%)`}
                />
              )}
              {pctConsumido > 0 && (
                <div
                  className="bg-slate-600 dark:bg-neutral-600 h-full rounded-full transition-all duration-500 shadow-sm"
                  style={{ width: `${pctConsumido}%` }}
                  title={`Consumido: ${horasConsumidas}h (${pctConsumido.toFixed(1)}%)`}
                />
              )}
              {total === 0 && (
                <div className="w-full bg-slate-800 dark:bg-neutral-800 h-full rounded-full" />
              )}
            </div>

            {/* Leyenda de la barra */}
            <div className="grid grid-cols-3 gap-2 pt-1 text-xs text-slate-300">
              <div className="flex items-center space-x-2">
                <span className="w-3 h-3 rounded-md bg-emerald-500 flex-shrink-0" />
                <div>
                  <span className="font-semibold block text-white">Libre</span>
                  <span className="text-[11px] text-slate-400">{horasDisponibles.toFixed(1)}h ({pctLibre.toFixed(0)}%)</span>
                </div>
              </div>

              <div className="flex items-center space-x-2">
                <span className="w-3 h-3 rounded-md bg-amber-500 flex-shrink-0" />
                <div>
                  <span className="font-semibold block text-white">Apartado</span>
                  <span className="text-[11px] text-slate-400">{horasApartadas.toFixed(1)}h ({pctApartado.toFixed(0)}%)</span>
                </div>
              </div>

              <div className="flex items-center space-x-2">
                <span className="w-3 h-3 rounded-md bg-slate-600 dark:bg-neutral-600 flex-shrink-0" />
                <div>
                  <span className="font-semibold block text-white">Consumido</span>
                  <span className="text-[11px] text-slate-400">{horasConsumidas.toFixed(1)}h ({pctConsumido.toFixed(0)}%)</span>
                </div>
              </div>
            </div>
          </div>

          {/* Banner de Regla R9 */}
          <div className="pt-2 text-xs sm:text-sm text-slate-300 dark:text-neutral-300 flex items-start gap-2.5">
            <Sparkles className="w-4 h-4 text-emerald-400 flex-shrink-0 mt-0.5" />
            <span>
              <strong className="text-white">Regla R9 y Paquetes Semanales:</strong>{' '}
              Las horas sueltas y bloques tienen 6 meses de vigencia y se renuevan con cada nueva compra. Los paquetes de <strong>Medio Turno (36h/sem)</strong> y <strong>Consultorio Completo (72h/sem)</strong> caducan semanalmente.
            </span>
          </div>
        </div>
      </div>

      {/* Créditos Disponibles por Tipo de Producto */}
      {saldos?.por_tipo && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-white dark:bg-neutral-900 rounded-2xl p-4 border border-slate-200 dark:border-neutral-800">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-600 dark:text-amber-400 mb-1">
              <Clock className="w-4 h-4" />
              <span>Horas Sueltas</span>
            </div>
            <p className="text-2xl font-black text-slate-900 dark:text-neutral-100">
              {(saldos.por_tipo.hora_suelta ?? 0).toFixed(1)} <span className="text-xs font-semibold text-slate-400">hrs</span>
            </p>
            <span className="text-[11px] text-slate-400 dark:text-neutral-500">Vigencia 6 meses</span>
          </div>
          <div className="bg-white dark:bg-neutral-900 rounded-2xl p-4 border border-slate-200 dark:border-neutral-800">
            <div className="flex items-center gap-2 text-xs font-semibold text-purple-600 dark:text-purple-400 mb-1">
              <Layers className="w-4 h-4" />
              <span>Bloques (3h+)</span>
            </div>
            <p className="text-2xl font-black text-slate-900 dark:text-neutral-100">
              {(saldos.por_tipo.bloque ?? 0).toFixed(1)} <span className="text-xs font-semibold text-slate-400">hrs</span>
            </p>
            <span className="text-[11px] text-slate-400 dark:text-neutral-500">Vigencia 6 meses</span>
          </div>
          <div className="bg-white dark:bg-neutral-900 rounded-2xl p-4 border border-slate-200 dark:border-neutral-800">
            <div className="flex items-center gap-2 text-xs font-semibold text-orange-600 dark:text-orange-400 mb-1">
              <Sun className="w-4 h-4" />
              <span>Medio Turno</span>
            </div>
            <p className="text-2xl font-black text-slate-900 dark:text-neutral-100">
              {((saldos.por_tipo.turno ?? 0) / 36).toFixed(1).replace(/\.0$/, '')}{' '}
              <span className="text-xs font-semibold text-slate-400">
                paq. ({(saldos.por_tipo.turno ?? 0).toFixed(0)}h)
              </span>
            </p>
            <span className="text-[11px] text-orange-600/80 dark:text-orange-400/80 font-medium">36h/sem • Caduca semanalmente</span>
          </div>
          <div className="bg-white dark:bg-neutral-900 rounded-2xl p-4 border border-slate-200 dark:border-neutral-800">
            <div className="flex items-center gap-2 text-xs font-semibold text-rose-600 dark:text-rose-400 mb-1">
              <CalendarDays className="w-4 h-4" />
              <span>Consultorio Completo</span>
            </div>
            <p className="text-2xl font-black text-slate-900 dark:text-neutral-100">
              {((saldos.por_tipo.consultorio_completo ?? 0) / 72).toFixed(1).replace(/\.0$/, '')}{' '}
              <span className="text-xs font-semibold text-slate-400">
                paq. ({(saldos.por_tipo.consultorio_completo ?? 0).toFixed(0)}h)
              </span>
            </p>
            <span className="text-[11px] text-rose-600/80 dark:text-rose-400/80 font-medium">72h/sem • Caduca semanalmente</span>
          </div>
        </div>
      )}

      {/* Desglose de paquetes */}
      {paquetes.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-base font-bold text-slate-900 dark:text-neutral-100 px-1">
            Paquetes Activos Asociados
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
            {paquetes.map((p) => {
              const esSemanal = p.es_semanal || p.producto_tipo === 'turno' || p.producto_tipo === 'consultorio_completo';
              const esTurno = p.producto_tipo === 'turno';
              const esCompleto = p.producto_tipo === 'consultorio_completo';
              return (
                <div
                  key={p.id}
                  className="bg-white dark:bg-neutral-900 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-neutral-800 flex flex-col justify-between transition-colors"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div>
                        <h4 className="font-bold text-sm sm:text-base text-slate-900 dark:text-neutral-100">
                          {p.producto_nombre || `Paquete #${p.id}`}
                        </h4>
                        {esSemanal && (
                          <span className="inline-block mt-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300 border border-orange-200 dark:border-orange-800/60">
                            {esTurno ? 'Paquete Semanal (36h/sem)' : esCompleto ? 'Paquete Semanal (72h/sem)' : 'Paquete Semanal'}
                          </span>
                        )}
                      </div>
                      <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 px-2.5 py-0.5 rounded-full flex-shrink-0">
                        {esSemanal
                          ? `${(p.horas_disponibles / (esTurno ? 36 : 72)).toFixed(1).replace(/\.0$/, '')} paq. (${p.horas_disponibles}h)`
                          : `${p.horas_disponibles}h libres`}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-neutral-400 mb-2">
                      {p.horas_compradas}h incluidas • {p.horas_consumidas}h consumidas
                    </div>
                  </div>
                  <div className="pt-3 border-t border-slate-100 dark:border-neutral-800 text-xs text-slate-500 dark:text-neutral-400 flex items-center justify-between">
                    <span>{esSemanal ? 'Caduca (semanal):' : 'Vence:'}</span>
                    <span className="font-semibold text-slate-800 dark:text-neutral-200">
                      {p.fecha_vencimiento.split(' ')[0]} ({p.dias_para_vencer}d)
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Mis Pagos / Comprobantes recientes */}
      {misPagos.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-base font-bold text-slate-900 dark:text-neutral-100 px-1 flex items-center gap-2">
            <Receipt className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>Mis Pagos y Comprobantes Recientes</span>
          </h3>
          <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200 dark:border-neutral-800 overflow-hidden">
            <div className="divide-y divide-slate-100 dark:divide-neutral-800">
              {misPagos.slice(0, 10).map((pg) => (
                <div key={pg.id} className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="font-bold text-slate-900 dark:text-neutral-100">
                      {pg.producto_nombre || `Paquete #${pg.producto_id}`} (x{pg.cantidad})
                    </p>
                    <p className="text-slate-500 dark:text-neutral-400">
                      {pg.created_at} • {pg.metodo.toUpperCase()} {pg.referencia ? `• Ref: ${pg.referencia}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-bold text-slate-900 dark:text-neutral-100">
                      {formatCurrency(pg.monto)}
                    </span>
                    <span
                      className={`px-2.5 py-1 rounded-full font-bold capitalize ${
                        pg.estado === 'aprobado'
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400'
                          : pg.estado === 'rechazado'
                          ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400'
                          : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {pg.estado}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
