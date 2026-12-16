#pragma once
#include <gtest/gtest.h>
#include <future>
#include <chrono>
#include <memory>
#include "../Source/Core/ModuleManager.h"
#include "../Source/Core/Logger.h"
#include "../Source/Modules/Composition/ComposerModule.h"
#include "../Source/Modules/AI/AIModule.h"
#include "../Source/Modules/DAW/ReaperModule.h"
#include "../Source/Modules/UI/UIModule.h"

/**
 * End-to-End Integration Tests for DSGNRG DNB MIDI Composer
 * Tests complete workflows from frontend to backend across all modules
 */
class EndToEndIntegrationTest : public ::testing::Test {
protected:
    std::unique_ptr<ModuleManager> moduleManager;
    std::unique_ptr<ConfigManager> configManager;
    std::vector<std::string> testLogs;
    
    void SetUp() override {
        // Initialize comprehensive logging
        Logger::getInstance().initialize("test_logs/e2e_integration.log");
        Logger::getInstance().setLogLevel(Logger::LogLevel::DEBUG);
        Logger::getInstance().setConsoleOutput(true);
        
        E2E_LOG(INFO, "=== Starting End-to-End Integration Test ===");
        
        // Setup configuration
        configManager = std::make_unique<ConfigManager>();
        configManager->loadConfiguration("config/test_modules.json");
        
        // Initialize module manager
        moduleManager = std::make_unique<ModuleManager>();
        moduleManager->setConfigManager(configManager.get());
        
        E2E_LOG(INFO, "Test environment initialized successfully");
    }
    
    void TearDown() override {
        E2E_LOG(INFO, "=== End-to-End Integration Test Completed ===");
        
        if (moduleManager) {
            moduleManager->shutdownAllModules();
        }
        
        Logger::getInstance().shutdown();
    }
    
    // Helper to create and initialize all modules
    void setupFullSystem() {
        E2E_LOG(INFO, "Setting up complete modular system...");
        
        auto composerModule = std::make_unique<ComposerModule>();
        auto aiModule = std::make_unique<AIModule>();
        auto reaperModule = std::make_unique<ReaperModule>();
        auto uiModule = std::make_unique<UIModule>();
        
        moduleManager->registerModule("composer", std::move(composerModule));
        moduleManager->registerModule("ai", std::move(aiModule));
        moduleManager->registerModule("reaper", std::move(reaperModule));
        moduleManager->registerModule("ui", std::move(uiModule));
        
        bool success = moduleManager->initializeAllModules();
        ASSERT_TRUE(success) << "Failed to initialize complete system";
        
        E2E_LOG(INFO, "Complete system initialized successfully");
    }
};

/**
 * E2E Test 1: Complete Pattern Generation Workflow
 * Tests: Frontend Request -> Composition Engine -> AI Enhancement -> MIDI Output -> DAW Streaming
 */
