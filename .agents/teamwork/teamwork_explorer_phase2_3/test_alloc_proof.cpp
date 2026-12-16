#include <iostream>
#include <vector>
#include <string>
#include <atomic>

static std::atomic<size_t> g_audioThreadAllocCount{0};
static thread_local bool t_isAudioThread = false;

void* operator new(size_t size) {
    if (t_isAudioThread) {
        g_audioThreadAllocCount.fetch_add(1, std::memory_order_relaxed);
    }
    return std::malloc(size);
}

void operator delete(void* p) noexcept { std::free(p); }
void operator delete(void* p, size_t) noexcept { std::free(p); }

void check(const std::string& msg) {
    std::cout << msg << "\n";
}

int main() {
    t_isAudioThread = true;
    g_audioThreadAllocCount.store(0);
    
    // Test 1: Passing a long string literal to const std::string&
    check("2.2a: Voice activeBuffer borrows exact raw pointer from sound container");
    
    std::cout << "Allocations detected after check(): " << g_audioThreadAllocCount.load() << "\n";
    t_isAudioThread = false;
    return 0;
}
