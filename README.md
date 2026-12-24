# SkillSprint

SkillSprint is a learning platform for students and instructors. Students browse and enroll in
expert-led video and practical courses, work through modules and quizzes, submit practical
assignments, and track their progress. Instructors build and publish courses (free or paid) from
their own dashboard, and admins oversee the platform.

## Tech stack

- [Vite](https://vitejs.dev/) + [React](https://react.dev/) + [TypeScript](https://www.typescriptlang.org/)
- [Tailwind CSS](https://tailwindcss.com/) with [shadcn-ui](https://ui.shadcn.com/) components
- [Supabase](https://supabase.com/) for authentication, Postgres database (with row-level
  security), and Edge Functions
- [TanStack Query](https://tanstack.com/query) for data fetching, React Router for routing

## Getting started

Prerequisites: Node.js and npm, plus a Supabase project.

```sh
# 1. Install dependencies
npm install

# 2. Configure environment variables (see below)
cp .env.example .env

# 3. Start the development server
npm run dev
```

The app runs at the URL Vite prints (by default http://localhost:5173).

## Environment variables

Copy `.env.example` to `.env` and fill in your Supabase project's values
(Supabase dashboard → Project Settings → API):

| Variable                        | Description                                  |
| ------------------------------- | -------------------------------------------- |
| `VITE_SUPABASE_PROJECT_ID`      | Your Supabase project reference ID           |
| `VITE_SUPABASE_URL`             | Your Supabase project URL                    |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | The publishable (anon) API key               |

Only the publishable key belongs in the frontend. Never put a service-role key in `.env` or any
`VITE_` variable — everything prefixed with `VITE_` is shipped to the browser. `.env` is
git-ignored; `.env.example` (names only) is committed.

## Database

Schema changes live in `supabase/migrations/` as timestamped SQL files, and Edge Functions live in
`supabase/functions/`. Apply migrations to your Supabase project with the
[Supabase CLI](https://supabase.com/docs/guides/cli):

```sh
supabase link --project-ref <your-project-id>
supabase db push
supabase functions deploy
```

Row-level security policies in the migrations control who can read and write what — for example,
published courses are public, while enrollments and progress are private to each user.

## Scripts

| Script              | What it does                                  |
| ------------------- | --------------------------------------------- |
| `npm run dev`       | Start the Vite dev server with hot reload     |
| `npm run build`     | Production build into `dist/`                 |
| `npm run build:dev` | Build in development mode                     |
| `npm run preview`   | Preview the production build locally          |
| `npm run lint`      | Run ESLint                                    |
| `npm test`          | Run the Vitest test suite once                |
| `npm run test:watch`| Run tests in watch mode                       |

## Project structure

```
src/
  components/   UI components (landing, course player/builder, shadcn-ui primitives)
  hooks/        React hooks, including auth state
  integrations/ Supabase client and generated database types
  lib/          Helpers (notifications, utilities)
  pages/        Route pages: landing, auth, courses, course details, info pages, dashboards
supabase/
  migrations/   Database schema and RLS policies
  functions/    Edge Functions (e.g. notification email)
```

## Payments (deferred)

Payment/checkout is intentionally a later phase. Until it lands:

- Free courses can be enrolled in immediately.
- Paid courses show their price and curriculum, but enrollment is blocked with a
  "checkout coming soon" notice — nobody is enrolled in a paid course for free, and no charge is
  taken.
- Instructor payouts likewise arrive with the payment phase.

## Deployment

Build with `npm run build` and deploy the static `dist/` output to any static host. Set the three
`VITE_SUPABASE_*` variables in your host's environment settings, and configure the host to serve
`index.html` for unknown paths (SPA fallback) so client-side routes like `/courses/<id>` work.
