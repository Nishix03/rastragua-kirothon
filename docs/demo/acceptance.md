# Acceptance Test Results: Rastragua MVP

## Overview

This document records the acceptance testing results for the Rastragua MVP frontend implementation. The test verifies the complete user flow from landing page to inspection scheduling with persistence across reloads.

## Test Environment

- **Test Runner:** Playwright (End-to-End)
- **Test Location:** `apps/web/tests/kiro/acceptance.spec.ts`
- **Data Mode:** TBD (fixture | live)
- **API Endpoint:** TBD
- **Browser:** Chromium (latest)
- **Viewport:** Desktop (1920×1080) and Mobile (375×667)

## Test Command

```bash
cd apps/web
npm run test:e2e
```

## Test Scenarios

### 1. Landing to Console Flow

**Given** the user opens the Amplify URL  
**When** they view the landing page  
**Then** they should see the hero image and "Abrir escenario" CTA  
**And** clicking the CTA should navigate to `/console`

**Status:** ⏳ Pending  
**Notes:** 

---

### 2. Load and Display Parcels

**Given** the user is on the console page  
**When** the page loads  
**Then** parcels should be displayed in priority order (ALTA → MEDIA → BAJA)  
**And** at least one parcel of each priority level should be visible  
**And** the "Escenario simulado" indicator should be present

**Status:** ⏳ Pending  
**Notes:** 

---

### 3. Select and View Detail

**Given** the console displays parcels  
**When** the user clicks on a parcel with ALTA priority  
**Then** the detail view should open  
**And** it should display the crop, priority, and observations  
**And** the reasons should be in Spanish (not codes like `STANDING_WATER`)

**Status:** ⏳ Pending  
**Notes:** 

---

### 4. Schedule Inspection

**Given** the user is viewing a parcel detail  
**When** they click "Programar inspección"  
**Then** the button should show "Enviando..." and be disabled  
**And** after the response, it should show "Programada"  
**And** the parcel should be marked as programmed in the list

**Status:** ⏳ Pending  
**Notes:** 

---

### 5. Reload Persistence

**Given** the user scheduled an inspection  
**When** they reload the page  
**Then** the console should load with the same session ID  
**And** the inspection should still appear as programmed

**Status:** ⏳ Pending  
**Notes:** 

---

### 6. Error and Retry Flow

**Given** the API is unavailable or returns 500  
**When** the user attempts to schedule an inspection  
**Then** an error message should appear with "Intentar de nuevo" button  
**And** the parcel detail should remain open  
**And** clicking retry should attempt the same request

**Status:** ⏳ Pending  
**Notes:** 

---

### 7. Idempotence

**Given** the user scheduled an inspection successfully  
**When** they attempt to schedule the same inspection again  
**Then** the API should return 200 (not 201)  
**And** the `createdAt` timestamp should remain unchanged

**Status:** ⏳ Pending  
**Notes:** 

---

### 8. Accessibility - Keyboard Navigation

**Given** the user is on the console page  
**When** they navigate using only keyboard (Tab, Enter, ESC)  
**Then** they should be able to select a parcel, open detail, and close it  
**And** focus indicators should be visible

**Status:** ⏳ Pending  
**Notes:** 

---

### 9. Accessibility - Screen Reader

**Given** the user is using a screen reader  
**When** they navigate the console  
**Then** priorities should be announced with text (not just color)  
**And** ARIA attributes should provide proper context

**Status:** ⏳ Pending  
**Notes:** 

---

### 10. Performance - LCP

**Given** the landing page is loaded on a simulated 3G connection  
**When** measuring with Lighthouse  
**Then** LCP should be ≤ 2.5s (median of 3 runs)

**Status:** ⏳ Pending  
**Measurements:** 
- Run 1: TBD
- Run 2: TBD
- Run 3: TBD
- **Median:** TBD

---

## Summary

**Total Scenarios:** 10  
**Passed:** 0  
**Failed:** 0  
**Pending:** 10

## Blockers and Assumptions

**Blockers:**
- API deployment from Piero (required for live mode)
- Amplify Hosting URL from Álvaro (required for final verification)
- Test environment configuration

**Assumptions:**
- Fixture mode is fully functional for local testing
- API contract in `contracts/api-v1.md` is frozen and matches implementation
- Session UUID is generated correctly in the browser

## Evidence

**Screenshots:**
- Landing page: TBD
- Console with parcels: TBD
- Parcel detail with observations: TBD
- Programmed inspection: TBD
- Error state: TBD

**Logs:**
- Browser console: TBD
- Network requests: TBD
- CloudWatch (live mode): TBD

## Next Steps

1. Complete fixture mode implementation
2. Run acceptance test against fixture
3. Coordinate with Piero for API availability
4. Run acceptance test against live API
5. Record screenshots and metrics
6. Document final results and update this file

---

**Last Updated:** 2026-12-11  
**Updated By:** Iván (Kiro IDE)  
**Mode Tested:** TBD (fixture | live)
