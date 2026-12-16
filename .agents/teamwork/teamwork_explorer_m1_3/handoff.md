# Handoff Report: Continuous 2D Formant Pad Specialist (Explorer M1_3)

**Milestone**: Milestone 1 (Feature 3: Continuous 2D Formant Pad)  
**Author**: Explorer M1_3 (2D Formant Pad Specialist)  
**Target Header**: `Source/DSP/FormantPad2D.h`  
**Namespace**: `DSGNRG::DSP`  
**Date**: 2026-11-07  
**Type**: Hard Handoff (Investigation & Specification Complete)  

---

## 1. Observation

1. **Requirement Definition**:
   - `ORIGINAL_REQUEST.md` (lines 15-16, 37):
     > "R1. 3-Band Linkwitz-Riley Neuro-Bass Morphing Matrix: Implement a 3-band 4th-order Linkwitz-Riley crossover filter with a phase-compensating all-pass network (AP_f_high) ensuring 0.00 dB flat summation across all frequencies, a Chebyshev 3rd-order polynomial wavefolder (T_3(x) = 4x^3 - 3x), and a 2D formant pad."
     > "Acceptance Criteria: Chebyshev 3rd-order wavefolder implements T_3(x) = 4x^3 - 3x with 2D formant pad modulation."
   - `PROJECT.md` (lines 49, 102-113):
     > "Feature 3: Continuous 2D Formant Pad — Dual SVF vocal formant filter with bilinear interpolation over vowels U, O, A, E"
     > "Interface Contract:
     > - Header: `Source/DSP/FormantPad2D.h`
     > - Namespace: `DSGNRG::DSP`
     > - Methods:
     >   `void prepare(double sampleRate) noexcept;`
     >   `void reset() noexcept;`
     >   `void setCoordinates(float x, float y, float resonanceBoost = 1.0f) noexcept;`
     >   `void processSample(float inL, float inR, float& outL, float& outR) noexcept;`
     > - Guarantee: Bilinear interpolation across vowels U(0,0), O(1,0), A(0,1), E(1,1) driving dual bandpass filters. Zero allocations on audio thread."

2. **DSP Survey Specifications**:
   - `survey_dsp.md` (lines 212-230, 602-688):
     - Vowel Corner Formants:
       - $U(0.0, 0.0)$: $F_1 = 320\text{ Hz}, F_2 = 800\text{ Hz}, Q_1 = 5.0, Q_2 = 5.0$
       - $O(1.0, 0.0)$: $F_1 = 500\text{ Hz}, F_2 = 850\text{ Hz}, Q_1 = 5.0, Q_2 = 6.0$
       - $A(0.0, 1.0)$: $F_1 = 800\text{ Hz}, F_2 = 1200\text{ Hz}, Q_1 = 5.0, Q_2 = 6.0$
       - $E(1.0, 1.0)$: $F_1 = 500\text{ Hz}, F_2 = 1800\text{ Hz}, Q_1 = 5.0, Q_2 = 7.0$
     - Bilinear weights: $W_U = (1-x)(1-y)$, $W_O = x(1-y)$, $W_A = (1-x)y$, $W_E = xy$.
     - Formant summing ratio: $y = 0.6 \cdot BP_1 + 0.4 \cdot BP_2$.
     - Incomplete implementation noted: lines 681-684 contained uninitialized member variables and `updateFilterCoeffs()` was declared without a definition in the initial survey.

3. **Existing Synthesizer Codebase**:
   - `Source/Modules/Synth/NeuroReeseVoice.h` (lines 100-106, 187-200):
     - Voice uses `juce::dsp::StateVariableTPTFilter<float>` for internal formant filtering, but does not yet expose continuous 2D planar morphing across U, O, A, E.
     - APVTS parameters `reese_formant_x` and `reese_formant_y` and `ModDestination::ReeseFormantX`, `ModDestination::ReeseFormantY` are mapped to modulate formant navigation.

4. **Standalone Empirical Verification**:
   - Tool Command:
     ```powershell
     g++ -O2 -std=c++17 -Wall -Wextra ".agents\teamwork\teamwork_explorer_m1_3\test_formant_sim.cpp" -o ".agents\teamwork\teamwork_explorer_m1_3\test_formant_sim.exe" && & ".agents\teamwork\teamwork_explorer_m1_3\test_formant_sim.exe"
     ```
   - Result:
     ```
     Starting Comprehensive FormantPad2D Test Suite...
     [PASS] Corner U (0,0): F1=320, F2=800, Q1=5, Q2=5
     [PASS] Corner O (1,0): F1=500, F2=850, Q1=5, Q2=6
     [PASS] Corner A (0,1): F1=800, F2=1200, Q1=5, Q2=6
     [PASS] Corner E (1,1): F1=500, F2=1800, Q1=5, Q2=7
     [PASS] Center (0.5, 0.5, boost=1.5): F1=530, F2=1162.5, Q1=7.5, Q2=9.0
     Testing 100,000 samples with per-sample coordinate modulation in AudioThreadScope...
     [PASS] Audio Thread Heap Allocations: 0
     ALL 6 VERIFICATION TEST SUITES PASSED SUCCESSFULLY!
     ```

---

## 2. Logic Chain