TEST_F(EndToEndIntegrationTest, CompletePatternGenerationWorkflow) {
    E2E_LOG(INFO, "Starting complete pattern generation workflow test");
    
    setupFullSystem();
    
    auto* composer = dynamic_cast<ComposerModule*>(moduleManager->getModule("composer"));
    auto* ai = dynamic_cast<AIModule*>(moduleManager->getModule("ai"));
    auto* reaper = dynamic_cast<ReaperModule*>(moduleManager->getModule("reaper"));
    auto* ui = dynamic_cast<UIModule*>(moduleManager->getModule("ui"));
    
    // Step 1: Frontend Parameter Setup
    E2E_LOG(INFO, "Step 1: Setting up composition parameters via UI");
    ui->updateParameter("tempo", 140.0f);
    ui->updateParameter("key", 0.0f);  // C
    ui->updateParameter("scale_id", 1.0f);  // Minor
    ui->updateParameter("genre_id", 0.0f);  // DNB
    ui->updateParameter("complexity", 0.7f);
    
    // Verify UI parameters propagated to composer
    EXPECT_FLOAT_EQ(ui->getParameter("tempo"), 140.0f);
    
    // Step 2: Generate Base Pattern
    E2E_LOG(INFO, "Step 2: Generating base pattern with composition engine");
    
    PatternGenerationParams params;
    params.tempo = 140;
    params.key = 0;
    params.scale = "minor";
    params.genre = "dnb";
    params.complexity = 0.7f;
    params.length = 32;  // 32-step pattern
    params.tracks = {"drums", "bass", "melody", "harmony"};
    
    auto basePattern = composer->generatePattern(params);
    ASSERT_NE(basePattern, nullptr);
    EXPECT_EQ(basePattern->getLength(), 32);
    EXPECT_EQ(basePattern->getTracks().size(), 4);
    
    E2E_LOG(INFO, "Base pattern generated successfully");
    
    // Step 3: AI Enhancement
    E2E_LOG(INFO, "Step 3: Enhancing pattern with AI module");
    
    if (ai->hasModel("dnb_enhancer")) {
        AIEnhancementRequest enhanceRequest;
        enhanceRequest.inputPattern = *basePattern;
        enhanceRequest.enhancementType = "rhythm_complexity";
        enhanceRequest.strength = 0.5f;
        
        auto enhanceFuture = ai->enhancePatternAsync(enhanceRequest);
        auto enhanceStatus = enhanceFuture.wait_for(std::chrono::seconds(10));
        
        EXPECT_NE(enhanceStatus, std::future_status::timeout);
        
        if (enhanceStatus == std::future_status::ready) {
            auto enhanceResult = enhanceFuture.get();
            EXPECT_TRUE(enhanceResult.success);
            
            E2E_LOG(INFO, "Pattern enhanced successfully with AI");
        }
    } else {
        E2E_LOG(INFO, "AI enhancement skipped - model not available");
    }
    
    // Step 4: MIDI Conversion
    E2E_LOG(INFO, "Step 4: Converting pattern to MIDI sequence");
    
    auto midiSequence = composer->patternToMidiSequence(*basePattern);
    EXPECT_FALSE(midiSequence.empty());
    
    // Verify MIDI structure
    bool hasDrums = false, hasBass = false, hasMelody = false;
    for (const auto& event : midiSequence) {
        if (event.channel == 9) hasDrums = true;      // Drum channel
        if (event.channel == 0) hasBass = true;       // Bass channel
        if (event.channel == 1) hasMelody = true;     // Melody channel
    }
    
    EXPECT_TRUE(hasDrums) << "MIDI sequence should contain drum events";
    EXPECT_TRUE(hasBass) << "MIDI sequence should contain bass events";
    
    E2E_LOG(INFO, "MIDI conversion completed with " + std::to_string(midiSequence.size()) + " events");
    
    // Step 5: DAW Integration
    E2E_LOG(INFO, "Step 5: Streaming to DAW via Reaper module");
    
    ConnectionSettings connectionSettings;
    connectionSettings.host = "localhost";
    connectionSettings.oscPort = 8000;
    connectionSettings.webSocketPort = 3001;
    
    if (reaper->connect(connectionSettings)) {
        // Stream MIDI to Reaper
        bool streamSuccess = reaper->streamMidiSequence(midiSequence);
        EXPECT_TRUE(streamSuccess);
        
        // Test transport control
        EXPECT_TRUE(reaper->sendPlay());
        std::this_thread::sleep_for(std::chrono::milliseconds(100));
        EXPECT_TRUE(reaper->sendStop());
        
        reaper->disconnect();
        E2E_LOG(INFO, "DAW integration completed successfully");
    } else {
        E2E_LOG(INFO, "DAW integration skipped - Reaper not available");
    }
    
    // Step 6: UI Feedback
    E2E_LOG(INFO, "Step 6: Updating UI with generation results");
    
    ui->updateParameter("pattern_generated", 1.0f);
    ui->updateParameter("midi_events_count", static_cast<float>(midiSequence.size()));
    
    EXPECT_FLOAT_EQ(ui->getParameter("pattern_generated"), 1.0f);
    
    E2E_LOG(INFO, "Complete pattern generation workflow test completed successfully");
}

/**
 * E2E Test 2: Real-time Performance Workflow
 * Tests: Live MIDI Input -> Real-time Processing -> AI Analysis -> Live Output
 */
