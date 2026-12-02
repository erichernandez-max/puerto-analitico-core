import { request } from './client';
import { MetricasResponse } from '../types/metricas';
import {
  UsuarioAdmin,
  NuevoUsuarioPayload,
  AjusteSaldoPayload,
  CambiarEstadoPayload,
  BloqueoPayload,
  BloqueoItem,
  ConsultorioSimple,
  ReservaAdmin,
} from '../types/usuarios';

export async function fetchMetricas(desde?: string, hasta?: string): Promise<MetricasResponse> {
  const params = new URLSearchParams();
  if (desde) params.append('desde', desde);
  if (hasta) params.append('hasta', hasta);
  const query = params.toString();
  return request<MetricasResponse>(`/admin/metricas${query ? '?' + query : ''}`);
}

export async function fetchUsuarios(): Promise<UsuarioAdmin[]> {
  return request<UsuarioAdmin[]>('/admin/usuarios');
}

export async function crearUsuario(payload: NuevoUsuarioPayload): Promise<UsuarioAdmin> {
  return request<UsuarioAdmin>('/admin/usuarios', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function ajustarSaldo(userId: number, payload: AjusteSaldoPayload): Promise<unknown> {
  return request(`/admin/usuarios/${userId}/saldo`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function cambiarEstadoUsuario(userId: number, payload: CambiarEstadoPayload): Promise<unknown> {
  return request(`/admin/usuarios/${userId}/congelar`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchBloqueos(): Promise<BloqueoItem[]> {
  return request<BloqueoItem[]>('/admin/bloqueos');
}

export async function crearBloqueo(payload: BloqueoPayload): Promise<unknown> {
  return request('/admin/bloqueos', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function eliminarBloqueo(id: number): Promise<unknown> {
  return request(`/admin/bloqueos/${id}`, {
    method: 'DELETE',
  });
}

export async function fetchConsultorios(): Promise<ConsultorioSimple[]> {
  return request<ConsultorioSimple[]>('/consultorios');
}

export async function fetchReservasAdmin(filtros?: {
  consultorio_id?: number;
  fecha?: string;
  estado?: string;
}): Promise<ReservaAdmin[]> {
  const params = new URLSearchParams();
  if (filtros?.consultorio_id && filtros.consultorio_id > 0) {
    params.append('consultorio_id', String(filtros.consultorio_id));
  }
  if (filtros?.fecha) {
    params.append('fecha', filtros.fecha);
  }
  if (filtros?.estado) {
    params.append('estado', filtros.estado);
  }
  const query = params.toString();
  return request<ReservaAdmin[]>(`/admin/reservas${query ? '?' + query : ''}`);
}

export async function marcarNoShow(id: number): Promise<unknown> {
  return request(`/reservas/${id}/no-show`, {
    method: 'POST',
  });
}

export async function cancelarReservaAdmin(id: number, motivo?: string): Promise<unknown> {
  return request(`/admin/reservas/${id}/cancelar`, {
    method: 'POST',
    body: JSON.stringify({ motivo: motivo || 'Cancelación forzosa por administración' }),
  });
}

export async function fetchConfiguracion(): Promise<Record<string, string>> {
  return request<Record<string, string>>('/admin/configuracion');
}

export async function fetchDisponibilidadAdmin(
  consultorioId: number,
  fechaDesde: string,
  fechaHasta: string
): Promise<any[]> {
  const params = new URLSearchParams({
    consultorio_id: String(consultorioId),
    fecha_desde: fechaDesde,
    fecha_hasta: fechaHasta,
  });
  return request<any[]>(`/disponibilidad?${params.toString()}`);
}

export async function updateConfiguracion(reglas: Record<string, string>): Promise<{
  mensaje: string;
  reglas: Record<string, string>;
}> {
  return request('/admin/configuracion', {
    method: 'POST',
    body: JSON.stringify(reglas),
  });
}

export interface PagoAdminItem {
  id: number;
  user_id: number;
  usuario_nombre: string | null;
  usuario_email: string | null;
  producto_id: number;
  producto_nombre: string | null;
  producto_tipo: string | null;
  horas_incluidas: number;
  cantidad: number;
  monto: number;
  metodo: string;
  estado: 'pendiente' | 'aprobado' | 'rechazado';
  comprobante_url: string | null;
  referencia: string | null;
  notas_usuario: string | null;
  admin_notas: string | null;
  created_at: string;
}

export interface PermisoAdminItem {
  id: number;
  user_id: number;
  usuario_nombre: string | null;
  usuario_email: string | null;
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

export async function fetchPagosAdmin(estado?: string): Promise<PagoAdminItem[]> {
  const q = estado ? `?estado=${encodeURIComponent(estado)}` : '';
  return request<PagoAdminItem[]>(`/admin/pagos${q}`);
}

export async function aprobarPagoAdmin(id: number, adminNotas?: string): Promise<{ mensaje: string }> {
  return request(`/admin/pagos/${id}/aprobar`, {
    method: 'POST',
    body: JSON.stringify({ admin_notas: adminNotas || '' }),
  });
}

export async function rechazarPagoAdmin(id: number, adminNotas?: string): Promise<{ mensaje: string }> {
  return request(`/admin/pagos/${id}/rechazar`, {
    method: 'POST',
    body: JSON.stringify({ admin_notas: adminNotas || '' }),
  });
}

export async function fetchPermisosAdmin(estado?: string): Promise<PermisoAdminItem[]> {
  const q = estado ? `?estado=${encodeURIComponent(estado)}` : '';
  return request<PermisoAdminItem[]>(`/admin/permisos-reserva${q}`);
}

export async function responderPermisoAdmin(
  id: number,
  accion: 'aprobar' | 'rechazar',
  adminNotas?: string
): Promise<{ mensaje: string }> {
  return request(`/admin/permisos-reserva/${id}/responder`, {
    method: 'POST',
    body: JSON.stringify({ accion, admin_notas: adminNotas || '' }),
  });
}

export async function descargarHistorialAdminCsv(): Promise<void> {
  const res = await request<{ filename: string; csv: string }>('/admin/historial/csv');
  const blob = new Blob([res.csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', res.filename || 'respaldo-pagos-creditos.csv');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