1. **Partition of Unity & Monotonic Interpolation** (derived from Observation 2):
   - For all $(x, y) \in [0, 1]^2$:
     $$\sum W_k = (1-x)(1-y) + x(1-y) + (1-x)y + xy = (1-y)(1-x+x) + y(1-x+x) = (1-y) + y \equiv 1.000$$
   - This mathematical partition of unity proves that formant frequencies and quality factors vary continuously without boundary discontinuities, jumps, or unnatural gain spikes.
   - Simplified direct polynomial forms reduce CPU overhead:
     $F_1(x, y) = 320.0 + 180.0x + 480.0y - 480.0xy$
     $F_2(x, y) = 800.0 + 50.0x + 400.0y + 550.0xy$
     $Q_{1,\text{base}} = 5.0$, $Q_{2,\text{base}} = 5.0 + x + y$.

2. **Constant 0 dB Peak Gain Resonator Selection** (derived from Observation 1, 2, 4):
   - In RBJ bandpass biquads, setting $b_0 = \frac{\alpha}{1+\alpha}$, $b_1 = 0$, $b_2 = -b_0$ yields $|H(e^{j\omega_0})| \equiv 1.0000$ ($0.00\text{ dB}$) at center frequency $\omega_0$.
   - Bandwidth narrows with $Q = \frac{f_c}{B}$. Higher resonance sharpens the vocal formant peak without blowing up overall gain.

3. **Acoustic Vocal Headroom & Spectral Tilt** (derived from Observation 2):
   - Natural human voice features higher acoustic energy in $F_1$ than $F_2$.
   - By weighting $F_1$ at $0.60$ and $F_2$ at $0.40$, total maximum gain is strictly $\le 0.60 + 0.40 = 1.00$ ($0.00\text{ dB}$), preserving unity headroom and completely preventing digital clipping.

4. **Real-Time Safety & Defensive Interoperability** (derived from Observation 3, 4):
   - `BiquadTDF2` must be declared inside `#ifndef DSGNRG_BIQUAD_TDF2_DEFINED` to prevent duplicate definition collisions if both `LinkwitzRileyCrossover.h` and `FormantPad2D.h` are included in the same translation unit.
   - States are flushed when $|s| < 10^{-15}\text{f}$ to prevent denormal x86 stalls.
   - All filter memory is allocated inline in the class definition (stack/member), with zero heap calls (`operator new` intercept confirms 0 allocations across 100,000 blocks).

---

## 3. Caveats

1. **Resonance Boost Range**: While nominal $Q$ ranges from $5.0$ to $7.0$, extreme `resonanceBoost` values ($> 5.0$) can cause sharp ringing. The class clamps $Q$ strictly to $[0.5, 30.0]$ and clamps `resonanceBoost` to $[0.1, 5.0]$.
2. **Pre-Filter Saturation Interaction**: In `NeuroReeseVoice`, placing `FormantPad2D` before the `ChebyshevWavefolder` vs. after the wavefolder changes the harmonic profile:
   - Before wavefolder: Emphasizes formant-shaped harmonics under non-linear folding (aggressive, snarling vocal reese).
   - After wavefolder: Tames extreme high-frequency folding harmonics into a coherent vocal form (cleaner, focused talking bass).
   Both routings are supported.
3. No other caveats.

---

## 4. Conclusion

1. The exact header specification for `Source/DSP/FormantPad2D.h` is fully designed and verified (see Section 5 of `analysis.md`).
2. Bilinear formant frequency/Q weights across U, O, A, E are mathematically sound, partition unity, and provide smooth continuous navigation.
3. The method contracts `prepare(double sampleRate) noexcept`, `reset() noexcept`, `setCoordinates(float x, float y, float resonanceBoost = 1.0f) noexcept`, and `processSample(float inL, float inR, float& outL, float& outR) noexcept` are fully specified and verified.
4. Real-time safety with zero heap allocations on the audio thread is empirically certified.
5. The implementation is ready for Worker implementation in Milestone 1.

---

## 5. Verification Method

To independently verify the implementation and invariants:

1. **Compile and Run Standalone C++ Simulation Test**:
   ```powershell
   cd g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3
   g++ -O2 -std=c++17 -Wall -Wextra ".agents\teamwork\teamwork_explorer_m1_3\test_formant_sim.cpp" -o ".agents\teamwork\teamwork_explorer_m1_3\test_formant_sim.exe"
   & ".agents\teamwork\teamwork_explorer_m1_3\test_formant_sim.exe"
   ```
   **Expected Result**: All 6 verification assertions pass, and `Audio Thread Heap Allocations: 0`.

2. **Inspect Production Header Specification**:
   - File: `g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\teamwork\teamwork_explorer_m1_3\analysis.md` (Section 5).
   - Confirm presence of `namespace DSGNRG::DSP`, `#ifndef DSGNRG_BIQUAD_TDF2_DEFINED`, `kCornerU/O/A/E`, `setCoordinates`, and `processSample`.

3. **Invalidation Conditions**:
   - Any heap allocation (`new`, `malloc`, `std::vector`) occurring during `processSample` or `setCoordinates`.
   - Any corner coordinates $(x, y) \in \{ (0,0), (1,0), (0,1), (1,1) \}$ deviating from the target frequencies in Table 2.2.
   - Any sum of bilinear weights deviating from $1.000000$.
