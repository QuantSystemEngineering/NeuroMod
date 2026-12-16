/**
 * Master Test Runner
 * Executes all module tests and generates comprehensive reports
 */

import { runMidiEngineTests } from './core/MidiEngine.test';
import { runMidiIntegrationTests } from './core/MidiIntegration.test';
import { runArrangeViewTests } from './components/MidiArrangeView2.test';

// Test result tracking
interface TestResult {
  module: string;
  passed: number;
  failed: number;
  errors: string[];
  startTime: number;
  endTime: number;
}

class TestRunner {
  private results: TestResult[] = [];

  async runAllTests(): Promise<void> {
    console.log('🚀 Starting Comprehensive Test Suite');
    console.log('=====================================');

    // Test MidiEngine
    await this.runModuleTest('MidiEngine', runMidiEngineTests);
    
    // Test MidiIntegration
    await this.runModuleTest('MidiIntegration', runMidiIntegrationTests);
    
    // Test MidiArrangeView2
    await this.runModuleTest('MidiArrangeView2', runArrangeViewTests);
    
    // Generate summary report
    this.generateReport();
  }

  private async runModuleTest(moduleName: string, testFunction: () => void): Promise<void> {
    const startTime = Date.now();
    const result: TestResult = {
      module: moduleName,
      passed: 0,
      failed: 0,
      errors: [],
      startTime,
      endTime: 0
    };

    try {
      console.log(`\n📦 Testing ${moduleName}...`);
      
      // Capture console output to count tests
      const originalConsoleLog = console.log;
      const originalConsoleError = console.error;
      
      let testCount = 0;
      let errorCount = 0;
      
      console.log = (...args: any[]) => {
        const message = args.join(' ');
        if (message.includes('✅ PASSED')) {
          testCount++;
        }
        originalConsoleLog(...args);
      };
      
      console.error = (...args: any[]) => {
        const message = args.join(' ');
        if (message.includes('❌ FAILED')) {
          errorCount++;
          result.errors.push(message);
        }
        originalConsoleError(...args);
      };

      testFunction();
      
      // Restore console functions
      console.log = originalConsoleLog;
      console.error = originalConsoleError;
      
      result.passed = testCount;
      result.failed = errorCount;
      
    } catch (error) {
      result.failed++;
      result.errors.push(`Module test crashed: ${error}`);
      console.error(`❌ ${moduleName} test suite crashed:`, error);
    }

    result.endTime = Date.now();
    this.results.push(result);
  }

  private generateReport(): void {
    console.log('\n📊 TEST SUMMARY REPORT');
    console.log('======================');
    
    let totalPassed = 0;
    let totalFailed = 0;
    let totalTime = 0;

    this.results.forEach(result => {
      const duration = result.endTime - result.startTime;
      totalTime += duration;
      totalPassed += result.passed;
      totalFailed += result.failed;
      
      console.log(`\n📦 ${result.module}:`);
      console.log(`   ✅ Passed: ${result.passed}`);
      console.log(`   ❌ Failed: ${result.failed}`);
      console.log(`   ⏱️  Duration: ${duration}ms`);
      
      if (result.errors.length > 0) {
        console.log(`   🐛 Errors:`);
        result.errors.forEach(error => {
          console.log(`      - ${error}`);
        });
      }
    });

    console.log('\n🏁 OVERALL RESULTS:');
    console.log(`   Total Tests: ${totalPassed + totalFailed}`);
    console.log(`   ✅ Passed: ${totalPassed}`);
    console.log(`   ❌ Failed: ${totalFailed}`);
    console.log(`   📈 Success Rate: ${totalPassed + totalFailed > 0 ? ((totalPassed / (totalPassed + totalFailed)) * 100).toFixed(1) : 0}%`);
    console.log(`   ⏱️  Total Time: ${totalTime}ms`);
    
    if (totalFailed === 0) {
      console.log('\n🎉 ALL TESTS PASSED! 🎉');
    } else {
      console.log(`\n⚠️  ${totalFailed} TEST(S) FAILED - REVIEW REQUIRED`);
    }
  }
}

// Export test runner for external use
export const masterTestRunner = new TestRunner();

// Auto-run tests when this module is loaded (for development)
if (typeof window !== 'undefined') {
  // In browser environment
  (window as any).runTests = () => masterTestRunner.runAllTests();
  console.log('💡 Run tests with: runTests()');
} else if (typeof process !== 'undefined' && process.env.NODE_ENV === 'test') {
  // In Node.js test environment
  masterTestRunner.runAllTests();
}