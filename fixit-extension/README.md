# Fixit

**Visual editor for React + Tailwind apps, embedded in VS Code.**

Fixit lets you select, move, resize, and restyle elements of a running React application directly from VS Code — without rebuilding. Changes are tracked as Tailwind class diffs and applied back to your source files.

---

## Table of Contents

- [Features](#features)
- [Quick Start](#quick-start)
- [Architecture](#architecture)
- [Project Structure](#project-structure)
- [How It Works](#how-it-works)
  - [Proxy Server](#1-proxy-server)
  - [Overlay (In-Page Editor)](#2-overlay-in-page-editor)
  - [Webview Panel](#3-webview-panel-inspector)
  - [Extension Host](#4-extension-host)
- [Message Flow](#message-flow)
- [Design System](#design-system)
- [Editing Capabilities](#editing-capabilities)
- [Keyboard Shortcuts](#keyboard-shortcuts)
- [Tech Stack](#tech-stack)
- [Building & Development](#building--development)
- [Roadmap](#roadmap)

---

## Features

- **Click-to-select** any element in your running app
- **Drag to move** and **resize** with handles (proportional on corners)
- **Floating toolbar**: font family, font size, text color (design tokens), text alignment
- **Double-click to edit text** inline
- **Smart guides** for snapping to nearby edges
- **Undo / Redo** (Ctrl+Z / Ctrl+Shift+Z, 50-step history)
- **Change log** with before/after diff preview
- **One-click Apply** writes Tailwind class changes back to source files
- **Design-system aware**: all colors map to named Tailwind tokens
- **HMR passthrough**: hot reload keeps working while editing

---

## Quick Start

### Prerequisites

- VS Code >= 1.85
- Node.js >= 18
- A React + Tailwind project running on localhost

### Install & Run

```bash
# 1. Clone and build
git clone <repo-url>
cd fixit-extension
npm install
npm run build

# 2. Launch in VS Code
#    Press F5 (or Run → Start Debugging)
#    This opens a new VS Code window with Fixit loaded

# 3. Start your React app in a terminal
cd your-react-app
npm run dev          # e.g. running on localhost:3000

# 4. Open Fixit
#    Cmd+Shift+P → "Fixit: Open"
#    Enter the port your app runs on (e.g. 3000)
```

Or install the pre-built package:

```bash
code --install-extension fixit-0.0.1.vsix
```

---

## Architecture

```
┌──────────────────────────────────────────────────────────────┐
│                       VS Code                                │
│                                                              │
│  ┌────────────────────────────────────────────────────────┐  │
│  │  Extension Host (extension.ts)                         │  │
│  │  • Registers "Fixit: Open" command                     │  │
│  │  • Manages webview lifecycle                           │  │
│  │  • Reads/writes source files                           │  │
│  │  • Computes Tailwind class replacements                │  │
│  │  • Maps hex colors → design tokens                     │  │
│  └────────────┬───────────────────────────────────────────┘  │
│               │ postMessage                                  │
│  ┌────────────▼───────────────────────────────────────────┐  │
│  │  Webview Panel (index.html)                            │  │
│  │  ┌──────────────────────┬──────────────────────────┐   │  │
│  │  │                      │  Properties Inspector    │   │  │
│  │  │   <iframe>           │  • Element info          │   │  │
│  │  │   (proxied app)      │  • Dimensions (W/H/X/Y) │   │  │
│  │  │                      │  • Box model             │   │  │
│  │  │                      │  • Colors                │   │  │
│  │  │                      │  • Layout properties     │   │  │
│  │  └──────────┬───────────┴──────────────────────────┘   │  │
│  │             │ postMessage                              │  │
│  └─────────────┼──────────────────────────────────────────┘  │
│                │                                             │
│  ┌─────────────▼──────────────────────────────────────────┐  │
│  │  Proxy Server (proxy.ts)                               │  │
│  │  • Runs on localhost:<random-port>                      │  │
│  │  • Forwards requests → localhost:<target-port>          │  │
│  │  • Injects overlay.js into HTML responses               │  │
│  │  • Passes WebSocket (HMR) through                       │  │
│  └─────────────┬──────────────────────────────────────────┘  │
└────────────────┼─────────────────────────────────────────────┘
                 │
    ┌────────────▼──────────────────────────────────┐
    │  Your React App (localhost:3000)               │
    │  + overlay.js injected at runtime              │
    │                                                │
    │  Overlay handles:                              │
    │  • Selection, hover, click                     │
    │  • Drag & resize                               │
    │  • Floating toolbar (font, size, color, align) │
    │  • Text editing                                │
    │  • Draft tracking & changelog                  │
    └────────────────────────────────────────────────┘
```

---

## Project Structure

```
fixit-extension/
├── src/
│   ├── extension.ts          # VS Code extension entry point
│   └── proxy.ts              # HTTP proxy server
├── webview/
│   ├── index.html            # Webview panel UI (inspector + iframe)
│   └── overlay.js            # Injected in-page editor script
├── dist/                     # Compiled output (esbuild)
│   ├── extension.js
│   └── proxy.js
├── package.json              # Extension manifest & scripts
├── tsconfig.json             # TypeScript config
└── fixit-0.0.1.vsix          # Pre-built extension package
```

---

## How It Works

### 1. Proxy Server

**File:** `src/proxy.ts`

The proxy sits between VS Code and your running app. This avoids modifying your project or requiring a plugin.

```
Browser/iframe → localhost:PROXY_PORT → localhost:TARGET_PORT (your app)
```

- **HTML responses**: intercepted, `<script src="/__fixit__/overlay.js">` injected before `</body>`
- **Other assets** (JS, CSS, images): streamed through unchanged
- **WebSocket connections**: tunneled raw for HMR/fast-refresh compatibility
- **Special route** `/__fixit__/*`: serves overlay files from the `webview/` directory

The proxy strips `accept-encoding` from requests (to get uncompressed HTML) and removes `content-length` from responses (since injection changes the size).

### 2. Overlay (In-Page Editor)

**File:** `webview/overlay.js` (~1570 lines, vanilla JS)

Injected into your app at runtime. Provides the full visual editing experience:

| Layer | Element | Description |
|-------|---------|-------------|
| Hover | Dashed border | Highlights element under cursor |
| Selection | Solid border + label | Shows selected element with tag/class info |
| Handles | 8 yellow squares | Resize from corners (proportional) or edges |
| Toolbar | Floating bar | Font, size, color, alignment controls |
| Guides | Blue dashed lines | Smart snap guides to nearby edges |
| Text editor | contentEditable div | In-place text editing on double-click |

**Draft system**: Each edited element gets a draft snapshot tracking its original state and all changes (position, size, colors, font, text). Changes are computed by diffing original vs. draft and sent to the webview as structured changelog entries:

```js
{
  selector: "div.hero-title",
  sourceLocation: { fileName: "src/Hero.tsx", lineNumber: 12 },
  changes: [
    { property: "backgroundColor", from: "#FAF7F0", to: "#F5C842" },
    { property: "fontSize", from: "16px", to: "20px" }
  ]
}
```

### 3. Webview Panel (Inspector)

**File:** `webview/index.html`

The right-side panel inside VS Code showing:

- **Header**: Fixit branding, connection status, "Aplicar" (Apply) button
- **iframe**: Your app loaded through the proxy
- **Properties inspector**: Selected element's dimensions, box model, colors, layout info
- **Diff overlay**: Before/after preview of source code changes before applying

Communication uses `window.postMessage` between the iframe (overlay) and the webview, and `vscode.postMessage` between the webview and the extension host.

### 4. Extension Host

**File:** `src/extension.ts`

Orchestrates everything:

1. Registers the `fixit.open` command
2. Prompts for target port
3. Starts the proxy server
4. Creates the webview panel with iframe pointing to the proxy
5. Handles incoming messages from the webview:
   - `apply-changes`: computes Tailwind class replacements from changelog
   - `confirm-apply`: writes changes to source files on disk
   - `readFile`: reads file contents for diff preview

**Tailwind token mapping**: The extension maintains a `COLOR_TOKENS` map that translates hex values to Tailwind class names (e.g., `#F5C842` → `estrella`). When a color change is detected, it generates replacements like `bg-amanecer` → `bg-estrella`.

---

## Message Flow

```
User clicks element
       │
       ▼
overlay.js: select(el)
  → reads computed styles, source location
  → shows selection box + toolbar
  → sends { type: "selected", data: {...} } via postMessage
       │
       ▼
index.html: receives message
  → updates properties inspector panel
       │
User drags / resizes / changes color
       │
       ▼
overlay.js: updates draft, computes changelog
  → sends { type: "changelog-update", entries: [...] } via postMessage
       │
       ▼
index.html: receives changelog
  → enables "Aplicar" button, shows change count
       │
User clicks "Aplicar"
       │
       ▼
index.html → vscode.postMessage({ type: "apply-changes", entries })
       │
       ▼
extension.ts: computes Tailwind replacements
  → reads source files, finds matching lines
  → sends preview diffs back to webview
       │
       ▼
index.html: shows diff overlay (red = old, green = new)
       │
User clicks "Confirmar"
       │
       ▼
extension.ts: writes modified lines to source files
  → HMR picks up file change → app reloads with new styles
```

---

## Design System

Fixit uses a named color token system that maps directly to Tailwind classes:

| Token | Hex | Usage |
|-------|-----|-------|
| `amanecer` | `#FAF7F0` | Light cream / background |
| `estrella` | `#F5C842` | Bright yellow / accent |
| `estrella-soft` | `#FBE89D` | Pale yellow |
| `tinta` | `#1A1A1A` | Dark text |
| `noche` | `#0A0A0A` | Very dark / black |
| `sol` | `#FF8C42` | Orange |
| `penumbra` | `#6B6357` | Brown-gray / muted |
| `bruma` | `#E8E2D0` | Light gray-beige |
| `rojo` | `#E24B4A` | Red |
| `naranja` | `#BA7517` | Dark orange |
| `verde` | `#1D9E75` | Green |

When you pick a color from the toolbar, Fixit resolves it to the token name and generates the correct Tailwind class (`text-rojo`, `bg-estrella`, etc.).

---

## Editing Capabilities

| Action | How | What changes |
|--------|-----|-------------|
| Select | Click | Shows inspector + toolbar |
| Move | Drag | `translateX` / `translateY` |
| Resize | Drag handles | `width` / `height` (proportional on corners) |
| Change font | Toolbar dropdown | `fontFamily` → Tailwind `font-*` class |
| Change size | Toolbar ± buttons | `fontSize` |
| Change color | Toolbar color grid | `color` / `backgroundColor` → token class |
| Align text | Toolbar align buttons | `textAlign` |
| Edit text | Double-click | Text content |
| Delete | Delete / Backspace | Hides element |
| Undo | Ctrl+Z | Reverts last change |
| Redo | Ctrl+Shift+Z | Re-applies undone change |

---

## Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Ctrl+Z` / `Cmd+Z` | Undo |
| `Ctrl+Shift+Z` / `Cmd+Shift+Z` | Redo |
| `Delete` / `Backspace` | Hide selected element |
| `Escape` | Exit text editing mode |
| `Arrow Up/Down` | Adjust font size (when size input is focused) |
| Double-click | Enter text editing mode |

---

## Tech Stack

| Component | Technology |
|-----------|-----------|
| Extension | TypeScript, VS Code Extension API |
| Bundler | esbuild |
| Proxy | Node.js `http` module (no dependencies) |
| Overlay | Vanilla JavaScript (zero dependencies) |
| Webview UI | HTML + CSS (VS Code theme variables) |
| IPC | `postMessage` (iframe ↔ webview), `vscode.postMessage` (webview ↔ extension) |
| Target apps | React + Tailwind CSS |

**Zero runtime dependencies** — the extension uses only VS Code built-in APIs and Node.js standard library.

---

## Building & Development

```bash
# Install dev dependencies
npm install

# Build once
npm run build

# Watch mode (rebuilds on changes)
npm run watch

# Package as .vsix
npx vsce package
```

### Debug in VS Code

1. Open `fixit-extension/` in VS Code
2. Press `F5` → launches Extension Development Host
3. In the new window, run `Fixit: Open` from the command palette

### Key files to edit

- **Adding toolbar features**: `webview/overlay.js` (toolbar section)
- **Adding inspector properties**: `webview/index.html` (properties panel)
- **Adding design tokens**: `src/extension.ts` (COLOR_TOKENS map) + `webview/overlay.js` (color grid)
- **Changing proxy behavior**: `src/proxy.ts`

---

## Roadmap

- [ ] Responsive breakpoint editing (sm / md / lg)
- [ ] AI-assisted rewrites (send changelog to Claude for semantic transformations)
- [ ] Multi-framework support (Next.js, Vite source location plugins)
- [ ] Component-level operations (duplicate, wrap, reorder)
- [ ] Persistent design token configuration per project
