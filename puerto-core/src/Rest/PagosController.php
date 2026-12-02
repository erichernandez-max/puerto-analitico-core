<?php
declare(strict_types=1);

namespace PuertoCore\Rest;

use DateTimeImmutable;
use Exception;
use PuertoCore\Config\Constants;
use PuertoCore\Config\Reglas;
use PuertoCore\Services\SaldoManager;
use WP_Error;
use WP_REST_Request;
use WP_REST_Response;
use WP_REST_Server;

if (!defined('ABSPATH')) {
    exit;
}

/**
 * Controlador REST para pasarela de pagos (transferencia manual F7.3, Stripe Checkout F7.4,
 * suscripciones F7.5) e historial CSV (F7.2).
 */
class PagosController extends RestController
{
    public function registerRoutes(): void
    {
        // GET /pagos/config - Info bancaria y estado de Stripe para el frontend
        register_rest_route($this->getNamespace(), '/pagos/config', [
            [
                'methods'             => WP_REST_Server::READABLE,
                'callback'            => [$this, 'getPagosConfig'],
                'permission_callback' => [$this, 'checkLoggedIn'],
            ],
        ]);

        // POST /pagos/transferencia - Subir comprobante de transferencia (F7.3)
        register_rest_route($this->getNamespace(), '/pagos/transferencia', [
            [
                'methods'             => WP_REST_Server::CREATABLE,
                'callback'            => [$this, 'subirTransferencia'],
                'permission_callback' => [$this, 'checkLoggedIn'],
            ],
        ]);

        // GET /me/pagos - Historial de pagos del usuario
        register_rest_route($this->getNamespace(), '/me/pagos', [
            [
                'methods'             => WP_REST_Server::READABLE,
                'callback'            => [$this, 'getMisPagos'],
                'permission_callback' => [$this, 'checkLoggedIn'],
            ],
        ]);

        // GET /me/historial/csv - Descargar historial de pagos y créditos (F7.2)
        register_rest_route($this->getNamespace(), '/me/historial/csv', [
            [
                'methods'             => WP_REST_Server::READABLE,
                'callback'            => [$this, 'exportarHistorialUsuarioCsv'],
                'permission_callback' => [$this, 'checkLoggedIn'],
            ],
        ]);

        // GET /admin/pagos - Lista de pagos para administración (F7.3)
        register_rest_route($this->getNamespace(), '/admin/pagos', [
            [
                'methods'             => WP_REST_Server::READABLE,
                'callback'            => [$this, 'getPagosAdmin'],
                'permission_callback' => [$this, 'checkAdmin'],
            ],
        ]);

        // POST /admin/pagos/{id}/aprobar
        register_rest_route($this->getNamespace(), '/admin/pagos/(?P<id>\d+)/aprobar', [
            [
                'methods'             => WP_REST_Server::CREATABLE,
                'callback'            => [$this, 'aprobarPago'],
                'permission_callback' => [$this, 'checkAdmin'],
            ],
        ]);

        // POST /admin/pagos/{id}/rechazar
        register_rest_route($this->getNamespace(), '/admin/pagos/(?P<id>\d+)/rechazar', [
            [
                'methods'             => WP_REST_Server::CREATABLE,
                'callback'            => [$this, 'rechazarPago'],
                'permission_callback' => [$this, 'checkAdmin'],
            ],
        ]);

        // GET /admin/historial/csv - Descargar historial global de pagos y créditos (F7.2)
        register_rest_route($this->getNamespace(), '/admin/historial/csv', [
            [
                'methods'             => WP_REST_Server::READABLE,
                'callback'            => [$this, 'exportarHistorialAdminCsv'],
                'permission_callback' => [$this, 'checkAdmin'],
            ],
        ]);

        // POST /pagos/stripe/checkout - Crear sesión de Stripe Checkout (F7.4 / F7.5)
        register_rest_route($this->getNamespace(), '/pagos/stripe/checkout', [
            [
                'methods'             => WP_REST_Server::CREATABLE,
                'callback'            => [$this, 'crearStripeCheckout'],
                'permission_callback' => [$this, 'checkLoggedIn'],
            ],
        ]);

        // POST /pagos/stripe/webhook - Webhook público de Stripe (F7.4 / F7.5)
        register_rest_route($this->getNamespace(), '/pagos/stripe/webhook', [
            [
                'methods'             => WP_REST_Server::CREATABLE,
                'callback'            => [$this, 'handleStripeWebhook'],
                'permission_callback' => '__return_true',
            ],
        ]);
    }

