<?php
declare(strict_types=1);

namespace PuertoCore\Services;

use DateTimeImmutable;
use PuertoCore\Config\Constants;
use PuertoCore\Config\Reglas;
use RuntimeException;

if (!defined('ABSPATH')) {
    exit;
}

/**
 * Gestor transaccional de saldos, consumos FIFO, devoluciones y expiraciones.
 * Garantiza integridad absoluta: cero saldos negativos y cero fugas de horas.
 */
class SaldoManager
{
    /**
     * Mapea el tipo de reserva al tipo de producto compatible en puerto_productos.
     */
    public static function mapTipoReservaToProductoTipo(string $tipoReserva): ?string
    {
        return match ($tipoReserva) {
            'hora'     => 'hora_suelta',
            'bloque'   => 'bloque',
            'turno'    => 'turno',
            'completo' => 'consultorio_completo',
            default    => null,
        };
    }

    /**
     * Indica si un tipo de producto corresponde a un paquete semanal
     * ("Medio Turno" = 36h/semana o "Consultorio Completo" = 72h/semana).
     */
    public static function esPaqueteSemanal(string $tipoProducto): bool
    {
        return in_array($tipoProducto, ['turno', 'consultorio_completo'], true);
    }

    /**
     * Calcula la fecha de vencimiento según la naturaleza del paquete:
     * - Paquetes semanales (turno, consultorio_completo): caducan semanalmente (+7 días).
     * - Horas sueltas y bloques: caducan según vigencia en meses (default 6 meses).
     */
    public static function calcularFechaVencimiento(string $tipoProducto, DateTimeImmutable $desde, ?int $vigenciaMeses = null): string
    {
        if (self::esPaqueteSemanal($tipoProducto)) {
            return $desde->modify('+7 days')->format('Y-m-d H:i:s');
        }

        $meses = max(1, $vigenciaMeses ?: Reglas::vigenciaMeses());
        return $desde->modify("+{$meses} months")->format('Y-m-d H:i:s');
    }

    /**
     * Devuelve el saldo total disponible (en horas) sumando los paquetes vigentes no vencidos,
     * restando las horas que ya están apartadas en reservas futuras.
     * Si se indica $tipoReserva ('hora', 'bloque', 'turno', 'completo'), filtra por el tipo de producto compatible.
     */
    public static function getSaldoDisponible(int $userId, ?string $tipoReserva = null): float
    {
        global $wpdb;

        $tablaSaldos    = $wpdb->prefix . Constants::TABLE_SALDOS;
        $tablaProductos = $wpdb->prefix . Constants::TABLE_PRODUCTOS;
        $tz = Reglas::timezone();
        $ahora = (new DateTimeImmutable('now', $tz))->format('Y-m-d H:i:s');

        $productoTipo = $tipoReserva !== null ? self::mapTipoReservaToProductoTipo($tipoReserva) : null;

        if ($productoTipo !== null) {
            if ($productoTipo === 'hora_suelta') {
                // Incluir ajustes legacy sin producto_id (producto_id = 0) como horas sueltas
                $query = $wpdb->prepare(
                    "SELECT COALESCE(SUM(GREATEST(0.00, s.horas_compradas - s.horas_consumidas - s.horas_apartadas)), 0.00)
                     FROM {$tablaSaldos} s
                     LEFT JOIN {$tablaProductos} p ON p.id = s.producto_id
                     WHERE s.user_id = %d
                       AND s.estado = 'vigente'
                       AND s.fecha_vencimiento >= %s
                       AND (p.tipo = 'hora_suelta' OR s.producto_id = 0 OR p.id IS NULL)",
                    $userId,
                    $ahora
                );
            } else {
                $query = $wpdb->prepare(
                    "SELECT COALESCE(SUM(GREATEST(0.00, s.horas_compradas - s.horas_consumidas - s.horas_apartadas)), 0.00)
                     FROM {$tablaSaldos} s
                     INNER JOIN {$tablaProductos} p ON p.id = s.producto_id
                     WHERE s.user_id = %d
                       AND s.estado = 'vigente'
                       AND s.fecha_vencimiento >= %s
                       AND p.tipo = %s",
                    $userId,
                    $ahora,
                    $productoTipo
                );
            }
        } else {
            $query = $wpdb->prepare(
                "SELECT COALESCE(SUM(GREATEST(0.00, horas_compradas - horas_consumidas - horas_apartadas)), 0.00)
                 FROM {$tablaSaldos}
                 WHERE user_id = %d
                   AND estado = 'vigente'
                   AND fecha_vencimiento >= %s",
                $userId,
                $ahora
            );
        }

        return round((float) $wpdb->get_var($query), 2);
    }

