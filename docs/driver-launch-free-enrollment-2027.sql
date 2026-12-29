-- Promoción de lanzamiento FAST TRIP: 28/12/2026 a 31/01/2027 (Ecuador).
-- Exonera ingreso y semanal durante la promoción; registrados durante ella conservan solo exoneración de ingreso después.
-- Las exoneraciones personales permanecen.
CREATE OR REPLACE FUNCTION public.driver_has_active_payment(p_driver_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
 SELECT EXISTS (
  SELECT 1 FROM public.profiles p
  WHERE p.id = p_driver_id AND p.role = 'driver' AND p.status = 'approved'
  AND (
    EXISTS (SELECT 1 FROM public.driver_payment_exemptions e WHERE e.driver_id=p.id)
    OR (now() >= TIMESTAMPTZ '2026-12-28 00:00:00-05' AND now() < TIMESTAMPTZ '2027-02-01 00:00:00-05')
    OR (
      (
       (p.created_at >= TIMESTAMPTZ '2026-12-28 00:00:00-05' AND p.created_at < TIMESTAMPTZ '2027-02-01 00:00:00-05')
       OR EXISTS (SELECT 1 FROM public.driver_payments r WHERE r.driver_id=p.id AND r.payment_type='registration' AND r.payment_status='approved' AND r.amount>=30 AND r.validated_at IS NOT NULL AND r.validated_at<=now())
      )
      AND EXISTS (SELECT 1 FROM public.driver_payments w WHERE w.driver_id=p.id AND w.payment_type='weekly' AND w.payment_status='approved' AND w.amount>=20 AND w.validated_at IS NOT NULL AND w.validated_at<=now() AND w.validated_at+INTERVAL '168 hours'>now())
    )
  )
 );
$function$;

CREATE OR REPLACE FUNCTION private.queue_driver_approval_whatsapp()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE recipient text; payment_note text;
BEGIN
 IF new.role IS DISTINCT FROM 'driver' OR old.status IS DISTINCT FROM 'pending' OR new.status IS DISTINCT FROM 'approved' THEN RETURN new; END IF;
 recipient := regexp_replace(coalesce(new.phone,''),'[^0-9]','','g');
 IF recipient ~ '^09[0-9]{8}$' THEN recipient := '593'||substring(recipient from 2); END IF;
 IF recipient !~ '^[1-9][0-9]{7,14}$' THEN RETURN new; END IF;
 IF EXISTS (SELECT 1 FROM public.driver_payment_exemptions e WHERE e.driver_id=new.id) THEN
  payment_note := 'Tu exoneración individual de pagos se mantiene.';
 ELSIF now() < TIMESTAMPTZ '2027-02-01 00:00:00-05' THEN
  payment_note := 'Hasta el 31 de enero de 2027 no cobramos ingreso ni cuota semanal. Los inscritos durante la promoción no deberán pagar nunca el ingreso; desde el 1 de febrero abonarán USD 20 semanales.';
 ELSIF new.created_at >= TIMESTAMPTZ '2026-12-28 00:00:00-05' AND new.created_at < TIMESTAMPTZ '2027-02-01 00:00:00-05' THEN
  payment_note := 'Tu inscripción quedó exonerada permanentemente por la promoción. Solo corresponde USD 20 semanales.';
 ELSE
  payment_note := 'Recuerda cumplir los pagos vigentes: ingreso único USD 30 si no fue pagado y cuota semanal USD 20.';
 END IF;
 INSERT INTO public.whatsapp_notification_outbox(event_type,recipient_phone,template_name,template_parameters,dedupe_key)
 VALUES('driver_approved',recipient,'fast_trip_actualizacion',jsonb_build_object('text','FAST TRIP Conductor: tu cuenta ha sido aprobada. Descarga tu aplicación Android: https://github.com/Ricardo45530/fast-trip/releases/download/conductor-v1.0.6/FAST-TRIP-Conductor.apk . Recuerda que debes cumplir los requisitos de habilitación para iniciar operaciones. '||payment_note),'driver-approval:'||new.id::text) ON CONFLICT DO NOTHING;
 RETURN new;
END $function$;
