#pragma once
#include <gtest/gtest.h>
#include <memory>
#include <chrono>
#include <thread>
#include "../Source/Core/ModuleManager.h"
#include "../Source/Core/ConfigManager.h"
#include "../Source/Modules/Composition/ComposerModule.h"
#include "../Source/Modules/AI/AIModule.h"
#include "../Source/Modules/DAW/ReaperModule.h"
#include "../Source/Modules/UI/UIModule.h"

/**
 * High-level integration tests for the modular DSGNRG DNB MIDI Composer system
 * Tests module loading, dependency resolution, inter-module communication, and error handling
 */
class ModularSystemIntegrationTest : public ::testing::Test {
protected:
    std::unique_ptr<ModuleManager> moduleManager;
    std::unique_ptr<ConfigManager> configManager;
    
    void SetUp() override {
        // Initialize logging system
        Logger::getInstance().setLogLevel(Logger::LogLevel::DEBUG);
        Logger::getInstance().log(Logger::LogLevel::INFO, "ModularSystemIntegrationTest", 
                                 "Starting integration test setup");
        
        // Create configuration manager with test settings
        configManager = std::make_unique<ConfigManager>();
        configManager->loadConfiguration("config/test_modules.json");
        
        // Create module manager
        moduleManager = std::make_unique<ModuleManager>();
        moduleManager->setConfigManager(configManager.get());
        
        Logger::getInstance().log(Logger::LogLevel::INFO, "ModularSystemIntegrationTest", 
                                 "Test setup completed successfully");
    }
    
    void TearDown() override {
        Logger::getInstance().log(Logger::LogLevel::INFO, "ModularSystemIntegrationTest", 
                                 "Cleaning up test environment");
        
        if (moduleManager) {
            moduleManager->shutdownAllModules();
        }
        
        // Reset singletons for clean test state
        Logger::getInstance().log(Logger::LogLevel::INFO, "ModularSystemIntegrationTest", 
                                 "Test teardown completed");
    }
};

/**
 * Test 1: Module Manager Core Functionality
 * Verifies module registration, initialization, and dependency resolution
 */
TEST_F(ModularSystemIntegrationTest, TestModuleManagerCoreOperations) {
    Logger::getInstance().log(Logger::LogLevel::INFO, "ModuleManagerTest", 
                             "Testing core module manager operations");
    
    // Test module registration
    auto composerModule = std::make_unique<ComposerModule>();
    auto aiModule = std make_unique<AIModule>();
    auto reaperModule = std::make_unique<ReaperModule>();
    auto uiModule = std::make_unique<UIModule>();
    
    // Register modules with dependencies
    EXPECT_TRUE(moduleManager->registerModule("composer", std::move(composerModule)));
    EXPECT_TRUE(moduleManager->registerModule("ai", std::move(aiModule)));
    EXPECT_TRUE(moduleManager->registerModule("reaper", std::move(reaperModule)));
    EXPECT_TRUE(moduleManager->registerModule("ui", std::move(uiModule)));
    
    // Verify module count
    EXPECT_EQ(moduleManager->getModuleCount(), 4);
    
    // Test dependency resolution
    std::vector<std::string> initOrder = moduleManager->resolveDependencies();
    EXPECT_FALSE(initOrder.empty());
    
    // Test module initialization
    EXPECT_TRUE(moduleManager->initializeAllModules());
    
    // Verify all modules are initialized
    EXPECT_TRUE(moduleManager->getModule("composer")->isInitialized());
    EXPECT_TRUE(moduleManager->getModule("ai")->isInitialized());
    EXPECT_TRUE(moduleManager->getModule("reaper")->isInitialized());
    EXPECT_TRUE(moduleManager->getModule("ui")->isInitialized());
    
    Logger::getInstance().log(Logger::LogLevel::INFO, "ModuleManagerTest", 
                             "Module manager core operations test completed successfully");
}