    /**
     * Devuelve el desglose completo de saldos vigentes del usuario, agrupado por tipo de producto
     * y con el detalle de cada paquete activo.
     *
     * @return array<string, mixed>
     */
    public static function getSaldosDetallados(int $userId): array
    {
        global $wpdb;

        $tablaSaldos    = $wpdb->prefix . Constants::TABLE_SALDOS;
        $tablaProductos = $wpdb->prefix . Constants::TABLE_PRODUCTOS;
        $tz = Reglas::timezone();
        $ahoraDt = new DateTimeImmutable('now', $tz);
        $ahora = $ahoraDt->format('Y-m-d H:i:s');

        $filas = $wpdb->get_results($wpdb->prepare(
            "SELECT s.id, s.producto_id, s.horas_compradas, s.horas_consumidas, s.horas_apartadas,
                    s.fecha_compra, s.fecha_vencimiento, s.estado, s.renovado_por_compra_id,
                    p.nombre AS producto_nombre, p.tipo AS producto_tipo
             FROM {$tablaSaldos} s
             LEFT JOIN {$tablaProductos} p ON p.id = s.producto_id
             WHERE s.user_id = %d
               AND s.estado = 'vigente'
               AND s.fecha_vencimiento >= %s
             ORDER BY s.fecha_vencimiento ASC, s.id ASC",
            $userId,
            $ahora
        ), ARRAY_A);

        $horasCompradas  = 0.00;
        $horasApartadas  = 0.00;
        $horasConsumidas = 0.00;
        $fechaVencimiento = null;

        $porTipo = [
            'hora_suelta'          => 0.00,
            'bloque'               => 0.00,
            'turno'                => 0.00,
            'consultorio_completo' => 0.00,
        ];

        $saldos = [];

        if (!empty($filas)) {
            foreach ($filas as $fila) {
                $compradas  = (float) ($fila['horas_compradas'] ?? 0.0);
                $consumidas = (float) ($fila['horas_consumidas'] ?? 0.0);
                $apartadas  = (float) ($fila['horas_apartadas'] ?? 0.0);
                $disponibles = max(0.00, round($compradas - $consumidas - $apartadas, 2));

                $horasCompradas  += $compradas;
                $horasConsumidas += $consumidas;
                $horasApartadas  += $apartadas;

                $tipoProd = !empty($fila['producto_tipo']) ? (string) $fila['producto_tipo'] : 'hora_suelta';
                if (!isset($porTipo[$tipoProd])) {
                    $porTipo[$tipoProd] = 0.00;
                }
                $porTipo[$tipoProd] = round($porTipo[$tipoProd] + $disponibles, 2);

                $venceStr = (string) $fila['fecha_vencimiento'];
                $venceDt = new DateTimeImmutable($venceStr, $tz);
                $diasParaVencer = max(0, (int) $ahoraDt->diff($venceDt)->format('%r%a'));

                if ($fechaVencimiento === null || substr($venceStr, 0, 10) > $fechaVencimiento) {
                    $fechaVencimiento = substr($venceStr, 0, 10);
                }

                $saldos[] = [
                    'id'                     => (int) $fila['id'],
                    'producto_id'            => (int) $fila['producto_id'],
                    'producto_nombre'        => $fila['producto_nombre'] ? (string) $fila['producto_nombre'] : 'Hora Suelta (Ajuste)',
                    'producto_tipo'          => $tipoProd,
                    'es_semanal'             => self::esPaqueteSemanal($tipoProd),
                    'horas_compradas'        => round($compradas, 2),
                    'horas_consumidas'       => round($consumidas, 2),
                    'horas_apartadas'        => round($apartadas, 2),
                    'horas_disponibles'      => $disponibles,
                    'fecha_compra'           => (string) $fila['fecha_compra'],
                    'fecha_vencimiento'      => $venceStr,
                    'dias_para_vencer'       => $diasParaVencer,
                    'estado'                 => (string) $fila['estado'],
                    'renovado_por_compra_id' => $fila['renovado_por_compra_id'] ? (int) $fila['renovado_por_compra_id'] : null,
                ];
            }
        }

        $horasDisponibles = max(0.00, round($horasCompradas - $horasConsumidas - $horasApartadas, 2));

        return [
            'horas_compradas'   => round($horasCompradas, 2),
            'horas_apartadas'   => round($horasApartadas, 2),
            'horas_consumidas'  => round($horasConsumidas, 2),
            'horas_disponibles' => $horasDisponibles,
            'fecha_vencimiento' => $fechaVencimiento,
            'por_tipo'          => $porTipo,
            'saldos'            => $saldos,
            'resumen'           => [
                'total_horas_disponibles'    => $horasDisponibles,
                'paquetes_vigentes_cantidad' => count($saldos),
            ],
        ];
    }

