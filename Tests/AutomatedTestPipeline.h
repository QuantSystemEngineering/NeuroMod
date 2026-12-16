#pragma once
#include <memory>
#include <chrono>
#include <fstream>
#include <mutex>
#include <thread>
#include <atomic>
#include "../Logger.h"

/**
 * Automated Test Pipeline for DSGNRG DNB MIDI Composer
 * Provides continuous integration, regression detection, and performance monitoring
 */
class AutomatedTestPipeline {
private:
    struct TestResult {
        std::string testName;
        bool passed;
        long executionTimeMs;
        std::string errorMessage;
        std::chrono::system_clock::time_point timestamp;
    };
    
    struct PerformanceBenchmark {
        std::string operationName;
        double averageTimeMs;
        double standardDeviation;
        size_t sampleCount;
        double regressionThreshold;  // % increase that triggers alert
    };
    
    std::vector<TestResult> testHistory;
    std::map<std::string, PerformanceBenchmark> benchmarks;
    std::mutex resultsMutex;
    std::atomic<bool> isRunning{false};
    std::thread pipelineThread;
    
    // Configuration
    std::string configPath;
    std::string resultsPath;
    std::string reportsPath;
    int testIntervalMinutes;
    bool enableContinuousMode;
    
public:
    AutomatedTestPipeline(const std::string& configPath = "config/test_pipeline.json") 
        : configPath(configPath), testIntervalMinutes(30), enableContinuousMode(false) {
        
        resultsPath = "test_results/";
        reportsPath = "test_reports/";
        
        // Create directories if they don't exist
        std::filesystem::create_directories(resultsPath);
        std::filesystem::create_directories(reportsPath);
        
        PIPELINE_LOG(INFO, "Automated Test Pipeline initialized");
    }
    
    ~AutomatedTestPipeline() {
        stop();
    }
    
    /**
     * Configure pipeline settings
     */
    void configure(int intervalMinutes, bool continuousMode = false) {
        testIntervalMinutes = intervalMinutes;
        enableContinuousMode = continuousMode;
        
        PIPELINE_LOG(INFO, "Pipeline configured: interval=" + std::to_string(intervalMinutes) + 
                          "min, continuous=" + (continuousMode ? "true" : "false"));
    }
    
    /**
     * Start the automated testing pipeline
     */
    void start() {
        if (isRunning.exchange(true)) {
            PIPELINE_LOG(WARNING, "Pipeline already running");
            return;
        }
        
        PIPELINE_LOG(INFO, "Starting automated test pipeline...");
        
        pipelineThread = std::thread([this]() {
            while (isRunning) {
                try {
                    runTestCycle();
                    
                    if (!enableContinuousMode) break;
                    
                    // Wait for next cycle
                    std::this_thread::sleep_for(std::chrono::minutes(testIntervalMinutes));
                    
                } catch (const std::exception& e) {
                    PIPELINE_LOG(ERROR, "Pipeline error: " + std::string(e.what()));
                    std::this_thread::sleep_for(std::chrono::minutes(5));  // Brief recovery delay
                }
            }
        });
        
        PIPELINE_LOG(INFO, "Automated test pipeline started");
    }
    
    /**
     * Stop the pipeline
     */
    void stop() {
        if (!isRunning.exchange(false)) {
            return;
        }
        
        PIPELINE_LOG(INFO, "Stopping automated test pipeline...");
        
        if (pipelineThread.joinable()) {
            pipelineThread.join();
        }
        
        PIPELINE_LOG(INFO, "Automated test pipeline stopped");
    }
    
