-- Run in psql from a restricted directory containing the reviewed Authify export.
\set ON_ERROR_STOP on
BEGIN;
CREATE TEMP TABLE incoming (issuer text, subject text, display_name text, onboarding_complete boolean) ON COMMIT DROP;
\copy incoming FROM 'verified_mapping.csv' WITH CSV HEADER
LOCK TABLE developer IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE reviewed ON COMMIT DROP AS
SELECT i.*, CASE
    WHEN i.issuer IS DISTINCT FROM :'issuer' OR nullif(trim(i.subject),'') IS NULL THEN 'invalid identity'
    WHEN count(*) OVER (PARTITION BY i.issuer, i.subject) > 1 THEN 'duplicate identity'
    WHEN length(trim(i.display_name)) > 80 OR i.display_name ~ '[[:cntrl:]]' THEN 'invalid name'
    WHEN d.id IS NOT NULL AND (d.onboarding_complete OR d.display_name IS NOT NULL)
         AND (d.display_name, d.onboarding_complete) IS DISTINCT FROM
             (nullif(trim(i.display_name),''), coalesce(i.onboarding_complete,false) AND nullif(trim(i.display_name),'') IS NOT NULL)
         THEN 'existing profile differs'
END AS reason
FROM incoming i LEFT JOIN developer d USING (issuer, subject);
INSERT INTO onboarding_quarantine(batch,issuer,subject,reason)
SELECT :'batch',issuer,subject,reason FROM reviewed WHERE reason IS NOT NULL;
INSERT INTO developer(issuer,subject,display_name,onboarding_complete)
SELECT issuer,subject,nullif(trim(display_name),''),
       coalesce(onboarding_complete,false) AND nullif(trim(display_name),'') IS NOT NULL
FROM reviewed WHERE reason IS NULL
ON CONFLICT (issuer,subject) DO UPDATE SET display_name=excluded.display_name,
    onboarding_complete=excluded.onboarding_complete;
COMMIT;