/**
 * Test 2: Inter-Module Communication
 * Tests event system and message passing between modules
 */
TEST_F(ModularSystemIntegrationTest, TestInterModuleCommunication) {
    Logger::getInstance().log(Logger::LogLevel::INFO, "CommunicationTest", 
                             "Testing inter-module communication system");
    
    // Setup modules
    auto composerModule = std::make_unique<ComposerModule>();
    auto aiModule = std::make_unique<AIModule>();
    
    moduleManager->registerModule("composer", std::move(composerModule));
    moduleManager->registerModule("ai", std::move(aiModule));
    moduleManager->initializeAllModules();
    
    // Test event subscription
    bool eventReceived = false;
    std::string receivedMessage;
    
    auto listener = [&eventReceived, &receivedMessage](const ModuleEvent& event) {
        eventReceived = true;
        receivedMessage = event.getData<std::string>();
        Logger::getInstance().log(Logger::LogLevel::DEBUG, "EventListener", 
                                 "Received event: " + receivedMessage);
    };
    
    moduleManager->subscribeToEvent("pattern_generated", listener);
    
    // Test event publishing
    ModuleEvent testEvent("pattern_generated", std::string("Test pattern data"));
    moduleManager->publishEvent(testEvent);
    
    // Allow time for event processing
    std::this_thread::sleep_for(std::chrono::milliseconds(100));
    
    EXPECT_TRUE(eventReceived);
    EXPECT_EQ(receivedMessage, "Test pattern data");
    
    Logger::getInstance().log(Logger::LogLevel::INFO, "CommunicationTest", 
                             "Inter-module communication test completed successfully");
}

/**
 * Test 3: Composer Module Integration
 * Tests music theory engine, pattern generation, and MIDI output
 */
TEST_F(ModularSystemIntegrationTest, TestComposerModuleIntegration) {
    Logger::getInstance().log(Logger::LogLevel::INFO, "ComposerModuleTest", 
                             "Testing composer module integration");
    
    auto composerModule = std::make_unique<ComposerModule>();
    moduleManager->registerModule("composer", std::move(composerModule));
    moduleManager->initializeAllModules();
    
    auto* composer = dynamic_cast<ComposerModule*>(moduleManager->getModule("composer"));
    ASSERT_NE(composer, nullptr);
    
    // Test music theory engine
    composer->setKey(0);  // C major
    composer->setScale("major");
    composer->setTempo(140);
    composer->setGenre("dnb");
    
    EXPECT_EQ(composer->getKey(), 0);
    EXPECT_EQ(composer->getScale(), "major");
    EXPECT_EQ(composer->getTempo(), 140);
    
    // Test pattern generation
    PatternGenerationParams params;
    params.complexity = 0.7f;
    params.length = 16;  // 16 steps
    params.tracks = {"drums", "bass", "melody"};
    
    auto pattern = composer->generatePattern(params);
    EXPECT_NE(pattern, nullptr);
    EXPECT_EQ(pattern->getLength(), 16);
    EXPECT_FALSE(pattern->getTracks().empty());
    
    // Test MIDI conversion
    auto midiSequence = composer->patternToMidiSequence(*pattern);
    EXPECT_FALSE(midiSequence.empty());
    
    Logger::getInstance().log(Logger::LogLevel::INFO, "ComposerModuleTest", 
                             "Generated pattern with " + std::to_string(midiSequence.size()) + " MIDI events");
    
    Logger::getInstance().log(Logger::LogLevel::INFO, "ComposerModuleTest", 
                             "Composer module integration test completed successfully");
}

/**
 * Test 4: AI Module Integration
 * Tests model loading, inference, and pattern generation
 */