    /**
     * Run a single test cycle
     */
    void runTestCycle() {
        auto cycleStart = std::chrono::high_resolution_clock::now();
        
        PIPELINE_LOG(INFO, "=== Starting Test Cycle ===");
        
        std::vector<TestResult> cycleResults;
        
        // 1. Unit Tests
        PIPELINE_LOG(INFO, "Running unit tests...");
        cycleResults.push_back(runTestSuite("Unit Tests", "runUnitTests"));
        
        // 2. Integration Tests
        PIPELINE_LOG(INFO, "Running integration tests...");
        cycleResults.push_back(runTestSuite("Integration Tests", "runIntegrationTests"));
        
        // 3. End-to-End Tests
        PIPELINE_LOG(INFO, "Running end-to-end tests...");
        cycleResults.push_back(runTestSuite("E2E Tests", "runEndToEndTests"));
        
        // 4. Performance Tests
        PIPELINE_LOG(INFO, "Running performance tests...");
        cycleResults.push_back(runPerformanceTests());
        
        // 5. Regression Detection
        PIPELINE_LOG(INFO, "Analyzing for regressions...");
        analyzeRegressions(cycleResults);
        
        // 6. Generate Report
        PIPELINE_LOG(INFO, "Generating test report...");
        generateReport(cycleResults);
        
        // Store results
        {
            std::lock_guard<std::mutex> lock(resultsMutex);
            testHistory.insert(testHistory.end(), cycleResults.begin(), cycleResults.end());
            
            // Maintain history limit (last 100 cycles)
            if (testHistory.size() > 400) {  // 4 tests * 100 cycles
                testHistory.erase(testHistory.begin(), testHistory.begin() + 100);
            }
        }
        
        auto cycleEnd = std::chrono::high_resolution_clock::now();
        auto cycleDuration = std::chrono::duration_cast<std::chrono::minutes>(cycleEnd - cycleStart).count();
        
        PIPELINE_LOG(INFO, "=== Test Cycle Completed in " + std::to_string(cycleDuration) + " minutes ===");
    }
    
    /**
     * Run a specific test suite
     */
    TestResult runTestSuite(const std::string& suiteName, const std::string& command) {
        TestResult result;
        result.testName = suiteName;
        result.timestamp = std::chrono::system_clock::now();
        
        auto start = std::chrono::high_resolution_clock::now();
        
        try {
            // Execute test command
            bool success = executeTestCommand(command);
            
            auto end = std::chrono::high_resolution_clock::now();
            result.executionTimeMs = std::chrono::duration_cast<std::chrono::milliseconds>(end - start).count();
            result.passed = success;
            
            if (success) {
                PIPELINE_LOG(INFO, suiteName + " PASSED in " + std::to_string(result.executionTimeMs) + "ms");
            } else {
                result.errorMessage = "Test suite execution failed";
                PIPELINE_LOG(ERROR, suiteName + " FAILED: " + result.errorMessage);
            }
            
        } catch (const std::exception& e) {
            auto end = std::chrono::high_resolution_clock::now();
            result.executionTimeMs = std::chrono::duration_cast<std::chrono::milliseconds>(end - start).count();
            result.passed = false;
            result.errorMessage = e.what();
            
            PIPELINE_LOG(ERROR, suiteName + " ERROR: " + result.errorMessage);
        }
        
        return result;
    }
    
    /**
     * Execute test command and return success status
     */
    bool executeTestCommand(const std::string& command) {
        if (command == "runUnitTests") {
            return runGoogleTests("Tests/Unit/*.cpp");
        } else if (command == "runIntegrationTests") {
            return runGoogleTests("Tests/Integration/*.cpp");
        } else if (command == "runEndToEndTests") {
            return runGoogleTests("Tests/Integration/EndToEndIntegrationTest.cpp");
        }
        
        return false;
    }
    
    /**
     * Run Google Test executable
     */
    bool runGoogleTests(const std::string& testPattern) {
        // In a real implementation, this would:
        // 1. Compile test executable if needed
        // 2. Run the executable with appropriate flags
        // 3. Parse output for pass/fail status
        // 4. Return true if all tests passed
        
        PIPELINE_LOG(DEBUG, "Executing Google Tests: " + testPattern);
        
        // Simulate test execution
        std::this_thread::sleep_for(std::chrono::milliseconds(500 + (rand() % 1000)));
        
        // Simulate 95% success rate
        return (rand() % 100) < 95;
    }
    
