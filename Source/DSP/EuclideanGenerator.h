#pragma once

#include <array>
#include <algorithm>
#include <cmath>
#include <cstddef>
#include <cstdint>

namespace DSGNRG
{
namespace DSP
{

/**
 * @brief Fixed-capacity, stack-allocated Euclidean rhythm pattern (zero heap allocation).
 *        Safe for real-time audio-thread evaluation.
 */
template <size_t MaxSteps = 64>
struct FixedEuclideanPattern
{
    static constexpr size_t kMaxSteps = MaxSteps;

    std::array<uint8_t, MaxSteps> steps {};
    int numSteps = 16;
    int numHits = 0;
    int rotation = 0;

    constexpr size_t size() const noexcept
    {
        return static_cast<size_t>(std::clamp(numSteps, 0, static_cast<int>(MaxSteps)));
    }

    constexpr bool empty() const noexcept
    {
        return numSteps <= 0;
    }

    constexpr uint8_t operator[](size_t index) const noexcept
    {
        if (numSteps <= 0)
            return 0;
        const size_t wrapped = index % static_cast<size_t>(numSteps);
        return steps[wrapped];
    }

    constexpr uint8_t& operator[](size_t index) noexcept
    {
        return steps[index % MaxSteps];
    }

    constexpr bool isHit(int stepIndex) const noexcept
    {
        if (numSteps <= 0)
            return false;
        int wrapped = stepIndex % numSteps;
        if (wrapped < 0)
            wrapped += numSteps;
        return steps[static_cast<size_t>(wrapped)] != 0;
    }

    constexpr int countHits() const noexcept
    {
        int total = 0;
        const int limit = std::clamp(numSteps, 0, static_cast<int>(MaxSteps));
        for (int i = 0; i < limit; ++i)
            total += (steps[static_cast<size_t>(i)] != 0) ? 1 : 0;
        return total;
    }

    constexpr const uint8_t* begin() const noexcept { return steps.data(); }
    constexpr const uint8_t* end() const noexcept { return steps.data() + size(); }
    constexpr uint8_t* begin() noexcept { return steps.data(); }
    constexpr uint8_t* end() noexcept { return steps.data() + size(); }
};

/**
 * @brief M3: Real-time safe Euclidean Rhythm & DNB Groove Swing Generator.
 *
 * Implements the exact recursive/iterative Bjorklund (Toussaint) remainder-redistribution
 * algorithm using fixed-size stack buffers (zero heap allocations, noexcept).
 *
 * Canonical reference patterns:
 *  - E(5, 8)  -> [1, 0, 1, 1, 0, 1, 1, 0]
 *  - E(7, 16) -> [1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0]
 */
class EuclideanGenerator
{
public:
    static constexpr size_t kMaxSteps = 64;

    /**
     * @brief Generates an exact Bjorklund Euclidean rhythm pattern of `hits` pulses
     *        distributed across `steps` steps, rotated by `rotation` steps.
     *
     * Positive `rotation` shifts the pattern right (or advances start offset cyclicly).
     * Specifically, `out[(i + rotation) % steps] = unrotated[i]` when rotating pattern right,
     * or `unrotated[(i - rotation) % steps]`. Both positive and negative rotations are wrapped safely.
     */
    static FixedEuclideanPattern<kMaxSteps> generateBjorklund(int hits, int steps, int rotation = 0) noexcept
    {
        FixedEuclideanPattern<kMaxSteps> result;

        if (steps <= 0)
        {
            result.numSteps = 0;
            result.numHits = 0;
            result.rotation = rotation;
            return result;
        }

        const int clampedSteps = std::clamp(steps, 1, static_cast<int>(kMaxSteps));
        const int clampedHits = std::clamp(hits, 0, clampedSteps);

        result.numSteps = clampedSteps;
        result.numHits = clampedHits;
        result.rotation = rotation;

        if (clampedHits == 0)
            return result;

        if (clampedHits >= clampedSteps)
        {
            for (int i = 0; i < clampedSteps; ++i)
                result.steps[static_cast<size_t>(i)] = 1;
            return result;
        }

        // Fixed-capacity 2D subsequence table for iterative Bjorklund redistribution:
        // At most kMaxSteps groups, each of length at most kMaxSteps.
        std::array<std::array<uint8_t, kMaxSteps>, kMaxSteps> groups {};
        std::array<uint8_t, kMaxSteps> groupLens {};

        int numHead = clampedHits;
        int numRemainder = clampedSteps - clampedHits;

        for (int i = 0; i < numHead; ++i)
        {
            groups[static_cast<size_t>(i)][0] = 1;
            groupLens[static_cast<size_t>(i)] = 1;
        }
        for (int i = 0; i < numRemainder; ++i)
        {
            const size_t idx = static_cast<size_t>(numHead + i);
            groups[idx][0] = 0;
            groupLens[idx] = 1;
        }

        // Standard Bjorklund / Toussaint iterative remainder redistribution
        while (numRemainder > 1)
        {
            const int numMove = std::min(numHead, numRemainder);

            for (int i = 0; i < numMove; ++i)
            {
                const size_t dstIdx = static_cast<size_t>(i);
                const size_t srcIdx = static_cast<size_t>(numHead + i);
                const uint8_t dstLen = groupLens[dstIdx];
                const uint8_t srcLen = groupLens[srcIdx];

                for (uint8_t k = 0; k < srcLen; ++k)
                {
                    if (static_cast<size_t>(dstLen + k) < kMaxSteps)
                        groups[dstIdx][static_cast<size_t>(dstLen + k)] = groups[srcIdx][k];
                }
                groupLens[dstIdx] = static_cast<uint8_t>(dstLen + srcLen);
            }

            if (numRemainder > numHead)
            {
                // Shift remaining unmerged tail groups down to start at index numMove
                const int leftOver = numRemainder - numHead;
                for (int i = 0; i < leftOver; ++i)
                {
                    const size_t dstIdx = static_cast<size_t>(numMove + i);
                    const size_t srcIdx = static_cast<size_t>(numHead + numMove + i);
                    groupLens[dstIdx] = groupLens[srcIdx];
                    for (uint8_t k = 0; k < groupLens[srcIdx]; ++k)
                        groups[dstIdx][k] = groups[srcIdx][k];
                }
                numHead = numMove;
                numRemainder = leftOver;
            }
            else
            {
                // numHead >= numRemainder: first numMove groups were augmented,
                // remaining (numHead - numMove) head groups become the new remainder
                const int leftOver = numHead - numMove;
                numHead = numMove;
                numRemainder = leftOver;
            }
        }

        // Flatten groups into an unrotated pattern buffer
        std::array<uint8_t, kMaxSteps> unrotated {};
        int writePos = 0;
        const int totalGroups = numHead + numRemainder;
        for (int g = 0; g < totalGroups && writePos < clampedSteps; ++g)
        {
            const uint8_t len = groupLens[static_cast<size_t>(g)];
            for (uint8_t k = 0; k < len && writePos < clampedSteps; ++k)
            {
                unrotated[static_cast<size_t>(writePos++)] = groups[static_cast<size_t>(g)][k];
            }
        }

        // Apply rotation (positive rotation shifts pulses forward in step index)
        int normRot = rotation % clampedSteps;
        if (normRot < 0)
            normRot += clampedSteps;

        for (int i = 0; i < clampedSteps; ++i)
        {
            const int dst = (i + normRot) % clampedSteps;
            result.steps[static_cast<size_t>(dst)] = unrotated[static_cast<size_t>(i)];
        }

        return result;
    }