    public function getPagosConfig(WP_REST_Request $request): WP_REST_Response
    {
        $stripeEnabled = Reglas::get('stripe_enabled', '0') === '1' && !empty(Reglas::get('stripe_secret_key', ''));

        return $this->success([
            'banco_nombre'           => (string) Reglas::get('banco_nombre', ''),
            'banco_titular'          => (string) Reglas::get('banco_titular', 'Puerto Analítico'),
            'banco_clabe'            => (string) Reglas::get('banco_clabe', ''),
            'stripe_enabled'         => $stripeEnabled,
            'stripe_publishable_key' => $stripeEnabled ? (string) Reglas::get('stripe_publishable_key', '') : '',
        ]);
    }

    public function subirTransferencia(WP_REST_Request $request): WP_REST_Response|WP_Error
    {
        global $wpdb;

        $userId     = get_current_user_id();
        $productoId = (int) $request->get_param('producto_id');
        $cantidad   = max(1, (int) ($request->get_param('cantidad') ?: 1));
        $referencia = sanitize_text_field((string) ($request->get_param('referencia') ?: ''));
        $notas      = sanitize_textarea_field((string) ($request->get_param('notas_usuario') ?: ''));

        if ($productoId <= 0) {
            return $this->error('puerto_producto_invalido', __('Debes seleccionar un paquete válido.', 'puerto-core'), 400);
        }

        $tablaProductos = $wpdb->prefix . Constants::TABLE_PRODUCTOS;
        $producto = $wpdb->get_row($wpdb->prepare(
            "SELECT id, nombre, tipo, horas_incluidas, precio FROM {$tablaProductos} WHERE id = %d AND activo = 1",
            $productoId
        ), ARRAY_A);

        if (!$producto) {
            return $this->error('puerto_producto_no_encontrado', __('El paquete seleccionado no existe o no está activo.', 'puerto-core'), 404);
        }

        // Manejo del archivo comprobante
        $files = $request->get_file_params();
        if (empty($files['comprobante']) || empty($files['comprobante']['tmp_name'])) {
            return $this->error('puerto_comprobante_requerido', __('Debes adjuntar el comprobante de transferencia (imagen o PDF).', 'puerto-core'), 400);
        }

        $archivo = $files['comprobante'];
        $maxBytes = 5 * 1024 * 1024; // 5 MB
        if (($archivo['size'] ?? 0) > $maxBytes) {
            return $this->error('puerto_archivo_muy_grande', __('El comprobante no debe exceder 5 MB.', 'puerto-core'), 400);
        }

        $ext = strtolower(pathinfo((string) ($archivo['name'] ?? ''), PATHINFO_EXTENSION));
        $permitidas = ['jpg', 'jpeg', 'png', 'webp', 'pdf'];
        if (!in_array($ext, $permitidas, true)) {
            return $this->error('puerto_formato_invalido', __('Formato no permitido. Usa JPG, PNG, WEBP o PDF.', 'puerto-core'), 400);
        }

        if (!function_exists('wp_handle_upload')) {
            require_once ABSPATH . 'wp-admin/includes/file.php';
        }

        $uploadOverrides = [
            'test_form' => false,
            'mimes'     => [
                'jpg|jpeg|jpe' => 'image/jpeg',
                'png'          => 'image/png',
                'webp'         => 'image/webp',
                'pdf'          => 'application/pdf',
            ],
        ];
        $movido = wp_handle_upload($archivo, $uploadOverrides);
        if (!empty($movido['error']) || empty($movido['url'])) {
            return $this->error('puerto_error_upload', $movido['error'] ?? __('No se pudo guardar el comprobante.', 'puerto-core'), 500);
        }

        $monto = round((float) $producto['precio'] * $cantidad, 2);
        $ahora = (new DateTimeImmutable('now', Reglas::timezone()))->format('Y-m-d H:i:s');

        $tablaPagos = $wpdb->prefix . Constants::TABLE_PAGOS;
        $wpdb->insert(
            $tablaPagos,
            [
                'user_id'         => $userId,
                'producto_id'     => $productoId,
                'cantidad'        => $cantidad,
                'monto'           => $monto,
                'metodo'          => 'transferencia',
                'estado'          => 'pendiente',
                'comprobante_url' => esc_url_raw((string) $movido['url']),
                'referencia'      => $referencia,
                'notas_usuario'   => $notas,
                'created_at'      => $ahora,
                'updated_at'      => $ahora,
            ],
            ['%d', '%d', '%d', '%f', '%s', '%s', '%s', '%s', '%s', '%s', '%s']
        );

        $pagoId = (int) $wpdb->insert_id;

        // Notificar al administrador
        $adminEmail = get_option('admin_email');
        $user = get_userdata($userId);
        if (!empty($adminEmail) && $user) {
            $asunto = sprintf('[Puerto Analítico] Nuevo comprobante de pago #%d', $pagoId);
            $cuerpo = sprintf(
                "El terapeuta %s (%s) subió un comprobante de transferencia.\n\nPaquete: %s (x%d)\nMonto: $%.2f MXN\nReferencia: %s\nComprobante: %s\n\nRevisa y aprueba en el Panel Administrativo.",
                $user->display_name,
                $user->user_email,
                $producto['nombre'],
                $cantidad,
                $monto,
                $referencia ?: 'N/A',
                $movido['url']
            );
            @wp_mail($adminEmail, $asunto, $cuerpo);
        }

        return $this->success([
            'id'              => $pagoId,
            'estado'          => 'pendiente',
            'monto'           => $monto,
            'comprobante_url' => $movido['url'],
            'mensaje'         => __('Comprobante recibido. El administrador validará tu pago y acreditará tus créditos.', 'puerto-core'),
        ], 201);
    }