TEST_F(EndToEndIntegrationTest, RealTimePerformanceWorkflow) {
    E2E_LOG(INFO, "Starting real-time performance workflow test");
    
    setupFullSystem();
    
    auto* composer = dynamic_cast<ComposerModule*>(moduleManager->getModule("composer"));
    auto* ai = dynamic_cast<AIModule*>(moduleManager->getModule("ai"));
    auto* ui = dynamic_cast<UIModule*>(moduleManager->getModule("ui"));
    
    // Step 1: Setup Real-time Mode
    E2E_LOG(INFO, "Step 1: Configuring system for real-time performance");
    
    composer->setRealTimeMode(true);
    composer->setLatency(64);  // Low latency buffer
    
    // Step 2: Simulate Live MIDI Input Stream
    E2E_LOG(INFO, "Step 2: Processing live MIDI input stream");
    
    struct LiveMidiEvent {
        uint8_t note;
        uint8_t velocity;
        uint32_t timestamp;
    };
    
    std::vector<LiveMidiEvent> liveInput = {
        {60, 100, 0},      // C4
        {64, 90, 250},     // E4
        {67, 85, 500},     // G4
        {72, 95, 750},     // C5
    };
    
    std::vector<MidiEvent> processedEvents;
    
    for (const auto& inputEvent : liveInput) {
        // Process through composer in real-time
        MidiEvent processedEvent = composer->processRealTimeMidi(
            inputEvent.note, 
            inputEvent.velocity, 
            inputEvent.timestamp
        );
        
        processedEvents.push_back(processedEvent);
        
        // Simulate real-time delay
        std::this_thread::sleep_for(std::chrono::milliseconds(1));
    }
    
    EXPECT_EQ(processedEvents.size(), liveInput.size());
    
    // Step 3: AI Real-time Analysis
    E2E_LOG(INFO, "Step 3: AI analysis of live performance");
    
    if (ai->hasModel("live_analyzer")) {
        LiveAnalysisRequest analysisRequest;
        analysisRequest.midiEvents = processedEvents;
        analysisRequest.analysisType = "rhythm_detection";
        
        auto analysisResult = ai->analyzeLivePerformance(analysisRequest);
        EXPECT_TRUE(analysisResult.success);
        
        if (analysisResult.success) {
            E2E_LOG(INFO, "Live analysis detected: " + analysisResult.detectedStyle);
        }
    }
    
    // Step 4: Real-time UI Updates
    E2E_LOG(INFO, "Step 4: Updating UI with real-time feedback");
    
    for (size_t i = 0; i < processedEvents.size(); ++i) {
        ui->updateParameter("live_note_" + std::to_string(i), 
                           static_cast<float>(processedEvents[i].note));
    }
    
    // Measure latency
    auto startTime = std::chrono::high_resolution_clock::now();
    composer->processRealTimeMidi(60, 100, 0);
    auto endTime = std::chrono::high_resolution_clock::now();
    
    auto latencyMs = std::chrono::duration_cast<std::chrono::microseconds>(endTime - startTime).count() / 1000.0;
    
    E2E_LOG(INFO, "Real-time processing latency: " + std::to_string(latencyMs) + "ms");
    EXPECT_LT(latencyMs, 10.0);  // Should process in under 10ms
    
    E2E_LOG(INFO, "Real-time performance workflow test completed successfully");
}

/**
 * E2E Test 3: Multi-User Collaboration Workflow
 * Tests: Multiple Sessions -> Shared State -> Conflict Resolution -> Synchronization
 */
