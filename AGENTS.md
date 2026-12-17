# AGENTS.md - AI Coding Agent Guidelines

Guidelines for AI coding agents working in the Angor Hub codebase.

## Build, Lint, and Test Commands

```bash
npm install          # Install dependencies
npm start            # Dev server at localhost:4200
npm run build        # Production build
npm run lint         # Run ESLint
npm test             # Run all tests

# Run a single test file
ng test --include=**/filename.spec.ts
# Example: ng test --include=**/nostr-auth.service.spec.ts
```

## Tech Stack

- **Framework**: Angular 21 (standalone components, signals)
- **Styling**: TailwindCSS 3.x with CSS custom properties
- **Testing**: Karma + Jasmine
- **Linting**: ESLint 9.x with Angular and TypeScript plugins
- **Key deps**: `@nostr-dev-kit/ndk`, `nostr-tools`, `nostr-login`, `rxjs`, `ngx-markdown`

## Code Style Guidelines

### Angular Patterns (CRITICAL)

1. **Always use Signals** for reactive state:
   ```typescript
   isLoading = signal<boolean>(false);
   items = signal<Item[]>([]);
   filteredItems = computed(() => this.items().filter(i => i.active));
   ```

2. **Use modern control flow** (`@if`, `@for`, `@let`) - NOT `*ngIf`/`*ngFor`:
   ```html
   @if (isLoading()) {
     <app-spinner />
   }
   @for (item of items(); track item.id) {
     <app-item [data]="item" />
   }
   ```

3. **Use `inject()` for DI** - NOT constructor injection:
   ```typescript
   private router = inject(Router);
   private http = inject(HttpClient);
   ```

4. **Standalone components only** - no NgModules

### TypeScript Patterns

- **async/await** over raw Promises
- **Strict typing** - avoid `any`, provide explicit types
- **Single quotes** for strings
- **2-space indentation**
- **ES2022** target with bundler module resolution

### Naming Conventions

| Type | Convention | Example |
|------|------------|---------|
| Components | kebab-case selector, `app-` prefix | `app-header` |
| Directives | camelCase selector, `app` prefix | `appHighlight` |
| Services | PascalCase, `.service.ts` suffix | `RelayService` |
| Pipes | PascalCase, `.pipe.ts` suffix | `AgoPipe` |
| Interfaces | PascalCase | `ProjectUpdate` |
| Signals | camelCase | `isLoading` |
| Files | kebab-case | `explore-state.service.ts` |

### File Organization

```
src/app/
├── components/     # Shared/reusable components
├── pages/          # Route page components
├── services/       # Injectable services (providedIn: 'root')
├── pipes/          # Custom pipes (standalone)
├── models/         # TypeScript interfaces
├── app.routes.ts   # Route definitions
└── app.config.ts   # App configuration
```

### Error Handling

```typescript
// Services - try/catch, log errors, rethrow
async fetchData(): Promise<void> {
  try {
    const data = await this.api.get();
    this.data.set(data);
  } catch (error) {
    console.error('Failed to fetch data:', error);
    throw error;
  }
}

// Components - handle gracefully with user feedback
async loadProjects(): Promise<void> {
  try {
    this.loading.set(true);
    await this.indexer.fetchProjects();
  } catch (error) {
    this.error.set('Failed to load projects');
    console.error('Error loading projects:', error);
  } finally {
    this.loading.set(false);
  }
}
```

### TailwindCSS Custom Colors

Use these CSS variable-based colors:
- **Text**: `text-text`, `text-text-secondary`, `text-accent`
- **Backgrounds**: `bg-surface-card`, `bg-surface-ground`, `bg-surface-hover`
- **Borders**: `border-border`
- **Header**: `bg-header-bg`, `text-header-text`
- **Bitcoin**: `text-bitcoin-mainnet`, `text-bitcoin-testnet`
- **Status**: `text-success`, `text-warning`

## Testing

