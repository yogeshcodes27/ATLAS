# Security

- Never hardcode API keys, access tokens, database URLs, or credentials in source code, config files, or tests.
- Load all secrets from environment variables and keep `.env` files out of version control (`.gitignore`).
- Enforce authentication and authorization checks on every protected endpoint and server action; never rely solely on client-side guards.
- Sanitize and validate all user-supplied data to prevent XSS, SQL injection, SSRF, and path traversal.
- Follow the principle of least privilege for service accounts, CORS origins, cookies (`HttpOnly`, `Secure`, `SameSite`), and third-party integrations.
