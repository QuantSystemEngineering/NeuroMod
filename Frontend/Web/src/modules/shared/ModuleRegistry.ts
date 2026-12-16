// Module Registry System for DSGNRG Frontend

export interface IModule {
  id: string
  name: string
  version: string
  dependencies: string[]
  initialize(): Promise<boolean>
  shutdown(): void
  isInitialized(): boolean
}

export interface ModuleConfig {
  [key: string]: any
}

export interface ModuleEvent {
  type: string
  source: string
  target?: string
  data?: any
  timestamp: number
}

export type EventCallback = (event: ModuleEvent) => void

/**
 * Central module registry for React frontend modules
 */
class ModuleRegistry {
  private modules = new Map<string, IModule>()
  private configs = new Map<string, ModuleConfig>()
  private eventListeners = new Map<string, Map<string, EventCallback>>()
  private initialized = new Set<string>()

  // Module registration
  register(module: IModule, config?: ModuleConfig): boolean {
    if (this.modules.has(module.id)) {
      console.warn(`Module ${module.id} already registered`)
      return false
    }

    this.modules.set(module.id, module)
    if (config) {
      this.configs.set(module.id, config)
    }

    console.log(`Registered module: ${module.id}`)
    return true
  }

  unregister(moduleId: string): boolean {
    const module = this.modules.get(moduleId)
    if (!module) return false

    if (this.initialized.has(moduleId)) {
      module.shutdown()
      this.initialized.delete(moduleId)
    }

    this.modules.delete(moduleId)
    this.configs.delete(moduleId)
    
    // Clean up event listeners
    for (const [eventType, listeners] of this.eventListeners) {
      listeners.delete(moduleId)
    }

    console.log(`Unregistered module: ${moduleId}`)
    return true
  }

  // Module access
  getModule<T = any>(moduleId: string): T | undefined {
    return this.modules.get(moduleId) as T
  }

  getAllModules(): IModule[] {
    return Array.from(this.modules.values())
  }

  getAvailableModules(): string[] {
    return Array.from(this.modules.keys())
  }

  getInitializedModules(): string[] {
    return Array.from(this.initialized)
  }

  // Module lifecycle
  async initializeModule(moduleId: string): Promise<boolean> {
    const module = this.modules.get(moduleId)
    if (!module) return false

    if (this.initialized.has(moduleId)) return true

    // Check dependencies
    for (const depId of module.dependencies) {
      if (!this.initialized.has(depId)) {
        console.warn(`Dependency ${depId} not initialized for module ${moduleId}`)
        return false
      }
    }

    try {
      const success = await module.initialize()
      if (success) {
        this.initialized.add(moduleId)
        this.publishEvent({
          type: 'module.initialized',
          source: 'registry',
          data: { moduleId },
          timestamp: Date.now()
        })
        console.log(`Initialized module: ${moduleId}`)
      }
      return success
    } catch (error) {
      console.error(`Failed to initialize module ${moduleId}:`, error)
      return false
    }
  }

  async initializeAllModules(): Promise<boolean> {
    // Resolve dependency order
    const order = this.resolveDependencyOrder()
    if (!order) return false

    for (const moduleId of order) {
      const success = await this.initializeModule(moduleId)
      if (!success) {
        console.error(`Failed to initialize module ${moduleId} during batch initialization`)
        return false
      }
    }

    return true
  }

  shutdownModule(moduleId: string): void {
    const module = this.modules.get(moduleId)
    if (!module || !this.initialized.has(moduleId)) return

    module.shutdown()
    this.initialized.delete(moduleId)

    this.publishEvent({
      type: 'module.shutdown',
      source: 'registry',
      data: { moduleId },
      timestamp: Date.now()
    })

    console.log(`Shutdown module: ${moduleId}`)
  }

  shutdownAllModules(): void {
    for (const moduleId of this.initialized) {
      this.shutdownModule(moduleId)
    }
  }

  // Configuration
  getConfig(moduleId: string): ModuleConfig | undefined {
    return this.configs.get(moduleId)
  }

  setConfig(moduleId: string, config: ModuleConfig): void {
    this.configs.set(moduleId, config)
  }

  // Event system
  subscribeToEvent(eventType: string, moduleId: string, callback: EventCallback): void {
    if (!this.eventListeners.has(eventType)) {
      this.eventListeners.set(eventType, new Map())
    }
    this.eventListeners.get(eventType)!.set(moduleId, callback)
  }

  unsubscribeFromEvent(eventType: string, moduleId: string): void {
    this.eventListeners.get(eventType)?.delete(moduleId)
  }

  publishEvent(event: ModuleEvent): void {
    const listeners = this.eventListeners.get(event.type)
    if (!listeners) return

    for (const [moduleId, callback] of listeners) {
      if (event.target && event.target !== moduleId) continue
      if (moduleId === event.source) continue // Don't send back to source
      
      try {
        callback(event)
      } catch (error) {
        console.error(`Error in event callback for module ${moduleId}:`, error)
      }
    }
  }

  // Dependency resolution
  private resolveDependencyOrder(): string[] | null {
    const visited = new Set<string>()
    const visiting = new Set<string>()
    const order: string[] = []

    const visit = (moduleId: string): boolean => {
      if (visiting.has(moduleId)) {
        console.error(`Circular dependency detected involving ${moduleId}`)
        return false
      }
      if (visited.has(moduleId)) return true

      visiting.add(moduleId)
      const module = this.modules.get(moduleId)
      if (module) {
        for (const depId of module.dependencies) {
          if (!visit(depId)) return false
        }
      }
      visiting.delete(moduleId)
      visited.add(moduleId)
      order.push(moduleId)
      return true
    }

    for (const moduleId of this.modules.keys()) {
      if (!visit(moduleId)) return null
    }

    return order
  }
}

// Singleton instance
export const moduleRegistry = new ModuleRegistry()
export default moduleRegistry