    public function getMisPagos(WP_REST_Request $request): WP_REST_Response
    {
        global $wpdb;

        $userId = get_current_user_id();
        $tablaPagos     = $wpdb->prefix . Constants::TABLE_PAGOS;
        $tablaProductos = $wpdb->prefix . Constants::TABLE_PRODUCTOS;

        $rows = $wpdb->get_results($wpdb->prepare(
            "SELECT pg.*, pr.nombre AS producto_nombre, pr.tipo AS producto_tipo, pr.horas_incluidas
             FROM {$tablaPagos} pg
             LEFT JOIN {$tablaProductos} pr ON pr.id = pg.producto_id
             WHERE pg.user_id = %d
             ORDER BY pg.created_at DESC
             LIMIT 50",
            $userId
        ), ARRAY_A);

        return $this->success(array_map([$this, 'formatPago'], $rows ?: []));
    }

    public function getPagosAdmin(WP_REST_Request $request): WP_REST_Response
    {
        global $wpdb;

        $estado = $request->get_param('estado');
        $tablaPagos     = $wpdb->prefix . Constants::TABLE_PAGOS;
        $tablaProductos = $wpdb->prefix . Constants::TABLE_PRODUCTOS;
        $tablaUsers     = $wpdb->users;

        $where = '1=1';
        $params = [];
        if (!empty($estado)) {
            $where = 'pg.estado = %s';
            $params[] = sanitize_text_field((string) $estado);
        }

        $sql = "SELECT pg.*, pr.nombre AS producto_nombre, pr.tipo AS producto_tipo, pr.horas_incluidas,
                       u.display_name AS usuario_nombre, u.user_email AS usuario_email
                FROM {$tablaPagos} pg
                LEFT JOIN {$tablaProductos} pr ON pr.id = pg.producto_id
                LEFT JOIN {$tablaUsers} u ON u.ID = pg.user_id
                WHERE {$where}
                ORDER BY FIELD(pg.estado, 'pendiente', 'aprobado', 'rechazado'), pg.created_at DESC
                LIMIT 150";

        $rows = empty($params)
            ? $wpdb->get_results($sql, ARRAY_A)
            : $wpdb->get_results($wpdb->prepare($sql, ...$params), ARRAY_A);

        return $this->success(array_map([$this, 'formatPago'], $rows ?: []));
    }