    /**
     * Aparta (congela) horas en paquetes compatibles con el tipo de reserva.
     * Debe llamarse dentro de una transacción SQL. Devuelve el ID del saldo principal apartado.
     */
    public static function apartarSaldo(int $userId, float $horas, string $tipoReserva, ?int $saldoIdEspecifico = null): int
    {
        global $wpdb;

        $tablaSaldos    = $wpdb->prefix . Constants::TABLE_SALDOS;
        $tablaProductos = $wpdb->prefix . Constants::TABLE_PRODUCTOS;
        $tz = Reglas::timezone();
        $ahora = (new DateTimeImmutable('now', $tz))->format('Y-m-d H:i:s');

        $productoTipo = self::mapTipoReservaToProductoTipo($tipoReserva);
        if ($productoTipo === null) {
            throw new RuntimeException("Tipo de reserva no válido para apartar saldo: {$tipoReserva}");
        }

        if ($productoTipo === 'hora_suelta') {
            $saldos = $wpdb->get_results($wpdb->prepare(
                "SELECT s.id, s.horas_compradas, s.horas_consumidas, s.horas_apartadas
                 FROM {$tablaSaldos} s
                 LEFT JOIN {$tablaProductos} p ON p.id = s.producto_id
                 WHERE s.user_id = %d
                   AND s.estado = 'vigente'
                   AND s.fecha_vencimiento >= %s
                   AND (p.tipo = 'hora_suelta' OR s.producto_id = 0 OR p.id IS NULL)
                 ORDER BY " . ($saldoIdEspecifico ? "CASE WHEN s.id = " . (int) $saldoIdEspecifico . " THEN 0 ELSE 1 END ASC, " : "") . "s.fecha_vencimiento ASC, s.id ASC
                 FOR UPDATE",
                $userId,
                $ahora
            ), ARRAY_A);
        } else {
            $saldos = $wpdb->get_results($wpdb->prepare(
                "SELECT s.id, s.horas_compradas, s.horas_consumidas, s.horas_apartadas
                 FROM {$tablaSaldos} s
                 INNER JOIN {$tablaProductos} p ON p.id = s.producto_id
                 WHERE s.user_id = %d
                   AND s.estado = 'vigente'
                   AND s.fecha_vencimiento >= %s
                   AND p.tipo = %s
                 ORDER BY " . ($saldoIdEspecifico ? "CASE WHEN s.id = " . (int) $saldoIdEspecifico . " THEN 0 ELSE 1 END ASC, " : "") . "s.fecha_vencimiento ASC, s.id ASC
                 FOR UPDATE",
                $userId,
                $ahora,
                $productoTipo
            ), ARRAY_A);
        }

        $restante = round($horas, 2);
        $saldoPrincipalId = 0;

        foreach ($saldos as $s) {
            if ($restante <= 0.0001) {
                break;
            }
            $libre = max(0.00, round((float) $s['horas_compradas'] - (float) $s['horas_consumidas'] - (float) $s['horas_apartadas'], 2));
            if ($libre <= 0.00) {
                continue;
            }
            $aApartar = min($restante, $libre);
            $nuevoApartado = round((float) $s['horas_apartadas'] + $aApartar, 2);

            $wpdb->update(
                $tablaSaldos,
                ['horas_apartadas' => $nuevoApartado],
                ['id' => (int) $s['id']],
                ['%f'],
                ['%d']
            );

            if ($saldoPrincipalId === 0) {
                $saldoPrincipalId = (int) $s['id'];
            }
            $restante = round($restante - $aApartar, 2);
        }

        if ($restante > 0.0001) {
            throw new RuntimeException(sprintf(
                'Saldo insuficiente del tipo "%s". Faltan %.2f horas.',
                $productoTipo,
                $restante
            ));
        }

        return $saldoPrincipalId;
    }

