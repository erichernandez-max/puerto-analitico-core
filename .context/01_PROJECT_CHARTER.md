# Objetivos del Negocio: Puerto Analítico
## Visión
Sistema de gestión y reservas de consultorios para psicoterapeutas y psicoanalistas en CDMX (renta por horas, bloques, medios turnos y consultorio completo).

## Reglas de Negocio Inquebrantables
1. **Créditos Tipados:** Hora suelta, Bloque, Turno y Completo son créditos distintos y NO se pueden mezclar.
2. **Paquetes Semanales:** 1 Medio Turno = 36 horas/semana (caducan semanalmente). 1 Consultorio Completo = 72 horas/semana.
3. **Vigencia de Saldos:** Las horas sueltas y bloques caducan a los 6 meses.
4. **Consumo de Saldo:** Se descuenta 24 horas antes de la reserva. Si se cancela con >24h, se devuelve.
5. **Horizonte de Reserva:** Se puede reservar hasta 3 meses en el futuro. Después de eso, queda como `prebloqueado`.
6. **Pago:** Siempre por adelantado. Si no hay saldo, la reserva queda `pendiente_pago` hasta que el admin apruebe el pago (transferencia o Stripe).

## Stack Tecnológico
- **Backend:** WordPress (Plugin `puerto-core` en PHP 8.2).
- **Frontend:** React 18 + Vite + Tailwind + Zustand.
- **Despliegue:** Manual vía FTP/Administrador de Archivos de Hostinger (LiteSpeed).