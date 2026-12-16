# DSGNRG DNB MIDI Composer - Modular Architecture Guide

## 📖 Table of Contents

1. [Overview](#overview)
2. [Architecture Design](#architecture-design) 
3. [Module System](#module-system)
4. [Development Guide](#development-guide)
5. [API Reference](#api-reference)
6. [Configuration](#configuration)
7. [Testing](#testing)

## 🎯 Overview

The DSGNRG DNB MIDI Composer has been refactored into a **fully modular architecture** that promotes:

- **Separation of Concerns**: Each module handles a specific domain (composition, AI, DAW integration, UI)
- **Dependency Injection**: Modules communicate through well-defined interfaces
- **Hot Reloading**: Development-time module reloading for faster iteration
- **Plugin Architecture**: Easy addition of new modules without core system changes
- **Event-Driven Communication**: Loose coupling through publish/subscribe messaging
- **Configuration Management**: Centralized, environment-aware configuration system

### Key Benefits

✅ **Maintainability**: Clear module boundaries make code easier to understand and modify  
✅ **Testability**: Isolated modules can be unit tested independently  
✅ **Scalability**: New features can be added as separate modules  
✅ **Reusability**: Modules can be reused across different projects  
✅ **Team Development**: Multiple developers can work on different modules simultaneously

## 🏗️ Architecture Design

### System Layers

```
┌─────────────────────────────────────────────────────────────┐
│                    Frontend (React)                         │
│  ┌─────────────┐ ┌──────────────┐ ┌────────────┐ ┌────────┐  │
│  │ Composition │ │  AI Module   │ │ DAW Module │ │ Shared │  │
│  │   Module    │ │              │ │            │ │Services│  │
│  └─────────────┘ └──────────────┘ └────────────┘ └────────┘  │
└─────────────────────────────────────────────────────────────┘
                              │
                    ┌─────────┴─────────┐
                    │  WebSocket/IPC    │
                    └─────────┬─────────┘
┌─────────────────────────────────────────────────────────────┐
│                C++ JUCE Backend                             │
│  ┌─────────────┐ ┌──────────────┐ ┌────────────┐ ┌────────┐  │
│  │ Composer    │ │  AI Module   │ │Reaper Module│ │UI Module│ │
│  │  Module     │ │              │ │             │ │        │  │
│  └─────────────┘ └──────────────┘ └────────────┘ └────────┘  │
│  ┌─────────────────────────────────────────────────────────┐  │
│  │              Core Module System                         │  │
│  │  ┌──────────────┐ ┌──────────────┐ ┌─────────────────┐ │  │
│  │  │Module Manager│ │Config Manager│ │  Event System   │ │  │
│  │  └──────────────┘ └──────────────┘ └─────────────────┘ │  │
│  └─────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────┘
```

### Core Interfaces

#### IModule (Base Interface)
- `initialize()` / `shutdown()` - Module lifecycle management
- `configure(config)` - Dynamic configuration updates
- `saveState()` / `loadState()` - State persistence
- `getDependencies()` - Dependency declaration
- `supportsRealTimeProcessing()` - Real-time capability flag

#### Specialized Interfaces
- **IMidiModule**: MIDI processing capabilities
- **IAudioModule**: Audio processing capabilities  
- **IUIModule**: User interface management

## 🧩 Module System

### Core Modules

#### 1. Composition Module (`composer`)
**Purpose**: Algorithmic MIDI composition and pattern generation

**Dependencies**: None  
**Capabilities**: 
- Pattern generation with music theory
- Real-time composition parameters
- Genre-specific algorithms (DNB, Jungle, Liquid, Neurofunk)
- MIDI output generation

**Configuration**:
```json
{
  \"defaultTempo\": 140,
  \"defaultComplexity\": 0.5,
  \"defaultGenre\": \"dnb\",
  \"maxPatterns\": 100
}
```

#### 2. AI Module (`ai`)
**Purpose**: Machine learning powered composition enhancement

**Dependencies**: None  
**Capabilities**:
- TensorFlow.js model loading
- Melody/harmony/rhythm generation
- Style analysis and adaptation
- Asynchronous processing with web workers

**Configuration**:
```json
{
  \"modelPath\": \"./models/\",
  \"useWebWorkers\": true,
  \"maxConcurrentRequests\": 3,
  \"defaultModels\": [\"melody_generator_v1\"]
}
```

#### 3. Reaper Module (`reaper`)
**Purpose**: DAW integration and transport synchronization

**Dependencies**: None  
**Capabilities**:
- OSC/ReaScript communication
- Transport control (play/stop/record)
- Project synchronization
- Real-time MIDI streaming

**Configuration**:
```json
{
  \"host\": \"127.0.0.1\",
  \"port\": 8080,
  \"autoConnect\": false,
  \"targetTrack\": 1
}
```

#### 4. UI Module (`ui`)
**Purpose**: Plugin editor and user interface management

**Dependencies**: [`composer`]  
**Capabilities**:
- JUCE-based GUI components
- Real-time parameter visualization
- Multi-tab interface (Composer, AI, Reaper, Settings)
- Theme management

**Configuration**:
```json
{
  \"theme\": \"dark\",
  \"width\": 800,
  \"height\": 600,
  \"enableAnimations\": true
}
```

### Frontend Modules

#### React Module Architecture

```typescript
// Module Registry System
interface IModule {
  id: string
  name: string
  initialize(): Promise<boolean>
  shutdown(): void
  isInitialized(): boolean
}

// Base Module Implementation
export abstract class BaseModule implements IModule {
  protected subscribeToEvent(type: string, callback: EventCallback)
  protected publishEvent(type: string, data?: any)
  protected getModule<T>(moduleId: string): T
}
```

**Frontend Modules**:
- **CompositionModule**: Pattern management and composition controls
- **AIModule**: Model loading and generation requests  
- **DAWModule**: Transport controls and connection management

## 🚀 Development Guide

### Creating a New Module

#### 1. C++ Module

```cpp
// 1. Create header file: Source/Modules/MyFeature/MyModule.h
#include \"../../Core/ModuleBase.h\"

class MyModule : public Core::MidiModuleBase {
public:
    MyModule() : MidiModuleBase(\"my-module\", \"My Feature\", \"1.0.0\") {}

protected:
    bool onInitialize() override {
        // Module initialization logic
        return true;
    }
    
    void onProcessMidi(juce::MidiBuffer& buffer, int numSamples) override {
        // Real-time MIDI processing
    }
};

// 2. Register in PluginProcessor constructor
moduleManager.registerModule(std::make_unique<MyModule>());
```

#### 2. React Module

```typescript
// 1. Create module: src/modules/myfeature/MyModule.ts
import { BaseModule } from '../shared/BaseModule'

export class MyModule extends BaseModule {
  constructor() {
    super('my-module', 'My Feature', '1.0.0')
  }

  protected async onInitialize(): Promise<boolean> {
    // Setup event listeners, load data, etc.
    return true
  }

  protected onShutdown(): void {
    // Cleanup resources
  }
}

// 2. Register in main app
import { moduleRegistry } from './modules/shared/ModuleRegistry'
import { MyModule } from './modules/myfeature/MyModule'

moduleRegistry.register(new MyModule())
```

### Module Communication

#### Event System Usage

```cpp
// C++ - Publishing events
publishEvent(\"composition.pattern.generated\", patternData);

// C++ - Subscribing to events  
subscribeToEvent(\"ai.generation.completed\", [this](const ModuleEvent& event) {
    handleAIResult(event.data);
});
```

```typescript
// React - Publishing events
this.publishEvent('ui.parameter.changed', { parameter: 'tempo', value: 140 })

// React - Subscribing with hooks
const publishTempoChange = useModuleEvent('composition.tempo.changed', (event) => {
  console.log('Tempo changed:', event.data)
})
```

### Configuration Management

#### Module Configuration

```json
// config/modules.json
{
  \"modules\": {
    \"my-module\": {
      \"enabled\": true,
      \"autoInit\": false,
      \"config\": {
        \"setting1\": \"value1\",
        \"setting2\": 42
      }
    }
  }
}
```

```cpp
// C++ - Accessing configuration
auto config = ConfigManager::getInstance().getModuleConfig(\"my-module\");
int setting2 = config.getProperty(\"setting2\", 0);
```

## 📚 API Reference

### ModuleManager

```cpp
class ModuleManager {
public:
    // Module registration
    bool registerModule(std::unique_ptr<IModule> module);
    bool unregisterModule(const std::string& moduleId);
    
    // Module access
    IModule* getModule(const std::string& moduleId);
    template<typename T> T* getModule(const std::string& moduleId);
    
    // Lifecycle management
    bool initializeModule(const std::string& moduleId);
    bool initializeAllModules();
    void shutdownModule(const std::string& moduleId);
    
    // Event system
    void subscribeToEvent(const std::string& eventType, const std::string& moduleId, EventCallback callback);
    void publishEvent(const ModuleEvent& event);
    
    // Real-time processing
    void processModules(juce::AudioBuffer<float>& audio, juce::MidiBuffer& midi);
};
```

### Module Events

#### Common Event Types

| Event Type | Description | Data |
|------------|-------------|------|
| `module.initialized` | Module finished initialization | `{moduleId}` |
| `module.shutdown` | Module was shut down | `{moduleId}` |
| `composition.pattern.generated` | New pattern created | `{pattern}` |
| `composition.settings.updated` | Composition parameters changed | `{settings}` |
| `ai.generation.started` | AI generation request started | `{requestId, type}` |
| `ai.generation.completed` | AI generation finished | `{requestId, result}` |
| `reaper.connected` | Connected to Reaper DAW | `{host, port}` |
| `reaper.transport.changed` | Transport state changed | `{playing, recording}` |
| `ui.parameter.changed` | UI parameter modified | `{parameter, value}` |

### React Hooks

```typescript
// Module access
const { module, isInitialized } = useModule<CompositionModule>('composition')

// Event subscription
const publishPatternChange = useModuleEvent('pattern.changed', (event) => {
  // Handle pattern change
})

// Module lifecycle
const { initialize, shutdown, isLoading, error } = useModuleLifecycle('ai')

// Configuration
const { config, setConfig, updateConfig } = useModuleConfig('reaper')
```

## ⚙️ Configuration

### Environment-Specific Settings

```json
{
  \"modulesConfig\": {
    \"core\": {
      \"moduleManager\": {
        \"performanceMonitoring\": true,
        \"debugMode\": false
      }
    }
  },
  \"development\": {
    \"debugging\": {
      \"enableModuleLogging\": true,
      \"logLevel\": \"debug\"
    }
  },
  \"production\": {
    \"optimization\": {
      \"enableTreeShaking\": true,
      \"minifyModules\": true
    }
  }
}
```

### Hot Reload Configuration

```cpp
// Enable in CMake
cmake -DENABLE_HOT_RELOAD=ON ..

// Runtime configuration check
#ifdef DSGNRG_ENABLE_HOT_RELOAD
    ConfigManager::getInstance().enableHotReload(true);
#endif
```

## 🧪 Testing

### Module Unit Testing

```cpp
// Test module in isolation
class ComposerModuleTest : public juce::UnitTest {
public:
    void runTest() override {
        ComposerModule module;
        expect(module.initialize());
        expect(module.isInitialized());
        
        // Test functionality
        module.setTempo(140.0);
        expectEquals(module.getCurrentTempo(), 140.0);
        
        module.shutdown();
        expect(!module.isInitialized());
    }
};
```

### Integration Testing

```typescript
// Test module communication
describe('Module Communication', () => {
  test('AI module receives composition events', async () => {
    const aiModule = new AIModule()
    const compositionModule = new CompositionModule()
    
    await aiModule.initialize()
    await compositionModule.initialize()
    
    // Test event flow
    compositionModule.updateSettings({ tempo: 160 })
    // Verify AI module received the update
  })
})
```

### Build Testing

```bash
# Test modular build
cmake -DBUILD_MODULES_SEPARATELY=ON ..
make -j4

# Run module tests
ctest --output-on-failure
```

## 🔄 Migration from Legacy System

### Gradual Migration Strategy

1. **Phase 1**: Core system setup ✅
2. **Phase 2**: Module interfaces ✅  
3. **Phase 3**: Module implementations ✅
4. **Phase 4**: Frontend modularization ✅
5. **Phase 5**: Configuration system ✅
6. **Phase 6**: Testing and documentation ✅

### Legacy Compatibility

The modular system maintains backward compatibility through adapter layers:

```cpp
// Legacy API still works
ComposerEngine& getComposerEngine() {
    auto* module = moduleManager.getModule<ComposerModule>(\"composer\");
    return module->getLegacyInterface();
}
```

---

## 🎉 Conclusion

The DSGNRG DNB MIDI Composer now features a **state-of-the-art modular architecture** that:

- **Scales effortlessly** with new features and requirements
- **Accelerates development** through clear separation and reusability  
- **Improves code quality** with well-defined interfaces and testing
- **Enables team collaboration** with independent module development
- **Supports modern practices** like hot reloading and configuration management

This architecture foundation positions the project for long-term success and maintainability! 🚀