    /**
     * Acredita horas al usuario a partir de la compra de un producto/paquete específico,
     * aplica R9 (renovación en cadena) y registra el movimiento en el libro mayor.
     */
    public static function acreditarSaldoPorProducto(int $userId, int $productoId, string $motivo, ?int $adminUserId = null, int $cantidad = 1): int
    {
        global $wpdb;

        $tablaProductos   = $wpdb->prefix . Constants::TABLE_PRODUCTOS;
        $tablaSaldos      = $wpdb->prefix . Constants::TABLE_SALDOS;
        $tablaMovimientos = $wpdb->prefix . Constants::TABLE_MOVIMIENTOS;

        $producto = $wpdb->get_row($wpdb->prepare(
            "SELECT id, nombre, tipo, horas_incluidas, vigencia_meses FROM {$tablaProductos} WHERE id = %d",
            $productoId
        ), ARRAY_A);

        if (!$producto) {
            throw new RuntimeException("El producto #{$productoId} no existe.");
        }

        $tipoProd = (string) ($producto['tipo'] ?? 'hora_suelta');
        $unidades = max(1, $cantidad);
        // Medio Turno = 36h/semana, Consultorio Completo = 72h/semana
        $horasBase = (float) $producto['horas_incluidas'];
        if ($tipoProd === 'turno' && $horasBase < 36.00) {
            $horasBase = 36.00;
        } elseif ($tipoProd === 'consultorio_completo' && $horasBase < 72.00) {
            $horasBase = 72.00;
        }
        $horasAcreditar = round($horasBase * $unidades, 2);

        $tz = Reglas::timezone();
        $ahoraDt = new DateTimeImmutable('now', $tz);
        $ahoraStr = $ahoraDt->format('Y-m-d H:i:s');
        $venceStr = self::calcularFechaVencimiento(
            $tipoProd,
            $ahoraDt,
            !empty($producto['vigencia_meses']) ? (int) $producto['vigencia_meses'] : null
        );

        $wpdb->insert(
            $tablaSaldos,
            [
                'user_id'                => $userId,
                'producto_id'            => $productoId,
                'horas_compradas'        => $horasAcreditar,
                'horas_consumidas'       => 0.00,
                'horas_apartadas'        => 0.00,
                'fecha_compra'           => $ahoraStr,
                'fecha_vencimiento'      => $venceStr,
                'estado'                 => 'vigente',
                'renovado_por_compra_id' => null,
            ],
            ['%d', '%d', '%f', '%f', '%f', '%s', '%s', '%s', '%s']
        );

        $nuevoSaldoId = (int) $wpdb->insert_id;
        if ($nuevoSaldoId <= 0) {
            throw new RuntimeException('No se pudo registrar el nuevo saldo.');
        }

        // Regla R9: Renovar vigencia solo de saldos de horas sueltas/bloques (los paquetes semanales caducan cada semana)
        if (!self::esPaqueteSemanal($tipoProd)) {
            self::renovarSaldosVigentesPorCompra($userId, $nuevoSaldoId, $venceStr);
        }

        // Registrar movimiento de compra
        $wpdb->insert(
            $tablaMovimientos,
            [
                'user_id'       => $userId,
                'saldo_id'      => $nuevoSaldoId,
                'reserva_id'    => null,
                'tipo'          => 'compra',
                'horas'         => $horasAcreditar,
                'motivo'        => $motivo,
                'admin_user_id' => $adminUserId,
                'created_at'    => $ahoraStr,
            ],
            ['%d', '%d', '%s', '%s', '%f', '%s', '%s', '%s']
        );

        return $nuevoSaldoId;
    }

