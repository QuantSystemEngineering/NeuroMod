const fs = require('fs');
const path = require('path');

const srcDist = path.resolve(__dirname, '..', 'dist');
const repoRoot = path.resolve(__dirname, '..', '..', '..');

const targets = [
  path.join(repoRoot, 'build', 'DSGNRGMidiComposer_artefacts', 'Debug', 'Standalone', 'dist'),
  path.join(repoRoot, 'build', 'DSGNRGMidiComposer_artefacts', 'Debug', 'VST3', 'dist'),
  path.join(repoRoot, 'build', 'DSGNRGMidiComposer_artefacts', 'Release', 'Standalone', 'dist'),
  path.join(repoRoot, 'build', 'DSGNRGMidiComposer_artefacts', 'Release', 'VST3', 'dist'),
  path.join(repoRoot, 'build_v3', 'NeuroModV3_Tracktion_artefacts', 'Debug', 'dist'),
  path.join(repoRoot, 'build_v3', 'NeuroModV3_Tracktion_artefacts', 'Release', 'dist'),
];

if (!fs.existsSync(srcDist)) {
  process.exit(0);
}

for (const dest of targets) {
  const parent = path.dirname(dest);
  if (fs.existsSync(parent)) {
    fs.rmSync(dest, { recursive: true, force: true });
    fs.cpSync(srcDist, dest, { recursive: true });
    console.log(`[sync-dist] Synced dist/ -> ${dest}`);
  }
}
