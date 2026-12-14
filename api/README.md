# UniMate API (MVP)

This API is intentionally isolated from the existing ClassCheck Worker.

## Cloudflare resources
- Worker name: `unimate-api`
- D1 database name: `unimate-db`
- D1 binding: `DB`
- D1 migration folder: `migrations/`

## Before deployment
1. Create a D1 database named `unimate-db` in Cloudflare.
2. Copy its database ID into `wrangler.jsonc` (replace the placeholder).
3. Set `ALLOWED_ORIGIN` to the exact HTTPS origin serving the UniMate frontend.
4. From this directory, apply migrations and deploy:
   - `npx wrangler d1 migrations apply unimate-db --remote`
   - `npx wrangler deploy`

Do not deploy this config using the existing ClassCheck production Worker settings.

## Endpoints
- `GET /api/health`
- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET /api/me`
- `GET|POST /api/tasks`, `PATCH|DELETE /api/tasks/:id`
- `GET|POST /api/classes`, `PATCH|DELETE /api/classes/:id`
- `GET|POST /api/exams`, `PATCH|DELETE /api/exams/:id`

Authenticated endpoints require `Authorization: Bearer <token>`.

## Security notes
- Passwords are derived with PBKDF2-SHA-256 and per-user random salts.
- Random session tokens are stored only as SHA-256 hashes.
- All user-owned records are scoped by the authenticated user ID.
- SQL values are bound through prepared statements.
- Configure an exact allowed frontend origin before connecting the browser app.
- Add rate limiting, email verification, password reset, monitoring, and abuse controls before public launch.

The API is a first MVP foundation, not a complete production authentication system.
