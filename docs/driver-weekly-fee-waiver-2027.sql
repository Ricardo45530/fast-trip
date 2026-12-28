CREATE OR REPLACE FUNCTION public.driver_has_active_payment(p_driver_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT
    EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE id = p_driver_id
        AND role = 'driver'
        AND status = 'approved'
    )
    AND
    (
      EXISTS (
        SELECT 1
        FROM public.driver_payment_exemptions
        WHERE driver_id = p_driver_id
      )
      OR
      (
        EXISTS (
          SELECT 1
          FROM public.driver_payments
          WHERE driver_id = p_driver_id
            AND payment_type = 'registration'
            AND payment_status = 'approved'
            AND amount >= 30
            AND validated_at IS NOT NULL
            AND validated_at <= now()
        )
        AND
        (
          now() < TIMESTAMPTZ '2027-02-01 00:00:00-05'
          OR EXISTS (
            SELECT 1
            FROM public.driver_payments
            WHERE driver_id = p_driver_id
              AND payment_type = 'weekly'
              AND payment_status = 'approved'
              AND validated_at IS NOT NULL
              AND validated_at <= now()
              AND validated_at + INTERVAL '168 hours' > now()
          )
        )
      )
    );
$function$
