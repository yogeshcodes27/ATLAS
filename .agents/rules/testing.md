# Testing

- Maintain a balanced test suite: unit tests for pure business logic, integration tests for API/DB boundaries, and Playwright end-to-end tests for critical user journeys.
- Write deterministic, isolated tests; never depend on shared mutable state or external live services in unit/integration tests.
- Test both happy paths and failure/edge cases (invalid inputs, unauthorized access, empty states, network/DB errors).
- Use resilient Playwright selectors (`getByRole`, `getByLabel`, `getByText`) instead of brittle CSS/XPath selectors or arbitrary `waitForTimeout` calls.
- Ensure all relevant tests pass before considering any feature or bugfix complete.