    public function aprobarPago(WP_REST_Request $request): WP_REST_Response|WP_Error
    {
        global $wpdb;

        $id         = (int) $request->get_param('id');
        $adminNotas = sanitize_textarea_field((string) ($request->get_param('admin_notas') ?: ''));
        $adminId    = get_current_user_id();
        $tablaPagos = $wpdb->prefix . Constants::TABLE_PAGOS;
        $ahora      = (new DateTimeImmutable('now', Reglas::timezone()))->format('Y-m-d H:i:s');

        $wpdb->query('START TRANSACTION');
        try {
            $pago = $wpdb->get_row($wpdb->prepare(
                "SELECT * FROM {$tablaPagos} WHERE id = %d FOR UPDATE",
                $id
            ), ARRAY_A);

            if (!$pago) {
                $wpdb->query('ROLLBACK');
                return $this->error('puerto_pago_no_encontrado', __('El pago indicado no existe.', 'puerto-core'), 404);
            }

            if ($pago['estado'] !== 'pendiente') {
                $wpdb->query('ROLLBACK');
                return $this->error('puerto_pago_ya_procesado', __('Este pago ya fue procesado anteriormente.', 'puerto-core'), 400);
            }

            $motivo = sprintf('Pago aprobado #%d (%s)', $id, $pago['metodo']);
            $saldoId = SaldoManager::acreditarSaldoPorProducto(
                (int) $pago['user_id'],
                (int) $pago['producto_id'],
                $motivo,
                $adminId,
                max(1, (int) $pago['cantidad'])
            );

            $wpdb->update(
                $tablaPagos,
                [
                    'estado'        => 'aprobado',
                    'admin_user_id' => $adminId,
                    'admin_notas'   => $adminNotas,
                    'saldo_id'      => $saldoId,
                    'updated_at'    => $ahora,
                ],
                ['id' => $id],
                ['%s', '%d', '%s', '%d', '%s'],
                ['%d']
            );

            $wpdb->query('COMMIT');

            $user = get_userdata((int) $pago['user_id']);
            if ($user && !empty($user->user_email)) {
                @wp_mail(
                    $user->user_email,
                    '[Puerto Analítico] Tu pago fue aprobado y tus créditos están disponibles',
                    sprintf(
                        "Hola %s,\n\nTu pago #%d por $%.2f MXN ha sido aprobado. Tus horas ya están acreditadas en tu cuenta.\n%s",
                        $user->display_name,
                        $id,
                        (float) $pago['monto'],
                        $adminNotas ? "Notas: {$adminNotas}" : ''
                    )
                );
            }

            return $this->success([
                'id'       => $id,
                'estado'   => 'aprobado',
                'saldo_id' => $saldoId,
                'mensaje'  => __('Pago aprobado y créditos acreditados correctamente.', 'puerto-core'),
            ]);
        } catch (Exception $e) {
            $wpdb->query('ROLLBACK');
            return $this->error('puerto_error_aprobar_pago', $e->getMessage(), 500);
        }
    }