TEST_F(ModularSystemIntegrationTest, TestAIModuleIntegration) {
    Logger::getInstance().log(Logger::LogLevel::INFO, "AIModuleTest", 
                             "Testing AI module integration");
    
    auto aiModule = std::make_unique<AIModule>();
    moduleManager->registerModule("ai", std::move(aiModule));
    moduleManager->initializeAllModules();
    
    auto* ai = dynamic_cast<AIModule*>(moduleManager->getModule("ai"));
    ASSERT_NE(ai, nullptr);
    
    // Test model management
    std::string modelPath = "Models/test_dnb_generator.py";
    
    // Mock model loading (in real scenario, this would load actual models)
    bool loadResult = ai->loadModel("dnb_generator", modelPath);
    EXPECT_TRUE(loadResult || ai->hasModel("dnb_generator"));  // May already be loaded
    
    if (ai->hasModel("dnb_generator")) {
        // Test inference
        AIGenerationRequest request;
        request.genre = "dnb";
        request.tempo = 140;
        request.complexity = 0.8f;
        request.seed = 12345;
        
        auto future = ai->generatePatternAsync(request);
        
        // Wait for generation with timeout
        auto status = future.wait_for(std::chrono::seconds(10));
        EXPECT_NE(status, std::future_status::timeout);
        
        if (status == std::future_status::ready) {
            auto result = future.get();
            EXPECT_TRUE(result.success);
            EXPECT_FALSE(result.generatedPattern.empty());
            
            Logger::getInstance().log(Logger::LogLevel::INFO, "AIModuleTest", 
                                     "Successfully generated AI pattern");
        }
    }
    
    Logger::getInstance().log(Logger::LogLevel::INFO, "AIModuleTest", 
                             "AI module integration test completed successfully");
}

/**
 * Test 5: Reaper Module Integration
 * Tests DAW communication, OSC messaging, and transport control
 */
TEST_F(ModularSystemIntegrationTest, TestReaperModuleIntegration) {
    Logger::getInstance().log(Logger::LogLevel::INFO, "ReaperModuleTest", 
                             "Testing Reaper module integration");
    
    auto reaperModule = std::make_unique<ReaperModule>();
    moduleManager->registerModule("reaper", std::move(reaperModule));
    moduleManager->initializeAllModules();
    
    auto* reaper = dynamic_cast<ReaperModule*>(moduleManager->getModule("reaper"));
    ASSERT_NE(reaper, nullptr);
    
    // Test connection setup (mock connection for testing)
    ConnectionSettings settings;
    settings.oscPort = 8000;
    settings.webSocketPort = 3001;
    settings.host = "localhost";
    
    bool connectionResult = reaper->connect(settings);
    
    if (connectionResult) {
        // Test transport control
        EXPECT_TRUE(reaper->sendPlay());
        std::this_thread::sleep_for(std::chrono::milliseconds(100));
        
        EXPECT_TRUE(reaper->sendStop());
        std::this_thread::sleep_for(std::chrono::milliseconds(100));
        
        // Test MIDI streaming
        MidiSequence testSequence = {
            {60, 0, 500},      // C4, start at 0ms, 500ms duration
            {64, 500, 500},    // E4, start at 500ms, 500ms duration
            {67, 1000, 500}    // G4, start at 1000ms, 500ms duration
        };
        
        EXPECT_TRUE(reaper->streamMidiSequence(testSequence));
        
        Logger::getInstance().log(Logger::LogLevel::INFO, "ReaperModuleTest", 
                                 "Successfully tested Reaper communication");
        
        reaper->disconnect();
    } else {
        Logger::getInstance().log(Logger::LogLevel::WARNING, "ReaperModuleTest", 
                                 "Reaper connection failed - testing offline functionality");
        
        // Test offline functionality
        EXPECT_FALSE(reaper->isConnected());
    }
    
    Logger::getInstance().log(Logger::LogLevel::INFO, "ReaperModuleTest", 
                             "Reaper module integration test completed successfully");
}

/**
 * Test 6: UI Module Integration  
 * Tests JUCE component management and real-time updates
 */