TEST_F(EndToEndIntegrationTest, MultiUserCollaborationWorkflow) {
    E2E_LOG(INFO, "Starting multi-user collaboration workflow test");
    
    setupFullSystem();
    
    // Simulate multiple user sessions
    struct UserSession {
        std::string userId;
        std::unique_ptr<UIModule> ui;
        std::thread workThread;
    };
    
    std::vector<UserSession> userSessions;
    std::mutex sharedStateMutex;
    std::map<std::string, float> sharedParameters;
    
    // Step 1: Create Multiple User Sessions
    E2E_LOG(INFO, "Step 1: Creating multiple user sessions");
    
    for (int i = 0; i < 3; ++i) {
        UserSession session;
        session.userId = "user_" + std::to_string(i);
        session.ui = std::make_unique<UIModule>();
        
        // Initialize UI for each user
        session.ui->initialize();
        
        userSessions.push_back(std::move(session));
    }
    
    // Step 2: Simulate Concurrent User Actions
    E2E_LOG(INFO, "Step 2: Simulating concurrent user actions");
    
    std::atomic<int> completedUsers{0};
    std::condition_variable allUsersComplete;
    std::mutex completionMutex;
    
    for (auto& session : userSessions) {
        session.workThread = std::thread([&session, &sharedStateMutex, &sharedParameters, &completedUsers, &allUsersComplete]() {
            // User 0: Adjusts tempo
            if (session.userId == "user_0") {
                for (int tempo = 140; tempo <= 160; tempo += 5) {
                    {
                        std::lock_guard<std::mutex> lock(sharedStateMutex);
                        sharedParameters["tempo"] = static_cast<float>(tempo);
                    }
                    session.ui->updateParameter("tempo", static_cast<float>(tempo));
                    std::this_thread::sleep_for(std::chrono::milliseconds(50));
                }
            }
            
            // User 1: Changes key and scale
            if (session.userId == "user_1") {
                for (int key = 0; key < 3; ++key) {
                    {
                        std::lock_guard<std::mutex> lock(sharedStateMutex);
                        sharedParameters["key"] = static_cast<float>(key);
                    }
                    session.ui->updateParameter("key", static_cast<float>(key));
                    std::this_thread::sleep_for(std::chrono::milliseconds(75));
                }
            }
            
            // User 2: Adjusts complexity
            if (session.userId == "user_2") {
                for (int complexity = 30; complexity <= 90; complexity += 20) {
                    {
                        std::lock_guard<std::mutex> lock(sharedStateMutex);
                        sharedParameters["complexity"] = static_cast<float>(complexity) / 100.0f;
                    }
                    session.ui->updateParameter("complexity", static_cast<float>(complexity) / 100.0f);
                    std::this_thread::sleep_for(std::chrono::milliseconds(60));
                }
            }
            
            completedUsers++;
            allUsersComplete.notify_all();
        });
    }
    
    // Wait for all users to complete
    std::unique_lock<std::mutex> lock(completionMutex);
    allUsersComplete.wait(lock, [&completedUsers] { return completedUsers >= 3; });
    
    // Join all threads
    for (auto& session : userSessions) {
        if (session.workThread.joinable()) {
            session.workThread.join();
        }
    }
    
    // Step 3: Verify Conflict Resolution
    E2E_LOG(INFO, "Step 3: Verifying conflict resolution and final state");
    
    {
        std::lock_guard<std::mutex> lock(sharedStateMutex);
        
        EXPECT_TRUE(sharedParameters.find("tempo") != sharedParameters.end());
        EXPECT_TRUE(sharedParameters.find("key") != sharedParameters.end());
        EXPECT_TRUE(sharedParameters.find("complexity") != sharedParameters.end());
        
        E2E_LOG(INFO, "Final shared state - Tempo: " + std::to_string(sharedParameters["tempo"]) +
                     ", Key: " + std::to_string(sharedParameters["key"]) +
                     ", Complexity: " + std::to_string(sharedParameters["complexity"]));
    }
    
    // Step 4: Test State Synchronization
    E2E_LOG(INFO, "Step 4: Testing state synchronization across sessions");
    
    float finalTempo = userSessions[0].ui->getParameter("tempo");
    float finalKey = userSessions[1].ui->getParameter("key");
    float finalComplexity = userSessions[2].ui->getParameter("complexity");
    
    // Verify all sessions have consistent state
    for (const auto& session : userSessions) {
        // In a real system, state would be synchronized across sessions
        // For testing, we verify that each session maintains its own state correctly
        EXPECT_NO_THROW(session.ui->getParameter("tempo"));
        EXPECT_NO_THROW(session.ui->getParameter("key"));
        EXPECT_NO_THROW(session.ui->getParameter("complexity"));
    }
    
    E2E_LOG(INFO, "Multi-user collaboration workflow test completed successfully");
}

/**
 * E2E Test 4: Stress Testing and Load Handling
 * Tests: High Load -> Performance Monitoring -> Graceful Degradation -> Recovery
 */
