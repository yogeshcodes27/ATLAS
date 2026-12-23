# Code Quality

- Write clear, self-documenting code with small, single-purpose functions and shallow nesting (prefer early returns).
- Avoid duplicating logic; extract shared helpers when patterns repeat meaningfully, without premature over-abstraction.
- Keep commits and changes focused on the task scope; do not leave dead code, unused imports, or debug statements behind.
- Document non-obvious invariants and architectural decisions ("why", not "what") with concise comments.
- Run linting, type-checking, and formatting checks before finalizing changes.
