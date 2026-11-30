BEGIN;

ALTER TABLE xera_user_access_reconciliation ADD COLUMN previous_vless_uuid UUID;

CREATE OR REPLACE FUNCTION xera_queue_user_access() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO xera_user_access_reconciliation(user_id,base_pending,previous_vless_uuid)
    VALUES(NEW.id,OLD.status IS DISTINCT FROM NEW.status OR OLD.vless_uuid IS DISTINCT FROM NEW.vless_uuid,
        CASE WHEN OLD.vless_uuid IS DISTINCT FROM NEW.vless_uuid THEN OLD.vless_uuid END)
    ON CONFLICT(user_id) DO UPDATE SET revision=gen_random_uuid(),attempts=0,next_attempt_at=now(),
        base_pending=xera_user_access_reconciliation.base_pending OR EXCLUDED.base_pending,
        previous_vless_uuid=COALESCE(EXCLUDED.previous_vless_uuid,xera_user_access_reconciliation.previous_vless_uuid);
    RETURN NULL;
END;
$$;

DROP TRIGGER xera_user_access_changed ON users;
CREATE TRIGGER xera_user_access_changed AFTER UPDATE ON users
FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status OR OLD.expire_at IS DISTINCT FROM NEW.expire_at
    OR OLD.vless_uuid IS DISTINCT FROM NEW.vless_uuid)
EXECUTE FUNCTION xera_queue_user_access();

COMMIT;
