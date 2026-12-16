ALTER TABLE xera_host_cascades
    ADD COLUMN delivery_revision UUID NOT NULL DEFAULT gen_random_uuid(),
    ADD COLUMN delivery_due_at TIMESTAMPTZ DEFAULT now(),
    ADD COLUMN delivery_lease UUID,
    ADD COLUMN delivery_leased_until TIMESTAMPTZ;

CREATE INDEX xera_host_cascades_due ON xera_host_cascades(delivery_due_at, host_uuid)
    WHERE user_id IS NOT NULL AND delivery_due_at IS NOT NULL;
