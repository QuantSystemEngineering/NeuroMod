# Scope: Phase 3 — Modular Audio Routing, Dynamic Modulation Matrix & APVTS Expansion

## Architecture
Phase 3 expands the DSGNRG VST3 plugin architecture from headless synthesis to dynamic modulation routing, parameter exposure, lock-free inter-module communication, and an interactive UI frontend:

```
[ Frontend: React Modulation Matrix UI ]
                  ▲ (IPC / JuceBridge.ts)
                  ▼
[ C++ APVTS: 32 Automatable Parameters (Reese, 808, Verve, Master) ]
                  │
                  ├── LockFreeEventBus (SPSC Ring Buffer for inter-module CV/events)
                  │
                  ▼
[ 64-Slot Dynamic Modulation Matrix (Source/DSP/ModulationMatrix.h) ]
  ├── Sources: LFO 1..4, MSEG 1..2, EnvFollowers 1..2, Macros 1..8
  ├── Sub-block Interpolation: 16/32-sample smoothed linear/cubic parameter updates
  └── Destinations: Synth voices (Reese, 808, Verve, Drum Choke), SVF/Formant filters, Bus gains
```

## Feature Inventory
| # | Feature | Description | File(s) | Target |
|---|---------|-------------|---------|--------|
| 1 | 64-Slot Dynamic Modulation Matrix | Dynamic matrix with 64 slots, sub-block interpolation, routing LFO/MSEG/EnvFollower/Macro sources to synth/filter destinations | `Source/DSP/ModulationMatrix.h` | Real-time safe DSP |
| 2 | 32-Parameter APVTS Expansion | 32 automatable audio parameters across Reese, 808, Verve with XML preset serialization & DAW automation | `Source/PluginProcessor.h`, `Source/PluginProcessor.cpp` | JUCE APVTS |
| 3 | Lock-Free Inter-Module Event Bus | High-performance Single-Producer Single-Consumer (SPSC) ring buffer for CV and modulation events | `Source/Core/LockFreeEventBus.h` | Real-time Core |
| 4 | React Modulation Matrix UI Tab | Interactive modulation grid, source-destination routing, bipolar depth sliders, and IPC sync | `Frontend/Web/src/` | React 18 / TypeScript |
| 5 | Regression & Verification Suite | Comprehensive unit, stress, and adversarial tests verifying real-time safety, zero heap allocations, and zero regressions | `Tests/Verification/` | C++17 / CMake |

## Interface Contracts
### 1. `Source/DSP/ModulationMatrix.h`
```cpp
namespace DSGNRG::DSP {
    enum class ModSource : uint8_t { None, LFO1, LFO2, LFO3, LFO4, MSEG1, MSEG2, EnvFollower1, EnvFollower2, Macro1, Macro2, Macro3, Macro4, Macro5, Macro6, Macro7, Macro8, Count };
    enum class ModDestination : uint8_t { None, ReeseCutoff, ReeseResonance, ReeseDetune, ReeseDrive, ReeseSubLevel, Sub808PitchDecay, Sub808Drive, Sub808Glide, VerveWavetablePos, VerveFilterCutoff, DrumPitch, MasterFilterCutoff, MasterDistortion, Count };
    
    struct ModSlot {
        ModSource source = ModSource::None;
        ModDestination destination = ModDestination::None;
        float amount = 0.0f; // -1.0f to +1.0f (bipolar)
        bool enabled = true;
    };

    class ModulationMatrix {
    public:
        static constexpr size_t kMaxSlots = 64;
        static constexpr size_t kSubBlockSize = 32; // 32 samples per sub-block interpolation
        
        void prepare(double sampleRate, int maxBlockSize) noexcept;
        void setSlot(size_t index, const ModSlot& slot) noexcept;
        void setSourceValue(ModSource src, float value) noexcept;
        void processSubBlock(int numSamples) noexcept;
        float getModulation(ModDestination dest) const noexcept;
    };
}
```

### 2. `Source/Core/LockFreeEventBus.h`
```cpp
namespace DSGNRG::Core {
    template <typename T, size_t Capacity = 1024>
    class LockFreeEventBus {
        // SPSC lock-free ring buffer using std::atomic<size_t> with acquire/release semantics
    public:
        bool push(const T& item) noexcept;
        bool pop(T& item) noexcept;
        bool isEmpty() const noexcept;
        size_t size() const noexcept;
    };
}
```

### 3. APVTS Parameter IDs (32 Parameters)
- Reese: `reese_cutoff`, `reese_res`, `reese_detune`, `reese_spread`, `reese_sub_level`, `reese_drive`, `reese_morph`, `reese_octave`, `reese_attack`, `reese_decay`, `reese_sustain`, `reese_release` (12)
- 808 Sub: `sub808_decay`, `sub808_pitch_decay`, `sub808_drive`, `sub808_glide`, `sub808_snap`, `sub808_punch`, `sub808_sub_level`, `sub808_tune` (8)
- Verve Synth: `verve_wt_pos`, `verve_cutoff`, `verve_resonance`, `verve_warp`, `verve_lfo_rate`, `verve_lfo_depth`, `verve_attack`, `verve_release` (8)
- Global/Filter: `master_cutoff`, `master_resonance`, `macro_1`, `macro_2` (4)
- Total = 32 Parameters with XML preset persistence (`copyXmlToBinary`, `copyXmlFromBinary`).

### 4. React Modulation Matrix UI Tab
- Component in `Frontend/Web/src/components/ModulationMatrix.tsx` or `ModMatrixTab.tsx`.
- Visual matrix routing 17 sources to 14 destinations across up to 64 active slots.
- Bipolar sliders (-100% to +100%), slot enable/bypass toggles, source/dest dropdowns, clear all button.
- Bound to `JuceBridge.ts` via native IPC commands (`setModSlot`, `getModMatrixState`).