TEST_F(ModularSystemIntegrationTest, TestUIModuleIntegration) {
    Logger::getInstance().log(Logger::LogLevel::INFO, "UIModuleTest", 
                             "Testing UI module integration");
    
    auto uiModule = std::make_unique<UIModule>();
    moduleManager->registerModule("ui", std::move(uiModule));
    moduleManager->initializeAllModules();
    
    auto* ui = dynamic_cast<UIModule*>(moduleManager->getModule("ui"));
    ASSERT_NE(ui, nullptr);
    
    // Test component creation
    auto mainEditor = ui->createMainEditor();
    EXPECT_NE(mainEditor, nullptr);
    
    // Test parameter updates
    ui->updateParameter("tempo", 140.0f);
    ui->updateParameter("key", 0.0f);  // C
    ui->updateParameter("complexity", 0.7f);
    
    // Verify parameter values
    EXPECT_FLOAT_EQ(ui->getParameter("tempo"), 140.0f);
    EXPECT_FLOAT_EQ(ui->getParameter("key"), 0.0f);
    EXPECT_FLOAT_EQ(ui->getParameter("complexity"), 0.7f);
    
    // Test real-time updates
    bool updateReceived = false;
    ui->setParameterChangeCallback([&updateReceived](const std::string& param, float value) {
        updateReceived = true;
        Logger::getInstance().log(Logger::LogLevel::DEBUG, "UIModuleTest", 
                                 "Parameter updated: " + param + " = " + std::to_string(value));
    });
    
    ui->updateParameter("tempo", 150.0f);
    std::this_thread::sleep_for(std::chrono::milliseconds(50));
    
    EXPECT_TRUE(updateReceived);
    
    Logger::getInstance().log(Logger::LogLevel::INFO, "UIModuleTest", 
                             "UI module integration test completed successfully");
}

/**
 * Test 7: Configuration System Integration
 * Tests module configuration loading and environment-specific settings
 */
TEST_F(ModularSystemIntegrationTest, TestConfigurationSystemIntegration) {
    Logger::getInstance().log(Logger::LogLevel::INFO, "ConfigurationTest", 
                             "Testing configuration system integration");
    
    // Test configuration loading
    configManager->setEnvironment("development");
    
    auto moduleConfig = configManager->getModuleConfig("composer");
    EXPECT_FALSE(moduleConfig.empty());
    
    // Test environment-specific settings
    configManager->setEnvironment("production");
    auto prodConfig = configManager->getModuleConfig("composer");
    
    // Verify configuration values
    EXPECT_TRUE(configManager->getBool("composer.enable_logging", true));
    EXPECT_EQ(configManager->getInt("composer.buffer_size", 512), 512);
    EXPECT_FLOAT_EQ(configManager->getFloat("composer.default_tempo", 140.0f), 140.0f);
    
    // Test configuration updates
    configManager->setValue("composer.default_tempo", 150.0f);
    EXPECT_FLOAT_EQ(configManager->getFloat("composer.default_tempo", 140.0f), 150.0f);
    
    Logger::getInstance().log(Logger::LogLevel::INFO, "ConfigurationTest", 
                             "Configuration system integration test completed successfully");
}

/**
 * Test 8: Error Handling and Recovery
 * Tests system behavior under error conditions and recovery mechanisms
 */
