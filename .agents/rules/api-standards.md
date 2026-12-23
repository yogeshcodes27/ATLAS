# API Standards

- Follow consistent RESTful resource naming (plural nouns, lowercase kebab-case) and proper HTTP methods (`GET`, `POST`, `PUT`/`PATCH`, `DELETE`).
- Return standard, semantically accurate HTTP status codes (`200`, `201`, `204`, `400`, `401`, `403`, `404`, `409`, `422`, `500`).
- Use a consistent JSON response envelope for errors (e.g., `{ error: { code, message, details? } }`).
- Paginate list endpoints with explicit limits and cursors/offsets; never return unbounded collections.
- Version breaking API changes and document request/response contracts alongside validation schemas.
