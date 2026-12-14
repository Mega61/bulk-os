# Deploy

Server: `ubuntu-main-server` (Tailscale `100.120.225.40`). The API runs as container `bulk-os-api` on the `proxied` network next to Postgres (`postgress`).

1. Merging to `main` (with changes under `apps/api/`) makes GitHub Actions build `ghcr.io/mega61/bulk-os-api:latest`.
2. On the server:
   `cd /opt/bulk-os && sudo docker compose pull && sudo docker compose up -d`
3. Check it: `curl http://100.120.225.40:8787/health`

Database: its own database `bulkos` and role `bulkos` on the shared Postgres. Migrations run automatically when the API starts.
Phone: it needs the Tailscale app connected. The app and openScale sync both use `http://100.120.225.40:8787` with `Authorization: Bearer <API_TOKEN>`.