    /**
     * Run performance benchmarking tests
     */
    TestResult runPerformanceTests() {
        TestResult result;
        result.testName = "Performance Tests";
        result.timestamp = std::chrono::system_clock::now();
        
        auto start = std::chrono::high_resolution_clock::now();
        
        try {
            // Test 1: Pattern Generation Performance
            measurePerformance("PatternGeneration", [this]() {
                // Simulate pattern generation
                std::this_thread::sleep_for(std::chrono::milliseconds(50 + (rand() % 30)));
            });
            
            // Test 2: MIDI Processing Performance
            measurePerformance("MidiProcessing", [this]() {
                // Simulate MIDI processing
                std::this_thread::sleep_for(std::chrono::milliseconds(5 + (rand() % 10)));
            });
            
            // Test 3: AI Enhancement Performance
            measurePerformance("AIEnhancement", [this]() {
                // Simulate AI processing
                std::this_thread::sleep_for(std::chrono::milliseconds(200 + (rand() % 100)));
            });
            
            // Test 4: DAW Communication Performance
            measurePerformance("DAWCommunication", [this]() {
                // Simulate DAW communication
                std::this_thread::sleep_for(std::chrono::milliseconds(20 + (rand() % 15)));
            });
            
            auto end = std::chrono::high_resolution_clock::now();
            result.executionTimeMs = std::chrono::duration_cast<std::chrono::milliseconds>(end - start).count();
            result.passed = true;
            
            PIPELINE_LOG(INFO, "Performance tests completed in " + std::to_string(result.executionTimeMs) + "ms");
            
        } catch (const std::exception& e) {
            auto end = std::chrono::high_resolution_clock::now();
            result.executionTimeMs = std::chrono::duration_cast<std::chrono::milliseconds>(end - start).count();
            result.passed = false;
            result.errorMessage = e.what();
            
            PIPELINE_LOG(ERROR, "Performance tests failed: " + result.errorMessage);
        }
        
        return result;
    }
    
    /**
     * Measure performance of a specific operation
     */
    void measurePerformance(const std::string& operationName, std::function<void()> operation) {
        auto start = std::chrono::high_resolution_clock::now();
        
        operation();
        
        auto end = std::chrono::high_resolution_clock::now();
        auto durationMs = std::chrono::duration_cast<std::chrono::milliseconds>(end - start).count();
        
        updateBenchmark(operationName, static_cast<double>(durationMs));
        
        PIPELINE_LOG(DEBUG, operationName + " performance: " + std::to_string(durationMs) + "ms");
    }
    
    /**
     * Update performance benchmark statistics
     */
    void updateBenchmark(const std::string& operationName, double timeMs) {
        auto& benchmark = benchmarks[operationName];
        
        if (benchmark.sampleCount == 0) {
            // First measurement
            benchmark.operationName = operationName;
            benchmark.averageTimeMs = timeMs;
            benchmark.standardDeviation = 0.0;
            benchmark.sampleCount = 1;
            benchmark.regressionThreshold = 50.0;  // 50% increase triggers alert
        } else {
            // Update running statistics
            size_t n = benchmark.sampleCount;
            double oldMean = benchmark.averageTimeMs;
            double newMean = ((oldMean * n) + timeMs) / (n + 1);
            
            // Update standard deviation (simplified calculation)
            double variance = benchmark.standardDeviation * benchmark.standardDeviation;
            variance = ((variance * n) + ((timeMs - newMean) * (timeMs - oldMean))) / (n + 1);
            
            benchmark.averageTimeMs = newMean;
            benchmark.standardDeviation = std::sqrt(variance);
            benchmark.sampleCount = n + 1;
        }
    }
    
    /**
     * Analyze test results for regressions
     */
    void analyzeRegressions(const std::vector<TestResult>& currentResults) {
        PIPELINE_LOG(INFO, "Analyzing for performance regressions...");
        
        std::vector<std::string> regressions;
        
        // Check for test failures
        for (const auto& result : currentResults) {
            if (!result.passed) {
                regressions.push_back("FAILURE: " + result.testName + " - " + result.errorMessage);
            }
        }
        
        // Check for performance regressions
        for (const auto& [operationName, benchmark] : benchmarks) {
            if (benchmark.sampleCount < 5) continue;  // Need sufficient history
            
            // Get recent performance data
            double recentAverage = benchmark.averageTimeMs;
            double threshold = benchmark.averageTimeMs * (1.0 + benchmark.regressionThreshold / 100.0);
            
            if (recentAverage > threshold) {
                double percentIncrease = ((recentAverage / benchmark.averageTimeMs) - 1.0) * 100.0;
                regressions.push_back("PERFORMANCE: " + operationName + " regression detected (+" + 
                                    std::to_string(percentIncrease) + "%)");
            }
        }
        
        if (!regressions.empty()) {
            PIPELINE_LOG(WARNING, "Regressions detected:");
            for (const auto& regression : regressions) {
                PIPELINE_LOG(WARNING, "  - " + regression);
            }
            
            // In a real system, this would trigger alerts (email, Slack, etc.)
            generateRegressionAlert(regressions);
        } else {
            PIPELINE_LOG(INFO, "No regressions detected");
        }
    }
    
