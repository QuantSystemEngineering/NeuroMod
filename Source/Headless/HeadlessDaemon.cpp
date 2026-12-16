#include "HeadlessDaemon.h"
#include <iostream>
#include <vector>

namespace DSGNRG::Headless
{

HeadlessDaemon::HeadlessDaemon(dsgnrg_engine_t* engineInstance)
    : engine(engineInstance)
{
}

HeadlessDaemon::~HeadlessDaemon()
{
    requestStop();
}

std::string HeadlessDaemon::makeSuccessResponse(const juce::var& id, const juce::var& result)
{
    juce::DynamicObject::Ptr resp = new juce::DynamicObject();
    resp->setProperty("jsonrpc", "2.0");
    resp->setProperty("id", id);
    resp->setProperty("result", result);
    return juce::JSON::toString(juce::var(resp.get()), true).toStdString();
}

std::string HeadlessDaemon::makeErrorResponse(const juce::var& id, int code, const std::string& message)
{
    juce::DynamicObject::Ptr err = new juce::DynamicObject();
    err->setProperty("code", code);
    err->setProperty("message", juce::String(message));

    juce::DynamicObject::Ptr resp = new juce::DynamicObject();
    resp->setProperty("jsonrpc", "2.0");
    resp->setProperty("id", id);
    resp->setProperty("error", juce::var(err.get()));
    return juce::JSON::toString(juce::var(resp.get()), true).toStdString();
}

std::string HeadlessDaemon::handleRequestLine(const std::string& requestLine)
{
    if (engine == nullptr)
        return makeErrorResponse(juce::var(), -32603, "Headless engine instance is null");

    juce::var parsed;
    auto parseRes = juce::JSON::parse(juce::String::fromUTF8(requestLine.c_str()), parsed);
    if (parseRes.failed() || !parsed.isObject())
        return makeErrorResponse(juce::var(), -32700, "Parse error: invalid JSON");

    auto* reqObj = parsed.getDynamicObject();
    const juce::var id = reqObj->hasProperty("id") ? reqObj->getProperty("id") : juce::var();
    const std::string method = reqObj->getProperty("method").toString().toStdString();
    const juce::var paramsVar = reqObj->getProperty("params");
    auto* paramsObj = paramsVar.getDynamicObject();

    if (method.empty())
        return makeErrorResponse(id, -32600, "Invalid Request: missing 'method'");

    if (method == "engine.ping")
    {
        juce::DynamicObject::Ptr res = new juce::DynamicObject();
        res->setProperty("pong", true);
        res->setProperty("version", "2.0.0");
        res->setProperty("headless", true);
        return makeSuccessResponse(id, juce::var(res.get()));
    }

    if (method == "engine.status")
    {
        char buf[4096] = {};
        if (dsgnrg_engine_get_status_json(engine, buf, sizeof(buf)) == DSGNRG_OK)
        {
            juce::var statusVar;
            if (juce::JSON::parse(juce::String::fromUTF8(buf), statusVar).wasOk())
                return makeSuccessResponse(id, statusVar);
        }
        return makeErrorResponse(id, -32603, "Failed to read engine status");
    }

    if (method == "engine.setParameter")
    {
        if (!paramsObj || !paramsObj->hasProperty("paramId") || !paramsObj->hasProperty("value"))
            return makeErrorResponse(id, -32602, "Expected params: { paramId, value }");

        const std::string paramId = paramsObj->getProperty("paramId").toString().toStdString();
        const float value = static_cast<float>(static_cast<double>(paramsObj->getProperty("value")));
        const auto st = dsgnrg_engine_set_parameter(engine, paramId.c_str(), value);
        if (st != DSGNRG_OK)
            return makeErrorResponse(id, -32602, dsgnrg_status_to_string(st));

        juce::DynamicObject::Ptr res = new juce::DynamicObject();
        res->setProperty("ok", true);
        res->setProperty("paramId", juce::String(paramId));
        res->setProperty("value", static_cast<double>(dsgnrg_engine_get_parameter(engine, paramId.c_str())));
        return makeSuccessResponse(id, juce::var(res.get()));
    }

    if (method == "engine.getParameter")
    {
        if (!paramsObj || !paramsObj->hasProperty("paramId"))
            return makeErrorResponse(id, -32602, "Expected params: { paramId }");

        const std::string paramId = paramsObj->getProperty("paramId").toString().toStdString();
        juce::DynamicObject::Ptr res = new juce::DynamicObject();
        res->setProperty("paramId", juce::String(paramId));
        res->setProperty("value", static_cast<double>(dsgnrg_engine_get_parameter(engine, paramId.c_str())));
        return makeSuccessResponse(id, juce::var(res.get()));
    }

    if (method == "engine.setGenre")
    {
        if (!paramsObj || !paramsObj->hasProperty("genre"))
            return makeErrorResponse(id, -32602, "Expected params: { genre }");

        const std::string genre = paramsObj->getProperty("genre").toString().toStdString();
        const auto st = dsgnrg_engine_set_genre(engine, genre.c_str());
        if (st != DSGNRG_OK)
            return makeErrorResponse(id, -32602, dsgnrg_status_to_string(st));

        juce::DynamicObject::Ptr res = new juce::DynamicObject();
        res->setProperty("ok", true);
        res->setProperty("genre", juce::String(genre));
        return makeSuccessResponse(id, juce::var(res.get()));
    }

    if (method == "engine.setTransport")
    {
        if (!paramsObj)
            return makeErrorResponse(id, -32602, "Expected transport params object");

        if (paramsObj->hasProperty("bpm"))
            dsgnrg_engine_set_bpm(engine, static_cast<double>(paramsObj->getProperty("bpm")));
        if (paramsObj->hasProperty("seekSample"))
            dsgnrg_engine_seek(engine, static_cast<int64_t>(static_cast<double>(paramsObj->getProperty("seekSample"))));

        if (paramsObj->hasProperty("action"))
        {
            const std::string act = paramsObj->getProperty("action").toString().toLowerCase().toStdString();
            if (act == "play")       dsgnrg_engine_play(engine);
            else if (act == "pause") dsgnrg_engine_pause(engine);
            else if (act == "stop")  dsgnrg_engine_stop(engine);
        }

        juce::DynamicObject::Ptr res = new juce::DynamicObject();
        res->setProperty("isPlaying", dsgnrg_engine_is_playing(engine) != 0);
        res->setProperty("bpm", dsgnrg_engine_get_bpm(engine));
        res->setProperty("positionSamples", static_cast<double>(dsgnrg_engine_get_position(engine)));
        return makeSuccessResponse(id, juce::var(res.get()));
    }

    if (method == "engine.generate")
    {
        if (paramsObj)
        {
            if (paramsObj->hasProperty("genre"))
                dsgnrg_engine_set_genre(engine, paramsObj->getProperty("genre").toString().toStdString().c_str());
            if (paramsObj->hasProperty("bpm"))
                dsgnrg_engine_set_bpm(engine, static_cast<double>(paramsObj->getProperty("bpm")));
            if (paramsObj->hasProperty("complexity"))
                dsgnrg_engine_set_parameter(engine, "complexity", static_cast<float>(static_cast<double>(paramsObj->getProperty("complexity"))));
            if (paramsObj->hasProperty("rootKey"))
                dsgnrg_engine_set_parameter(engine, "rootKey", static_cast<float>(static_cast<double>(paramsObj->getProperty("rootKey"))));
        }

        const auto st = dsgnrg_engine_trigger_composition(engine);
        if (st != DSGNRG_OK)
            return makeErrorResponse(id, -32603, dsgnrg_status_to_string(st));

        juce::DynamicObject::Ptr res = new juce::DynamicObject();
        res->setProperty("ok", true);
        res->setProperty("bpm", dsgnrg_engine_get_bpm(engine));
        return makeSuccessResponse(id, juce::var(res.get()));
    }

    if (method == "engine.loadProjectFile")
    {
        if (!paramsObj || !paramsObj->hasProperty("filepath"))
            return makeErrorResponse(id, -32602, "Expected params: { filepath }");

        const auto st = dsgnrg_engine_load_project_file(engine, paramsObj->getProperty("filepath").toString().toStdString().c_str());
        if (st != DSGNRG_OK)
            return makeErrorResponse(id, -32000, dsgnrg_status_to_string(st));

        return makeSuccessResponse(id, juce::var(true));
    }

    if (method == "engine.loadProjectJson")
    {
        if (!paramsObj || !paramsObj->hasProperty("tracks"))
            return makeErrorResponse(id, -32602, "Expected params: { tracks }");

        const std::string jsonStr = juce::JSON::toString(paramsObj->getProperty("tracks"), true).toStdString();
        const auto st = dsgnrg_engine_load_project_json(engine, jsonStr.c_str());
        if (st != DSGNRG_OK)
            return makeErrorResponse(id, -32000, dsgnrg_status_to_string(st));

        return makeSuccessResponse(id, juce::var(true));
    }

    if (method == "engine.loadBreakFile")
    {
        if (!paramsObj || !paramsObj->hasProperty("filepath"))
            return makeErrorResponse(id, -32602, "Expected params: { filepath }");

        const auto st = dsgnrg_engine_load_break_file(engine, paramsObj->getProperty("filepath").toString().toStdString().c_str());
        if (st != DSGNRG_OK)
            return makeErrorResponse(id, -32000, dsgnrg_status_to_string(st));

        return makeSuccessResponse(id, juce::var(true));
    }

    if (method == "engine.exportMidi")
    {
        if (!paramsObj || !paramsObj->hasProperty("outputPath"))
            return makeErrorResponse(id, -32602, "Expected params: { outputPath, bars? }");

        const std::string outPath = paramsObj->getProperty("outputPath").toString().toStdString();
        const int bars = paramsObj->hasProperty("bars") ? static_cast<int>(paramsObj->getProperty("bars")) : 4;
        const auto st = dsgnrg_engine_export_midi(engine, outPath.c_str(), bars);
        if (st != DSGNRG_OK)
            return makeErrorResponse(id, -32000, dsgnrg_status_to_string(st));

        juce::DynamicObject::Ptr res = new juce::DynamicObject();
        res->setProperty("ok", true);
        res->setProperty("outputPath", juce::String(outPath));
        return makeSuccessResponse(id, juce::var(res.get()));
    }

    if (method == "engine.exportWav")
    {
        if (!paramsObj || !paramsObj->hasProperty("outputPath"))
            return makeErrorResponse(id, -32602, "Expected params: { outputPath, bars?, sampleRate?, bitDepth? }");

        const std::string outPath = paramsObj->getProperty("outputPath").toString().toStdString();
        const double sr = paramsObj->hasProperty("sampleRate") ? static_cast<double>(paramsObj->getProperty("sampleRate")) : 44100.0;
        const int bd = paramsObj->hasProperty("bitDepth") ? static_cast<int>(paramsObj->getProperty("bitDepth")) : 24;
        const int bars = paramsObj->hasProperty("bars") ? static_cast<int>(paramsObj->getProperty("bars")) : 4;
        const double bpm = dsgnrg_engine_get_bpm(engine);
        const int64_t numSamples = static_cast<int64_t>((bars * 4.0 * (60.0 / bpm)) * sr);

        const auto st = dsgnrg_engine_export_wav(engine, outPath.c_str(), sr, bd, numSamples, nullptr, nullptr);
        if (st != DSGNRG_OK)
            return makeErrorResponse(id, -32000, dsgnrg_status_to_string(st));

        juce::DynamicObject::Ptr res = new juce::DynamicObject();
        res->setProperty("ok", true);
        res->setProperty("outputPath", juce::String(outPath));
        res->setProperty("samples", static_cast<double>(numSamples));
        return makeSuccessResponse(id, juce::var(res.get()));
    }

    if (method == "engine.exportStems")
    {
        if (!paramsObj || !paramsObj->hasProperty("outputDir"))
            return makeErrorResponse(id, -32602, "Expected params: { outputDir, bars?, sampleRate?, bitDepth? }");

        const std::string outDir = paramsObj->getProperty("outputDir").toString().toStdString();
        const double sr = paramsObj->hasProperty("sampleRate") ? static_cast<double>(paramsObj->getProperty("sampleRate")) : 44100.0;
        const int bd = paramsObj->hasProperty("bitDepth") ? static_cast<int>(paramsObj->getProperty("bitDepth")) : 24;
        const int bars = paramsObj->hasProperty("bars") ? static_cast<int>(paramsObj->getProperty("bars")) : 4;
        const double bpm = dsgnrg_engine_get_bpm(engine);
        const int64_t numSamples = static_cast<int64_t>((bars * 4.0 * (60.0 / bpm)) * sr);

        const auto st = dsgnrg_engine_export_stems(engine, outDir.c_str(), sr, bd, numSamples, nullptr, nullptr);
        if (st != DSGNRG_OK)
            return makeErrorResponse(id, -32000, dsgnrg_status_to_string(st));

        juce::DynamicObject::Ptr res = new juce::DynamicObject();
        res->setProperty("ok", true);
        res->setProperty("outputDir", juce::String(outDir));
        return makeSuccessResponse(id, juce::var(res.get()));
    }

    if (method == "engine.shutdown")
    {
        requestStop();
        juce::DynamicObject::Ptr res = new juce::DynamicObject();
        res->setProperty("shuttingDown", true);
        return makeSuccessResponse(id, juce::var(res.get()));
    }

    return makeErrorResponse(id, -32601, "Method not found: " + method);
}

int HeadlessDaemon::runStdioLoop()
{
    stopRequested.store(false, std::memory_order_release);
    std::string line;
    while (!isStopRequested() && std::getline(std::cin, line))
    {
        if (line.empty())
            continue;
        const std::string response = handleRequestLine(line);
        std::cout << response << "\n" << std::flush;
    }
    return 0;
}

int HeadlessDaemon::runTcpServer(const std::string& host, int port)
{
    stopRequested.store(false, std::memory_order_release);

    juce::StreamingSocket listener;
    if (!listener.createListener(port, juce::String(host)))
    {
        std::cerr << "Error: Could not bind NeuroMod Headless Daemon to " << host << ":" << port << "\n";
        return 1;
    }

    std::cout << ">>> NeuroMod Headless JSON-RPC Daemon listening on " << host << ":" << listener.getBoundPort() << "\n"
              << std::flush;

    while (!isStopRequested())
    {
        if (listener.waitUntilReady(true, 200) <= 0)
            continue;

        std::unique_ptr<juce::StreamingSocket> client(listener.waitForNextConnection());
        if (!client)
            continue;

        std::string readBuffer;
        char chunk[4096];

        while (!isStopRequested() && client->isConnected())
        {
            const int ready = client->waitUntilReady(true, 200);
            if (ready < 0)
                break;
            if (ready == 0)
                continue;

            const int bytesRead = client->read(chunk, sizeof(chunk), false);
            if (bytesRead <= 0)
                break;

            readBuffer.append(chunk, static_cast<size_t>(bytesRead));

            size_t newlinePos = std::string::npos;
            while ((newlinePos = readBuffer.find('\n')) != std::string::npos)
            {
                std::string line = readBuffer.substr(0, newlinePos);
                if (!line.empty() && line.back() == '\r')
                    line.pop_back();
                readBuffer.erase(0, newlinePos + 1);

                if (line.empty())
                    continue;

                std::string response = handleRequestLine(line);
                response.push_back('\n');
                client->write(response.data(), static_cast<int>(response.size()));
            }
        }

        client->close();
    }

    listener.close();
    std::cout << ">>> NeuroMod Headless Daemon stopped cleanly.\n";
    return 0;
}

} // namespace DSGNRG::Headless
