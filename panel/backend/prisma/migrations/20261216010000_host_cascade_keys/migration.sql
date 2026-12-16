CREATE TABLE xera_host_cascades (
    host_uuid UUID PRIMARY KEY REFERENCES hosts(uuid) ON DELETE CASCADE,
    credential_uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
    user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
    enabled BOOLEAN NOT NULL DEFAULT true
);

CREATE INDEX xera_host_cascades_owner ON xera_host_cascades(user_id);
