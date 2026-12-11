# Implementation Plan: Rastragua MVP

## Overview

This implementation plan covers the frontend development for Rastragua MVP: a web console for field coordinators to prioritize and schedule parcel inspections after heavy rains. The plan includes Astro static pages, React components, data layer abstraction (fixture + live API), accessibility, performance optimization, and acceptance testing.

**Key deliverables:**
- Landing page with hero and CTA
- ParcelConsole React app with list, map, and detail views
- DataAdapter with fixture and API implementations
- Acceptance test in `apps/web/tests/kiro/acceptance.spec.ts`
- Documentation in `docs/demo/acceptance.md`

**Constraints:**
- Write only in `apps/web/`, `.kiro/specs/rastragua-mvp/`, `apps/web/tests/kiro/`, and `docs/demo/acceptance.md`
- Consume frozen API contract from `contracts/api-v1.md`
- Build output must be `apps/web/dist` for Amplify Hosting

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 1, "tasks": ["1"] },
    { "id": 2, "tasks": ["2", "3", "7"] },
    { "id": 3, "tasks": ["4"] },
    { "id": 4, "tasks": ["5", "6"] },
    { "id": 5, "tasks": ["8", "9"] },
    { "id": 6, "tasks": ["10"] },
    { "id": 7, "tasks": ["11"] },
    { "id": 8, "tasks": ["12"] }
  ]
}
```

```mermaid
graph TD
    A[1. Project Setup] --> B[2. Data Layer]
    A --> C[3. Core Utilities]
    A --> D[7. Styling]
    
    B --> E[4. React Hooks]
    C --> E
    
    E --> F[5. React Components]
    D --> F
    
    F --> G[6. Astro Pages]
    D --> G
    
    G --> H[8. Accessibility]
    G --> I[9. Performance]
    
    B --> J[10. Testing]
    F --> J
    
    J --> K[11. Integration]
    
    K --> L[12. Documentation]
```

## Tasks

- [ ] 1. Project Setup and Infrastructure (Setup Astro with React, configure environment variables, install Playwright and Vitest)
- [ ] 2. Data Layer Implementation (Create types, DataAdapter interface, FixtureAdapter, ApiAdapter)
- [ ] 3. Core Utilities (Implement priority sorting and observations mapping)
- [ ] 4. React Hooks (Implement useSession, useParcels, useInspections)
- [ ] 5. React Components (Implement ParcelList, ParcelMap, ParcelDetail, InspectionButton, ErrorMessage, ParcelConsole)
- [ ] 6. Astro Pages and Layouts (Create BaseLayout, Landing page, Console page)
- [ ] 7. Styling (Create global CSS with design tokens and console-specific styles)
- [ ] 8. Accessibility (Implement keyboard navigation, ARIA attributes, verify contrast)
- [ ] 9. Performance Optimization (Optimize hero image and bundle)
- [ ] 10. Testing (Write component tests and acceptance test)
- [ ] 11. Integration and Verification (Test fixture mode, live mode, build and deploy)
- [ ] 12. Documentation (Document acceptance test results and update README)

## Notes

- **Testing Runner:** Playwright for acceptance (E2E), Vitest + React Testing Library for components
- **Fixture Location:** Use `contracts/scenario.example.json` or embed in `FixtureAdapter`
- **Data Mode Selection:** Set at build time via `PUBLIC_DATA_MODE` env var
- **Open Questions:** 
  - Plano esquemático: SVG inline or static image? Dynamic generation or fixed layout?
  - Límite de inspecciones: Allow all parcels or max N per session?
- **Blockers:** 
  - API deployment (Piero) must complete before live mode testing
  - Amplify Hosting (Álvaro) must be ready for final deployment
- **Coordination Points:**
  - Piero: API contract frozen, fixture example available
  - Álvaro: `amplify.yml` configuration, deployment URL
  - Claude Code: Integration of patches, configuration ownership
