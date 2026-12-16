#pragma once

#include <JuceHeader.h>
#include <atomic>
#include <functional>
#include <memory>
#include <string>

namespace NeuroModV3
{

/**
 * NeuroModV3McpBridge — Secure localhost-only HTTP JSON-RPC 2.0 server inside NeuroMod v3.
 *
 * - Binds strictly to 127.0.0.1 (ports 17400..17410) so it is never exposed to the LAN.
 * - Requires a per-session random Bearer token written to %APPDATA%/NeuroMod v3/mcp_bridge.json.
 * - Dispatches every RPC handler onto the JUCE Message Thread via callSync so Tracktion Engine's
 *   ValueTree/Edit mutations are 100% thread-safe and never touch the RT audio thread.
 */
class NeuroModV3McpBridge : private juce::Thread
{
public:
    using RpcHandler = std::function<juce::var(const juce::String& method, const juce::var& params, juce::String& outError)>;

    explicit NeuroModV3McpBridge(RpcHandler handlerIn)
        : juce::Thread("NeuroModV3McpBridge"),
          handler(std::move(handlerIn))
    {
        generateToken();
    }

    ~NeuroModV3McpBridge() override
    {
        stop();
    }

    bool start(int preferredPort = 17400)
    {
        stop();
        serverSocket = std::make_unique<juce::StreamingSocket>();
        int bound = 0;
        for (int p = preferredPort; p <= preferredPort + 10; ++p)
        {
            if (serverSocket->createListener(p, "127.0.0.1"))
            {
                bound = p;
                break;
            }
        }
        if (bound == 0)
        {
            serverSocket.reset();
            return false;
        }
        boundPort.store(bound, std::memory_order_release);
        writeDiscoveryFile(bound);
        startThread(juce::Thread::Priority::background);
        return true;
    }

    void stop()
    {
        signalThreadShouldExit();
        if (serverSocket != nullptr)
            serverSocket->close();
        stopThread(1500);
        serverSocket.reset();
        boundPort.store(0, std::memory_order_release);
        deleteDiscoveryFile();
    }

    int getPort() const noexcept { return boundPort.load(std::memory_order_acquire); }
    bool isRunning() const noexcept { return getPort() > 0 && isThreadRunning(); }
    void setWritesEnabled(bool enabled) noexcept { writesEnabled.store(enabled, std::memory_order_release); }
    bool areWritesEnabled() const noexcept { return writesEnabled.load(std::memory_order_acquire); }

private:
    static juce::File getDiscoveryFile()
    {
        auto dir = juce::File::getSpecialLocation(juce::File::userApplicationDataDirectory)
                       .getChildFile("NeuroMod v3");
        dir.createDirectory();
        return dir.getChildFile("mcp_bridge.json");
    }

    void generateToken()
    {
        auto& rng = juce::Random::getSystemRandom();
        juce::String t;
        static constexpr char kHex[] = "0123456789abcdef";
        for (int i = 0; i < 32; ++i)
            t += kHex[rng.nextInt(16)];
        sessionToken = t;
    }

    void writeDiscoveryFile(int port) const
    {
        auto* obj = new juce::DynamicObject();
        obj->setProperty("port", port);
        obj->setProperty("token", sessionToken);
        obj->setProperty("version", "3.0.0");
        obj->setProperty("host", "127.0.0.1");
        obj->setProperty("timestamp", juce::Time::currentTimeMillis());
        const auto file = getDiscoveryFile();
        const auto tmp = file.getSiblingFile("mcp_bridge.json.tmp");
        tmp.replaceWithText(juce::JSON::toString(juce::var(obj), true), false, false, "\n");
        tmp.moveFileTo(file);
    }

    void deleteDiscoveryFile() const
    {
        const auto file = getDiscoveryFile();
        if (file.existsAsFile())
            file.deleteFile();
    }

    static bool isReadOnlyMethod(const juce::String& method)
    {
        return method == "v3.ping"
            || method == "v3.getSessionState"
            || method == "v3.getMidiNotes"
            || method == "v3.listPlugins"
            || method == "v3.getPluginParams"
            || method == "v3.looperGetState";
    }

    void sendHttpResponse(juce::StreamingSocket& client, int statusCode, const juce::String& statusText, const juce::String& jsonBody)
    {
        const auto bodyUtf8 = jsonBody.toRawUTF8();
        const int bodyLen = static_cast<int>(std::strlen(bodyUtf8));
        juce::String resp;
        resp << "HTTP/1.1 " << statusCode << " " << statusText << "\r\n"
             << "Content-Type: application/json; charset=utf-8\r\n"
             << "Content-Length: " << bodyLen << "\r\n"
             << "Connection: close\r\n\r\n";
        const auto headUtf8 = resp.toRawUTF8();
        client.write(headUtf8, static_cast<int>(std::strlen(headUtf8)));
        if (bodyLen > 0)
            client.write(bodyUtf8, bodyLen);
    }