    public function rechazarPago(WP_REST_Request $request): WP_REST_Response|WP_Error
    {
        global $wpdb;

        $id         = (int) $request->get_param('id');
        $adminNotas = sanitize_textarea_field((string) ($request->get_param('admin_notas') ?: ''));
        $adminId    = get_current_user_id();
        $tablaPagos = $wpdb->prefix . Constants::TABLE_PAGOS;
        $ahora      = (new DateTimeImmutable('now', Reglas::timezone()))->format('Y-m-d H:i:s');

        $pago = $wpdb->get_row($wpdb->prepare("SELECT * FROM {$tablaPagos} WHERE id = %d", $id), ARRAY_A);
        if (!$pago) {
            return $this->error('puerto_pago_no_encontrado', __('El pago indicado no existe.', 'puerto-core'), 404);
        }
        if ($pago['estado'] !== 'pendiente') {
            return $this->error('puerto_pago_ya_procesado', __('Este pago ya fue procesado.', 'puerto-core'), 400);
        }

        $wpdb->update(
            $tablaPagos,
            [
                'estado'        => 'rechazado',
                'admin_user_id' => $adminId,
                'admin_notas'   => $adminNotas,
                'updated_at'    => $ahora,
            ],
            ['id' => $id],
            ['%s', '%d', '%s', '%s'],
            ['%d']
        );

        $user = get_userdata((int) $pago['user_id']);
        if ($user && !empty($user->user_email)) {
            @wp_mail(
                $user->user_email,
                '[Puerto Analítico] Pago rechazado',
                sprintf(
                    "Hola %s,\n\nTu comprobante de pago #%d fue rechazado.\n%s",
                    $user->display_name,
                    $id,
                    $adminNotas ? "Motivo: {$adminNotas}" : 'Por favor verifica tu comprobante o contáctanos.'
                )
            );
        }

        return $this->success([
            'id'      => $id,
            'estado'  => 'rechazado',
            'mensaje' => __('Pago rechazado.', 'puerto-core'),
        ]);
    }