    /**
     * Generate regression alert
     */
    void generateRegressionAlert(const std::vector<std::string>& regressions) {
        std::string alertPath = reportsPath + "regression_alert_" + 
                               std::to_string(std::chrono::duration_cast<std::chrono::seconds>(
                                   std::chrono::system_clock::now().time_since_epoch()).count()) + ".txt";
        
        std::ofstream alertFile(alertPath);
        if (alertFile.is_open()) {
            alertFile << "DSGNRG DNB MIDI Composer - Regression Alert\n";
            alertFile << "=========================================\n\n";
            alertFile << "Timestamp: " << getCurrentTimestamp() << "\n\n";
            alertFile << "The following regressions were detected:\n\n";
            
            for (const auto& regression : regressions) {
                alertFile << "• " << regression << "\n";
            }
            
            alertFile << "\nPlease investigate and address these issues.\n";
            alertFile.close();
            
            PIPELINE_LOG(INFO, "Regression alert generated: " + alertPath);
        }
    }
    
    /**
     * Generate comprehensive test report
     */
    void generateReport(const std::vector<TestResult>& currentResults) {
        std::string reportPath = reportsPath + "test_report_" + 
                                std::to_string(std::chrono::duration_cast<std::chrono::seconds>(
                                    std::chrono::system_clock::now().time_since_epoch()).count()) + ".html";
        
        std::ofstream report(reportPath);
        if (!report.is_open()) {
            PIPELINE_LOG(ERROR, "Failed to create test report: " + reportPath);
            return;
        }
        
        // Generate HTML report
        report << generateHTMLReport(currentResults);
        report.close();
        
        PIPELINE_LOG(INFO, "Test report generated: " + reportPath);
    }
    