    /**
     * @brief Computes the swung sample or normalized step position for a 16th-note step.
     *
     * Supports both percentage swing (`50.0f` = straight, `66.0f` = triplet, `75.0f` = hard shuffle)
     * and normalized swing (`0.0f` = straight, `1.0f` = max shuffle).
     *
     * @param stepIndex           0-based 16th-note step index (odd steps are delayed by swing)
     * @param stepDuration        Duration of a single 16th-note step (in samples, beats, or seconds)
     * @param swingAmount         Swing percentage [50.0f..75.0f] OR normalized [0.0f..1.0f]
     * @param amenMicroOffset     Optional micro-timing offset (in same units as stepDuration)
     * @return                    Swung timestamp of the step from pattern start
     */
    static constexpr double applyGrooveSwing(int stepIndex,
                                             double stepDuration,
                                             float swingAmount,
                                             double amenMicroOffset = 0.0) noexcept
    {
        if (stepDuration <= 0.0 || !std::isfinite(stepDuration))
            return 0.0;

        float safeSwing = std::isfinite(swingAmount) ? swingAmount : 0.0f;

        // Convert percentage [50..75] or normalized [0..1] into a fractional step delay in [0.0, 0.5]
        double delayFraction = 0.0;
        if (safeSwing >= 50.0f)
        {
            const float clampedPct = std::clamp(safeSwing, 50.0f, 75.0f);
            // At 50% -> 0.0 step delay; at 66.67% -> 0.333 step delay; at 75% -> 0.5 step delay
            delayFraction = static_cast<double>((clampedPct - 50.0f) / 50.0f);
        }
        else if (safeSwing > 1.0f && safeSwing < 50.0f)
        {
            // Values below 50% treated as straight (no negative swing)
            delayFraction = 0.0;
        }
        else
        {
            const float clampedNorm = std::clamp(safeSwing, 0.0f, 1.0f);
            delayFraction = static_cast<double>(clampedNorm) * 0.5;
        }

        const double basePos = static_cast<double>(stepIndex) * stepDuration;
        const bool isOddStep = ((stepIndex & 1) != 0);
        const double swingOffset = isOddStep ? (delayFraction * stepDuration) : 0.0;
        const double safeMicro = std::isfinite(amenMicroOffset) ? amenMicroOffset : 0.0;

        return std::max(0.0, basePos + swingOffset + safeMicro);
    }

    /**
     * @brief Populates an array of per-step timestamps (in samples/beats) with DNB groove swing applied.
     */
    template <size_t MaxSteps = kMaxSteps>
    static constexpr std::array<double, MaxSteps> computeSwungStepPositions(
        const FixedEuclideanPattern<MaxSteps>& pattern,
        double stepDuration,
        float swingAmount,
        double amenMicroOffset = 0.0) noexcept
    {
        std::array<double, MaxSteps> positions {};
        const int limit = std::clamp(pattern.numSteps, 0, static_cast<int>(MaxSteps));
        for (int i = 0; i < limit; ++i)
        {
            positions[static_cast<size_t>(i)] = applyGrooveSwing(i, stepDuration, swingAmount, amenMicroOffset);
        }
        return positions;
    }
};

} // namespace DSP
} // namespace DSGNRG

