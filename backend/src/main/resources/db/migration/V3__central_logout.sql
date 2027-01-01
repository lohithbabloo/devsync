ALTER TABLE session_binding ADD COLUMN verify_before timestamptz NOT NULL DEFAULT '-infinity';
CREATE TABLE received_logout (
    issuer text NOT NULL,
    client_id text NOT NULL,
    jti text NOT NULL,
    received_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (issuer,client_id,jti)
);
