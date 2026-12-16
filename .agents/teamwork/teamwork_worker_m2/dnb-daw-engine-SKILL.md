# Local copy of dnb-daw-engine skill
Source: g:\ANITGRAVITY_PROJECTS\DSGNRG_DNB_MIDI_VST3\.agents\skills\dnb-daw-engine\SKILL.md

Guides development, compilation, DSP voice implementation, and testing across the hybrid C++ / React architecture.
Audio Thread Real-Time Safety:
- processBlock() must never allocate heap memory (new, malloc, std::vector::push_back).
- Lock-free structures for communication.