    /**
     * F7.4 / F7.5: Crea sesión en Stripe Checkout (pago único o suscripción mensual).
     */
    public function crearStripeCheckout(WP_REST_Request $request): WP_REST_Response|WP_Error
    {
        global $wpdb;

        $secretKey = (string) Reglas::get('stripe_secret_key', '');
        $enabled   = Reglas::get('stripe_enabled', '0') === '1';
        if (!$enabled || empty($secretKey)) {
            return $this->error('puerto_stripe_no_configurado', __('El pago con tarjeta (Stripe) no está configurado aún.', 'puerto-core'), 400);
        }

        $userId     = get_current_user_id();
        $user       = get_userdata($userId);
        $productoId = (int) $request->get_param('producto_id');
        $cantidad   = max(1, (int) ($request->get_param('cantidad') ?: 1));
        $modo       = $request->get_param('modo') === 'subscription' ? 'subscription' : 'payment';
        $successUrl = esc_url_raw((string) ($request->get_param('success_url') ?: home_url('/puerto-analitico/agendar/?pago=exito')));
        $cancelUrl  = esc_url_raw((string) ($request->get_param('cancel_url') ?: home_url('/puerto-analitico/agendar/?pago=cancelado')));

        $tablaProductos = $wpdb->prefix . Constants::TABLE_PRODUCTOS;
        $producto = $wpdb->get_row($wpdb->prepare(
            "SELECT id, nombre, tipo, horas_incluidas, precio FROM {$tablaProductos} WHERE id = %d AND activo = 1",
            $productoId
        ), ARRAY_A);

        if (!$producto) {
            return $this->error('puerto_producto_no_encontrado', __('Paquete no encontrado.', 'puerto-core'), 404);
        }

        $montoTotal = round((float) $producto['precio'] * $cantidad, 2);
        $unitAmountCentavos = (int) round((float) $producto['precio'] * 100);
        $ahora = (new DateTimeImmutable('now', Reglas::timezone()))->format('Y-m-d H:i:s');

        $tablaPagos = $wpdb->prefix . Constants::TABLE_PAGOS;
        $wpdb->insert(
            $tablaPagos,
            [
                'user_id'     => $userId,
                'producto_id' => $productoId,
                'cantidad'    => $cantidad,
                'monto'       => $montoTotal,
                'metodo'      => $modo === 'subscription' ? 'suscripcion' : 'stripe',
                'estado'      => 'pendiente',
                'created_at'  => $ahora,
                'updated_at'  => $ahora,
            ],
            ['%d', '%d', '%d', '%f', '%s', '%s', '%s', '%s']
        );
        $pagoId = (int) $wpdb->insert_id;

        $body = [
            'mode'                                          => $modo,
            'success_url'                                   => $successUrl,
            'cancel_url'                                    => $cancelUrl,
            'customer_email'                                => $user ? $user->user_email : '',
            'client_reference_id'                           => (string) $pagoId,
            'metadata[pago_id]'                             => (string) $pagoId,
            'metadata[user_id]'                             => (string) $userId,
            'metadata[producto_id]'                         => (string) $productoId,
            'metadata[cantidad]'                            => (string) $cantidad,
            'line_items[0][quantity]'                       => (string) $cantidad,
            'line_items[0][price_data][currency]'           => 'mxn',
            'line_items[0][price_data][unit_amount]'        => (string) $unitAmountCentavos,
            'line_items[0][price_data][product_data][name]' => (string) $producto['nombre'],
        ];

        if ($modo === 'subscription') {
            $body['line_items[0][price_data][recurring][interval]'] = 'month';
        }

        $response = wp_remote_post('https://api.stripe.com/v1/checkout/sessions', [
            'headers' => [
                'Authorization' => 'Bearer ' . $secretKey,
                'Content-Type'  => 'application/x-www-form-urlencoded',
            ],
            'body'    => $body,
            'timeout' => 20,
        ]);

        if (is_wp_error($response)) {
            return $this->error('puerto_stripe_error', $response->get_error_message(), 502);
        }

        $data = json_decode(wp_remote_retrieve_body($response), true);
        if (empty($data['url']) || empty($data['id'])) {
            $msg = $data['error']['message'] ?? __('No se pudo iniciar la sesión de Stripe Checkout.', 'puerto-core');
            return $this->error('puerto_stripe_api_error', $msg, 502);
        }

        $wpdb->update(
            $tablaPagos,
            ['stripe_session_id' => sanitize_text_field((string) $data['id'])],
            ['id' => $pagoId],
            ['%s'],
            ['%d']
        );

        return $this->success([
            'pago_id'      => $pagoId,
            'session_id'   => $data['id'],
            'checkout_url' => $data['url'],
        ]);
    }

    /**
     * F7.4 / F7.5: Webhook de Stripe para acreditar horas automáticamente.
     */
    public function handleStripeWebhook(WP_REST_Request $request): WP_REST_Response|WP_Error
    {
        global $wpdb;

        $payload = $request->get_body();
        $sigHeader = (string) $request->get_header('stripe-signature');
        $webhookSecret = (string) Reglas::get('stripe_webhook_secret', '');

        if (!empty($webhookSecret)) {
            if (!$this->verifyStripeSignature($payload, $sigHeader, $webhookSecret)) {
                return $this->error('puerto_stripe_firma_invalida', 'Firma de webhook inválida.', 400);
            }
        }

        $event = json_decode($payload, true);
        if (!is_array($event) || empty($event['type'])) {
            return $this->error('puerto_stripe_payload_invalido', 'Payload inválido.', 400);
        }

        $type = (string) $event['type'];
        $obj = $event['data']['object'] ?? [];
        $tablaPagos = $wpdb->prefix . Constants::TABLE_PAGOS;
        $ahora = (new DateTimeImmutable('now', Reglas::timezone()))->format('Y-m-d H:i:s');

        if ($type === 'checkout.session.completed' && (($obj['payment_status'] ?? '') === 'paid')) {
            $sessionId = sanitize_text_field((string) ($obj['id'] ?? ''));
            $pagoId    = (int) ($obj['metadata']['pago_id'] ?? $obj['client_reference_id'] ?? 0);

            $wpdb->query('START TRANSACTION');
            try {
                $pago = $pagoId > 0
                    ? $wpdb->get_row($wpdb->prepare("SELECT * FROM {$tablaPagos} WHERE id = %d FOR UPDATE", $pagoId), ARRAY_A)
                    : $wpdb->get_row($wpdb->prepare("SELECT * FROM {$tablaPagos} WHERE stripe_session_id = %s FOR UPDATE", $sessionId), ARRAY_A);

                if ($pago && $pago['estado'] === 'pendiente') {
                    $saldoId = SaldoManager::acreditarSaldoPorProducto(
                        (int) $pago['user_id'],
                        (int) $pago['producto_id'],
                        sprintf('Pago Stripe #%d (%s)', (int) $pago['id'], $sessionId),
                        null,
                        max(1, (int) $pago['cantidad'])
                    );

                    $wpdb->update(
                        $tablaPagos,
                        ['estado' => 'aprobado', 'saldo_id' => $saldoId, 'updated_at' => $ahora],
                        ['id' => (int) $pago['id']],
                        ['%s', '%d', '%s'],
                        ['%d']
                    );
                }
                $wpdb->query('COMMIT');
            } catch (Exception $e) {
                $wpdb->query('ROLLBACK');
                return $this->error('puerto_stripe_webhook_error', $e->getMessage(), 500);
            }
        }

        return $this->success(['received' => true]);
    }

