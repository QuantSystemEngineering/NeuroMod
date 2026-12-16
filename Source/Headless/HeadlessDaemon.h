#pragma once

#include <JuceHeader.h>
#include "dsgnrg_engine_c.h"
#include <atomic>
#include <string>

namespace DSGNRG::Headless
{

/**
 * Headless JSON-RPC 2.0 Server / Sidecar Daemon for NeuroMod Engine.
 *
 * Supports:
 * - TCP newline-delimited JSON-RPC (`runTcpServer(host, port)`) via `juce::StreamingSocket`
 * - STDIN/STDOUT JSON-RPC (`runStdioLoop()`) for ReaScript, Node, Python, and CI pipelines
 * - Direct in-process invocation (`handleRequestLine(jsonLine)`) for embedded hosts & unit tests
 *
 * Methods:
 *   engine.ping, engine.status, engine.setParameter, engine.getParameter,
 *   engine.setGenre, engine.setTransport, engine.generate,
 *   engine.loadProjectJson, engine.loadProjectFile, engine.loadBreakFile,
 *   engine.exportMidi, engine.exportWav, engine.exportStems, engine.shutdown
 */
class HeadlessDaemon
{
public:
    explicit HeadlessDaemon(dsgnrg_engine_t* engineInstance);
    ~HeadlessDaemon();

    /** Processes a single JSON-RPC 2.0 request line and returns a JSON-RPC 2.0 response string. */
    std::string handleRequestLine(const std::string& requestLine);

    /** Runs a blocking newline-delimited JSON-RPC server on host:port until engine.shutdown or stop(). */
    int runTcpServer(const std::string& host = "127.0.0.1", int port = 7890);

    /** Runs a blocking newline-delimited JSON-RPC loop over std::cin / std::cout. */
    int runStdioLoop();

    void requestStop() noexcept { stopRequested.store(true, std::memory_order_release); }
    bool isStopRequested() const noexcept { return stopRequested.load(std::memory_order_acquire); }

private:
    static std::string makeSuccessResponse(const juce::var& id, const juce::var& result);
    static std::string makeErrorResponse(const juce::var& id, int code, const std::string& message);

    dsgnrg_engine_t* engine = nullptr;
    std::atomic<bool> stopRequested{false};
};

} // namespace DSGNRG::Headless
