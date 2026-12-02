import { request, getPuertoConfig, ApiError } from './client';

export interface PagosConfig {
  banco_nombre: string;
  banco_titular: string;
  banco_clabe: string;
  stripe_enabled: boolean;
  stripe_publishable_key: string;
}

export interface PagoItem {
  id: number;
  user_id: number;
  producto_id: number;
  producto_nombre: string | null;
  producto_tipo: string | null;
  horas_incluidas: number;
  cantidad: number;
  monto: number;
  metodo: 'transferencia' | 'stripe' | 'suscripcion' | 'manual_admin';
  estado: 'pendiente' | 'aprobado' | 'rechazado';
  comprobante_url: string | null;
  referencia: string | null;
  notas_usuario: string | null;
  admin_notas: string | null;
  saldo_id: number | null;
  created_at: string;
}

export interface PermisoReservaItem {
  id: number;
  user_id: number;
  consultorio_id: number;
  consultorio_nombre: string | null;
  fecha_inicio: string;
  fecha_fin: string;
  tipo: string;
  motivo: string;
  estado: 'pendiente' | 'aprobada' | 'rechazada' | 'usada';
  admin_notas: string | null;
  created_at: string;
}

export async function fetchPagosConfig(): Promise<PagosConfig> {
  return request<PagosConfig>('/pagos/config');
}

export async function fetchMisPagos(): Promise<PagoItem[]> {
  return request<PagoItem[]>('/me/pagos');
}

export async function subirTransferencia(formData: FormData): Promise<{
  id: number;
  estado: string;
  monto: number;
  comprobante_url: string;
  mensaje: string;
}> {
  const config = getPuertoConfig();
  const baseUrl = config.apiUrl.replace(/\/+$/, '');
  const headers: Record<string, string> = {};
  if (config.nonce) {
    headers['X-WP-Nonce'] = config.nonce;
  }

  const response = await fetch(`${baseUrl}/pagos/transferencia`, {
    method: 'POST',
    headers,
    body: formData,
  });

  const data = await response.json();
  if (!response.ok) {
    throw new ApiError(
      data?.message || 'Error al subir el comprobante',
      data?.code || 'upload_error',
      response.status
    );
  }
  return data?.data ?? data;
}

export async function crearStripeCheckout(payload: {
  producto_id: number;
  cantidad?: number;
  modo?: 'payment' | 'subscription';
  success_url?: string;
  cancel_url?: string;
}): Promise<{ pago_id: number; session_id: string; checkout_url: string }> {
  return request('/pagos/stripe/checkout', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function descargarHistorialCsv(): Promise<void> {
  const res = await request<{ filename: string; csv: string }>('/me/historial/csv');
  const blob = new Blob([res.csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', res.filename || 'historial-puerto-analitico.csv');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function solicitarPermisoReserva(payload: {
  consultorio_id: number;
  fecha_inicio: string;
  fecha_fin: string;
  tipo: string;
  motivo?: string;
}): Promise<{ id: number; estado: string; mensaje: string }> {
  return request('/permisos-reserva', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchMisPermisos(): Promise<PermisoReservaItem[]> {
  return request<PermisoReservaItem[]>('/me/permisos-reserva');
}
