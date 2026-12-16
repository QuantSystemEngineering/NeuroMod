#pragma once
#include <string>
#include <fstream>
#include <mutex>
#include <chrono>
#include <memory>
#include <queue>
#include <thread>
#include <condition_variable>
#include <atomic>

/**
 * Comprehensive logging system for the DSGNRG DNB MIDI Composer
 * Supports multiple log levels, async logging, and performance monitoring
 */
class Logger {
public:
    enum class LogLevel {
        DEBUG = 0,
        INFO = 1,
        WARNING = 2,
        ERROR = 3,
        CRITICAL = 4
    };
    
    struct LogEntry {
        LogLevel level;
        std::string module;
        std::string message;
        std::chrono::system_clock::time_point timestamp;
        std::thread::id threadId;
        
        LogEntry(LogLevel lvl, const std::string& mod, const std::string& msg)
            : level(lvl), module(mod), message(msg), 
              timestamp(std::chrono::system_clock::now()),
              threadId(std::this_thread::get_id()) {}
    };
    
    // Singleton instance
    static Logger& getInstance() {
        static Logger instance;
        return instance;
    }
    
    // Initialize logging system
    void initialize(const std::string& logFile = "logs/dsgnrg_composer.log") {
        std::lock_guard<std::mutex> lock(mutex_);
        
        logFile_ = logFile;
        
        // Create logs directory if it doesn't exist
        std::filesystem::create_directories(std::filesystem::path(logFile_).parent_path());
        
        // Start async logging thread
        stopLogging_ = false;
        loggingThread_ = std::thread(&Logger::loggingWorker, this);
        
        log(LogLevel::INFO, "Logger", "Logging system initialized: " + logFile_);
    }
    
    // Shutdown logging system
    void shutdown() {
        log(LogLevel::INFO, "Logger", "Shutting down logging system");
        
        stopLogging_ = true;
        condition_.notify_all();
        
        if (loggingThread_.joinable()) {
            loggingThread_.join();
        }
    }
    
    // Set minimum log level
    void setLogLevel(LogLevel level) {
        minLogLevel_ = level;
    }
    
    // Main logging function
    void log(LogLevel level, const std::string& module, const std::string& message) {
        if (level < minLogLevel_) {
            return;
        }
        
        // Create log entry
        auto entry = std::make_shared<LogEntry>(level, module, message);
        
        // Add to queue for async processing
        {
            std::lock_guard<std::mutex> lock(queueMutex_);
            logQueue_.push(entry);
        }
        condition_.notify_one();
        
        // Also output to console for immediate feedback
        if (consoleOutput_) {
            std::cout << formatLogEntry(*entry) << std::endl;
        }
    }
    
    // Convenience methods
    void debug(const std::string& module, const std::string& message) {
        log(LogLevel::DEBUG, module, message);
    }
    
    void info(const std::string& module, const std::string& message) {
        log(LogLevel::INFO, module, message);
    }
    
    void warning(const std::string& module, const std::string& message) {
        log(LogLevel::WARNING, module, message);
    }
    
    void error(const std::string& module, const std::string& message) {
        log(LogLevel::ERROR, module, message);
    }
    
    void critical(const std::string& module, const std::string& message) {
        log(LogLevel::CRITICAL, module, message);
    }
    
    // Performance monitoring
    class PerformanceTimer {
    private:
        std::string module_;
        std::string operation_;
        std::chrono::high_resolution_clock::time_point startTime_;
        Logger& logger_;
        
    public:
        PerformanceTimer(const std::string& module, const std::string& operation)
            : module_(module), operation_(operation), logger_(Logger::getInstance()) {
            startTime_ = std::chrono::high_resolution_clock::now();
            logger_.debug(module_, "Starting operation: " + operation_);
        }
        
        ~PerformanceTimer() {
            auto endTime = std::chrono::high_resolution_clock::now();
            auto duration = std::chrono::duration_cast<std::chrono::microseconds>(endTime - startTime_);
            
            logger_.debug(module_, "Completed operation: " + operation_ + 
                         " in " + std::to_string(duration.count()) + "μs");
        }
    };
    
    // Create performance timer
    std::unique_ptr<PerformanceTimer> createTimer(const std::string& module, const std::string& operation) {
        return std::make_unique<PerformanceTimer>(module, operation);
    }
    
    // Configuration
    void setConsoleOutput(bool enable) { consoleOutput_ = enable; }
    void setMaxFileSize(size_t maxSize) { maxFileSize_ = maxSize; }
    void setMaxLogEntries(size_t maxEntries) { maxLogEntries_ = maxEntries; }
    
