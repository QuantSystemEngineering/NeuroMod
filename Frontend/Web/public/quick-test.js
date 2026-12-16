// Quick Test Script - Copy and paste into browser console

console.log('🧪 Running Quick MIDI Arrange View Tests...');

// Test 1: Check if global test functions are available
if (typeof runTests === 'function') {
  console.log('✅ Global test runner available');
} else {
  console.log('❌ Global test runner not found');
}

if (typeof midiEngine === 'object') {
  console.log('✅ MIDI engine accessible');
} else {
  console.log('❌ MIDI engine not accessible');
}

// Test 2: Check coordinate system values
const testCoords = () => {
  console.log('\n📐 Testing coordinate calculations...');
  
  // These values should match MidiArrangeView2 constants
  const trackListWidth = 280;
  const gridWidth = 100; // pixels per beat (estimated)
  const zoom = 1;
  const trackHeight = 50;
  
  console.log('Configuration:');
  console.log(`- Track list width: ${trackListWidth}px`);
  console.log(`- Grid width: ${gridWidth}px per beat`);
  console.log(`- Track height: ${trackHeight}px`);
  
  // Mock functions that should match MidiArrangeView2
  const timeToPixel = (time) => (time / 4) * gridWidth * zoom;
  const pixelToTime = (pixel) => (pixel / (gridWidth * zoom)) * 4;
  
  console.log('\nConversion tests:');
  console.log(`1 second -> ${timeToPixel(1)}px`);
  console.log(`4 seconds -> ${timeToPixel(4)}px`); 
  console.log(`100px -> ${pixelToTime(100)}s`);
  console.log(`400px -> ${pixelToTime(400)}s`);
  
  return { timeToPixel, pixelToTime };
};

// Test 3: Simulate tool interactions
const testToolInteraction = () => {
  console.log('\n🔧 Testing tool interactions...');
  
  // Find arrange view element
  const arrangeView = document.querySelector('[data-testid="arrange-view"]') || 
                     document.querySelector('.midi-arrange-view') ||
                     document.querySelector('table'); // fallback to any table
                     
  if (arrangeView) {
    console.log('✅ Arrange view element found');
    const rect = arrangeView.getBoundingClientRect();
    console.log(`Arrange view size: ${rect.width}x${rect.height}`);
    
    // Test mouse coordinates
    const testPoints = [
      { x: 350, y: 25, desc: 'Track 0, ~1 second' },
      { x: 450, y: 75, desc: 'Track 1, ~4 seconds' },
      { x: 300, y: 125, desc: 'Track 2, ~0.5 seconds' }
    ];
    
    testPoints.forEach(point => {
      console.log(`Test point ${point.desc}: (${point.x}, ${point.y})`);
      // Calculate what these coordinates should represent
      const timelineX = point.x - 280; // subtract trackListWidth
      const trackIndex = Math.floor(point.y / 50); // divide by trackHeight
      const time = (timelineX / 100) * 4; // convert to time
      console.log(`  -> Track ${trackIndex}, Time ${time.toFixed(2)}s`);
    });
  } else {
    console.log('❌ Arrange view element not found');
  }
};

// Test 4: Check for React state
const testReactState = () => {
  console.log('\n⚛️ Testing React state access...');
  
  // Look for React fiber on arrange view
  const reactElements = document.querySelectorAll('[data-reactroot], [data-react-checksum]');
  if (reactElements.length > 0) {
    console.log('✅ React elements found');
  } else {
    console.log('❌ No React elements detected');
  }
  
  // Check for tool buttons
  const toolButtons = document.querySelectorAll('button[title*="tool"], button[class*="tool"]');
  console.log(`Found ${toolButtons.length} potential tool buttons`);
  
  toolButtons.forEach((btn, i) => {
    console.log(`  Tool ${i + 1}: ${btn.textContent || btn.title || btn.className}`);
  });
};

// Run all tests
console.log('\n🚀 Running quick diagnostics...\n');
const coords = testCoords();
testToolInteraction();
testReactState();

console.log('\n📋 Next steps:');
console.log('1. Try clicking tools in the arrange view');
console.log('2. Test pencil tool by clicking in empty space');  
console.log('3. Test selector tool by clicking on existing notes');
console.log('4. Run runTests() for comprehensive test suite');
console.log('5. Check browser Network tab for any failed requests');

console.log('\n✅ Quick test complete!');