#pragma once

#include <JuceHeader.h>
#include <mutex>

namespace DSGNRG::Core
{

/**
 * STUDIO-PRO-002: Unified Per-Project Working Folder Manager.
 *
 * Ensures every NeuroMod project lives inside a single self-contained directory:
 *   <ProjectRoot>/
 *     Project.tracktionedit   (Tracktion Engine v3 session)
 *     Project.neuromod        (Unified DAW metadata)
 *     Samples/                (Imported one-shots & break loops)
 *     Audio/                  (Recorded & imported audio tracks/clips)
 *     MIDI/                   (Exported & imported .mid files)
 *     Bounces/                (Track / Clip / Region bounces & frozen stems)
 *     Renders/                (Master WAV & discrete stem exports)
 *     Templates/              (Channel Strip & Track templates: .nmstrip.json)
 */
class ProjectWorkspaceManager
{
public:
    ProjectWorkspaceManager()
    {
        auto docs = juce::File::getSpecialLocation(juce::File::userDocumentsDirectory);
        auto defaultRoot = docs.getChildFile("NeuroMod Projects").getChildFile("Default_Session");
        setProjectFolder(defaultRoot);
    }

    bool setProjectFolder(const juce::File& folder)
    {
        if (folder == juce::File())
            return false;

        const std::lock_guard<std::mutex> lock(mutex);
        rootDir = folder;
        ensureSubdirectoriesLocked();
        return rootDir.isDirectory();
    }

    bool createProject(const juce::String& projectName, const juce::File& parentDir = juce::File())
    {
        const juce::String cleanName = juce::File::createLegalFileName(projectName.trim()).isEmpty()
            ? juce::String("Untitled_Project")
            : juce::File::createLegalFileName(projectName.trim());

        const juce::File base = parentDir.isDirectory()
            ? parentDir
            : juce::File::getSpecialLocation(juce::File::userDocumentsDirectory).getChildFile("NeuroMod Projects");
        base.createDirectory();
        return setProjectFolder(base.getChildFile(cleanName));
    }

    juce::File getRootDir() const { const std::lock_guard<std::mutex> l(mutex); return rootDir; }
    juce::String getProjectName() const { const std::lock_guard<std::mutex> l(mutex); return rootDir.getFileName(); }
    juce::File getTracktionEditFile() const { const std::lock_guard<std::mutex> l(mutex); return rootDir.getChildFile("Project.tracktionedit"); }
    juce::File getNeuroModBundleFile() const { const std::lock_guard<std::mutex> l(mutex); return rootDir.getChildFile("Project.neuromod"); }
    juce::File getSamplesDir() const { const std::lock_guard<std::mutex> l(mutex); return rootDir.getChildFile("Samples"); }
    juce::File getAudioDir() const { const std::lock_guard<std::mutex> l(mutex); return rootDir.getChildFile("Audio"); }
    juce::File getMidiDir() const { const std::lock_guard<std::mutex> l(mutex); return rootDir.getChildFile("MIDI"); }
    juce::File getBouncesDir() const { const std::lock_guard<std::mutex> l(mutex); return rootDir.getChildFile("Bounces"); }
    juce::File getRendersDir() const { const std::lock_guard<std::mutex> l(mutex); return rootDir.getChildFile("Renders"); }
    juce::File getTemplatesDir() const { const std::lock_guard<std::mutex> l(mutex); return rootDir.getChildFile("Templates"); }

    static juce::File getGlobalTemplatesDir()
    {
        auto dir = juce::File::getSpecialLocation(juce::File::userApplicationDataDirectory)
                       .getChildFile("NeuroMod")
                       .getChildFile("Templates");
        dir.createDirectory();
        return dir;
    }

    /**
     * Copies an external audio/sample file into <ProjectRoot>/Audio/ (or Samples/) for 100% portable projects.
     * If the file is already inside the project folder, returns it unchanged.
     */
    juce::File copyIntoWorkspace(const juce::File& sourceFile, bool isSample = false) const
    {
        if (!sourceFile.existsAsFile())
            return sourceFile;

        const std::lock_guard<std::mutex> lock(mutex);
        if (sourceFile.isAChildOf(rootDir))
            return sourceFile;

        const juce::File targetDir = isSample ? rootDir.getChildFile("Samples") : rootDir.getChildFile("Audio");
        targetDir.createDirectory();

        juce::File dest = targetDir.getChildFile(sourceFile.getFileName());
        if (dest.existsAsFile() && dest.getSize() == sourceFile.getSize())
            return dest;
        if (dest.existsAsFile())
            dest = targetDir.getNonexistentChildFile(sourceFile.getFileNameWithoutExtension(), sourceFile.getFileExtension());

        if (sourceFile.copyFileTo(dest))
            return dest;
        return sourceFile;
    }

    juce::var toJson() const
    {
        const std::lock_guard<std::mutex> lock(mutex);
        auto* o = new juce::DynamicObject();
        o->setProperty("projectName", rootDir.getFileName());
        o->setProperty("rootDir", rootDir.getFullPathName());
        o->setProperty("editFile", rootDir.getChildFile("Project.tracktionedit").getFullPathName());
        o->setProperty("samplesDir", rootDir.getChildFile("Samples").getFullPathName());
        o->setProperty("audioDir", rootDir.getChildFile("Audio").getFullPathName());
        o->setProperty("midiDir", rootDir.getChildFile("MIDI").getFullPathName());
        o->setProperty("bouncesDir", rootDir.getChildFile("Bounces").getFullPathName());
        o->setProperty("rendersDir", rootDir.getChildFile("Renders").getFullPathName());
        o->setProperty("templatesDir", rootDir.getChildFile("Templates").getFullPathName());
        return juce::var(o);
    }

private:
    void ensureSubdirectoriesLocked()
    {
        rootDir.createDirectory();
        rootDir.getChildFile("Samples").createDirectory();
        rootDir.getChildFile("Audio").createDirectory();
        rootDir.getChildFile("MIDI").createDirectory();
        rootDir.getChildFile("Bounces").createDirectory();
        rootDir.getChildFile("Renders").createDirectory();
        rootDir.getChildFile("Templates").createDirectory();
    }

    mutable std::mutex mutex;
    juce::File rootDir;
};

} // namespace DSGNRG::Core
