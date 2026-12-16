import { IModule, ModuleConfig, ModuleEvent } from './ModuleRegistry'
import { moduleRegistry } from './ModuleRegistry'

/**
 * Base class for React frontend modules
 */
export abstract class BaseModule implements IModule {
  public readonly id: string
  public readonly name: string
  public readonly version: string
  public readonly dependencies: string[]
  
  protected config: ModuleConfig = {}
  protected initialized = false
  protected eventCallbacks = new Map<string, (event: ModuleEvent) => void>()

  constructor(id: string, name: string, version = '1.0.0', dependencies: string[] = []) {
    this.id = id
    this.name = name
    this.version = version
    this.dependencies = dependencies
  }

  async initialize(): Promise<boolean> {
    if (this.initialized) return true

    try {
      // Load configuration
      this.config = moduleRegistry.getConfig(this.id) || {}
      
      // Call implementation-specific initialization
      const success = await this.onInitialize()
      
      if (success) {
        this.initialized = true
        this.setupEventListeners()
        console.log(`Module ${this.id} initialized successfully`)
      }
      
      return success
    } catch (error) {
      console.error(`Error initializing module ${this.id}:`, error)
      return false
    }
  }

  shutdown(): void {
    if (!this.initialized) return

    try {
      this.teardownEventListeners()
      this.onShutdown()
      this.initialized = false
      console.log(`Module ${this.id} shutdown successfully`)
    } catch (error) {
      console.error(`Error shutting down module ${this.id}:`, error)
    }
  }

  isInitialized(): boolean {
    return this.initialized
  }

  // Configuration management
  getConfig(): ModuleConfig {
    return this.config
  }

  setConfig(config: ModuleConfig): void {
    this.config = { ...this.config, ...config }
    moduleRegistry.setConfig(this.id, this.config)
    this.onConfigChanged(this.config)
  }

  updateConfig(updates: Partial<ModuleConfig>): void {
    this.setConfig(updates)
  }

  // Event system helpers
  protected subscribeToEvent(eventType: string, callback: (event: ModuleEvent) => void): void {
    this.eventCallbacks.set(eventType, callback)
    moduleRegistry.subscribeToEvent(eventType, this.id, callback)
  }

  protected unsubscribeFromEvent(eventType: string): void {
    this.eventCallbacks.delete(eventType)
    moduleRegistry.unsubscribeFromEvent(eventType, this.id)
  }

  protected publishEvent(eventType: string, data?: any, target?: string): void {
    moduleRegistry.publishEvent({
      type: eventType,
      source: this.id,
      target,
      data,
      timestamp: Date.now()
    })
  }

  protected broadcastEvent(eventType: string, data?: any): void {
    this.publishEvent(eventType, data)
  }

  // State management helpers
  protected getState<T = any>(key: string, defaultValue?: T): T {
    return this.config[key] ?? defaultValue
  }

  protected setState<T = any>(key: string, value: T): void {
    this.updateConfig({ [key]: value })
  }

  // Service access helpers
  protected getModule<T = any>(moduleId: string): T | undefined {
    return moduleRegistry.getModule<T>(moduleId)
  }

  protected waitForModule<T extends IModule = IModule>(moduleId: string, timeout = 5000): Promise<T | undefined> {
    return new Promise((resolve) => {
      const module = this.getModule<T>(moduleId)
      if (module?.isInitialized()) {
        resolve(module)
        return
      }

      let timeoutId: NodeJS.Timeout
      const cleanup = () => {
        clearTimeout(timeoutId)
        moduleRegistry.unsubscribeFromEvent('module.initialized', `${this.id}-wait-${moduleId}`)
      }

      timeoutId = setTimeout(() => {
        cleanup()
        resolve(undefined)
      }, timeout)

      const handleInit = (event: ModuleEvent) => {
        if (event.data?.moduleId === moduleId) {
          cleanup()
          resolve(this.getModule<T>(moduleId))
        }
      }

      moduleRegistry.subscribeToEvent('module.initialized', `${this.id}-wait-${moduleId}`, handleInit)
    })
  }

  protected abstract onInitialize(): Promise<boolean>
  protected abstract onShutdown(): void

  protected onConfigChanged(config: ModuleConfig): void {
    // Override in subclasses if needed
  }

  private setupEventListeners(): void {
    // Override in subclasses to set up event listeners
    this.onSetupEventListeners()
  }

  private teardownEventListeners(): void {
    // Clean up all event subscriptions
    for (const eventType of this.eventCallbacks.keys()) {
      this.unsubscribeFromEvent(eventType)
    }
    this.eventCallbacks.clear()

    // Allow subclasses to do additional cleanup
    this.onTeardownEventListeners()
  }

  protected onSetupEventListeners(): void {
    // Override in subclasses
  }

  protected onTeardownEventListeners(): void {
    // Override in subclasses
  }
}

/**
 * Base class for React modules that provide UI services
 */
export abstract class UIServiceModule extends BaseModule {
  protected componentRegistry = new Map<string, React.ComponentType<any>>()
  protected hookRegistry = new Map<string, () => any>()

  // Component registration
  protected registerComponent<T = any>(name: string, component: React.ComponentType<T>): void {
    this.componentRegistry.set(name, component)
    this.publishEvent('component.registered', { componentName: name })
  }

  protected unregisterComponent(name: string): void {
    this.componentRegistry.delete(name)
    this.publishEvent('component.unregistered', { componentName: name })
  }

  getComponent<T = any>(name: string): React.ComponentType<T> | undefined {
    return this.componentRegistry.get(name) as React.ComponentType<T>
  }

  getAllComponents(): Map<string, React.ComponentType<any>> {
    return new Map(this.componentRegistry)
  }

  // Hook registration
  protected registerHook<T = any>(name: string, hook: () => T): void {
    this.hookRegistry.set(name, hook)
    this.publishEvent('hook.registered', { hookName: name })
  }

  protected unregisterHook(name: string): void {
    this.hookRegistry.delete(name)
    this.publishEvent('hook.unregistered', { hookName: name })
  }

  getHook<T = any>(name: string): (() => T) | undefined {
    return this.hookRegistry.get(name) as (() => T)
  }

  getAllHooks(): Map<string, () => any> {
    return new Map(this.hookRegistry)
  }

  protected onShutdown(): void {
    this.componentRegistry.clear()
    this.hookRegistry.clear()
  }
}