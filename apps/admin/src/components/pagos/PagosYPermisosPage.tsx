import React, { useEffect, useState } from 'react';
import {
  fetchPagosAdmin,
  aprobarPagoAdmin,
  rechazarPagoAdmin,
  fetchPermisosAdmin,
  responderPermisoAdmin,
  descargarHistorialAdminCsv,
  PagoAdminItem,
  PermisoAdminItem,
} from '../../api/adminApi';
import {
  CheckCircle2,
  XCircle,
  Download,
  ExternalLink,
  RefreshCw,
  CreditCard,
  ShieldAlert,
} from 'lucide-react';

export const PagosYPermisosPage: React.FC = () => {
  const [pagos, setPagos] = useState<PagoAdminItem[]>([]);
  const [permisos, setPermisos] = useState<PermisoAdminItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [procesandoId, setProcesandoId] = useState<string | null>(null);
  const [filtroEstadoPago, setFiltroEstadoPago] = useState<string>('');
  const [feedback, setFeedback] = useState<{ tipo: 'ok' | 'err'; msg: string } | null>(null);

  const cargarTodo = async () => {
    try {
      setLoading(true);
      const [pg, pm] = await Promise.all([
        fetchPagosAdmin(filtroEstadoPago || undefined),
        fetchPermisosAdmin(),
      ]);
      setPagos(pg);
      setPermisos(pm);
    } catch (err: any) {
      setFeedback({ tipo: 'err', msg: err.message || 'Error al cargar pagos y permisos.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    cargarTodo();
  }, [filtroEstadoPago]);

  const handleAprobarPago = async (id: number) => {
    try {
      setProcesandoId(`pago-${id}`);
      const res = await aprobarPagoAdmin(id);
      setFeedback({ tipo: 'ok', msg: res.mensaje || 'Pago aprobado y horas acreditadas.' });
      await cargarTodo();
    } catch (err: any) {
      setFeedback({ tipo: 'err', msg: err.message || 'Error al aprobar el pago.' });
    } finally {
      setProcesandoId(null);
    }
  };

  const handleRechazarPago = async (id: number) => {
    const motivo = window.prompt('Motivo del rechazo (opcional):') ?? '';
    try {
      setProcesandoId(`pago-${id}`);
      const res = await rechazarPagoAdmin(id, motivo);
      setFeedback({ tipo: 'ok', msg: res.mensaje || 'Pago rechazado.' });
      await cargarTodo();
    } catch (err: any) {
      setFeedback({ tipo: 'err', msg: err.message || 'Error al rechazar el pago.' });
    } finally {
      setProcesandoId(null);
    }
  };

  const handleResponderPermiso = async (id: number, accion: 'aprobar' | 'rechazar') => {
    try {
      setProcesandoId(`perm-${id}`);
      const res = await responderPermisoAdmin(id, accion);
      setFeedback({ tipo: 'ok', msg: res.mensaje || 'Solicitud actualizada.' });
      await cargarTodo();
    } catch (err: any) {
      setFeedback({ tipo: 'err', msg: err.message || 'Error al responder solicitud.' });
    } finally {
      setProcesandoId(null);
    }
  };

  const handleDescargarCsv = async () => {
    try {
      await descargarHistorialAdminCsv();
      setFeedback({ tipo: 'ok', msg: 'Historial CSV descargado correctamente.' });
    } catch (err: any) {
      setFeedback({ tipo: 'err', msg: err.message || 'Error al descargar CSV.' });
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-neutral-900 p-5 rounded-2xl border border-slate-200 dark:border-neutral-800 shadow-xs">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-neutral-100">
            Pagos por Transferencia y Permisos &lt;24h
          </h2>
          <p className="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">
            Valida comprobantes para acreditar paquetes y autoriza reservas de último momento.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={handleDescargarCsv}
            className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-2 shadow-sm"
          >
            <Download className="w-4 h-4" />
            <span>Descargar historial de pagos y créditos (CSV)</span>
          </button>
          <button
            onClick={cargarTodo}
            disabled={loading}
            className="min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 hover:bg-slate-100 dark:hover:bg-neutral-700 flex items-center gap-1.5"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold ${
            feedback.tipo === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
          }`}
        >
          {feedback.msg}
        </div>
      )}

      {/* Sección 1: Pagos Pendientes y Recientes (F7.3) */}
      <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200 dark:border-neutral-800 shadow-xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-bold text-sm sm:text-base text-slate-900 dark:text-neutral-100">
            <CreditCard className="w-5 h-5 text-emerald-600" />
            <span>Pagos y Comprobantes</span>
          </div>
          <select
            value={filtroEstadoPago}
            onChange={(e) => setFiltroEstadoPago(e.target.value)}
            className="rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 px-3 py-2 text-xs font-semibold min-h-[40px]"
          >
            <option value="">Todos los estados</option>
            <option value="pendiente">Pendientes</option>
            <option value="aprobado">Aprobados</option>
            <option value="rechazado">Rechazados</option>
          </select>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-neutral-800">
          {pagos.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500">No hay pagos registrados con este filtro.</p>
          ) : (
            pagos.map((pg) => (
              <div key={pg.id} className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-sm text-slate-900 dark:text-neutral-100">
                      #{pg.id} • {pg.usuario_nombre || `Usuario #${pg.user_id}`}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full font-bold capitalize ${
                        pg.estado === 'aprobado'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                          : pg.estado === 'rechazado'
                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                      }`}
                    >
                      {pg.estado}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-neutral-800 font-semibold uppercase">
                      {pg.metodo}
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-neutral-300">
                    Paquete: <strong>{pg.producto_nombre || `#${pg.producto_id}`}</strong> (x{pg.cantidad}) •{' '}
                    <strong>{pg.horas_incluidas * pg.cantidad} hrs</strong> ({pg.producto_tipo?.replace('_', ' ')}) •{' '}
                    Monto: <strong className="text-emerald-600 dark:text-emerald-400">${pg.monto.toFixed(2)} MXN</strong>
                  </p>
                  <p className="text-slate-400">
                    {pg.created_at} {pg.referencia ? `• Ref: ${pg.referencia}` : ''} {pg.notas_usuario ? `• "${pg.notas_usuario}"` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {pg.comprobante_url && (
                    <a
                      href={pg.comprobante_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 hover:bg-slate-100 font-semibold flex items-center gap-1.5"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Ver comprobante</span>
                    </a>
                  )}

                  {pg.estado === 'pendiente' && (
                    <>
                      <button
                        onClick={() => handleAprobarPago(pg.id)}
                        disabled={procesandoId === `pago-${pg.id}`}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Aprobar</span>
                      </button>
                      <button
                        onClick={() => handleRechazarPago(pg.id)}
                        disabled={procesandoId === `pago-${pg.id}`}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <XCircle className="w-4 h-4" />
                        <span>Rechazar</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Sección 2: Solicitudes de Permiso <24h (F7.1) */}
      <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200 dark:border-neutral-800 shadow-xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-neutral-800 flex items-center gap-2 font-bold text-sm sm:text-base text-slate-900 dark:text-neutral-100">
          <ShieldAlert className="w-5 h-5 text-amber-500" />
          <span>Solicitudes de Permiso (&lt;24h)</span>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-neutral-800">
          {permisos.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500">No hay solicitudes de permiso registradas.</p>
          ) : (
            permisos.map((pm) => (
              <div key={pm.id} className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-sm text-slate-900 dark:text-neutral-100">
                      #{pm.id} • {pm.usuario_nombre || `Usuario #${pm.user_id}`}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full font-bold capitalize ${
                        pm.estado === 'aprobada' || pm.estado === 'usada'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                          : pm.estado === 'rechazada'
                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                      }`}
                    >
                      {pm.estado}
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-neutral-300">
                    Consultorio: <strong>{pm.consultorio_nombre || `#${pm.consultorio_id}`}</strong> •{' '}
                    Horario: <strong>{pm.fecha_inicio}</strong> a <strong>{pm.fecha_fin}</strong> ({pm.tipo})
                  </p>
                  {pm.motivo && <p className="text-slate-500">Motivo: "{pm.motivo}"</p>}
                </div>

                {pm.estado === 'pendiente' && (
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleResponderPermiso(pm.id, 'aprobar')}
                      disabled={procesandoId === `perm-${pm.id}`}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Aprobar</span>
                    </button>
                    <button
                      onClick={() => handleResponderPermiso(pm.id, 'rechazar')}
                      disabled={procesandoId === `perm-${pm.id}`}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <XCircle className="w-4 h-4" />
                      <span>Rechazar</span>
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
