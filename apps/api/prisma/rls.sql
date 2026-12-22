-- Sunnix Gastro: PostgreSQL Row-Level Security (RLS) & DB Invariants
-- Executed by superuser (DIRECT_DATABASE_URL) after Prisma schema push/migrate.

-- 1. Enforce RN-002: At most one OPEN TableSession per dining_table_id
CREATE UNIQUE INDEX IF NOT EXISTS table_sessions_one_open_per_table_idx
  ON table_sessions ("diningTableId")
  WHERE status = 'OPEN';

-- 2. Grant privileges to non-superuser application role sunnix_app
GRANT USAGE ON SCHEMA public TO sunnix_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO sunnix_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO sunnix_app;

-- 3. Helper function to safely read current organization context as UUID
CREATE OR REPLACE FUNCTION app_current_org_id() RETURNS uuid AS $$
DECLARE
  raw_val text;
BEGIN
  raw_val := current_setting('app.organization_id', true);
  IF raw_val IS NULL OR raw_val = '' THEN
    RETURN NULL;
  END IF;
  RETURN raw_val::uuid;
END;
$$ LANGUAGE plpgsql STABLE;

-- 4. Enable & Force RLS on all tenant-scoped tables (RN-020)
DO $$
DECLARE
  tbl text;
  tenant_tables text[] := ARRAY[
    'branches',
    'staff_users',
    'sectors',
    'prep_stations',
    'dining_tables',
    'categories',
    'products',
    'table_sessions',
    'orders',
    'comandas',
    'attention_requests',
    'bills',
    'payments',
    'sla_alert_configs',
    'audit_logs'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_tables
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_policy ON %I USING ("organizationId" = app_current_org_id()) WITH CHECK ("organizationId" = app_current_org_id())',
      tbl
    );
  END LOOP;
END
$$;

-- Allow unauthenticated lookup of staff_users by email ONLY when app.bypass_auth_lookup = 'on'
DROP POLICY IF EXISTS staff_auth_lookup_policy ON staff_users;
CREATE POLICY staff_auth_lookup_policy ON staff_users
  FOR SELECT
  USING (current_setting('app.bypass_auth_lookup', true) = 'on');

-- Allow public QR table resolution when app.bypass_qr_lookup = 'on'
DROP POLICY IF EXISTS qr_table_lookup_policy ON dining_tables;
CREATE POLICY qr_table_lookup_policy ON dining_tables
  FOR SELECT
  USING (current_setting('app.bypass_qr_lookup', true) = 'on');
