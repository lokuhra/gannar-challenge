-- Up Migration

-- Runtime rule sets (T09, spec 002 "Runtime editing", D109): every new version is announced on
-- the `rule_set_published` channel with its version number as payload. The trigger fires inside
-- the publishing transaction, so PostgreSQL delivers the notification only after the commit and
-- never for a rolled-back publication. API replicas LISTEN and also poll every 5 s as fallback.
CREATE FUNCTION notify_rule_set_published() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('rule_set_published', NEW.version::text);
  RETURN NULL;
END;
$$;

CREATE TRIGGER rule_sets_notify AFTER INSERT ON rule_sets
  FOR EACH ROW EXECUTE FUNCTION notify_rule_set_published();

-- Down Migration

DROP TRIGGER IF EXISTS rule_sets_notify ON rule_sets;
DROP FUNCTION IF EXISTS notify_rule_set_published();