    // Statistics
    size_t getTotalLogEntries() const { return totalEntries_; }
    size_t getQueueSize() const {
        std::lock_guard<std::mutex> lock(queueMutex_);
        return logQueue_.size();
    }
    
private:
    Logger() : minLogLevel_(LogLevel::INFO), consoleOutput_(true), 
               maxFileSize_(10 * 1024 * 1024), maxLogEntries_(100000),
               stopLogging_(false), totalEntries_(0) {}
    
    ~Logger() {
        shutdown();
    }
    
    // Format log entry for output
    std::string formatLogEntry(const LogEntry& entry) {
        auto time_t = std::chrono::system_clock::to_time_t(entry.timestamp);
        auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(
            entry.timestamp.time_since_epoch()) % 1000;
        
        std::stringstream ss;
        ss << "[" << std::put_time(std::localtime(&time_t), "%Y-%m-%d %H:%M:%S");
        ss << "." << std::setfill('0') << std::setw(3) << ms.count() << "] ";
        ss << "[" << logLevelToString(entry.level) << "] ";
        ss << "[" << entry.module << "] ";
        ss << "[Thread:" << entry.threadId << "] ";
        ss << entry.message;
        
        return ss.str();
    }
    
    // Convert log level to string
    std::string logLevelToString(LogLevel level) {
        switch (level) {
            case LogLevel::DEBUG:    return "DEBUG";
            case LogLevel::INFO:     return "INFO ";
            case LogLevel::WARNING:  return "WARN ";
            case LogLevel::ERROR:    return "ERROR";
            case LogLevel::CRITICAL: return "CRIT ";
            default:                 return "UNKNOWN";
        }
    }
    
    // Async logging worker thread
    void loggingWorker() {
        std::ofstream logFile(logFile_, std::ios::app);
        
        while (!stopLogging_ || !logQueue_.empty()) {
            std::unique_lock<std::mutex> lock(queueMutex_);
            
            condition_.wait(lock, [this] { return !logQueue_.empty() || stopLogging_; });
            
            while (!logQueue_.empty()) {
                auto entry = logQueue_.front();
                logQueue_.pop();
                lock.unlock();
                
                // Write to file
                if (logFile.is_open()) {
                    logFile << formatLogEntry(*entry) << std::endl;
                    logFile.flush();
                }
                
                totalEntries_++;
                
                // Check file size rotation
                checkFileRotation();
                
                lock.lock();
            }
        }
        
        logFile.close();
    }
    
    // Check if log file needs rotation
    void checkFileRotation() {
        if (std::filesystem::exists(logFile_)) {
            auto fileSize = std::filesystem::file_size(logFile_);
            if (fileSize > maxFileSize_) {
                rotateLogFile();
            }
        }
    }
    
    // Rotate log file
    void rotateLogFile() {
        std::string backupFile = logFile_ + ".1";
        
        // Remove old backup if exists
        if (std::filesystem::exists(backupFile)) {
            std::filesystem::remove(backupFile);
        }
        
        // Rename current log to backup
        std::filesystem::rename(logFile_, backupFile);
        
        log(LogLevel::INFO, "Logger", "Log file rotated: " + backupFile);
    }
    
    // Member variables
    std::string logFile_;
    LogLevel minLogLevel_;
    bool consoleOutput_;
    size_t maxFileSize_;
    size_t maxLogEntries_;
    
    mutable std::mutex mutex_;
    mutable std::mutex queueMutex_;
    std::condition_variable condition_;
    std::queue<std::shared_ptr<LogEntry>> logQueue_;
    std::thread loggingThread_;
    std::atomic<bool> stopLogging_;
    std::atomic<size_t> totalEntries_;
};

// Convenience macros for logging
#define LOG_DEBUG(module, message) Logger::getInstance().debug(module, message)
#define LOG_INFO(module, message) Logger::getInstance().info(module, message)
#define LOG_WARNING(module, message) Logger::getInstance().warning(module, message)
#define LOG_ERROR(module, message) Logger::getInstance().error(module, message)
#define LOG_CRITICAL(module, message) Logger::getInstance().critical(module, message)

// Performance monitoring macro
#define PERF_TIMER(module, operation) \
    auto timer = Logger::getInstance().createTimer(module, operation)

// Module-specific logging macros
#define COMPOSER_LOG(level, message) LOG_##level("ComposerModule", message)
#define AI_LOG(level, message) LOG_##level("AIModule", message)
#define REAPER_LOG(level, message) LOG_##level("ReaperModule", message)
#define UI_LOG(level, message) LOG_##level("UIModule", message)
#define MODULE_MANAGER_LOG(level, message) LOG_##level("ModuleManager", message)