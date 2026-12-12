# Athlete Shield (Dr. Safety) — Design System & UI/UX Audit

## 1. Initial Product & UI Audit

### Architecture & Routes
- **Frontend**: Next.js 16 (App Router, React 19, TypeScript), Tailwind CSS v4, Recharts, Lucide icons, WebSocket client (`ws://<host>:8050/live`), MJPEG stream (`/stream/live`).
- **Views**:
  1. `LoginView` — Staff server connection & sign-in.
  2. `DashboardView` — Primary pitch-side video analysis workbench (Hafidi official video, FFmpeg video upload, live camera, MJPEG monitor, live tracking/evidence, FFmpeg metadata).
  3. `PlayerDetailView` — Clinical athlete dossier (incident capture, biomechanical joint diagram, risk curve, deduplicated transition log, medical history, PDF sign-off).
  4. `AlertsView` — Active injury alerts ledger.
  5. `Reports Archive` (in `page.tsx`) — Signed clinical PDF medical reports.

### Problems Identified in Previous UI
- **Wrong visual world**: Previous dark navy `#060b14` + cyan/teal gradients (`from-sky-500 to-teal-500`) looked like a generic AI SaaS template rather than a clinical sports-medicine instrument, and printed poorly to PDF.
- **Template anti-patterns**: 4 identical KPI stat cards at the top, tracked all-caps eyebrows above every section, nested cards inside cards, and left-border stripes on `AlertsView`.
- **Inconsistent theming**: `AlertsView.tsx` still used dark slate classes; `layout.tsx` defaulted to `bg-slate-50`; sidebar occupied 256px of horizontal space that belongs to the 16:9 match video.
- **Typography**: Single-weight overuse and monospace used decoratively on non-data labels instead of strictly for measurements.

---

## 2. Creative Direction — Clinical Pitch-Side Workbench

- **Surface Mode**: Operate (video analysis workbench & clinical dossier).
- **World**: Swiss clinical precision instrumentation designed for club doctors, physiotherapists, and sports scientists working pitch-side in daylight and archiving printable clinical PDFs.
- **Principles**:
  1. **Daylight paper canvas** (`#F6F6F3`) with crisp white (`#FFFFFF`) instrument panels and a single dark optical viewport (`#0F1115`) reserved strictly for video footage contrast.
  2. **Structure via hairlines, not card clutter**: Open divided layouts (`1px solid #DCDED9`) replace nested card grids.
  3. **Zero decorative gradients**: Solid clinical ink (`#14171A`) for primary actions; semantic colors strictly reserved for real clinical states.
  4. **Sentence-case clarity**: Plain medical/operational French copy; headings carry their own weight without all-caps eyebrows.

---

## 3. Design System Tokens

### Palette
| Token | Hex | Role |
|---|---|---|
| `--bg-canvas` | `#F6F6F3` | Architectural warm paper page background |
| `--bg-surface` | `#FFFFFF` | Primary instrument panels & tables |
| `--bg-subtle` | `#ECECE6` | Recessed utility strips, table headers, inactive controls |
| `--bg-viewport` | `#0F1115` | Optical dark monitor strictly for video/incident footage |
| `--ink-primary` | `#14171A` | Primary text & primary button surface |
| `--ink-secondary` | `#4B525C` | Supporting body text |
| `--ink-muted` | `#6B7280` | Secondary metadata & table labels (≥4.5:1 on white) |
| `--border-default` | `#DCDED9` | Structural 1px hairline dividers |
| `--border-strong` | `#C4C8C1` | Input & interactive control borders |
| `--accent-data` | `#1D4ED8` | Active tabs, focus rings, risk curve line |
| `--status-safe` | `#15803D` (`#F0FDF4`) | `SAFE` / `CONFIRMED` / server connected |
| `--status-observe` | `#B45309` (`#FFFBEB`) | `OBSERVE` / `ATHLETE_IDENTITY_UNCERTAIN` |
| `--status-critical` | `#B91C1C` (`#FEF2F2`) | `CRITICAL` / `HIGH RISK` / injured joint callouts |

### Typography
- **UI & Headings**: `IBM Plex Sans` (`400`, `500`, `600`, `700`) — clinical legibility, fixed rem scale (`0.75rem`, `0.8125rem`, `0.875rem`, `1rem`, `1.25rem`, `1.5rem`).
- **Measurements & Technical Data**: `IBM Plex Mono` (`400`, `500`, `600`) with `font-variant-numeric: tabular-nums` — reserved strictly for angles, FPS, latency, timestamps, frame counters, bitrates, and SHA-256 hashes.

### Shape, Elevation & Motion
- **Radii**: `6px` controls/inputs, `8px` panels/tables, `9999px` small status pills only.
- **Elevation**: Single declaration — `1px` structural borders on flat surfaces; subtle offset shadow only on floating focus/dropdowns.
- **Motion**: `150ms cubic-bezier(0.2, 0, 0, 1)` on state transitions; full `@media (prefers-reduced-motion: reduce)` support.
