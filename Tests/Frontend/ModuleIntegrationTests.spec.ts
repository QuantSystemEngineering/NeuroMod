import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import React from 'react';

// Import our modular components
import { ModuleRegistry } from '../../src/modules/shared/ModuleRegistry';
import { BaseModule } from '../../src/modules/shared/BaseModule';
import { CompositionModule } from '../../src/modules/composition/CompositionModule';
import { AIModule } from '../../src/modules/ai/AIModule';
import { DAWModule } from '../../src/modules/daw/DAWModule';
import { useModules } from '../../src/modules/shared/hooks';

// Import contexts for testing
import { ComposerProvider } from '../../src/context/ComposerContext';
import { MidiProvider } from '../../src/context/MidiContext';

// Mock console for logging tests
const consoleMock = vi.spyOn(console, 'log').mockImplementation(() => {});

/**
 * Test wrapper component with all necessary providers
 */
const TestWrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <BrowserRouter>
    <ComposerProvider>
      <MidiProvider>
        {children}
      </MidiProvider>
    </ComposerProvider>
  </BrowserRouter>
);

/**
 * Integration Tests for React Frontend Modules
 * Tests module registry, base module functionality, and specialized modules
 */
describe('Frontend Module Integration Tests', () => {
  let moduleRegistry: ModuleRegistry;

  beforeEach(() => {
    // Reset module registry for each test
    moduleRegistry = new ModuleRegistry();
    consoleMock.mockClear();
    
    // Mock Web APIs that might not be available in test environment
    global.navigator.requestMIDIAccess = vi.fn().mockResolvedValue({
      inputs: new Map(),
      outputs: new Map(),
    });
    
    // Mock WebSocket
    global.WebSocket = vi.fn().mockImplementation(() => ({
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      send: vi.fn(),
      close: vi.fn(),
      readyState: 1, // OPEN
    }));
    
    console.log('[TEST] Setting up frontend module integration test');
  });

  afterEach(() => {
    moduleRegistry.shutdown();
    consoleMock.mockClear();
    console.log('[TEST] Cleaning up frontend module integration test');
  });

  /**
   * Test 1: Module Registry Core Operations
   */
  describe('ModuleRegistry Core Operations', () => {
    it('should register and manage modules correctly', async () => {
      console.log('[TEST] Testing module registry core operations');

      // Create test modules
      const compositionModule = new CompositionModule('composition', {
        tempo: 140,
        key: 0,
        scale: 'minor'
      });

      const aiModule = new AIModule('ai', {
        modelPath: 'test/model',
        enableCache: true
      });

      // Register modules
      const compositionRegistered = moduleRegistry.registerModule(compositionModule);
      const aiRegistered = moduleRegistry.registerModule(aiModule);

      expect(compositionRegistered).toBe(true);
      expect(aiRegistered).toBe(true);

      // Verify registration
      expect(moduleRegistry.hasModule('composition')).toBe(true);
      expect(moduleRegistry.hasModule('ai')).toBe(true);
      expect(moduleRegistry.getModuleCount()).toBe(2);

      // Test module retrieval
      const retrievedComposition = moduleRegistry.getModule('composition');
      const retrievedAI = moduleRegistry.getModule('ai');

      expect(retrievedComposition).toBe(compositionModule);
      expect(retrievedAI).toBe(aiModule);

      console.log('[TEST] Module registry core operations test completed successfully');
    });

    it('should handle module initialization and dependencies', async () => {
      console.log('[TEST] Testing module initialization and dependencies');

      const compositionModule = new CompositionModule('composition', {});
      const aiModule = new AIModule('ai', { dependsOn: ['composition'] });

      moduleRegistry.registerModule(compositionModule);
      moduleRegistry.registerModule(aiModule);

      // Initialize modules (should handle dependencies)
      await moduleRegistry.initializeAllModules();

      // Verify initialization order and status
      expect(compositionModule.isInitialized()).toBe(true);
      expect(aiModule.isInitialized()).toBe(true);

      console.log('[TEST] Module initialization test completed successfully');
    });
  });

  /**
   * Test 2: BaseModule Functionality
   */
  describe('BaseModule Functionality', () => {
    class TestModule extends BaseModule {
      public testValue: string = '';

      async onInitialize(): Promise<void> {
        this.testValue = 'initialized';
        this.log('info', 'Test module initialized');
      }

      async onShutdown(): Promise<void> {
        this.testValue = 'shutdown';
        this.log('info', 'Test module shutdown');
      }

      public getConfig(): any {
        return this.config;
      }
    }

    it('should handle module lifecycle correctly', async () => {
      console.log('[TEST] Testing base module lifecycle');

      const testModule = new TestModule('test', { 
        debugMode: true,
        logLevel: 'debug'
      });

      // Test initial state
      expect(testModule.isInitialized()).toBe(false);
      expect(testModule.testValue).toBe('');

      // Test initialization
      await testModule.initialize();
      expect(testModule.isInitialized()).toBe(true);
      expect(testModule.testValue).toBe('initialized');

      // Test configuration access
      const config = testModule.getConfig();
      expect(config.debugMode).toBe(true);
      expect(config.logLevel).toBe('debug');

      // Test shutdown
      await testModule.shutdown();
      expect(testModule.testValue).toBe('shutdown');

      console.log('[TEST] Base module lifecycle test completed successfully');
    });

    it('should handle events and communication', async () => {
      console.log('[TEST] Testing module event system');

      const module1 = new TestModule('module1', {});
      const module2 = new TestModule('module2', {});

      await module1.initialize();
      await module2.initialize();

      // Test event subscription and publishing
      let eventReceived = false;
      let receivedData: any = null;

      module2.subscribe('test-event', (data: any) => {
        eventReceived = true;
        receivedData = data;
      });

      // Publish event from module1
      module1.publish('test-event', { message: 'Hello from module1' });

      // Wait for event processing
      await waitFor(() => {
        expect(eventReceived).toBe(true);
      });

      expect(receivedData.message).toBe('Hello from module1');

      console.log('[TEST] Module event system test completed successfully');
    });
  });

  /**
   * Test 3: CompositionModule Integration
   */
  describe('CompositionModule Integration', () => {
    it('should handle composition parameters and generation', async () => {
      console.log('[TEST] Testing composition module integration');

      const CompositionTestComponent: React.FC = () => {
        const { modules } = useModules();
        const compositionModule = modules.get('composition') as CompositionModule;

        React.useEffect(() => {
          if (compositionModule) {
            compositionModule.setTempo(150);
            compositionModule.setKey(5); // F
            compositionModule.setScale('major');
            compositionModule.setGenre('liquid');
          }
        }, [compositionModule]);

        return (
          <div>
            <div data-testid="tempo">{compositionModule?.getTempo()}</div>
            <div data-testid="key">{compositionModule?.getKey()}</div>
            <div data-testid="scale">{compositionModule?.getScale()}</div>
            <div data-testid="genre">{compositionModule?.getGenre()}</div>
            <button 
              data-testid="generate-btn"
              onClick={() => compositionModule?.generatePattern({
                complexity: 0.8,
                length: 32,
                style: 'liquid'
              })}
            >
              Generate Pattern
            </button>
          </div>
        );
      };

      const compositionModule = new CompositionModule('composition', {});
      moduleRegistry.registerModule(compositionModule);
      await moduleRegistry.initializeAllModules();

      render(
        <TestWrapper>
          <CompositionTestComponent />
        </TestWrapper>
      );

      // Wait for module to be available
      await waitFor(() => {
        expect(screen.getByTestId('tempo')).toHaveTextContent('150');
      });

      expect(screen.getByTestId('key')).toHaveTextContent('5');
      expect(screen.getByTestId('scale')).toHaveTextContent('major');
      expect(screen.getByTestId('genre')).toHaveTextContent('liquid');

      // Test pattern generation
      const generateBtn = screen.getByTestId('generate-btn');
      fireEvent.click(generateBtn);

      // Verify generation was called (would trigger events in real implementation)
      expect(consoleMock).toHaveBeenCalledWith(
        expect.stringContaining('Generating pattern')
      );

      console.log('[TEST] Composition module integration test completed successfully');
    });
  });

  /**
   * Test 4: AI Module Integration
   */
  describe('AIModule Integration', () => {
    it('should handle model loading and inference', async () => {
      console.log('[TEST] Testing AI module integration');

      const AITestComponent: React.FC = () => {
        const { modules } = useModules();
        const aiModule = modules.get('ai') as AIModule;
        const [modelLoaded, setModelLoaded] = React.useState(false);
        const [generationResult, setGenerationResult] = React.useState<string>('');

        const handleLoadModel = async () => {
          try {
            await aiModule.loadModel('test-dnb-model', 'path/to/model');
            setModelLoaded(true);
          } catch (error) {
            console.error('Model loading failed:', error);
          }
        };

        const handleGenerate = async () => {
          try {
            const result = await aiModule.generatePattern({
              genre: 'dnb',
              complexity: 0.7,
              seed: 12345
            });
            setGenerationResult('Generated successfully');
          } catch (error) {
            setGenerationResult('Generation failed');
          }
        };

        return (
          <div>
            <button data-testid="load-model-btn" onClick={handleLoadModel}>
              Load Model
            </button>
            <button 
              data-testid="generate-ai-btn" 
              onClick={handleGenerate}
              disabled={!modelLoaded}
            >
              Generate AI Pattern
            </button>
            <div data-testid="model-status">{modelLoaded ? 'loaded' : 'not-loaded'}</div>
            <div data-testid="generation-result">{generationResult}</div>
          </div>
        );
      };

      const aiModule = new AIModule('ai', { enableMocking: true });
      moduleRegistry.registerModule(aiModule);
      await moduleRegistry.initializeAllModules();

      render(
        <TestWrapper>
          <AITestComponent />
        </TestWrapper>
      );

      // Test model loading
      const loadModelBtn = screen.getByTestId('load-model-btn');
      fireEvent.click(loadModelBtn);

      await waitFor(() => {
        expect(screen.getByTestId('model-status')).toHaveTextContent('loaded');
      });

      // Test pattern generation
      const generateBtn = screen.getByTestId('generate-ai-btn');
      expect(generateBtn).not.toBeDisabled();

      fireEvent.click(generateBtn);

      await waitFor(() => {
        expect(screen.getByTestId('generation-result')).toHaveTextContent('Generated successfully');
      });

      console.log('[TEST] AI module integration test completed successfully');
    });
  });

  /**
   * Test 5: DAW Module Integration
   */
  describe('DAWModule Integration', () => {
    it('should handle DAW connection and transport control', async () => {
      console.log('[TEST] Testing DAW module integration');

      const DAWTestComponent: React.FC = () => {
        const { modules } = useModules();
        const dawModule = modules.get('daw') as DAWModule;
        const [connected, setConnected] = React.useState(false);
        const [playing, setPlaying] = React.useState(false);

        const handleConnect = async () => {
          try {
            await dawModule.connect('localhost', 8000);
            setConnected(true);
          } catch (error) {
            console.error('Connection failed:', error);
          }
        };

        const handlePlay = async () => {
          try {
            await dawModule.sendPlay();
            setPlaying(true);
          } catch (error) {
            console.error('Play failed:', error);
          }
        };

        const handleStop = async () => {
          try {
            await dawModule.sendStop();
            setPlaying(false);
          } catch (error) {
            console.error('Stop failed:', error);
          }
        };

        return (
          <div>
            <button data-testid="connect-btn" onClick={handleConnect}>
              Connect to Reaper
            </button>
            <button 
              data-testid="play-btn" 
              onClick={handlePlay}
              disabled={!connected}
            >
              Play
            </button>
            <button 
              data-testid="stop-btn" 
              onClick={handleStop}
              disabled={!connected}
            >
              Stop
            </button>
            <div data-testid="connection-status">{connected ? 'connected' : 'disconnected'}</div>
            <div data-testid="transport-status">{playing ? 'playing' : 'stopped'}</div>
          </div>
        );
      };

      const dawModule = new DAWModule('daw', { enableMocking: true });
      moduleRegistry.registerModule(dawModule);
      await moduleRegistry.initializeAllModules();

      render(
        <TestWrapper>
          <DAWTestComponent />
        </TestWrapper>
      );

      // Test connection
      const connectBtn = screen.getByTestId('connect-btn');
      fireEvent.click(connectBtn);

      await waitFor(() => {
        expect(screen.getByTestId('connection-status')).toHaveTextContent('connected');
      });

      // Test transport control
      const playBtn = screen.getByTestId('play-btn');
      const stopBtn = screen.getByTestId('stop-btn');

      expect(playBtn).not.toBeDisabled();
      fireEvent.click(playBtn);

      await waitFor(() => {
        expect(screen.getByTestId('transport-status')).toHaveTextContent('playing');
      });

      fireEvent.click(stopBtn);

      await waitFor(() => {
        expect(screen.getByTestId('transport-status')).toHaveTextContent('stopped');
      });

      console.log('[TEST] DAW module integration test completed successfully');
    });
  });

  /**
   * Test 6: Module Communication and Event Flow
   */
  describe('Module Communication and Event Flow', () => {
    it('should handle cross-module communication', async () => {
      console.log('[TEST] Testing cross-module communication');

      const compositionModule = new CompositionModule('composition', {});
      const aiModule = new AIModule('ai', {});
      const dawModule = new DAWModule('daw', {});

      moduleRegistry.registerModule(compositionModule);
      moduleRegistry.registerModule(aiModule);
      moduleRegistry.registerModule(dawModule);

      await moduleRegistry.initializeAllModules();

      // Test event flow: Composition -> AI -> DAW
      let aiReceived = false;
      let dawReceived = false;

      aiModule.subscribe('pattern-request', () => {
        aiReceived = true;
        aiModule.publish('pattern-generated', { pattern: 'test-pattern' });
      });

      dawModule.subscribe('pattern-generated', (data: any) => {
        dawReceived = true;
        expect(data.pattern).toBe('test-pattern');
      });

      // Trigger event chain
      compositionModule.publish('pattern-request', { complexity: 0.5 });

      await waitFor(() => {
        expect(aiReceived).toBe(true);
        expect(dawReceived).toBe(true);
      });

      console.log('[TEST] Cross-module communication test completed successfully');
    });
  });

  /**
   * Test 7: Error Handling and Recovery
   */
  describe('Error Handling and Recovery', () => {
    it('should handle module errors gracefully', async () => {
      console.log('[TEST] Testing error handling and recovery');

      class FaultyModule extends BaseModule {
        async onInitialize(): Promise<void> {
          throw new Error('Initialization failed');
        }
      }

      const faultyModule = new FaultyModule('faulty', {});
      const goodModule = new CompositionModule('good', {});

      moduleRegistry.registerModule(faultyModule);
      moduleRegistry.registerModule(goodModule);

      // System should handle faulty module gracefully
      await expect(moduleRegistry.initializeAllModules()).resolves.not.toThrow();

      // Good module should still be initialized
      expect(goodModule.isInitialized()).toBe(true);
      expect(faultyModule.isInitialized()).toBe(false);

      console.log('[TEST] Error handling test completed successfully');
    });
  });

  /**
   * Test 8: Performance and Memory Management
   */
  describe('Performance and Memory Management', () => {
    it('should manage resources efficiently', async () => {
      console.log('[TEST] Testing performance and memory management');

      const modules: BaseModule[] = [];

      // Create multiple modules
      for (let i = 0; i < 10; i++) {
        const module = new CompositionModule(`composition-${i}`, {});
        modules.push(module);
        moduleRegistry.registerModule(module);
      }

      const startTime = performance.now();
      await moduleRegistry.initializeAllModules();
      const initTime = performance.now() - startTime;

      console.log(`[TEST] Initialized ${modules.length} modules in ${initTime.toFixed(2)}ms`);

      // Verify all modules initialized
      modules.forEach(module => {
        expect(module.isInitialized()).toBe(true);
      });

      // Test cleanup
      const shutdownStart = performance.now();
      moduleRegistry.shutdown();
      const shutdownTime = performance.now() - shutdownStart;

      console.log(`[TEST] Shutdown ${modules.length} modules in ${shutdownTime.toFixed(2)}ms`);

      // Performance expectations (adjust as needed)
      expect(initTime).toBeLessThan(1000); // Should initialize in under 1 second
      expect(shutdownTime).toBeLessThan(500); // Should shutdown in under 500ms

      console.log('[TEST] Performance and memory management test completed successfully');
    });
  });
});

/**
 * Test utilities for module testing
 */
export const ModuleTestUtils = {
  // Create test module registry with common modules
  createTestRegistry(): ModuleRegistry {
    const registry = new ModuleRegistry();
    
    // Add standard modules
    registry.registerModule(new CompositionModule('composition', { tempo: 140 }));
    registry.registerModule(new AIModule('ai', { enableMocking: true }));
    registry.registerModule(new DAWModule('daw', { enableMocking: true }));
    
    return registry;
  },

  // Wait for module to be ready
  async waitForModule(registry: ModuleRegistry, moduleId: string, timeout = 5000): Promise<BaseModule | null> {
    const startTime = Date.now();
    
    while (Date.now() - startTime < timeout) {
      const module = registry.getModule(moduleId);
      if (module && module.isInitialized()) {
        return module;
      }
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    
    return null;
  },

  // Mock WebSocket for testing
  createMockWebSocket(): any {
    return {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      send: vi.fn(),
      close: vi.fn(),
      readyState: 1, // OPEN
    };
  }
};