    /**
     * Verifica si el usuario dispone de suficientes horas vigentes.
     */
    public static function verificarSaldoSuficiente(int $userId, float $horasRequeridas): bool
    {
        return self::getSaldoDisponible($userId) >= $horasRequeridas;
    }

    /**
     * Devuelve el déficit de horas respecto a las requeridas.
     */
    public static function getHorasFaltantes(int $userId, float $horasRequeridas): float
    {
        $disponible = self::getSaldoDisponible($userId);
        return max(0.00, round($horasRequeridas - $disponible, 2));
    }

    /**
     * Debita horas de saldo de forma definitiva y las mueve del estado "apartado" al "consumido".
     * Ejecutado por el Cron a T-24h.
     */
    public static function consumirSaldoFifo(int $userId, float $horasADebitar, int $reservaId, ?int $saldoIdEspecifico = null): array
    {
        global $wpdb;

        $tablaSaldos      = $wpdb->prefix . Constants::TABLE_SALDOS;
        $tablaMovimientos = $wpdb->prefix . Constants::TABLE_MOVIMIENTOS;
        $tz = Reglas::timezone();
        $ahora = (new DateTimeImmutable('now', $tz))->format('Y-m-d H:i:s');

        // Buscamos el saldo. Ya sea el específico o los del usuario.
        if ($saldoIdEspecifico !== null && $saldoIdEspecifico > 0) {
            $saldos = $wpdb->get_results($wpdb->prepare(
                "SELECT id, horas_compradas, horas_consumidas, horas_apartadas, fecha_vencimiento
                 FROM {$tablaSaldos}
                 WHERE id = %d AND user_id = %d AND estado = 'vigente' AND fecha_vencimiento >= %s
                 FOR UPDATE",
                $saldoIdEspecifico,
                $userId,
                $ahora
            ), ARRAY_A);
        } else {
            $saldos = $wpdb->get_results($wpdb->prepare(
                "SELECT id, horas_compradas, horas_consumidas, horas_apartadas, fecha_vencimiento
                 FROM {$tablaSaldos}
                 WHERE user_id = %d AND estado = 'vigente' AND fecha_vencimiento >= %s
                 ORDER BY fecha_vencimiento ASC, id ASC
                 FOR UPDATE",
                $userId,
                $ahora
            ), ARRAY_A);
        }

        if (empty($saldos)) {
            throw new RuntimeException("No existen saldos vigentes disponibles para el usuario #{$userId}.");
        }

        $horasRestantes = $horasADebitar;
        $debitos = [];

        foreach ($saldos as $saldo) {
            if ($horasRestantes <= 0.0001) {
                break;
            }

            $saldoId = (int) $saldo['id'];
            $apartadas = (float) $saldo['horas_apartadas'];

            // Solo podemos consumir de las horas que ya estaban apartadas
            if ($apartadas <= 0.00) {
                continue;
            }

            $aDescontar = min($horasRestantes, $apartadas);
            $nuevasConsumidas = round((float)$saldo['horas_consumidas'] + $aDescontar, 2);
            $nuevasApartadas = round($apartadas - $aDescontar, 2);
            
            $nuevoEstado = ($nuevasConsumidas >= (float)$saldo['horas_compradas']) ? 'agotado' : 'vigente';

            $wpdb->update(
                $tablaSaldos,
                [
                    'horas_consumidas' => $nuevasConsumidas,
                    'horas_apartadas'  => $nuevasApartadas,
                    'estado'           => $nuevoEstado,
                ],
                ['id' => $saldoId],
                ['%f', '%f', '%s'],
                ['%d']
            );

            // Registrar movimiento en el libro mayor
            $wpdb->insert(
                $tablaMovimientos,
                [
                    'user_id'       => $userId,
                    'saldo_id'      => $saldoId,
                    'reserva_id'    => $reservaId,
                    'tipo'          => 'consumo',
                    'horas'         => $aDescontar,
                    'motivo'        => sprintf('Consumo automático a T-24h (Reserva #%d)', $reservaId),
                    'admin_user_id' => null,
                    'created_at'    => $ahora,
                ],
                ['%d', '%d', '%d', '%s', '%f', '%s', '%s', '%s']
            );

            $debitos[] = ['saldo_id' => $saldoId, 'horas' => $aDescontar];
            $horasRestantes = round($horasRestantes - $aDescontar, 2);
        }

        if ($horasRestantes > 0.0001) {
            throw new RuntimeException(sprintf(
                'Fallo al consumir: quedaron %.2f horas sin cubrir (posiblemente no estaban apartadas).',
                $horasRestantes
            ));
        }

        return $debitos;
    }