    void handleClient(std::unique_ptr<juce::StreamingSocket> client)
    {
        if (!client || !client->isConnected())
            return;

        // Read HTTP request (headers + Content-Length body)
        std::string raw;
        raw.reserve(4096);
        char buf[4096];
        size_t headerEnd = std::string::npos;
        size_t contentLength = 0;
        const auto deadline = juce::Time::getMillisecondCounter() + 3000;

        while (!threadShouldExit() && juce::Time::getMillisecondCounter() < deadline)
        {
            const int ready = client->waitUntilReady(true, 100);
            if (ready < 0)
                return;
            if (ready == 0)
                continue;

            const int n = client->read(buf, sizeof(buf), false);
            if (n <= 0)
                break;
            raw.append(buf, static_cast<size_t>(n));
            if (raw.size() > 4 * 1024 * 1024)
            {
                sendHttpResponse(*client, 413, "Payload Too Large", R"({"error":"Payload exceeds 4MB limit"})");
                return;
            }

            if (headerEnd == std::string::npos)
            {
                headerEnd = raw.find("\r\n\r\n");
                if (headerEnd != std::string::npos)
                {
                    const juce::String headers(raw.substr(0, headerEnd));
                    juce::StringArray lines;
                    lines.addLines(headers);
                    for (const auto& line : lines)
                    {
                        if (line.startsWithIgnoreCase("Content-Length:"))
                            contentLength = static_cast<size_t>(std::max(0, line.fromFirstOccurrenceOf(":", false, false).trim().getIntValue()));
                    }
                }
            }

            if (headerEnd != std::string::npos && raw.size() >= headerEnd + 4 + contentLength)
                break;
        }

        if (headerEnd == std::string::npos)
            return;

        const juce::String headerStr(raw.substr(0, headerEnd));
        const juce::String bodyStr(raw.substr(headerEnd + 4, contentLength));

        // Verify Bearer token
        bool authorized = false;
        juce::StringArray lines;
        lines.addLines(headerStr);
        for (const auto& line : lines)
        {
            if (line.startsWithIgnoreCase("Authorization:"))
            {
                const auto val = line.fromFirstOccurrenceOf(":", false, false).trim();
                if (val == ("Bearer " + sessionToken))
                    authorized = true;
            }
        }
        if (!authorized)
        {
            sendHttpResponse(*client, 401, "Unauthorized", R"({"jsonrpc":"2.0","error":{"code":-32001,"message":"Invalid or missing Bearer token"}})");
            return;
        }

        // Parse JSON-RPC 2.0 request
        const juce::var parsed = juce::JSON::parse(bodyStr);
        auto* reqObj = parsed.getDynamicObject();
        if (reqObj == nullptr)
        {
            sendHttpResponse(*client, 400, "Bad Request", R"({"jsonrpc":"2.0","error":{"code":-32700,"message":"Invalid JSON"}})");
            return;
        }

        const juce::var reqId = reqObj->getProperty("id");
        const juce::String method = reqObj->getProperty("method").toString();
        const juce::var params = reqObj->getProperty("params");

        if (!areWritesEnabled() && !isReadOnlyMethod(method))
        {
            auto* errWrap = new juce::DynamicObject();
            errWrap->setProperty("jsonrpc", "2.0");
            errWrap->setProperty("id", reqId);
            auto* err = new juce::DynamicObject();
            err->setProperty("code", -32002);
            err->setProperty("message", "NeuroMod v3 MCP writes are currently paused in the DAW header.");
            errWrap->setProperty("error", juce::var(err));
            sendHttpResponse(*client, 200, "OK", juce::JSON::toString(juce::var(errWrap), false));
            return;
        }

        juce::var result;
        juce::String errMsg;
        if (handler)
        {
            if (juce::MessageManager::getInstanceWithoutCreating() != nullptr)
            {
                juce::MessageManager::callSync([&]() {
                    result = handler(method, params, errMsg);
                });
            }
            else
            {
                errMsg = "MessageManager unavailable";
            }
        }
        else
        {
            errMsg = "No RPC handler registered";
        }

        auto* respObj = new juce::DynamicObject();
        respObj->setProperty("jsonrpc", "2.0");
        respObj->setProperty("id", reqId);
        if (errMsg.isNotEmpty())
        {
            auto* err = new juce::DynamicObject();
            err->setProperty("code", -32603);
            err->setProperty("message", errMsg);
            respObj->setProperty("error", juce::var(err));
        }
        else
        {
            respObj->setProperty("result", result);
        }

        sendHttpResponse(*client, 200, "OK", juce::JSON::toString(juce::var(respObj), false));
    }

    void run() override
    {
        while (!threadShouldExit() && serverSocket != nullptr)
        {
            if (serverSocket->waitUntilReady(true, 150) > 0)
            {
                if (auto* rawClient = serverSocket->waitForNextConnection())
                {
                    std::unique_ptr<juce::StreamingSocket> client(rawClient);
                    handleClient(std::move(client));
                }
            }
        }
    }

    RpcHandler handler;
    std::unique_ptr<juce::StreamingSocket> serverSocket;
    juce::String sessionToken;
    std::atomic<int> boundPort{0};
    std::atomic<bool> writesEnabled{true};

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(NeuroModV3McpBridge)
};

} // namespace NeuroModV3
