# MAGDA UI Technical Reference (GPLv3)

*Extracted from `g:/magda-core/magda/daw/ui/` (Conceptual Machines, GPL-3.0-or-later).*

---

## 1. Layout & Panel Architecture

### Centralized Layout & Density Tokens (`layout/LayoutConfig.hpp`)
All timeline ruler, track header, and spacing metrics live in one struct with idempotent density scaling (`kBase*` constants → `densityScale`).

```cpp
// g:/magda-core/magda/daw/ui/layout/LayoutConfig.hpp
struct LayoutConfig {
    int markerLaneHeight = 24;
    int timeRulerHeight = 50;
    static constexpr int loopStripHeight = 12;
    int playheadRowHeight = 10;
    int minGridPixelSpacing = 50;
    int defaultTrackHeight = 80;
    int defaultTrackHeaderWidth = 200;
    float densityScale = 1.0f;
};
```

### Lazy Tabbed Panels (`panels/TabbedPanel.hpp`)
`LeftPanel`, `RightPanel`, and `BottomPanel` inherit from `TabbedPanel`, which lazily instantiates and caches tab content via `PanelContentFactory` and reacts to `PanelController` (`panelCollapsedChanged`, `activeTabChanged`, `getPanelHeightRange()`).

```cpp
// g:/magda-core/magda/daw/ui/panels/TabbedPanel.hpp
class TabbedPanel : public juce::Component, public PanelStateListener {
  public:
    explicit TabbedPanel(PanelLocation location);
    bool isCollapsed() const { return collapsed_; }
    std::function<void(bool)> onCollapseChanged;
    HeightRange getPanelHeightRange() const;
};
```

### Context-Sensitive Bottom Editor (`panels/BottomPanel.hpp`)
`BottomPanel` listens to `SelectionManager`, `ClipManager`, and `TrackManager` to auto-switch content:
- Nothing selected → Empty
- Track selected → `TrackChain`
- MIDI clip selected → `PianoRoll` / `DrumGrid`
- Audio clip selected → `WaveformEditor` / `AudioClipPropertiesContent`
- Supports `onHeaderDoubleClick` (optimal height) and `onFullscreenToggleRequested`.

---

## 2. Rendering & Lock-Free UI Sync

### Single Mutation Boundary & Bitmask Change Flags (`state/TimelineController.hpp`)
`TimelineState` is the single immutable snapshot; `TimelineController` is the sole write boundary. Listeners filter updates with `ChangeFlags` bitmasks so playhead ticks don't trigger zoom/grid/layout recalculations.

```cpp
// g:/magda-core/magda/daw/ui/state/TimelineController.hpp
enum class ChangeFlags : uint32_t {
    None = 0, Zoom = 1 << 0, Scroll = 1 << 1, Playhead = 1 << 2,
    Selection = 1 << 3, Loop = 1 << 4, Tempo = 1 << 5, Display = 1 << 6,
    Timeline = 1 << 8, Markers = 1 << 10, All = 0xFFFFFFFF
};

class TimelineStateListener {
  public:
    virtual void timelineStateChanged(const TimelineState& state, ChangeFlags changes) = 0;
};
```

### Power-of-2 Auto-Grid Scaling (`state/TimelineState.hpp`)
Grid subdivisions are computed as powers of 2 (`2^minBeatPow` .. `2^maxBeatPow`) relative to `minGridPixelSpacing`, guaranteeing consistent visual density across all zoom levels.

### Decoupled MainView Callbacks (`views/MainView.hpp`)
`MainView` separates UI gestures from engine mutations via explicit callbacks (`onLoopRegionChanged`, `onPlayheadPositionChanged`, `onTimeSelectionChanged`) and uses `juce::Timer` for throttled playhead/meter repaints.

---

## 3. DAW Micro-Interactions & Shortcuts

### Visual Region Focus Tracking (`panels/PanelFocusTracker.hpp`)
`PanelFocusTracker` tracks which top-level region (`Content`, `Bottom`, `Left`, `Right`) holds keyboard focus and draws a non-layout-shifting overlay outline, so context shortcuts (`Ctrl+A`, `Delete`, `Space`) always act on the expected pane.

```cpp
// g:/magda-core/magda/daw/ui/panels/PanelFocusTracker.hpp
enum class FocusRegion { None, Content, Bottom, Left, Right };
class PanelFocusTracker : private juce::FocusChangeListener,
                          private juce::MouseListener {
  public:
    void addRegion(juce::Component& component, FocusRegion region);
    FocusRegion getActiveRegion() const;
};
```

### Diff-Based Shortcut Persistence (`state/KeyMappingStore.hpp`)
`KeyMappingStore` persists only user overrides (diffs from code-defined defaults) so new defaults added in code automatically appear without clobbering user remaps.
