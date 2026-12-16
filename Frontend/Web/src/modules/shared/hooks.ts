import { useEffect, useState, useCallback, useRef } from 'react'
import { moduleRegistry, ModuleEvent, EventCallback } from './ModuleRegistry'

/**
 * Hook for accessing a module from the registry
 */
export function useModule<T = any>(moduleId: string) {
  const [module, setModule] = useState<T | undefined>()
  const [isInitialized, setIsInitialized] = useState(false)

  useEffect(() => {
    const mod = moduleRegistry.getModule<T>(moduleId) as T & { isInitialized?: () => boolean } | undefined
    setModule(mod)
    setIsInitialized(mod && typeof mod.isInitialized === 'function' ? mod.isInitialized() : false)

    // Listen for module state changes
    const handleModuleEvent = (event: ModuleEvent) => {
      if (event.data?.moduleId === moduleId) {
        const updatedMod = moduleRegistry.getModule<T>(moduleId) as T & { isInitialized?: () => boolean } | undefined
        setModule(updatedMod)
        setIsInitialized(updatedMod && typeof updatedMod.isInitialized === 'function' ? updatedMod.isInitialized() : false)
      }
    }

    moduleRegistry.subscribeToEvent('module.initialized', 'hook-' + moduleId, handleModuleEvent)
    moduleRegistry.subscribeToEvent('module.shutdown', 'hook-' + moduleId, handleModuleEvent)

    return () => {
      moduleRegistry.unsubscribeFromEvent('module.initialized', 'hook-' + moduleId)
      moduleRegistry.unsubscribeFromEvent('module.shutdown', 'hook-' + moduleId)
    }
  }, [moduleId])

  return { module, isInitialized }
}

/**
 * Hook for subscribing to module events
 */
export function useModuleEvent(eventType: string, callback: EventCallback, deps: any[] = []) {
  const callbackRef = useRef(callback)
  const subscriberIdRef = useRef(`hook-${Math.random().toString(36).substr(2, 9)}`)

  useEffect(() => {
    callbackRef.current = callback
  })

  useEffect(() => {
    const wrappedCallback = (event: ModuleEvent) => {
      callbackRef.current(event)
    }

    moduleRegistry.subscribeToEvent(eventType, subscriberIdRef.current, wrappedCallback)

    return () => {
      moduleRegistry.unsubscribeFromEvent(eventType, subscriberIdRef.current)
    }
  }, [eventType, ...deps])

  const publishEvent = useCallback((data?: any, target?: string) => {
    moduleRegistry.publishEvent({
      type: eventType,
      source: subscriberIdRef.current,
      target,
      data,
      timestamp: Date.now()
    })
  }, [eventType])

  return publishEvent
}

/**
 * Hook for managing module lifecycle
 */
export function useModuleLifecycle(moduleId: string) {
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { module, isInitialized } = useModule(moduleId)

  const initialize = useCallback(async () => {
    if (isInitialized) return true
    
    setIsLoading(true)
    setError(null)
    
    try {
      const success = await moduleRegistry.initializeModule(moduleId)
      if (!success) {
        setError(`Failed to initialize module ${moduleId}`)
      }
      return success
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error')
      return false
    } finally {
      setIsLoading(false)
    }
  }, [moduleId, isInitialized])

  const shutdown = useCallback(() => {
    moduleRegistry.shutdownModule(moduleId)
    setError(null)
  }, [moduleId])

  return {
    module,
    isInitialized,
    isLoading,
    error,
    initialize,
    shutdown
  }
}

/**
 * Hook for module configuration management
 */
export function useModuleConfig(moduleId: string) {
  const [config, setConfigState] = useState(() => moduleRegistry.getConfig(moduleId))

  const setConfig = useCallback((newConfig: any) => {
    moduleRegistry.setConfig(moduleId, newConfig)
    setConfigState(newConfig)
  }, [moduleId])

  const updateConfig = useCallback((updates: Partial<any>) => {
    const currentConfig = moduleRegistry.getConfig(moduleId) || {}
    const newConfig = { ...currentConfig, ...updates }
    setConfig(newConfig)
  }, [moduleId, setConfig])

  return { config, setConfig, updateConfig }
}

/**
 * Hook for tracking module registry state
 */
export function useModuleRegistry() {
  const [availableModules, setAvailableModules] = useState(() => moduleRegistry.getAvailableModules())
  const [initializedModules, setInitializedModules] = useState(() => moduleRegistry.getInitializedModules())

  useModuleEvent('module.initialized', () => {
    setInitializedModules(moduleRegistry.getInitializedModules())
  })

  useModuleEvent('module.shutdown', () => {
    setInitializedModules(moduleRegistry.getInitializedModules())
  })

  const initializeAll = useCallback(async () => {
    return await moduleRegistry.initializeAllModules()
  }, [])

  const shutdownAll = useCallback(() => {
    moduleRegistry.shutdownAllModules()
  }, [])

  return {
    availableModules,
    initializedModules,
    initializeAll,
    shutdownAll
  }
}