- Test files: `*.spec.ts` alongside source files
- Use `TestBed.configureTestingModule()` with `teardown: { destroyAfterEach: true }`
- Use `fakeAsync` + `flushMicrotasks` for async tests
- Mock external deps: `localStorage`, `window.nostr`, etc.

```typescript
describe('MyService', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
    (window as any).nostr = undefined;
    TestBed.configureTestingModule({ teardown: { destroyAfterEach: true } });
  });

  it('should work', fakeAsync(() => {
    const service = TestBed.inject(MyService);
    flushMicrotasks();
    expect(service.value()).toBe(expected);
  }));
});
```

## ESLint Rules

**Errors** (must fix):
- `@angular-eslint/component-selector`: kebab-case with `app-` prefix
- `@angular-eslint/directive-selector`: camelCase with `app` prefix

**Warnings** (fix when possible):
- `@typescript-eslint/no-unused-vars`, `no-explicit-any`, `no-empty-function`
- `@angular-eslint/prefer-inject`
- `@angular-eslint/template/click-events-have-key-events`
- `@angular-eslint/template/interactive-supports-focus`

## Quick Reference

| Task | Command |
|------|---------|
| Dev server | `npm start` |
| Production build | `npm run build` |
| Run all tests | `npm test` |
| Run single test | `ng test --include=**/file.spec.ts` |
| Lint | `npm run lint` |
| Generate component | `ng generate component components/name` |
| Generate service | `ng generate service services/name` |

## Performance Fixes (relaxed scope for tasks labelled as performance fixes)

Purpose: produce small, reviewable diagnostic fixes that help the backend
developers locate and fix performance problems — project loading times,
banner/profile image loading on the explore and project detail pages,
missing projects, etc.

- **Applies only** when the user has explicitly tasked the change as a
  performance fix. Everything else still follows the normal scope rules.
  Where a front-end-only "Scope Boundaries" section exists in this file,
  this section overrides it for those tasks.
- On such tasks the agent MAY read and edit `indexer.service.ts`,
  `relay.service.ts`, `explore-state.service.ts`,
  `nostr-project-verification.service.ts`, etc. Still never touch
  `nostr-auth.service.ts`, key material, signing, or `.github/workflows/`.
- **Workflow: research → plan → hand-off.** The researching agent does NOT
  implement. It measures, finds the root cause, and writes a plan to
  `perf/plans/NNN-<slug>.md` (numbers, root cause, exact files/functions to
  change, verification steps, backend findings). The user then hands that
  plan to a second agent to implement. Probe scripts live in
  `perf/` and are never part of a fix PR. Research/docs PRs (plans, probe
  scripts) are exempt from the 2-4 file limit; code-fix PRs are not.
- **Diagnose before editing.** Every fix starts with a measurement:
  DevTools Network/Performance timings, console timing logs, or a small
  reproducible script. Record the numbers (before and after) in the PR.
- **Minimal diffs: 2–4 files per PR, one root cause per PR.** If a fix
  needs more, split it into multiple PRs or stop and ask. Do not bundle
  refactors, formatting, or unrelated cleanup.
- **Test locally in the browser** (`npm start`, localhost:4200) and,
  where it affects images/loading/scrolling, **try on the user's phone
  browser** via the LAN (follow the global LAN-serving rules: fixed port,
  UFW rule, real-device confirmation). Real-device testing is optional
  but should be attempted and its result (done / not done / why) stated
  in the PR.
- **PR description template (easy for backend devs to follow):**

  ```
  ## Problem
  One or two sentences, in plain language, of what the user sees.

  ## Root cause
  Where the time/failure goes (file + function), with measured numbers.

  ## Fix
  What changed and why it is the smallest safe change.

  ## How to verify
  Step-by-step: command, page to open, what to look for, before/after numbers.

  ## Device testing
  Desktop browser: done/not done + result. Phone browser: done/not done + result.

  ## Backend follow-up (if any)
  What the indexer/relay side could change to fix this properly.
  ```
