# Database Design

- Manage all schema changes exclusively through versioned, repeatable migrations; never apply ad-hoc manual DDL changes in production.
- Define explicit primary keys, foreign key constraints, and appropriate indexes for frequent query and join paths.
- Use least-privilege database roles and enforce Row-Level Security (RLS) policies where multi-tenant or user-owned data is stored.
- Use parameterized queries or typed query builders/ORMs; never concatenate user input into SQL strings.
- Include `created_at` and `updated_at` timestamps and appropriate `ON DELETE` behaviors on relational tables.
