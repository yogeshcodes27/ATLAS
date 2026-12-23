# Frontend Architecture

- Keep UI components modular, single-purpose, and cleanly separated between presentational components and data/state hooks.
- Use TypeScript with strict type checking; avoid `any` and type assertions unless validated at runtime boundaries.
- Centralize API client calls and server-state fetching rather than scattering raw `fetch` calls across components.
- Handle loading, empty, and error states explicitly in every interactive view.
- Maintain accessibility (semantic HTML, keyboard navigation, ARIA labels where needed) and responsive layouts.