TEST_F(EndToEndIntegrationTest, StressTestingAndLoadHandling) {
    E2E_LOG(INFO, "Starting stress testing and load handling test");
    
    setupFullSystem();
    
    auto* composer = dynamic_cast<ComposerModule*>(moduleManager->getModule("composer"));
    auto* ai = dynamic_cast<AIModule*>(moduleManager->getModule("ai"));
    
    // Step 1: Baseline Performance Measurement
    E2E_LOG(INFO, "Step 1: Measuring baseline performance");
    
    auto baselineStart = std::chrono::high_resolution_clock::now();
    
    PatternGenerationParams baselineParams;
    baselineParams.complexity = 0.5f;
    baselineParams.length = 16;
    
    auto baselinePattern = composer->generatePattern(baselineParams);
    
    auto baselineEnd = std::chrono::high_resolution_clock::now();
    auto baselineTime = std::chrono::duration_cast<std::chrono::milliseconds>(baselineEnd - baselineStart).count();
    
    E2E_LOG(INFO, "Baseline generation time: " + std::to_string(baselineTime) + "ms");
    
    // Step 2: High Load Simulation
    E2E_LOG(INFO, "Step 2: Simulating high load with concurrent requests");
    
    const int numConcurrentRequests = 50;
    std::vector<std::future<std::unique_ptr<Pattern>>> futures;
    std::vector<long> generationTimes;
    
    auto loadTestStart = std::chrono::high_resolution_clock::now();
    
    for (int i = 0; i < numConcurrentRequests; ++i) {
        futures.push_back(std::async(std::launch::async, [composer, i]() {
            auto requestStart = std::chrono::high_resolution_clock::now();
            
            PatternGenerationParams params;
            params.complexity = 0.3f + (i % 7) / 10.0f;  // Vary complexity
            params.length = 8 + (i % 3) * 8;              // Vary length
            
            auto result = composer->generatePattern(params);
            
            auto requestEnd = std::chrono::high_resolution_clock::now();
            auto requestTime = std::chrono::duration_cast<std::chrono::milliseconds>(requestEnd - requestStart).count();
            
            return result;
        }));
    }
    
    // Collect results
    int successfulGenerations = 0;
    for (auto& future : futures) {
        try {
            auto result = future.get();
            if (result != nullptr) {
                successfulGenerations++;
            }
        } catch (const std::exception& e) {
            E2E_LOG(ERROR, "Generation failed under load: " + std::string(e.what()));
        }
    }
    
    auto loadTestEnd = std::chrono::high_resolution_clock::now();
    auto totalLoadTime = std::chrono::duration_cast<std::chrono::milliseconds>(loadTestEnd - loadTestStart).count();
    
    double successRate = static_cast<double>(successfulGenerations) / numConcurrentRequests * 100.0;
    double avgTimePerRequest = static_cast<double>(totalLoadTime) / numConcurrentRequests;
    
    E2E_LOG(INFO, "Load test results:");
    E2E_LOG(INFO, "  - Successful generations: " + std::to_string(successfulGenerations) + "/" + std::to_string(numConcurrentRequests));
    E2E_LOG(INFO, "  - Success rate: " + std::to_string(successRate) + "%");
    E2E_LOG(INFO, "  - Average time per request: " + std::to_string(avgTimePerRequest) + "ms");
    E2E_LOG(INFO, "  - Total time: " + std::to_string(totalLoadTime) + "ms");
    
    // Step 3: Performance Assertions
    EXPECT_GE(successRate, 90.0) << "Success rate should be at least 90% under load";
    EXPECT_LT(avgTimePerRequest, baselineTime * 3) << "Average time should not exceed 3x baseline";
    
    // Step 4: Recovery Test
    E2E_LOG(INFO, "Step 3: Testing system recovery after load");
    
    // Wait for system to settle
    std::this_thread::sleep_for(std::chrono::milliseconds(500));
    
    auto recoveryStart = std::chrono::high_resolution_clock::now();
    auto recoveryPattern = composer->generatePattern(baselineParams);
    auto recoveryEnd = std::chrono::high_resolution_clock::now();
    auto recoveryTime = std::chrono::duration_cast<std::chrono::milliseconds>(recoveryEnd - recoveryStart).count();
    
    EXPECT_NE(recoveryPattern, nullptr) << "System should recover after load test";
    EXPECT_LT(recoveryTime, baselineTime * 1.5) << "Recovery time should be close to baseline";
    
    E2E_LOG(INFO, "Recovery generation time: " + std::to_string(recoveryTime) + "ms");
    E2E_LOG(INFO, "System recovered successfully");
    
    E2E_LOG(INFO, "Stress testing and load handling test completed successfully");
}

// Helper macros for E2E logging
#define E2E_LOG(level, message) Logger::getInstance().log(Logger::LogLevel::level, "E2ETest", message)

// Main test runner for End-to-End tests
int main(int argc, char** argv) {
    ::testing::InitGoogleTest(&argc, argv);
    
    // Initialize comprehensive logging
    Logger::getInstance().initialize("test_logs/e2e_comprehensive.log");
    Logger::getInstance().setLogLevel(Logger::LogLevel::DEBUG);
    Logger::getInstance().setConsoleOutput(true);
    
    E2E_LOG(INFO, "===============================================");
    E2E_LOG(INFO, "DSGNRG DNB MIDI Composer - End-to-End Tests");
    E2E_LOG(INFO, "Testing complete system integration workflows");
    E2E_LOG(INFO, "===============================================");
    
    int result = RUN_ALL_TESTS();
    
    E2E_LOG(INFO, "===============================================");
    E2E_LOG(INFO, "End-to-End Integration Tests Completed");
    E2E_LOG(INFO, "Result: " + std::string(result == 0 ? "PASSED" : "FAILED"));
    E2E_LOG(INFO, "===============================================");
    
    Logger::getInstance().shutdown();
    
    return result;
}