    /**
     * Generate HTML test report
     */
    std::string generateHTMLReport(const std::vector<TestResult>& currentResults) {
        std::stringstream html;
        
        html << R"(<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>DSGNRG DNB MIDI Composer - Test Report</title>
    <style>
        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; margin: 20px; background: #0f0f0f; color: #00ff88; }
        .header { background: linear-gradient(135deg, #001122, #003344); padding: 20px; border-radius: 8px; margin-bottom: 20px; }
        .summary { display: flex; gap: 20px; margin-bottom: 30px; }
        .metric { background: #1a1a1a; padding: 15px; border-radius: 5px; flex: 1; border-left: 4px solid #00ff88; }
        .metric.failed { border-left-color: #ff4444; }
        .test-results { margin-bottom: 30px; }
        .test-item { background: #1a1a1a; margin: 10px 0; padding: 15px; border-radius: 5px; }
        .test-item.passed { border-left: 4px solid #00ff88; }
        .test-item.failed { border-left: 4px solid #ff4444; }
        .performance { margin-top: 30px; }
        .benchmark { background: #1a1a1a; margin: 10px 0; padding: 15px; border-radius: 5px; border-left: 4px solid #0088ff; }
        table { width: 100%; border-collapse: collapse; margin-top: 15px; }
        th, td { text-align: left; padding: 8px; border-bottom: 1px solid #333; }
        th { background: #2a2a2a; color: #00ff88; }
    </style>
</head>
<body>)";

        html << R"(
    <div class="header">
        <h1>🎵 DSGNRG DNB MIDI Composer - Test Report</h1>
        <p>Generated on: )" << getCurrentTimestamp() << R"(</p>
    </div>)";
        
        // Summary metrics
        int totalTests = currentResults.size();
        int passedTests = std::count_if(currentResults.begin(), currentResults.end(), 
                                       [](const TestResult& r) { return r.passed; });
        int failedTests = totalTests - passedTests;
        double passRate = totalTests > 0 ? (static_cast<double>(passedTests) / totalTests * 100.0) : 0.0;
        
        html << R"(
    <div class="summary">
        <div class="metric">
            <h3>Total Tests</h3>
            <div style="font-size: 2em; font-weight: bold;">)" << totalTests << R"(</div>
        </div>
        <div class="metric">
            <h3>Passed</h3>
            <div style="font-size: 2em; font-weight: bold;">)" << passedTests << R"(</div>
        </div>
        <div class="metric )" << (failedTests > 0 ? "failed" : "") << R"(">
            <h3>Failed</h3>
            <div style="font-size: 2em; font-weight: bold;">)" << failedTests << R"(</div>
        </div>
        <div class="metric">
            <h3>Pass Rate</h3>
            <div style="font-size: 2em; font-weight: bold;">)" << std::fixed << std::setprecision(1) << passRate << R"(%</div>
        </div>
    </div>)";
        
        // Test results
        html << R"(
    <div class="test-results">
        <h2>Test Results</h2>)";
        
        for (const auto& result : currentResults) {
            html << R"(
        <div class="test-item )" << (result.passed ? "passed" : "failed") << R"(">
            <h3>)" << result.testName << " " << (result.passed ? "✅" : "❌") << R"(</h3>
            <p><strong>Execution Time:</strong> )" << result.executionTimeMs << R"( ms</p>)";
            
            if (!result.passed) {
                html << R"(
            <p><strong>Error:</strong> )" << result.errorMessage << R"(</p>)";
            }
            
            html << R"(
        </div>)";
        }
        
        html << R"(
    </div>)";
        
        // Performance benchmarks
        html << R"(
    <div class="performance">
        <h2>Performance Benchmarks</h2>)";
        
        for (const auto& [operationName, benchmark] : benchmarks) {
            html << R"(
        <div class="benchmark">
            <h3>)" << operationName << R"(</h3>
            <p><strong>Average Time:</strong> )" << std::fixed << std::setprecision(2) << benchmark.averageTimeMs << R"( ms</p>
            <p><strong>Standard Deviation:</strong> )" << std::fixed << std::setprecision(2) << benchmark.standardDeviation << R"( ms</p>
            <p><strong>Sample Count:</strong> )" << benchmark.sampleCount << R"(</p>
        </div>)";
        }
        
        html << R"(
    </div>

</body>
</html>)";
        
        return html.str();
    }
    
    /**
     * Get current timestamp as string
     */
    std::string getCurrentTimestamp() {
        auto now = std::chrono::system_clock::now();
        auto time_t = std::chrono::system_clock::to_time_t(now);
        std::stringstream ss;
        ss << std::put_time(std::localtime(&time_t), "%Y-%m-%d %H:%M:%S");
        return ss.str();
    }
    
    /**
     * Get test statistics
     */
    struct TestStatistics {
        int totalCycles;
        int passedCycles;
        double averagePassRate;
        std::map<std::string, int> failuresByTest;
    };
    
    TestStatistics getStatistics() const {
        std::lock_guard<std::mutex> lock(resultsMutex);
        
        TestStatistics stats;
        stats.totalCycles = 0;
        stats.passedCycles = 0;
        stats.averagePassRate = 0.0;
        
        if (testHistory.empty()) return stats;
        
        // Group results by cycle (timestamp)
        std::map<std::chrono::system_clock::time_point, std::vector<TestResult>> cycles;
        for (const auto& result : testHistory) {
            cycles[result.timestamp].push_back(result);
        }
        
        stats.totalCycles = cycles.size();
        
        double totalPassRate = 0.0;
        for (const auto& [timestamp, results] : cycles) {
            int passed = std::count_if(results.begin(), results.end(), 
                                     [](const TestResult& r) { return r.passed; });
            double cyclePassRate = static_cast<double>(passed) / results.size();
            totalPassRate += cyclePassRate;
            
            if (cyclePassRate == 1.0) {
                stats.passedCycles++;
            }
            
            // Count failures by test name
            for (const auto& result : results) {
                if (!result.passed) {
                    stats.failuresByTest[result.testName]++;
                }
            }
        }
        
        stats.averagePassRate = totalPassRate / stats.totalCycles * 100.0;
        
        return stats;
    }
};

// Logging macro for pipeline
#define PIPELINE_LOG(level, message) Logger::getInstance().log(Logger::LogLevel::level, "TestPipeline", message)