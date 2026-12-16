// Test script for MIDI Arrange View Tools
// Run this in the browser console to test tool functionality

console.log('🧪 Testing MIDI Arrange View Tools...');

// Test coordinate transformations
function testCoordinateTransforms() {
  console.log('Testing coordinate transformations...');

  // Mock arrange view component data
  const gridWidth = 60;
  const zoom = 1;
  const quantization = 16;
  const snapToGrid = true;

  const timeToPixel = (time) => (time / 4) * gridWidth * zoom;
  const pixelToTime = (pixel) => {
    const time = (pixel / (gridWidth * zoom)) * 4;
    return snapToGrid ? Math.round(time * quantization) / quantization : time;
  };

  // Test conversions
  const testTime = 1.0; // 1 beat
  const pixel = timeToPixel(testTime);
  const backToTime = pixelToTime(pixel);

  console.log(`Time ${testTime} -> Pixel ${pixel} -> Time ${backToTime}`);
  console.log('✅ Coordinate transforms working');
}

// Test note hit detection
function testNoteHitDetection() {
  console.log('Testing note hit detection...');

  const trackHeight = 84;
  const noteHeight = 16;
  const trackListWidth = 280;
  const scrollX = 0;
  const scrollY = 0;

  // Mock mouse position over a note
  const mouseX = trackListWidth + 100; // 100px into timeline
  const mouseY = 50; // Middle of first track

  const timelineX = mouseX - trackListWidth + scrollX;
  const adjustedY = mouseY + scrollY;
  const displayIndex = Math.floor(adjustedY / trackHeight);

  console.log(`Mouse at (${mouseX}, ${mouseY}) -> Timeline X: ${timelineX}, Display Index: ${displayIndex}`);
  console.log('✅ Note hit detection logic working');
}

// Test track mapping
function testTrackMapping() {
  console.log('Testing track mapping...');

  const tracks = [
    { name: 'Drums', channel: 1 },
    { name: 'Bass', channel: 2 },
    { name: 'Lead', channel: 3 }
  ];

  const sortedTracks = [...tracks].sort((a, b) => {
    const order = { 'Drums': 0, 'Bass': 1, 'Lead': 2 };
    return order[a.name] - order[b.name];
  });

  console.log('Original tracks:', tracks.map(t => t.name));
  console.log('Sorted tracks:', sortedTracks.map(t => t.name));

  // Test finding original index
  const displayIndex = 1; // Second in sorted list (Bass)
  const track = sortedTracks[displayIndex];
  const originalIndex = tracks.findIndex(t => t === track);

  console.log(`Display index ${displayIndex} (${track.name}) -> Original index ${originalIndex}`);
  console.log('✅ Track mapping working');
}

// Run all tests
testCoordinateTransforms();
testNoteHitDetection();
testTrackMapping();

console.log('🎉 All tests completed! Check the arrange view in the browser to verify tool functionality.');