    private function verifyStripeSignature(string $payload, string $sigHeader, string $secret): bool
    {
        if (empty($sigHeader)) {
            return false;
        }
        $parts = [];
        foreach (explode(',', $sigHeader) as $item) {
            [$k, $v] = array_pad(explode('=', trim($item), 2), 2, '');
            $parts[$k] = $v;
        }
        if (empty($parts['t']) || empty($parts['v1'])) {
            return false;
        }
        $signedPayload = $parts['t'] . '.' . $payload;
        $expected = hash_hmac('sha256', $signedPayload, $secret);
        return hash_equals($expected, $parts['v1']);
    }

    /**
     * F7.2: Exporta historial de pagos y movimientos de crédito en formato CSV para el usuario actual.
     */
    public function exportarHistorialUsuarioCsv(WP_REST_Request $request): WP_REST_Response
    {
        $userId = get_current_user_id();
        $csv = self::generarCsvHistorial($userId);

        return $this->success([
            'filename' => sprintf('historial-puerto-analitico-%s.csv', date('Y-m-d')),
            'csv'      => $csv,
        ]);
    }

    /**
     * F7.2: Exporta historial completo de pagos y créditos para el administrador.
     */
    public function exportarHistorialAdminCsv(WP_REST_Request $request): WP_REST_Response
    {
        $userId = $request->get_param('user_id') ? (int) $request->get_param('user_id') : null;
        $csv = self::generarCsvHistorial($userId);

        return $this->success([
            'filename' => sprintf('respaldo-pagos-creditos-%s.csv', date('Y-m-d')),
            'csv'      => $csv,
        ]);
    }

