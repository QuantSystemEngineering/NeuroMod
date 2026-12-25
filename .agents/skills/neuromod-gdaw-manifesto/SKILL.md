---
name: neuromod-gdaw-manifesto
description: >-
  Architectural and product-design compass derived from Manifesto.md for NeuroMod GDAW.
  Use whenever proposing, scoping, designing, or reviewing features, UI workflows, AI/generative tools,
  project formats, or community extensibility in NeuroMod to ensure alignment with living neuromodular
  synthesis, human agency, inspectability, and GPLv3 software freedom.
---

# NeuroMod GDAW — Manifesto & Product Compass

NeuroMod GDAW is **not** a static timeline clone or a one-click AI song generator. It is a **living, neuromodular, steerable generative instrument** under **GPLv3** where synthesis, modulation, and generative intelligence share the exact same nervous system.

Read [Manifesto.md](../../../Manifesto.md) whenever making high-level architectural or UX decisions.

---

## 1. The Four Opinionated Boundaries

Every feature, module, UI panel, or AI workflow proposed for NeuroMod MUST pass all four boundaries:

| Boundary | Required Pattern (DO) | Rejected Anti-Pattern (DO NOT) |
| :--- | :--- | :--- |
| **Modulation over static presets** | Expose parameters as modulatable destinations and sources; treat presets as living patch starting points. | Hardcoded "black-box macro" presets whose internal routing or parameters cannot be modulated. |
| **Steerable generation over one-click black boxes** | Place generative behavior *inside* the signal path with live seed controls, mutation dials, constraints, and real-time steering. | Prompt boxes that spit out opaque finished audio with no way to sculpt, override, or re-route. |
| **Transparency over hidden magic** | Visualize probabilistic choices, neural weights, modulation curves, and active rules; allow sample-level inspection. | Hidden randomizer logic, undocumented auto-magic fixes, or uninspectable AI decisions. |
| **Human agency over passive automation** | Always let the artist freeze a seed, override a rule, undo/redo (`CommandHistory`), re-route a signal, and keep hands on controls. | Destructive auto-generation that replaces user edits without preview, freeze, or non-destructive branching. |

---

## 2. GPLv3 & Open-Ecosystem Invariants

1. **Readable, Portable Formats**:
   - Project bundles (`.neuromod`, `.tracktionedit`, `.nmstrip.json`) MUST remain human-readable, documented open formats (JSON/XML) with zero proprietary binary lock-in.
2. **GPLv3 License Hygiene**:
   - Never introduce proprietary SDK blobs, closed-source SaaS-only hard dependencies, or license-incompatible code into the core engine.
   - Local/offline DSP fallbacks (e.g., deterministic C++ generators, offline DSP Audio-to-MIDI) must keep NeuroMod 100% functional without cloud keys.
3. **Programmable & Extensible Core**:
   - Design DSP modules, generators, and modulation sources around clean interfaces (`IModule`, `ModulationMatrix`, JSON-RPC / MCP bindings) so educators, sound designers, and community developers can inspect and extend them.

---

## 3. Feature & PR Review Checklist

Before implementing or merging any new NeuroMod feature, verify:

- [ ] **Signal-Path Citizenship**: Can this feature's outputs modulate other parameters, and can its own controls be modulated?
- [ ] **Seed & Freeze Control**: If stochastic or AI-assisted, can the artist inspect the seed, freeze it for deterministic replay, and mutate it incrementally?
- [ ] **Visual Inspectability**: Are active probabilities, curves, or weights visible in the UI without hidden side effects?
- [ ] **Non-Destructive Agency**: Are edits undoable (`CommandHistory`) and compatible with Timeline Branching (`TimelineBranchStore`)?
- [ ] **Open Format & Offline Resilience**: Does state serialize cleanly into open JSON/XML and work offline without proprietary lock-in?
- [ ] **RT-Audio & Anti-Click Integrity**: Does it uphold NeuroMod's zero-alloc/zero-lock audio thread and anti-click invariants (see `juce-dsp-engineering` and `anti-click-audio-hygiene`)?
