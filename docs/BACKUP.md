# Backup & Recovery Plan

## Policy
- **Primary Database**: Supabase Managed PostgreSQL.
- **Target RPO / RTO**: RPO <= 24h (daily automated backups; <= 15m with Supabase Pro PITR), RTO <= 2h.
- **Off-host Encrypted Backups**: Weekly `pg_dump --format=custom` encrypted with `age` or GPG stored in separate private storage outside Railway.
- **Verification**: Restore drills must be executed quarterly into a staging database and verified via `/health/ready` and row-count checksums before marking backups reliable.