    /**
     * Reversa las horas consumidas o apartadas de una reserva cancelada.
     */
    public static function devolverSaldo(int $reservaId, string $motivo = 'Cancelación de reserva'): bool
    {
        global $wpdb;

        $tablaSaldos      = $wpdb->prefix . Constants::TABLE_SALDOS;
        $tablaMovimientos = $wpdb->prefix . Constants::TABLE_MOVIMIENTOS;
        $tablaReservas    = $wpdb->prefix . Constants::TABLE_RESERVAS;
        $tz = Reglas::timezone();
        $ahora = (new DateTimeImmutable('now', $tz))->format('Y-m-d H:i:s');

        // 1. Si ya se consumió (el cron ya pasó), devolvemos del campo consumidas
        $movimientos = $wpdb->get_results($wpdb->prepare(
            "SELECT id, user_id, saldo_id, horas FROM {$tablaMovimientos} WHERE reserva_id = %d AND tipo = 'consumo'",
            $reservaId
        ), ARRAY_A);

        if (!empty($movimientos)) {
            foreach ($movimientos as $mov) {
                $wpdb->query($wpdb->prepare(
                    "UPDATE {$tablaSaldos}
                     SET horas_consumidas = GREATEST(0.00, horas_consumidas - %f),
                         estado = CASE WHEN fecha_vencimiento >= %s THEN 'vigente' ELSE estado END
                     WHERE id = %d",
                    (float)$mov['horas'], $ahora, (int)$mov['saldo_id']
                ));
                $wpdb->insert($tablaMovimientos, [
                    'user_id' => (int)$mov['user_id'], 'saldo_id' => (int)$mov['saldo_id'], 'reserva_id' => $reservaId,
                    'tipo' => 'devolucion', 'horas' => (float)$mov['horas'], 'motivo' => $motivo, 'created_at' => $ahora,
                ]);
            }
            return true;
        }

        // 2. Si no se ha consumido (aún está apartada), liberamos las horas apartadas
        $reserva = $wpdb->get_row($wpdb->prepare("SELECT user_id, fecha_inicio, fecha_fin, tipo, saldo_id FROM {$tablaReservas} WHERE id = %d", $reservaId), ARRAY_A);
        if ($reserva && in_array($reserva['tipo'], ['hora', 'bloque', 'turno', 'completo'], true)) {
            $horas = round((strtotime($reserva['fecha_fin']) - strtotime($reserva['fecha_inicio'])) / 3600.0, 2);
            if (!empty($reserva['saldo_id'])) {
                $wpdb->query($wpdb->prepare(
                    "UPDATE {$tablaSaldos} SET horas_apartadas = GREATEST(0.00, horas_apartadas - %f) WHERE id = %d",
                    $horas,
                    (int) $reserva['saldo_id']
                ));
            } else {
                $wpdb->query($wpdb->prepare(
                    "UPDATE {$tablaSaldos} SET horas_apartadas = GREATEST(0.00, horas_apartadas - %f) 
                     WHERE user_id = %d AND horas_apartadas > 0 ORDER BY id ASC LIMIT 1",
                    $horas, (int) $reserva['user_id']
                ));
            }
        }

        return true;
    }

