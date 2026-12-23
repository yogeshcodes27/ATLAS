# Backend Architecture

- Structure backend code into clear layers: routes/controllers (HTTP boundary), services (business logic), and repositories/data access.
- Keep route handlers thin: validate input, delegate to services, and map domain outcomes to HTTP responses.
- Validate all external inputs (request body, query params, path params, headers) at the boundary using schema validation.
- Use structured logging with correlation/request IDs; never log secrets, tokens, or sensitive user PII.
- Handle errors centrally with consistent error types and avoid swallowing exceptions silently.