    /**
     * Genera el contenido CSV unificado (pagos + movimientos de créditos) con BOM UTF-8.
     */
    public static function generarCsvHistorial(?int $userId = null): string
    {
        global $wpdb;

        $tablaMovs      = $wpdb->prefix . Constants::TABLE_MOVIMIENTOS;
        $tablaPagos     = $wpdb->prefix . Constants::TABLE_PAGOS;
        $tablaSaldos    = $wpdb->prefix . Constants::TABLE_SALDOS;
        $tablaProductos = $wpdb->prefix . Constants::TABLE_PRODUCTOS;
        $tablaUsers     = $wpdb->users;

        $whereMov = $userId ? $wpdb->prepare('WHERE m.user_id = %d', $userId) : '';
        $movimientos = $wpdb->get_results(
            "SELECT m.created_at, u.display_name, u.user_email, m.tipo, m.horas, m.motivo,
                    pr.nombre AS producto_nombre, pr.tipo AS producto_tipo
             FROM {$tablaMovs} m
             LEFT JOIN {$tablaUsers} u ON u.ID = m.user_id
             LEFT JOIN {$tablaSaldos} s ON s.id = m.saldo_id
             LEFT JOIN {$tablaProductos} pr ON pr.id = s.producto_id
             {$whereMov}
             ORDER BY m.created_at DESC",
            ARRAY_A
        );

        $wherePago = $userId ? $wpdb->prepare('WHERE pg.user_id = %d', $userId) : '';
        $pagos = $wpdb->get_results(
            "SELECT pg.created_at, u.display_name, u.user_email, pg.metodo, pg.estado, pg.monto,
                    pg.referencia, pr.nombre AS producto_nombre, pr.tipo AS producto_tipo, pr.horas_incluidas, pg.cantidad
             FROM {$tablaPagos} pg
             LEFT JOIN {$tablaUsers} u ON u.ID = pg.user_id
             LEFT JOIN {$tablaProductos} pr ON pr.id = pg.producto_id
             {$wherePago}
             ORDER BY pg.created_at DESC",
            ARRAY_A
        );

        $fh = fopen('php://temp', 'r+');
        fwrite($fh, "\xEF\xBB\xBF"); // UTF-8 BOM para Excel
        fputcsv($fh, ['Fecha', 'Registro', 'Usuario', 'Email', 'Paquete', 'Tipo Producto', 'Horas', 'Monto (MXN)', 'Metodo / Tipo', 'Estado', 'Detalle / Referencia']);

        foreach ($pagos ?: [] as $p) {
            fputcsv($fh, [
                $p['created_at'],
                'Pago',
                $p['display_name'] ?? '',
                $p['user_email'] ?? '',
                $p['producto_nombre'] ?? '',
                $p['producto_tipo'] ?? '',
                round((float) ($p['horas_incluidas'] ?? 0) * max(1, (int) ($p['cantidad'] ?? 1)), 2),
                number_format((float) $p['monto'], 2, '.', ''),
                $p['metodo'],
                $p['estado'],
                $p['referencia'] ?? '',
            ]);
        }

        foreach ($movimientos ?: [] as $m) {
            fputcsv($fh, [
                $m['created_at'],
                'Movimiento Credito',
                $m['display_name'] ?? '',
                $m['user_email'] ?? '',
                $m['producto_nombre'] ?? 'Ajuste / General',
                $m['producto_tipo'] ?? 'hora_suelta',
                number_format((float) $m['horas'], 2, '.', ''),
                '',
                $m['tipo'],
                'aplicado',
                $m['motivo'] ?? '',
            ]);
        }

        rewind($fh);
        $csv = stream_get_contents($fh);
        fclose($fh);

        return (string) $csv;
    }

    private function formatPago(array $row): array
    {
        return [
            'id'              => (int) $row['id'],
            'user_id'         => (int) $row['user_id'],
            'usuario_nombre'  => $row['usuario_nombre'] ?? null,
            'usuario_email'   => $row['usuario_email'] ?? null,
            'producto_id'     => (int) $row['producto_id'],
            'producto_nombre' => $row['producto_nombre'] ?? null,
            'producto_tipo'   => $row['producto_tipo'] ?? null,
            'horas_incluidas' => isset($row['horas_incluidas']) ? (float) $row['horas_incluidas'] : 0.0,
            'cantidad'        => (int) ($row['cantidad'] ?? 1),
            'monto'           => (float) $row['monto'],
            'metodo'          => (string) $row['metodo'],
            'estado'          => (string) $row['estado'],
            'comprobante_url' => $row['comprobante_url'] ?? null,
            'referencia'      => $row['referencia'] ?? null,
            'notas_usuario'   => $row['notas_usuario'] ?? null,
            'admin_notas'     => $row['admin_notas'] ?? null,
            'saldo_id'        => $row['saldo_id'] ? (int) $row['saldo_id'] : null,
            'created_at'      => (string) $row['created_at'],
        ];
    }
}
