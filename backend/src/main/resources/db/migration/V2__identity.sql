CREATE TABLE developer (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    issuer text NOT NULL,
    subject text NOT NULL,
    display_name varchar(80),
    onboarding_complete boolean NOT NULL DEFAULT false,
    UNIQUE (issuer, subject),
    UNIQUE (id, issuer, subject)
);

CREATE TABLE session_binding (
    session_id varchar(36) PRIMARY KEY REFERENCES spring_session(session_id) ON DELETE CASCADE,
    developer_id uuid NOT NULL,
    issuer text NOT NULL,
    subject text NOT NULL,
    client_id text NOT NULL,
    sid text NOT NULL,
    verified_at timestamptz NOT NULL DEFAULT now(),
    absolute_deadline timestamptz NOT NULL,
    FOREIGN KEY (developer_id, issuer, subject) REFERENCES developer(id, issuer, subject)
);
CREATE INDEX binding_sid ON session_binding (issuer, client_id, sid);
CREATE INDEX binding_subject ON session_binding (issuer, client_id, subject);
CREATE INDEX binding_deadline ON session_binding (absolute_deadline);

CREATE TABLE onboarding_quarantine (
    batch text NOT NULL,
    issuer text,
    subject text,
    reason text NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT now()
);