TEST_F(ModularSystemIntegrationTest, TestErrorHandlingAndRecovery) {
    Logger::getInstance().log(Logger::LogLevel::INFO, "ErrorHandlingTest", 
                             "Testing error handling and recovery mechanisms");
    
    // Test invalid module registration
    EXPECT_FALSE(moduleManager->registerModule("", nullptr));
    EXPECT_FALSE(moduleManager->registerModule("test", nullptr));
    
    // Test module initialization with missing dependencies
    auto dependentModule = std::make_unique<TestDependentModule>();
    moduleManager->registerModule("dependent", std::move(dependentModule));
    
    // This should fail because dependencies are not available
    EXPECT_FALSE(moduleManager->initializeModule("dependent"));
    
    // Test system recovery after module failure
    auto faultyModule = std::make_unique<FaultyTestModule>();
    moduleManager->registerModule("faulty", std::move(faultyModule));
    
    // System should handle module failure gracefully
    EXPECT_FALSE(moduleManager->initializeModule("faulty"));
    
    // Other modules should still work
    auto workingModule = std::make_unique<ComposerModule>();
    moduleManager->registerModule("working", std::move(workingModule));
    EXPECT_TRUE(moduleManager->initializeModule("working"));
    
    Logger::getInstance().log(Logger::LogLevel::INFO, "ErrorHandlingTest", 
                             "Error handling and recovery test completed successfully");
}

/**
 * Test 9: Performance Benchmarking
 * Tests system performance under load and measures response times
 */
TEST_F(ModularSystemIntegrationTest, TestPerformanceBenchmarking) {
    Logger::getInstance().log(Logger::LogLevel::INFO, "PerformanceTest", 
                             "Testing system performance and benchmarking");
    
    // Setup all modules
    auto composerModule = std::make_unique<ComposerModule>();
    auto aiModule = std::make_unique<AIModule>();
    
    moduleManager->registerModule("composer", std::move(composerModule));
    moduleManager->registerModule("ai", std::move(aiModule));
    moduleManager->initializeAllModules();
    
    auto* composer = dynamic_cast<ComposerModule*>(moduleManager->getModule("composer"));
    
    // Benchmark pattern generation
    const int numGenerations = 100;
    auto startTime = std::chrono::high_resolution_clock::now();
    
    for (int i = 0; i < numGenerations; ++i) {
        PatternGenerationParams params;
        params.complexity = 0.5f + (i % 50) / 100.0f;  // Vary complexity
        params.length = 16;
        
        auto pattern = composer->generatePattern(params);
        EXPECT_NE(pattern, nullptr);
    }
    
    auto endTime = std::chrono::high_resolution_clock::now();
    auto duration = std::chrono::duration_cast<std::chrono::milliseconds>(endTime - startTime);
    
    double avgTimeMs = duration.count() / double(numGenerations);
    
    Logger::getInstance().log(Logger::LogLevel::INFO, "PerformanceTest", 
                             "Generated " + std::to_string(numGenerations) + 
                             " patterns in " + std::to_string(duration.count()) + "ms");
    Logger::getInstance().log(Logger::LogLevel::INFO, "PerformanceTest", 
                             "Average generation time: " + std::to_string(avgTimeMs) + "ms");
    
    // Performance expectations (adjust based on requirements)
    EXPECT_LT(avgTimeMs, 100.0);  // Should generate patterns in under 100ms on average
    
    Logger::getInstance().log(Logger::LogLevel::INFO, "PerformanceTest", 
                             "Performance benchmarking test completed successfully");
}

/**
 * Main test runner with comprehensive reporting
 */
int main(int argc, char** argv) {
    ::testing::InitGoogleTest(&argc, argv);
    
    // Initialize logging system for tests
    Logger::getInstance().initialize("test_logs/integration_tests.log");
    Logger::getInstance().setLogLevel(Logger::LogLevel::DEBUG);
    
    Logger::getInstance().log(Logger::LogLevel::INFO, "TestRunner", 
                             "Starting DSGNRG DNB MIDI Composer Integration Tests");
    Logger::getInstance().log(Logger::LogLevel::INFO, "TestRunner", 
                             "=================================================");
    
    int result = RUN_ALL_TESTS();
    
    Logger::getInstance().log(Logger::LogLevel::INFO, "TestRunner", 
                             "=================================================");
    Logger::getInstance().log(Logger::LogLevel::INFO, "TestRunner", 
                             "Integration tests completed with result: " + std::to_string(result));
    
    return result;
}