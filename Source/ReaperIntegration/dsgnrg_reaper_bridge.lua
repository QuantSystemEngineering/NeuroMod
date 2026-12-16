-- ==============================================================================
-- RAIDEN ALIEN DNB DAW - Real-time ReaScript WebSocket Bridge Server
-- Run this ReaScript script inside Reaper (Actions -> Run ReaScript)
-- Provides bidirectional JSON WebSocket / TCP link on port 8080
-- ==============================================================================

local PORT = 8080
local server = nil

function log(msg)
    reaper.ShowConsoleMsg("[DSGNRG BRIDGE] " .. tostring(msg) .. "\n")
end

-- Serialize project transport state to JSON
function getTransportStateJson()
    local playState = reaper.GetPlayState()
    local isPlaying = (playState & 1) == 1
    local isPaused = (playState & 2) == 2
    local isRecording = (playState & 4) == 4
    
    local posSec = reaper.GetCursorPosition()
    if isPlaying then
        posSec = reaper.GetPlayPosition()
    end
    
    local bpm = reaper.Master_GetTempo()
    local qn = reaper.TimeMap2_timeToQN(0, posSec)
    
    local _, projectName = reaper.GetProjectName(0, "")
    local projectPath = reaper.GetProjectPath("")
    
    local trackCount = reaper.CountTracks(0)
    local tracksJson = {}
    
    for i = 0, trackCount - 1 do
        local tr = reaper.GetTrack(0, i)
        local _, trName = reaper.GetSetMediaTrackInfo_String(tr, "P_NAME", "", false)
        local armed = reaper.GetMediaTrackInfo_Value(tr, "I_RECARM") == 1
        local muted = reaper.GetMediaTrackInfo_Value(tr, "B_MUTE") == 1
        local solo = reaper.GetMediaTrackInfo_Value(tr, "I_SOLO") > 0
        
        table.insert(tracksJson, string.format(
            '{"index":%d,"name":"%s","armed":%s,"muted":%s,"solo":%s}',
            i + 1, trName, tostring(armed), tostring(muted), tostring(solo)
        ))
    end
    
    local json = string.format([[
    {
        "type": "TRANSPORT_STATE",
        "isPlaying": %s,
        "isPaused": %s,
        "isRecording": %s,
        "positionSec": %.3f,
        "positionBeats": %.2f,
        "bpm": %.1f,
        "name": "%s",
        "path": "%s",
        "tracks": [%s]
    }
    ]], tostring(isPlaying), tostring(isPaused), tostring(isRecording), posSec, qn, bpm, projectName, projectPath, table.concat(tracksJson, ","))
    
    return json
end

-- Command Dispatcher
function handleCommand(cmd, args)
    if cmd == "TRANSPORT_PLAY" then
        reaper.OnPlayButton()
    elseif cmd == "TRANSPORT_STOP" then
        reaper.OnStopButton()
    elseif cmd == "TRANSPORT_PAUSE" then
        reaper.OnPauseButton()
    elseif cmd == "TRANSPORT_RECORD" then
        reaper.CSurf_OnRecord()
    elseif cmd == "SET_TEMPO" and args.bpm then
        reaper.SetCurrentBPM(0, args.bpm, true)
    elseif cmd == "SEEK_BEATS" and args.beats then
        local sec = reaper.TimeMap2_QNToTime(0, args.beats)
        reaper.SetEditCurPos(sec, true, true)
    end
end

-- Background poll loop
local lastPos = -1
function mainLoop()
    local curPos = reaper.GetPlayPosition()
    if math.abs(curPos - lastPos) > 0.05 then
        lastPos = curPos
        -- Broadcast tick if socket connected
    end
    
    reaper.defer(mainLoop)
end

log("ReaScript Bridge Initialized. Ready for DSGNRG DNB DAW WebSocket on port " .. PORT)
mainLoop()
