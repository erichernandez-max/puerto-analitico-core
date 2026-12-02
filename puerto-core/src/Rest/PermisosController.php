<?php
declare(strict_types=1);

namespace PuertoCore\Rest;

use DateTimeImmutable;
use PuertoCore\Config\Constants;
use PuertoCore\Config\Reglas;
use WP_Error;
use WP_REST_Request;
use WP_REST_Response;
use WP_REST_Server;

if (!defined('ABSPATH')) {
    exit;
}

/**
 * Controlador REST para solicitudes de permiso de reserva con menos de 24h de anticipación (F7.1).
 */
class PermisosController extends RestController
{
    public function registerRoutes(): void
    {
        // POST /permisos-reserva - Usuario solicita permiso para reservar <24h
        register_rest_route(
            $this->getNamespace(),
            '/permisos-reserva',
            [
                [
                    'methods'             => WP_REST_Server::CREATABLE,
                    'callback'            => [$this, 'solicitarPermiso'],
                    'permission_callback' => [$this, 'checkCanReserve'],
                    'args'                => [
                        'consultorio_id' => [
                            'required'          => true,
                            'type'              => 'integer',
                            'validate_callback' => static fn($v) => is_numeric($v) && (int) $v > 0,
                        ],
                        'fecha_inicio' => [
                            'required'          => true,
                            'type'              => 'string',
                            'sanitize_callback' => 'sanitize_text_field',
                        ],
                        'fecha_fin' => [
                            'required'          => true,
                            'type'              => 'string',
                            'sanitize_callback' => 'sanitize_text_field',
                        ],
                        'tipo' => [
                            'required' => false,
                            'type'     => 'string',
                            'enum'     => ['hora', 'bloque', 'turno', 'completo'],
                            'default'  => 'hora',
                        ],
                        'motivo' => [
                            'required'          => false,
                            'type'              => 'string',
                            'sanitize_callback' => 'sanitize_textarea_field',
                            'default'           => '',
                        ],
                    ],
                ],
            ]
        );

        // GET /me/permisos-reserva - Usuario consulta sus solicitudes
        register_rest_route(
            $this->getNamespace(),
            '/me/permisos-reserva',
            [
                [
                    'methods'             => WP_REST_Server::READABLE,
                    'callback'            => [$this, 'getMisPermisos'],
                    'permission_callback' => [$this, 'checkLoggedIn'],
                ],
            ]
        );

        // GET /admin/permisos-reserva - Admin lista solicitudes
        register_rest_route(
            $this->getNamespace(),
            '/admin/permisos-reserva',
            [
                [
                    'methods'             => WP_REST_Server::READABLE,
                    'callback'            => [$this, 'getPermisosAdmin'],
                    'permission_callback' => [$this, 'checkAdmin'],
                ],
            ]
        );

        // POST /admin/permisos-reserva/{id}/responder - Admin aprueba o rechaza
        register_rest_route(
            $this->getNamespace(),
            '/admin/permisos-reserva/(?P<id>\d+)/responder',
            [
                [
                    'methods'             => WP_REST_Server::CREATABLE,
                    'callback'            => [$this, 'responderPermiso'],
                    'permission_callback' => [$this, 'checkAdmin'],
                    'args'                => [
                        'id' => [
                            'required'          => true,
                            'type'              => 'integer',
                            'validate_callback' => static fn($v) => is_numeric($v) && (int) $v > 0,
                        ],
                        'accion' => [
                            'required' => true,
                            'type'     => 'string',
                            'enum'     => ['aprobar', 'rechazar'],
                        ],
                        'admin_notas' => [
                            'required'          => false,
                            'type'              => 'string',
                            'sanitize_callback' => 'sanitize_textarea_field',
                            'default'           => '',
                        ],
                    ],
                ],
            ]
        );
    }

