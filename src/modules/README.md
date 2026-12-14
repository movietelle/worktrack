# WorkTrack modules

Business logic lives in independent modules. Presentation components,
database operations, validation, authorization, and business logic stay separated:

| Module           | Status        | Responsibility |
|------------------|---------------|----------------|
| `auth`           | M1 implemented | Sign-in/out, session + profile resolution, protected layouts |
| `employees`      | M1 implemented | Employee listing, admin role/department/status administration |
| `departments`    | M1 implemented | Departments CRUD, department-manager assignments |
| `attendance`     | Planned (M2)  | Daily Time Records, manual + QR attendance |
| `github`         | Planned (M3)  | GitHub App organization activity sync |
| `accomplishments`| Planned (M4)  | Daily/weekly accomplishment drafts |
| `reports`        | Planned (M4)  | AI-generated report review flow |
| `approvals`      | Planned (M4)  | Manager approval workflows |
| `projects`       | Planned (M5)  | Project progress tracking |
| `analytics`      | Planned (M5)  | Organizational and project analytics |

Rules for every module:

- Server Actions re-check authorization on the server; RLS enforces it in the database.
- Never trust role/department/status from the client — reads come from `profiles`.
- Privileged operations use `src/lib/supabase/service.ts` only after an explicit server-side check.
- Validate all input with Zod schemas in `src/lib/validation/`.
