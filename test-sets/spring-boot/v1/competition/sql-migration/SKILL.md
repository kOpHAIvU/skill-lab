---
name: sql-migration
description: 'Write database schema migrations (Flyway or Liquibase) and SQL queries. Use when the user asks to add or change tables, columns or indexes, or for a SQL query.'
---

# SQL migration

1. Find the migration tool and the folder the project uses.
2. Write a new migration with the next version number; never edit an applied one.
3. Make changes safe for existing data: defaults for new non-null columns, indexes created separately.
4. Explain how to roll the change back.