    /**
     * Aplica la regla R9: Renueva la vigencia de los saldos vigentes de horas sueltas y bloques del usuario.
     * Excluye paquetes semanales (Medio Turno y Consultorio Completo), los cuales caducan semanalmente.
     */
    public static function renovarSaldosVigentesPorCompra(int $userId, int $nuevaCompraSaldoId, string $nuevaFechaVencimiento): int
    {
        global $wpdb;
        $tablaSaldos    = $wpdb->prefix . Constants::TABLE_SALDOS;
        $tablaProductos = $wpdb->prefix . Constants::TABLE_PRODUCTOS;
        return (int) $wpdb->query($wpdb->prepare(
            "UPDATE {$tablaSaldos} s
             LEFT JOIN {$tablaProductos} p ON p.id = s.producto_id
             SET s.fecha_vencimiento = %s, s.renovado_por_compra_id = %d
             WHERE s.user_id = %d
               AND s.estado = 'vigente'
               AND s.id != %d
               AND (p.tipo IS NULL OR p.tipo NOT IN ('turno', 'consultorio_completo'))",
            $nuevaFechaVencimiento, $nuevaCompraSaldoId, $userId, $nuevaCompraSaldoId
        ));
    }

    /**
     * Cron diario (03:00): Expiración de saldos caducos (R9, R13).
     */
    public static function expirarSaldosVencidos(): array
    {
        global $wpdb;
        $tablaSaldos = $wpdb->prefix . Constants::TABLE_SALDOS;
        $tablaUsuariosNegocio = $wpdb->prefix . Constants::TABLE_USUARIOS_NEGOCIO;
        $tablaMovimientos = $wpdb->prefix . Constants::TABLE_MOVIMIENTOS;
        $tz = Reglas::timezone();
        $ahora = (new DateTimeImmutable('now', $tz))->format('Y-m-d H:i:s');

        $caducos = $wpdb->get_results($wpdb->prepare(
            "SELECT s.id, s.user_id, s.horas_compradas, s.horas_consumidas, s.horas_apartadas
             FROM {$tablaSaldos} s LEFT JOIN {$tablaUsuariosNegocio} u ON u.user_id = s.user_id
             WHERE s.estado = 'vigente' AND s.fecha_vencimiento < %s AND (u.estado IS NULL OR u.estado != 'congelado')",
            $ahora
        ), ARRAY_A);

        $expirados = 0;
        $horasTotales = 0.00;

        if (!empty($caducos)) {
            foreach ($caducos as $caduco) {
                $restantes = max(0.00, round((float) $caduco['horas_compradas'] - (float) $caduco['horas_consumidas'], 2));
                $wpdb->update($tablaSaldos, ['estado' => 'vencido'], ['id' => (int) $caduco['id']]);

                if ($restantes > 0.00) {
                    $wpdb->insert($tablaMovimientos, [
                        'user_id' => (int) $caduco['user_id'], 'saldo_id' => (int) $caduco['id'], 'reserva_id' => null,
                        'tipo' => 'expiracion', 'horas' => -$restantes, 'motivo' => 'Expiración por vigencia (R9)', 'created_at' => $ahora,
                    ]);
                    $horasTotales += $restantes;
                }
                $expirados++;
            }
        }
        return ['expirados' => $expirados, 'horas_totales' => round($horasTotales, 2)];
    }
}