    public function solicitarPermiso(WP_REST_Request $request): WP_REST_Response|WP_Error
    {
        global $wpdb;

        $userId        = get_current_user_id();
        $consultorioId = (int) $request->get_param('consultorio_id');
        $fechaInicio   = (string) $request->get_param('fecha_inicio');
        $fechaFin      = (string) $request->get_param('fecha_fin');
        $tipo          = (string) ($request->get_param('tipo') ?: 'hora');
        $motivo        = (string) ($request->get_param('motivo') ?: '');

        $tz = Reglas::timezone();
        $ahoraDt = new DateTimeImmutable('now', $tz);
        $inicioDt = new DateTimeImmutable($fechaInicio, $tz);
        $finDt = new DateTimeImmutable($fechaFin, $tz);

        if ($inicioDt <= $ahoraDt) {
            return $this->error('puerto_fecha_pasada', __('No se puede solicitar permiso para una fecha u hora pasada.', 'puerto-core'), 400);
        }
        if ($finDt <= $inicioDt) {
            return $this->error('puerto_fechas_invalidas', __('La fecha de fin debe ser posterior a la de inicio.', 'puerto-core'), 400);
        }

        $tablaPermisos = $wpdb->prefix . Constants::TABLE_PERMISOS_RESERVA;
        $fIniSql = $inicioDt->format('Y-m-d H:i:s');
        $fFinSql = $finDt->format('Y-m-d H:i:s');

        // Evitar duplicados pendientes/aprobados para el mismo slot
        $existente = $wpdb->get_row($wpdb->prepare(
            "SELECT id, estado FROM {$tablaPermisos}
             WHERE user_id = %d AND consultorio_id = %d AND fecha_inicio = %s AND fecha_fin = %s
               AND estado IN ('pendiente', 'aprobada')
             LIMIT 1",
            $userId,
            $consultorioId,
            $fIniSql,
            $fFinSql
        ), ARRAY_A);

        if ($existente) {
            return $this->success([
                'id'      => (int) $existente['id'],
                'estado'  => (string) $existente['estado'],
                'mensaje' => $existente['estado'] === 'aprobada'
                    ? __('Ya cuentas con permiso aprobado para este horario. Puedes reservar ahora.', 'puerto-core')
                    : __('Ya tienes una solicitud pendiente para este horario.', 'puerto-core'),
            ]);
        }

        $ahoraSql = $ahoraDt->format('Y-m-d H:i:s');
        $wpdb->insert(
            $tablaPermisos,
            [
                'user_id'        => $userId,
                'consultorio_id' => $consultorioId,
                'fecha_inicio'   => $fIniSql,
                'fecha_fin'      => $fFinSql,
                'tipo'           => $tipo,
                'motivo'         => $motivo,
                'estado'         => 'pendiente',
                'created_at'     => $ahoraSql,
                'updated_at'     => $ahoraSql,
            ],
            ['%d', '%d', '%s', '%s', '%s', '%s', '%s', '%s', '%s']
        );

        $nuevoId = (int) $wpdb->insert_id;

        // Notificar al administrador por correo
        $adminEmail = get_option('admin_email');
        $user = get_userdata($userId);
        if (!empty($adminEmail) && $user) {
            $asunto = sprintf('[Puerto Analítico] Solicitud de permiso <24h (#%d)', $nuevoId);
            $cuerpo = sprintf(
                "El terapeuta %s (%s) solicita permiso para reservar con menos de 24h de anticipación.\n\nConsultorio ID: %d\nInicio: %s\nFin: %s\nModalidad: %s\nMotivo: %s\n\nIngresa al Panel Administrativo para aprobar o rechazar.",
                $user->display_name,
                $user->user_email,
                $consultorioId,
                $fIniSql,
                $fFinSql,
                $tipo,
                $motivo ?: '(Sin motivo)'
            );
            @wp_mail($adminEmail, $asunto, $cuerpo);
        }

        return $this->success([
            'id'      => $nuevoId,
            'estado'  => 'pendiente',
            'mensaje' => __('Solicitud enviada al administrador. Te notificaremos cuando sea aprobada.', 'puerto-core'),
        ], 201);
    }

    public function getMisPermisos(WP_REST_Request $request): WP_REST_Response
    {
        global $wpdb;

        $userId = get_current_user_id();
        $tablaPermisos     = $wpdb->prefix . Constants::TABLE_PERMISOS_RESERVA;
        $tablaConsultorios = $wpdb->prefix . Constants::TABLE_CONSULTORIOS;

        $rows = $wpdb->get_results($wpdb->prepare(
            "SELECT p.*, c.nombre AS consultorio_nombre
             FROM {$tablaPermisos} p
             LEFT JOIN {$tablaConsultorios} c ON c.id = p.consultorio_id
             WHERE p.user_id = %d
             ORDER BY p.created_at DESC
             LIMIT 50",
            $userId
        ), ARRAY_A);

        return $this->success(array_map([$this, 'formatRow'], $rows ?: []));
    }

