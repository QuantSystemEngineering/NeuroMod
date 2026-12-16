#include "UIModule.h"

namespace DSGNRG {
namespace Modules {

UIModule::UIModule()
    : Core::ModuleBase("ui", "UI Module", "2.0.0")
{
}

UIModule::~UIModule() = default;

std::unique_ptr<juce::Component> UIModule::createEditor()
{
    return nullptr;
}

void UIModule::destroyEditor()
{
    editor.reset();
}

void UIModule::updateUIFromState()
{
}

void UIModule::updateStateFromUI()
{
}

void UIModule::onParameterChanged(const std::string& paramId, float value)
{
    parameterValues[paramId] = value;
}

void UIModule::onUIEvent(const std::string& /*eventType*/, const juce::var& /*data*/)
{
}

void UIModule::setVisualizationData(const std::vector<float>& data)
{
    visualizationData = data;
}

void UIModule::updatePatternDisplay(const juce::MidiBuffer& /*pattern*/)
{
}

void UIModule::setConnectionStatus(const std::string& module, bool connected)
{
    connectionStatus[module] = connected;
}

void UIModule::showNotification(const std::string& /*message*/, int /*duration*/)
{
}

std::vector<std::string> UIModule::getDependencies() const
{
    return {};
}

bool UIModule::onInitialize()
{
    return true;
}

void UIModule::onShutdown()
{
    destroyEditor();
}

void UIModule::onConfigure(const juce::var& /*config*/)
{
}

void UIModule::onSaveState(juce::MemoryOutputStream& /*stream*/) const
{
}

void UIModule::onLoadState(juce::MemoryInputStream& /*stream*/)
{
}

} // namespace Modules
} // namespace DSGNRG
