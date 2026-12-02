import React, { useEffect, useState } from 'react';
import { Producto } from '../../types/producto';
import { fetchProductos } from '../../api/productosApi';
import {
  fetchPagosConfig,
  subirTransferencia,
  crearStripeCheckout,
  PagosConfig,
} from '../../api/pagosApi';
import { formatCurrency } from '../../utils/formatters';
import { Loader } from '../common/Loader';
import { Modal } from '../common/Modal';
import { useUiStore } from '../../store/useUiStore';
import {
  Check,
  Sparkles,
  Tag,
  ArrowRight,
  ShieldCheck,
  Upload,
  CreditCard,
  Building2,
  Repeat,
} from 'lucide-react';

export const ProductosCatalog: React.FC = () => {
  const [productos, setProductos] = useState<Producto[]>([]);
  const [pagosConfig, setPagosConfig] = useState<PagosConfig | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { setActiveTab, showToast } = useUiStore();

  // Estado del modal de pago
  const [productoSeleccionado, setProductoSeleccionado] = useState<Producto | null>(null);
  const [metodoPago, setMetodoPago] = useState<'transferencia' | 'stripe'>('transferencia');
  const [cantidad, setCantidad] = useState<number>(1);
  const [referencia, setReferencia] = useState('');
  const [notasUsuario, setNotasUsuario] = useState('');
  const [archivo, setArchivo] = useState<File | null>(null);
  const [esSuscripcion, setEsSuscripcion] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    async function load() {
      try {
        setIsLoading(true);
        const [data, cfg] = await Promise.all([
          fetchProductos(),
          fetchPagosConfig().catch(() => null),
        ]);
        setProductos(data);
        setPagosConfig(cfg);
      } catch (err: any) {
        setError(err.message || 'Error al cargar catálogo de productos');
      } finally {
        setIsLoading(false);
      }
    }
    load();
  }, []);

  const abrirModalCompra = (prod: Producto) => {
    setProductoSeleccionado(prod);
    setMetodoPago('transferencia');
    setCantidad(1);
    setReferencia('');
    setNotasUsuario('');
    setArchivo(null);
    setEsSuscripcion(false);
  };

  const handleEnviarTransferencia = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productoSeleccionado) return;
    if (!archivo) {
      showToast('Debes adjuntar el comprobante de transferencia (imagen o PDF).', 'error');
      return;
    }

    try {
      setIsSubmitting(true);
      const fd = new FormData();
      fd.append('producto_id', String(productoSeleccionado.id));
      fd.append('cantidad', String(cantidad));
      fd.append('referencia', referencia);
      fd.append('notas_usuario', notasUsuario);
      fd.append('comprobante', archivo);

      const res = await subirTransferencia(fd);
      showToast(res.mensaje || 'Comprobante enviado correctamente.', 'success');
      setProductoSeleccionado(null);
      setActiveTab('mi-saldo');
    } catch (err: any) {
      showToast(err.message || 'Error al enviar comprobante', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePagarStripe = async () => {
    if (!productoSeleccionado) return;
    try {
      setIsSubmitting(true);
      const res = await crearStripeCheckout({
        producto_id: productoSeleccionado.id,
        cantidad,
        modo: esSuscripcion ? 'subscription' : 'payment',
        success_url: window.location.href,
        cancel_url: window.location.href,
      });
      if (res.checkout_url) {
        window.location.href = res.checkout_url;
      }
    } catch (err: any) {
      showToast(err.message || 'Error al iniciar pago con tarjeta', 'error');
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="bg-white dark:bg-neutral-900 rounded-2xl p-12 border border-slate-200 dark:border-neutral-800">
        <Loader mensaje="Cargando catálogo oficial de tarifas..." />
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white dark:bg-neutral-900 rounded-2xl p-8 border border-rose-200 dark:border-rose-900/60 text-center text-rose-600 dark:text-rose-400 font-semibold text-sm">
        {error}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white dark:bg-neutral-900 rounded-2xl p-4 sm:p-6 border border-slate-200 dark:border-neutral-800 transition-colors">
        <div className="flex items-center space-x-2 text-slate-900 dark:text-neutral-100 font-bold text-base sm:text-lg mb-1">
          <Tag className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
          <h2>Tarifas Oficiales y Paquetes de Renta</h2>
        </div>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-neutral-400 leading-relaxed max-w-2xl">
          Elige el esquema que mejor se adapte a tu práctica clínica. Las horas sueltas y bloques tienen 6 meses de vigencia (Regla R9); los paquetes de <strong>Medio Turno (36h/sem)</strong> y <strong>Consultorio Completo (72h/sem)</strong> caducan semanalmente.
        </p>
      </div>

      {/* Grid de Productos */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
        {productos.map((prod) => {
          const costoPorHora =
            prod.horas_incluidas > 0
              ? Math.round(prod.precio / prod.horas_incluidas)
              : prod.precio;

          const esDestacado = prod.descuento_pct >= 20;

          return (
            <div
              key={prod.id}
              className={`bg-white dark:bg-neutral-900 rounded-2xl p-5 sm:p-6 border transition-all flex flex-col justify-between relative ${
                esDestacado
                  ? 'border-slate-900 dark:border-neutral-200 ring-2 ring-slate-900/10 dark:ring-neutral-200/20'
                  : 'border-slate-200 dark:border-neutral-800'
              }`}
            >
              {prod.descuento_pct > 0 && (
                <div className="absolute top-4 right-4">
                  <span className="bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[11px] font-bold px-2.5 py-1 rounded-full border border-emerald-300 dark:border-emerald-800 flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                    {prod.descuento_pct}% Ahorro
                  </span>
                </div>
              )}

              <div>
                <h3 className="font-bold text-base sm:text-lg text-slate-900 dark:text-neutral-100">
                  {prod.nombre}
                </h3>
                <span className="text-xs text-slate-400 dark:text-neutral-500 capitalize block mt-0.5">
                  Modalidad: {prod.tipo.replace('_', ' ')}
                </span>

                {/* Precio */}
                <div className="my-4">
                  <span className="text-3xl font-black text-slate-900 dark:text-neutral-100">
                    {formatCurrency(prod.precio)}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-neutral-400 block mt-1 font-medium">
                    {prod.horas_incluidas > 1
                      ? `Equivalente a ${formatCurrency(costoPorHora)} / hora`
                      : 'Por hora individual'}
                  </span>
                  {prod.descuento_pct > 0 && prod.horas_incluidas > 0 && (
                    <span className="inline-block mt-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-md">
                      Ahorras {formatCurrency(Math.max(0, prod.horas_incluidas * 220 - prod.precio))} vs. horas sueltas ({formatCurrency(prod.horas_incluidas * 220)})
                    </span>
                  )}
                </div>

                {/* Beneficios */}
                <ul className="space-y-2 text-xs text-slate-600 dark:text-neutral-300 border-t border-slate-100 dark:border-neutral-800 pt-4 mb-6">
                  {prod.tipo === 'turno' || prod.tipo === 'consultorio_completo' ? (
                    <>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
                        <span>
                          <strong>1 paquete = {prod.tipo === 'turno' ? '36h' : '72h'}/semana</strong>
                        </span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
                        <span>Caducidad semanal (7 días)</span>
                      </li>
                    </>
                  ) : (
                    <>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
                        <span>
                          <strong>{prod.horas_incluidas}</strong>{' '}
                          {prod.horas_incluidas === 1 ? 'hora incluida' : 'horas incluidas'}
                        </span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
                        <span>Vigencia de {prod.vigencia_meses || 6} meses</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
                        <span>Renovación acumulativa (R9)</span>
                      </li>
                    </>
                  )}
                  <li className="flex items-center gap-2">
                    <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
                    <span>Acceso a los 5 consultorios</span>
                  </li>
                </ul>
              </div>

              {/* Botón CTA táctil */}
              <button
                onClick={() => abrirModalCompra(prod)}
                className={`w-full min-h-[48px] py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center space-x-2 transition-all active:scale-95 ${
                  esDestacado
                    ? 'bg-slate-900 dark:bg-neutral-100 hover:bg-slate-800 dark:hover:bg-neutral-200 text-white dark:text-neutral-900 shadow-md'
                    : 'bg-slate-100 dark:bg-neutral-800 hover:bg-slate-200 dark:hover:bg-neutral-700 text-slate-800 dark:text-neutral-200'
                }`}
              >
                <span>Adquirir Paquete</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          );
        })}
      </div>

      <div className="bg-slate-50 dark:bg-neutral-800/60 rounded-2xl p-4 border border-slate-200 dark:border-neutral-700/80 text-xs text-slate-600 dark:text-neutral-300 flex items-center gap-3">
        <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
        <span>
          Las compras por transferencia se validan sin comisiones y acreditan tus créditos del tipo de paquete elegido.
        </span>
      </div>

      {/* Modal de Pago (F7.3 Transferencia Manual / F7.4-F7.5 Stripe) */}
      <Modal
        isOpen={!!productoSeleccionado}
        onClose={() => !isSubmitting && setProductoSeleccionado(null)}
        title={productoSeleccionado ? `Adquirir: ${productoSeleccionado.nombre}` : 'Adquirir Paquete'}
        maxWidth="md"
      >
        {productoSeleccionado && (
          <div className="space-y-4">
            <div className="p-3.5 bg-slate-50 dark:bg-neutral-800/60 rounded-xl border border-slate-200 dark:border-neutral-700 flex items-center justify-between">
              <div>
                <p className="text-sm font-bold text-slate-900 dark:text-neutral-100">
                  {productoSeleccionado.nombre}
                </p>
                <p className="text-xs text-slate-500 dark:text-neutral-400">
                  {productoSeleccionado.horas_incluidas * cantidad} hrs • Tipo: {productoSeleccionado.tipo.replace('_', ' ')}
                </p>
              </div>
              <div className="text-right">
                <p className="text-lg font-black text-emerald-600 dark:text-emerald-400">
                  {formatCurrency(productoSeleccionado.precio * cantidad)}
                </p>
              </div>
            </div>

            {/* Cantidad */}
            <div className="flex items-center justify-between text-xs">
              <label className="font-semibold text-slate-700 dark:text-neutral-300">Cantidad de paquetes:</label>
              <input
                type="number"
                min={1}
                max={20}
                value={cantidad}
                onChange={(e) => setCantidad(Math.max(1, Number(e.target.value) || 1))}
                className="w-20 rounded-lg border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-2.5 py-1.5 text-center font-bold"
              />
            </div>

            {/* Selector de método */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMetodoPago('transferencia')}
                className={`min-h-[48px] p-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition-all ${
                  metodoPago === 'transferencia'
                    ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-neutral-700 text-slate-600 dark:text-neutral-400'
                }`}
              >
                <Building2 className="w-4 h-4" />
                <span>Transferencia (0% comisión)</span>
              </button>

              <button
                type="button"
                onClick={() => setMetodoPago('stripe')}
                disabled={!pagosConfig?.stripe_enabled}
                className={`min-h-[48px] p-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
                  metodoPago === 'stripe'
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300'
                    : 'border-slate-200 dark:border-neutral-700 text-slate-600 dark:text-neutral-400'
                }`}
              >
                <CreditCard className="w-4 h-4" />
                <span>{pagosConfig?.stripe_enabled ? 'Tarjeta (Stripe)' : 'Tarjeta (Próximamente)'}</span>
              </button>
            </div>

            {metodoPago === 'transferencia' ? (
              <form onSubmit={handleEnviarTransferencia} className="space-y-3">
                {(pagosConfig?.banco_clabe || pagosConfig?.banco_nombre) && (
                  <div className="p-3 bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50 rounded-xl text-xs space-y-1">
                    <p className="font-bold text-blue-900 dark:text-blue-300">Datos para Transferencia:</p>
                    {pagosConfig.banco_nombre && <p>Banco: <strong>{pagosConfig.banco_nombre}</strong></p>}
                    {pagosConfig.banco_titular && <p>Titular: <strong>{pagosConfig.banco_titular}</strong></p>}
                    {pagosConfig.banco_clabe && <p>CLABE: <strong className="font-mono">{pagosConfig.banco_clabe}</strong></p>}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1">
                    Comprobante de pago (Imagen o PDF, máx 5MB) *
                  </label>
                  <label className="flex items-center justify-center gap-2 w-full min-h-[48px] px-4 py-3 rounded-xl border-2 border-dashed border-slate-300 dark:border-neutral-700 hover:border-emerald-500 cursor-pointer text-xs text-slate-600 dark:text-neutral-400">
                    <Upload className="w-4 h-4 text-emerald-600" />
                    <span>{archivo ? archivo.name : 'Seleccionar archivo JPG, PNG, WEBP o PDF'}</span>
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,.pdf,image/*,application/pdf"
                      className="hidden"
                      onChange={(e) => setArchivo(e.target.files?.[0] || null)}
                    />
                  </label>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1">
                    Número de referencia / clave de rastreo (opcional)
                  </label>
                  <input
                    type="text"
                    value={referencia}
                    onChange={(e) => setReferencia(e.target.value)}
                    placeholder="Ej. SPEI-123456"
                    className="w-full rounded-xl border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-xs min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1">
                    Notas adicionales (opcional)
                  </label>
                  <textarea
                    value={notasUsuario}
                    onChange={(e) => setNotasUsuario(e.target.value)}
                    rows={2}
                    className="w-full rounded-xl border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-xs"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setProductoSeleccionado(null)}
                    disabled={isSubmitting}
                    className="min-h-[48px] px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-neutral-400 hover:bg-slate-100 dark:hover:bg-neutral-800"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="min-h-[48px] px-5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-md disabled:opacity-50"
                  >
                    {isSubmitting ? 'Subiendo...' : 'Enviar Comprobante'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                <label className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800/50 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={esSuscripcion}
                    onChange={(e) => setEsSuscripcion(e.target.checked)}
                    className="w-4 h-4 rounded text-blue-600"
                  />
                  <Repeat className="w-4 h-4 text-blue-600 flex-shrink-0" />
                  <span>Configurar como suscripción mensual automática (Stripe Billing)</span>
                </label>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setProductoSeleccionado(null)}
                    disabled={isSubmitting}
                    className="min-h-[48px] px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-neutral-400"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handlePagarStripe}
                    disabled={isSubmitting}
                    className="min-h-[48px] px-5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white shadow-md disabled:opacity-50 flex items-center gap-2"
                  >
                    <CreditCard className="w-4 h-4" />
                    <span>{isSubmitting ? 'Redirigiendo...' : 'Pagar con tarjeta'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