    public function getPermisosAdmin(WP_REST_Request $request): WP_REST_Response
    {
        global $wpdb;

        $estado = $request->get_param('estado');
        $tablaPermisos     = $wpdb->prefix . Constants::TABLE_PERMISOS_RESERVA;
        $tablaConsultorios = $wpdb->prefix . Constants::TABLE_CONSULTORIOS;
        $tablaUsers        = $wpdb->users;

        $where = '1=1';
        $params = [];
        if (!empty($estado)) {
            $where = 'p.estado = %s';
            $params[] = sanitize_text_field((string) $estado);
        }

        $sql = "SELECT p.*, c.nombre AS consultorio_nombre, u.display_name AS usuario_nombre, u.user_email AS usuario_email
                FROM {$tablaPermisos} p
                LEFT JOIN {$tablaConsultorios} c ON c.id = p.consultorio_id
                LEFT JOIN {$tablaUsers} u ON u.ID = p.user_id
                WHERE {$where}
                ORDER BY FIELD(p.estado, 'pendiente', 'aprobada', 'rechazada', 'usada'), p.created_at DESC
                LIMIT 100";

        $rows = empty($params)
            ? $wpdb->get_results($sql, ARRAY_A)
            : $wpdb->get_results($wpdb->prepare($sql, ...$params), ARRAY_A);

        return $this->success(array_map([$this, 'formatRow'], $rows ?: []));
    }

    public function responderPermiso(WP_REST_Request $request): WP_REST_Response|WP_Error
    {
        global $wpdb;

        $id         = (int) $request->get_param('id');
        $accion     = (string) $request->get_param('accion');
        $adminNotas = (string) ($request->get_param('admin_notas') ?: '');
        $adminId    = get_current_user_id();

        $tablaPermisos = $wpdb->prefix . Constants::TABLE_PERMISOS_RESERVA;
        $row = $wpdb->get_row($wpdb->prepare("SELECT * FROM {$tablaPermisos} WHERE id = %d", $id), ARRAY_A);

        if (!$row) {
            return $this->error('puerto_permiso_no_encontrado', __('Solicitud no encontrada.', 'puerto-core'), 404);
        }

        if ($row['estado'] !== 'pendiente') {
            return $this->error('puerto_permiso_ya_procesado', __('Esta solicitud ya fue procesada.', 'puerto-core'), 400);
        }

        $nuevoEstado = $accion === 'aprobar' ? 'aprobada' : 'rechazada';
        $ahoraSql = (new DateTimeImmutable('now', Reglas::timezone()))->format('Y-m-d H:i:s');

        $wpdb->update(
            $tablaPermisos,
            [
                'estado'        => $nuevoEstado,
                'admin_user_id' => $adminId,
                'admin_notas'   => $adminNotas,
                'updated_at'    => $ahoraSql,
            ],
            ['id' => $id],
            ['%s', '%d', '%s', '%s'],
            ['%d']
        );

        $user = get_userdata((int) $row['user_id']);
        if ($user && !empty($user->user_email)) {
            $asunto = $nuevoEstado === 'aprobada'
                ? '[Puerto Analítico] Permiso de reserva aprobado'
                : '[Puerto Analítico] Solicitud de permiso rechazada';
            $cuerpo = sprintf(
                "Hola %s,\n\nTu solicitud de permiso para reservar (%s a %s) fue %s.\n%s",
                $user->display_name,
                $row['fecha_inicio'],
                $row['fecha_fin'],
                $nuevoEstado === 'aprobada' ? 'APROBADA. Ya puedes completar tu reserva desde el portal.' : 'RECHAZADA.',
                $adminNotas ? "Notas del administrador: {$adminNotas}" : ''
            );
            @wp_mail($user->user_email, $asunto, $cuerpo);
        }

        return $this->success([
            'id'      => $id,
            'estado'  => $nuevoEstado,
            'mensaje' => $nuevoEstado === 'aprobada'
                ? __('Permiso aprobado correctamente.', 'puerto-core')
                : __('Solicitud rechazada.', 'puerto-core'),
        ]);
    }

    private function formatRow(array $row): array
    {
        return [
            'id'                 => (int) $row['id'],
            'user_id'            => (int) $row['user_id'],
            'usuario_nombre'     => $row['usuario_nombre'] ?? null,
            'usuario_email'      => $row['usuario_email'] ?? null,
            'consultorio_id'     => (int) $row['consultorio_id'],
            'consultorio_nombre' => $row['consultorio_nombre'] ?? null,
            'fecha_inicio'       => (string) $row['fecha_inicio'],
            'fecha_fin'          => (string) $row['fecha_fin'],
            'tipo'               => (string) $row['tipo'],
            'motivo'             => (string) ($row['motivo'] ?? ''),
            'estado'             => (string) $row['estado'],
            'admin_notas'        => $row['admin_notas'] ?? null,
            'created_at'         => (string) $row['created_at'],
        ];
    }
}
