# NeuroMod GDAW — Open Format Schema Specification

In accordance with [Manifesto.md](../Manifesto.md), NeuroMod GDAW stores all projects, channel strips, and edits in human-readable, documented open formats (**JSON** and **XML**) with zero proprietary binary lock-in.

---

## 1. `.neuromod` Project Bundle (JSON)

Every `.neuromod` file is a UTF-8 JSON document managed by `Frontend/Web/src/services/ProjectManagerService.ts` and `Source/PluginProcessor.cpp` (`getStateInformation` / `setStateInformation`).

### Top-Level Structure
```json
{
  "schemaVersion": "2.0",
  "name": "Dark_Jungle_174",
  "bpm": 174,
  "timeSignature": "4/4",
  "rootKey": 2,
  "scaleMode": "Dorian",
  "tracks": [
    {
      "id": "track-breaks",
      "name": "Breaks (Ch 12)",
      "channel": 12,
      "volume": 0.85,
      "pan": 0.0,
      "mute": false,
      "solo": false,
      "notes": [
        {
          "id": "n1",
          "note": 36,
          "start": 0.0,
          "duration": 0.5,
          "velocity": 115,
          "channel": 12,
          "track": 2,
          "probability": 100
        }
      ]
    }
  ],
  "audioTracks": [],
  "harmonicContainers": [],
  "modulationMatrix": {
    "slots": [
      { "index": 0, "source": 20, "destination": 1, "amount": 0.45, "enabled": true }
    ],
    "chaosBank": {
      "rateHz": 1.8,
      "chaosAmount": 0.75,
      "frozen": false,
      "seed": 1740174
    }
  },
  "generativeMetadata": {
    "seed": 98765,
    "frozen": false,
    "mutateAmount": 0.25,
    "activeRules": ["Genre: jungle", "Groove DNA: Amen"]
  },
  "mixer": {
    "auxReturns": [
      { "index": 0, "name": "Mackie Crush", "volume": 0.8, "param": 72 },
      { "index": 1, "name": "Dark Plate", "volume": 0.75, "param": 3.8 },
      { "index": 2, "name": "Ping-Pong 1/8D", "volume": 0.65, "param": 48 },
      { "index": 3, "name": "Spectral Duck", "volume": 0.85, "param": 85 }
    ]
  }
}
```

### Modulation Source IDs (`ModSource`)
| ID Range | Category | Sources |
| :--- | :--- | :--- |
| `0` | Disabled | `None` |
| `1–4` | LFO | `LFO1`..`LFO4` |
| `5–6` | MSEG | `MSEG1`..`MSEG2` |
| `7–8` | Envelope | `EnvFollower1`..`EnvFollower2` |
| `9–16` | Macros | `Macro1`..`Macro8` |
| `17–19` | Harmony / Audio | `HarmonicTension`, `ArrangementEnergy`, `AudioTrackEnv` |
| `20–22` | Chaotic Attractors | `ChaosLorenz`, `ChaosRossler`, `ChaosHenon` |
| `23–24` | Audio-Rate Taps | `AudioRateSub`, `AudioRateReese` |

---

## 2. `.nmstrip.json` Channel Strip Templates (JSON)

Stored in `<ProjectRoot>/Templates/` and the global template library via `ChannelStripTemplateService.ts`:
- `name`: Human-readable strip name
- `eqBands`: Parametric EQ band array (`freq`, `gainDb`, `q`, `enabled`)
- `auxSends`: 4-element send array (`[crush, reverb, delay, sidechain]`)
- `phaseInvert`, `monoMode`, `volume`, `pan`
- `plugins`: Ordered list of hosted VST3/LV2 plugin identifiers + base64 XML state chunks

---

## 3. `.tracktionedit` Interoperability (XML)

NeuroMod v3 uses Tracktion Engine's open XML `.tracktionedit` format inside `<ProjectRoot>/Project.tracktionedit` alongside standard folders:
- `Audio/`, `Samples/`, `MIDI/`, `Bounces/`, `Renders/`, `Templates/`
- All exported audio stems are standard uncompressed 24-bit PCM `.wav` files; all MIDI exports are Standard MIDI Files (`.mid`, SMF Type 1).
