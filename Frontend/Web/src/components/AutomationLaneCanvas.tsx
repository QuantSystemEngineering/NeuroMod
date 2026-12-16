import React, { useCallback, useId, useMemo, useRef, useState } from 'react';
import { usePlayheadBeats } from '../services/PlayheadStore';
import {
  AutomationOperator,
  AutomationPoint,
  AutomationTimeSelection,
  AutomationTool,
  ParameterCatalogEntry,
} from '../types/AutomationTypes';
import {
  adjustPointSymmetricalCurves,
  applySegmentCurve,
  canvasNormToOperatorValue,
  clamp,
  clamp01,
  clampOperatorValue,
  evaluateAutomationPoints,
  formatAutomationValue,
  formatBeatPosition,
  insertAutomationPoint,
  makeAutomationPointId,
  moveSegmentVertically,
  operatorValueToCanvasNorm,
  scaleAutomationTimeSelection,
  simplifyAutomationPoints,
  sortAutomationPoints,
  splitAutomationAtSelection,
} from '../core/AutomationEngine';

export interface GhostNoteRect {
  start: number;
  duration: number;
  pitch: number;
}

export interface AutomationLaneCanvasProps {
  points: AutomationPoint[];
  operator?: AutomationOperator;
  baselinePoints?: AutomationPoint[];
  compositePreviewPoints?: AutomationPoint[];
  ghostNotes?: GhostNoteRect[];
  pixelsPerBeat: number;
  scrollX?: number;
  totalBeats: number;
  height: number;
  snapInterval?: number;
  tool?: AutomationTool;
  onToolChange?: (tool: AutomationTool) => void;
  timeSelection?: AutomationTimeSelection | null;
  onTimeSelectionChange?: (sel: AutomationTimeSelection | null) => void;
  loopRegion?: { start: number; length: number } | null;
  accentColor?: string;
  isOverridden?: boolean;
  defaultValue?: number;
  parameterDescriptor?: Partial<ParameterCatalogEntry>;
  oneBasedRuler?: boolean;
  playheadBeat?: number;
  clipWindow?: { start: number; duration: number };
  onChange: (nextPoints: AutomationPoint[], commit?: boolean) => void;
  onJumpLane?: (dir: 'up' | 'down') => void;
  onSelectBeat?: (beat: number) => void;
}

const PAD_Y = 8;

const AutomationPlayheadLine: React.FC<{
  pixelsPerBeat: number;
  scrollX: number;
  playheadBeatOverride?: number;
  clipWindow?: { start: number; duration: number };
}> = React.memo(({ pixelsPerBeat, scrollX, playheadBeatOverride, clipWindow }) => {
  const storeBeats = usePlayheadBeats();
  const rawBeat = playheadBeatOverride !== undefined ? playheadBeatOverride : storeBeats;
  let localBeat: number | undefined = rawBeat;
  if (clipWindow) {
    localBeat =
      rawBeat >= clipWindow.start && rawBeat <= clipWindow.start + clipWindow.duration
        ? rawBeat - clipWindow.start
        : undefined;
  }
  if (localBeat === undefined) return null;
  const x = localBeat * pixelsPerBeat - scrollX;
  return (
    <div
      className="absolute top-0 bottom-0 w-[1.5px] bg-[#f43f5e] nm-playhead-line pointer-events-none z-30"
      style={{
        left: 0,
        transform: `translate3d(${x}px, 0, 0)`,
        willChange: 'transform',
      }}
    />
  );
});
AutomationPlayheadLine.displayName = 'AutomationPlayheadLine';

export const AutomationLaneCanvas: React.FC<AutomationLaneCanvasProps> = ({
  points,
  operator = 'absolute',
  baselinePoints,
  compositePreviewPoints,
  ghostNotes,
  pixelsPerBeat,
  scrollX = 0,
  totalBeats,
  height,
  snapInterval = 0.25,
  tool = 'pointer',
  onToolChange,
  timeSelection,
  onTimeSelectionChange,
  loopRegion,
  accentColor,
  isOverridden = false,
  defaultValue,
  parameterDescriptor,
  oneBasedRuler = true,
  playheadBeat,
  clipWindow,
  onChange,
  onJumpLane,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [selectedPointIndex, setSelectedPointIndex] = useState<number | null>(null);
  const [hoveredSegIndex, setHoveredSegIndex] = useState<number | null>(null);
  const [draftPoints, setDraftPoints] = useState<AutomationPoint[] | null>(null);
  const gradientId = useId();
  const hoverReadoutRef = useRef<HTMLDivElement>(null);
  const hoverBeatRef = useRef<HTMLSpanElement>(null);
  const hoverValRef = useRef<HTMLSpanElement>(null);
  const hoveredSegRef = useRef<number | null>(null);

  const sortedPoints = useMemo(() => sortAutomationPoints(draftPoints ?? points ?? []), [draftPoints, points]);

  const strokeColor = useMemo(() => {
    if (isOverridden) return '#22c55e'; // Manual override -> green
    if (accentColor) return accentColor;
    if (operator === 'additive') return '#f59e0b';
    if (operator === 'multiplicative') return '#ec4899';
    return '#38bdf8';
  }, [accentColor, isOverridden, operator]);

  const usableHeight = Math.max(16, height - PAD_Y * 2);

  const valToY = useCallback(
    (val: number, op: AutomationOperator = operator): number => {
      const norm = operatorValueToCanvasNorm(val, op);
      return PAD_Y + (1 - norm) * usableHeight;
    },
    [operator, usableHeight]
  );

  const yToVal = useCallback(
    (y: number, op: AutomationOperator = operator): number => {
      const norm = clamp01(1 - (y - PAD_Y) / usableHeight);
      return canvasNormToOperatorValue(norm, op);
    },
    [operator, usableHeight]
  );

  const beatToX = useCallback(
    (beat: number): number => beat * pixelsPerBeat - scrollX,
    [pixelsPerBeat, scrollX]
  );

  const xToBeat = useCallback(
    (x: number, snap: boolean): number => {
      const raw = Math.max(0, (x + scrollX) / pixelsPerBeat);
      if (!snap || snapInterval <= 0) return raw;
      return Math.max(0, Math.round(raw / snapInterval) * snapInterval);
    },
    [pixelsPerBeat, scrollX, snapInterval]
  );

  const buildCurvePath = useCallback(
    (
      pts: AutomationPoint[],
      op: AutomationOperator,
      closeFill = false
    ): { linePath: string; fillPath: string } => {
      const s = sortAutomationPoints(pts);
      const canvasWidth = Math.max(800, totalBeats * pixelsPerBeat);
      const zeroY = op === 'additive' ? valToY(0, op) : PAD_Y + usableHeight;

      if (s.length === 0) {
        const restVal =
          op === 'additive'
            ? 0
            : op === 'multiplicative'
            ? 1
            : (defaultValue ?? 0.5);
        const y = valToY(restVal, op);
        const linePath = `M 0 ${y.toFixed(2)} L ${canvasWidth.toFixed(2)} ${y.toFixed(2)}`;
        const fillPath = closeFill
          ? `${linePath} L ${canvasWidth.toFixed(2)} ${zeroY.toFixed(2)} L 0 ${zeroY.toFixed(2)} Z`
          : '';
        return { linePath, fillPath };
      }

      const cmds: string[] = [];
      const firstX = beatToX(s[0].time);
      const firstY = valToY(s[0].value, op);
      cmds.push(`M ${Math.min(0, firstX).toFixed(2)} ${firstY.toFixed(2)}`);
      if (firstX > 0) {
        cmds.push(`L ${firstX.toFixed(2)} ${firstY.toFixed(2)}`);
      }

      for (let i = 0; i < s.length - 1; i++) {
        const p1 = s[i];
        const p2 = s[i + 1];
        const c = p1.curve ?? 0;
        const x1 = beatToX(p1.time);
        const x2 = beatToX(p2.time);

        if (Math.abs(c) < 0.005 || Math.abs(x2 - x1) < 2) {
          cmds.push(`L ${x2.toFixed(2)} ${valToY(p2.value, op).toFixed(2)}`);
        } else {
          const steps = 18;
          for (let step = 1; step <= steps; step++) {
            const t = step / steps;
            const bx = x1 + (x2 - x1) * t;
            const shaped = applySegmentCurve(t, c);
            const bv = p1.value + (p2.value - p1.value) * shaped;
            cmds.push(`L ${bx.toFixed(2)} ${valToY(bv, op).toFixed(2)}`);
          }
        }
      }

      const lastPt = s[s.length - 1];
      const lastX = beatToX(lastPt.time);
      const lastY = valToY(lastPt.value, op);
      const farX = Math.max(canvasWidth, lastX);
      if (farX > lastX) {
        cmds.push(`L ${farX.toFixed(2)} ${lastY.toFixed(2)}`);
      }

      const linePath = cmds.join(' ');
      const fillPath = closeFill
        ? `${linePath} L ${farX.toFixed(2)} ${zeroY.toFixed(2)} L ${Math.min(0, firstX).toFixed(2)} ${zeroY.toFixed(2)} Z`
        : '';
      return { linePath, fillPath };
    },
    [beatToX, defaultValue, pixelsPerBeat, totalBeats, usableHeight, valToY]
  );

  const mainPaths = useMemo(
    () => buildCurvePath(sortedPoints, operator, true),
    [buildCurvePath, operator, sortedPoints]
  );

  const baselinePath = useMemo(() => {
    if (!baselinePoints || baselinePoints.length === 0) return '';
    return buildCurvePath(baselinePoints, 'absolute', false).linePath;
  }, [baselinePoints, buildCurvePath]);

  const compositePath = useMemo(() => {
    if (!compositePreviewPoints || compositePreviewPoints.length === 0) return '';
    return buildCurvePath(compositePreviewPoints, 'absolute', false).linePath;
  }, [buildCurvePath, compositePreviewPoints]);

  const fallbackEvalValue = useMemo(() => {
    if (operator === 'additive') return 0;
    if (operator === 'multiplicative') return 1;
    return defaultValue ?? 0.5;
  }, [defaultValue, operator]);

  const findSegmentIndexAtBeat = useCallback(
    (beat: number): number => {
      for (let i = 0; i < sortedPoints.length - 1; i++) {
        if (beat >= sortedPoints[i].time && beat <= sortedPoints[i + 1].time) {
          return i;
        }
      }
      return -1;
    },
    [sortedPoints]
  );

  const getLocalCoords = (clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: clientX - rect.left,
      y: clamp(clientY - rect.top, 0, height),
    };
  };

  const updateHoverReadout = useCallback(
    (beat: number, value: number) => {
      if (hoverReadoutRef.current) {
        hoverReadoutRef.current.style.display = 'block';
      }
      if (hoverBeatRef.current) {
        hoverBeatRef.current.textContent = `${formatBeatPosition(beat, 4, oneBasedRuler)} | `;
      }
      if (hoverValRef.current) {
        hoverValRef.current.textContent = formatAutomationValue(value, operator, parameterDescriptor);
      }
    },
    [oneBasedRuler, operator, parameterDescriptor]
  );

  const hideHoverReadout = useCallback(() => {
    if (hoverReadoutRef.current) {
      hoverReadoutRef.current.style.display = 'none';
    }
  }, []);

  // Drag handler for individual automation point
  const startPointDrag = (e: React.MouseEvent, ptIndex: number) => {
    e.stopPropagation();
    setSelectedPointIndex(ptIndex);
    const startPoints = [...sortedPoints];
    const startPt = startPoints[ptIndex];
    if (!startPt) return;

    const startMouseY = e.clientY;
    const isAltS = e.altKey;
    const startCurvePrev = ptIndex > 0 ? (startPoints[ptIndex - 1].curve ?? 0) : 0;
    const startCurveNext = ptIndex < startPoints.length - 1 ? (startPoints[ptIndex].curve ?? 0) : 0;

    let latestPoints = startPoints;

    const onMove = (mv: MouseEvent) => {
      if (isAltS) {
        const deltaCurve = (mv.clientY - startMouseY) / 80;
        const resetCopy = [...startPoints];
        if (ptIndex > 0) resetCopy[ptIndex - 1] = { ...resetCopy[ptIndex - 1], curve: startCurvePrev };
        if (ptIndex < resetCopy.length - 1) resetCopy[ptIndex] = { ...resetCopy[ptIndex], curve: startCurveNext };
        latestPoints = adjustPointSymmetricalCurves(resetCopy, ptIndex, deltaCurve);
        setDraftPoints(latestPoints);
        onChange(latestPoints, false);
        return;
      }

      const { x, y } = getLocalCoords(mv.clientX, mv.clientY);
      const shouldSnap = !mv.shiftKey;
      const newBeat = xToBeat(x, shouldSnap);

      // Ctrl holds fine vertical scaling relative to original point value
      let newVal: number;
      if (mv.ctrlKey || mv.metaKey) {
        const deltaY = startMouseY - mv.clientY;
        const rangeScale = operator === 'additive' ? 1 : 1;
        newVal = clampOperatorValue(
          startPt.value + (deltaY / (usableHeight * 4)) * rangeScale,
          operator
        );
      } else {
        newVal = yToVal(y);
      }

      const prevLimit = ptIndex > 0 ? startPoints[ptIndex - 1].time + 0.001 : 0;
      const nextLimit = ptIndex < startPoints.length - 1 ? startPoints[ptIndex + 1].time - 0.001 : Infinity;
      const clampedBeat = clamp(newBeat, prevLimit, nextLimit);

      latestPoints = startPoints.map((p, i) =>
        i === ptIndex ? { ...p, time: clampedBeat, value: newVal } : p
      );
      setDraftPoints(latestPoints);
      onChange(latestPoints, false);
      updateHoverReadout(clampedBeat, newVal);
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setDraftPoints(null);
      onChange(sortAutomationPoints(latestPoints), true);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Drag handler for segment (Alt = bend curve, Ctrl = translate entire segment vertically)
  const startSegmentInteraction = (e: React.MouseEvent, segIndex: number) => {
    e.stopPropagation();
    const startPoints = [...sortedPoints];
    const startSegPt = startPoints[segIndex];
    if (!startSegPt) return;

    const startY = e.clientY;
    const initialCurve = startSegPt.curve ?? 0;
    const isAltBend = e.altKey;
    const isCtrlTranslate = e.ctrlKey || e.metaKey;

    if (!isAltBend && !isCtrlTranslate) {
      // Standard drag on segment line: insert new point right there and drag it immediately
      const { x, y } = getLocalCoords(e.clientX, e.clientY);
      const initBeat = xToBeat(x, !e.shiftKey);
      const initVal = yToVal(y);
      let working = insertAutomationPoint(startPoints, initBeat, initVal, operator, fallbackEvalValue);
      setDraftPoints(working);
      onChange(working, false);
      let activeIdx = working.findIndex((p) => Math.abs(p.time - initBeat) < 0.02);
      if (activeIdx >= 0) setSelectedPointIndex(activeIdx);

      const onDragNew = (mv: MouseEvent) => {
        const pt = getLocalCoords(mv.clientX, mv.clientY);
        const nb = xToBeat(pt.x, !mv.shiftKey);
        const nv = yToVal(pt.y);
        if (activeIdx >= 0 && working[activeIdx]) {
          const prevLim = activeIdx > 0 ? working[activeIdx - 1].time + 0.001 : 0;
          const nextLim = activeIdx < working.length - 1 ? working[activeIdx + 1].time - 0.001 : Infinity;
          const clampedBeat = clamp(nb, prevLim, nextLim);
          working = working.map((p, idx) => (idx === activeIdx ? { ...p, time: clampedBeat, value: nv } : p));
          setDraftPoints(working);
          onChange(working, false);
          updateHoverReadout(clampedBeat, nv);
        }
      };

      const onReleaseNew = () => {
        window.removeEventListener('mousemove', onDragNew);
        window.removeEventListener('mouseup', onReleaseNew);
        setDraftPoints(null);
        onChange(sortAutomationPoints(working), true);
      };

      window.addEventListener('mousemove', onDragNew);
      window.addEventListener('mouseup', onReleaseNew);
      return;
    }

    let latestPoints = startPoints;

    const onMove = (mv: MouseEvent) => {
      const dy = startY - mv.clientY;
      if (isAltBend) {
        const direction = (startPoints[segIndex + 1]?.value ?? 0) >= startSegPt.value ? 1 : -1;
        const nextCurve = clamp(initialCurve + (dy / 90) * direction, -1, 1);
        latestPoints = startPoints.map((p, idx) =>
          idx === segIndex ? { ...p, curve: nextCurve } : p
        );
        setDraftPoints(latestPoints);
        onChange(latestPoints, false);
      } else if (isCtrlTranslate) {
        const deltaNorm = dy / usableHeight;
        latestPoints = moveSegmentVertically(startPoints, segIndex, deltaNorm, operator);
        setDraftPoints(latestPoints);
        onChange(latestPoints, false);
      }
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setDraftPoints(null);
      onChange(latestPoints, true);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Drag handler for canvas background (Pen freehand, Knife slice, Time-Selection marquee, or direct curve drag)
  const handleCanvasMouseDown = (e: React.MouseEvent) => {
    containerRef.current?.focus();
    const { x, y } = getLocalCoords(e.clientX, e.clientY);
    const beat = xToBeat(x, !e.shiftKey);
    const val = yToVal(y);

    // Knife tool: single click inserts crisp break point along curve
    if (tool === 'knife') {
      const next = insertAutomationPoint(sortedPoints, beat, undefined, operator, fallbackEvalValue);
      onChange(next, true);
      return;
    }

    // Pen tool: freehand draw followed by RDP curve simplification
    if (tool === 'pen') {
      const rawStroke: AutomationPoint[] = [
        { id: makeAutomationPointId(), time: beat, value: val, curve: 0 },
      ];

      const onMove = (mv: MouseEvent) => {
        const pt = getLocalCoords(mv.clientX, mv.clientY);
        const b = Math.max(0, (pt.x + scrollX) / pixelsPerBeat);
        const v = yToVal(pt.y);
        rawStroke.push({ id: makeAutomationPointId(), time: b, value: v, curve: 0 });

        const sStroke = sortAutomationPoints(rawStroke);
        const minT = sStroke[0].time;
        const maxT = sStroke[sStroke.length - 1].time;
        const preserved = sortedPoints.filter((p) => p.time < minT || p.time > maxT);
        const draft = sortAutomationPoints([...preserved, ...sStroke]);
        setDraftPoints(draft);
        onChange(draft, false);
      };

      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        const sStroke = sortAutomationPoints(rawStroke);
        const optimized = simplifyAutomationPoints(sStroke, 0.015);
        const minT = sStroke[0].time;
        const maxT = sStroke[sStroke.length - 1].time;
        const preserved = sortedPoints.filter((p) => p.time < minT || p.time > maxT);
        setDraftPoints(null);
        onChange(sortAutomationPoints([...preserved, ...optimized]), true);
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return;
    }

    // Time Selection tool: drag marquee horizontally
    if (tool === 'time-select') {
      const anchorBeat = beat;
      onTimeSelectionChange?.({ startBeat: anchorBeat, endBeat: anchorBeat });

      const onMove = (mv: MouseEvent) => {
        const pt = getLocalCoords(mv.clientX, mv.clientY);
        const curBeat = xToBeat(pt.x, !mv.shiftKey);
        onTimeSelectionChange?.({
          startBeat: Math.min(anchorBeat, curBeat),
          endBeat: Math.max(anchorBeat, curBeat),
        });
      };

      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return;
    }

    // Pointer tool on background: if Alt/Ctrl on existing segment, trigger segment bend/move; else create/drag point on single click
    const segIdx = findSegmentIndexAtBeat(beat);
    if (segIdx >= 0 && (e.altKey || e.ctrlKey || e.metaKey)) {
      startSegmentInteraction(e, segIdx);
      return;
    }
  };

  const handleCanvasDoubleClick = (e: React.MouseEvent) => {
    const { x, y } = getLocalCoords(e.clientX, e.clientY);
    const beat = xToBeat(x, !e.shiftKey);

    if (e.altKey) {
      const segIdx = findSegmentIndexAtBeat(beat);
      if (segIdx >= 0) {
        const reset = sortedPoints.map((p, i) => (i === segIdx ? { ...p, curve: 0 } : p));
        onChange(reset, true);
      }
      return;
    }

    const val = yToVal(y);
    const next = insertAutomationPoint(sortedPoints, beat, val, operator, fallbackEvalValue);
    onChange(next, true);
    const idx = next.findIndex((p) => Math.abs(p.time - beat) < 0.02);
    if (idx >= 0) setSelectedPointIndex(idx);
  };

  // Dragging boundary of Time Selection: Alt = proportionally time-scale enclosed points!
  const startTimeSelectionEdgeDrag = (e: React.MouseEvent, edge: 'left' | 'right') => {
    e.stopPropagation();
    if (!timeSelection) return;
    const origStart = timeSelection.startBeat;
    const origEnd = timeSelection.endBeat;
    const isAltScale = e.altKey;
    const basePoints = [...sortedPoints];
    let latestPoints = basePoints;

    const onMove = (mv: MouseEvent) => {
      const { x } = getLocalCoords(mv.clientX, mv.clientY);
      const b = xToBeat(x, !mv.shiftKey);
      const nextStart = edge === 'left' ? Math.min(origEnd - 0.125, b) : origStart;
      const nextEnd = edge === 'right' ? Math.max(origStart + 0.125, b) : origEnd;
      onTimeSelectionChange?.({ startBeat: Math.max(0, nextStart), endBeat: nextEnd });

      if (isAltScale) {
        latestPoints = scaleAutomationTimeSelection(
          basePoints,
          origStart,
          origEnd,
          Math.max(0, nextStart),
          nextEnd
        );
        setDraftPoints(latestPoints);
        onChange(latestPoints, false);
      }
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (isAltScale) {
        setDraftPoints(null);
        onChange(latestPoints, true);
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 't') {
      e.preventDefault();
      onToolChange?.(tool === 'time-select' ? 'pointer' : 'time-select');
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e' && timeSelection) {
      e.preventDefault();
      const split = splitAutomationAtSelection(
        sortedPoints,
        timeSelection.startBeat,
        timeSelection.endBeat,
        operator,
        fallbackEvalValue
      );
      onChange(split, true);
      return;
    }

    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (timeSelection && timeSelection.endBeat - timeSelection.startBeat > 0.01) {
        e.preventDefault();
        const filtered = sortedPoints.filter(
          (p) => p.time < timeSelection.startBeat || p.time > timeSelection.endBeat
        );
        onChange(filtered, true);
        return;
      }
      if (selectedPointIndex !== null && sortedPoints[selectedPointIndex]) {
        e.preventDefault();
        const filtered = sortedPoints.filter((_, idx) => idx !== selectedPointIndex);
        setSelectedPointIndex(filtered.length > 0 ? Math.max(0, selectedPointIndex - 1) : null);
        onChange(filtered, true);
      }
      return;
    }

    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && onJumpLane) {
      e.preventDefault();
      onJumpLane(e.key === 'ArrowUp' ? 'up' : 'down');
      return;
    }

    if (selectedPointIndex !== null && sortedPoints[selectedPointIndex]) {
      const fine = e.ctrlKey || e.metaKey;
      const stepBeats = fine ? 0.0625 : Math.max(0.125, snapInterval);
      const stepVal = fine ? 0.005 : 0.025;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (e.shiftKey) {
          setSelectedPointIndex(Math.max(0, selectedPointIndex - 1));
        } else {
          const prevLimit = selectedPointIndex > 0 ? sortedPoints[selectedPointIndex - 1].time + 0.001 : 0;
          const next = sortedPoints.map((p, i) =>
            i === selectedPointIndex
              ? { ...p, time: Math.max(prevLimit, p.time - stepBeats) }
              : p
          );
          onChange(next, true);
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (e.shiftKey) {
          setSelectedPointIndex(Math.min(sortedPoints.length - 1, selectedPointIndex + 1));
        } else {
          const nextLimit =
            selectedPointIndex < sortedPoints.length - 1
              ? sortedPoints[selectedPointIndex + 1].time - 0.001
              : Infinity;
          const next = sortedPoints.map((p, i) =>
            i === selectedPointIndex
              ? { ...p, time: Math.min(nextLimit, p.time + stepBeats) }
              : p
          );
          onChange(next, true);
        }
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const sign = e.key === 'ArrowUp' ? 1 : -1;
        const next = sortedPoints.map((p, i) =>
          i === selectedPointIndex
            ? { ...p, value: clampOperatorValue(p.value + sign * stepVal, operator) }
            : p
        );
        onChange(next, true);
      }
    }
  };

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onMouseDown={handleCanvasMouseDown}
      onDoubleClick={handleCanvasDoubleClick}
      onMouseMove={(e) => {
        const { x } = getLocalCoords(e.clientX, e.clientY);
        const beat = Math.max(0, (x + scrollX) / pixelsPerBeat);
        const val = evaluateAutomationPoints(sortedPoints, beat, fallbackEvalValue);
        updateHoverReadout(beat, val);
        const segIdx = findSegmentIndexAtBeat(beat);
        if (hoveredSegRef.current !== segIdx) {
          hoveredSegRef.current = segIdx;
          setHoveredSegIndex(segIdx);
        }
      }}
      onMouseLeave={() => {
        hideHoverReadout();
        if (hoveredSegRef.current !== null) {
          hoveredSegRef.current = null;
          setHoveredSegIndex(null);
        }
      }}
      onKeyDown={handleKeyDown}
      className="relative w-full h-full select-none overflow-hidden focus:outline-none focus:ring-1 focus:ring-cyan-500/40"
      style={{
        height,
        cursor:
          tool === 'pen'
            ? 'crosshair'
            : tool === 'knife'
            ? 'col-resize'
            : tool === 'time-select'
            ? 'text'
            : 'default',
        backgroundImage: `repeating-linear-gradient(to right, rgba(255,255,255,0.09) 0px, rgba(255,255,255,0.09) 1px, transparent 1px, transparent ${Math.max(8, pixelsPerBeat * 4)}px), repeating-linear-gradient(to right, rgba(255,255,255,0.03) 0px, rgba(255,255,255,0.03) 1px, transparent 1px, transparent ${Math.max(4, pixelsPerBeat)}px)`,
        backgroundPosition: `${-scrollX}px 0`,
      }}
    >
      <svg className="absolute inset-0 w-full h-full pointer-events-none">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.03" />
          </linearGradient>
        </defs>

        {/* Ghost Notes Backdrop */}
        {ghostNotes &&
          ghostNotes.map((n, idx) => {
            const gx = beatToX(n.start);
            const gw = Math.max(2, n.duration * pixelsPerBeat);
            if (gx + gw < 0 || gx > 4000) return null;
            const normPitch = clamp01((n.pitch - 24) / 72);
            const gy = PAD_Y + (1 - normPitch) * Math.max(6, usableHeight - 4);
            return (
              <rect
                key={`gn_${idx}`}
                x={gx}
                y={gy}
                width={gw}
                height={3.5}
                rx={1}
                fill="rgba(255,255,255,0.09)"
              />
            );
          })}

        {/* Neutral Center / Guide Line */}
        <line
          x1={0}
          y1={valToY(operator === 'additive' ? 0 : 0.5, operator)}
          x2={4000}
          y2={valToY(operator === 'additive' ? 0 : 0.5, operator)}
          stroke={operator === 'additive' ? 'rgba(245,158,11,0.35)' : 'rgba(255,255,255,0.08)'}
          strokeDasharray={operator === 'additive' ? '4 4' : '2 4'}
          strokeWidth={1}
        />

        {/* Optional Custom Loop Bracket Overlay */}
        {loopRegion && loopRegion.length > 0 && (
          <g>
            <rect
              x={beatToX(loopRegion.start)}
              y={0}
              width={Math.max(4, loopRegion.length * pixelsPerBeat)}
              height={height}
              fill="rgba(168, 85, 247, 0.08)"
              stroke="rgba(168, 85, 247, 0.45)"
              strokeDasharray="4 3"
              strokeWidth={1}
            />
          </g>
        )}

        {/* Underlying Track Baseline Ghost Curve (in Clip Mode) */}
        {baselinePath && (
          <path
            d={baselinePath}
            fill="none"
            stroke="rgba(56, 189, 248, 0.35)"
            strokeWidth={1.25}
            strokeDasharray="5 3"
          />
        )}

        {/* Evaluated Composite Ghost Curve */}
        {compositePath && (
          <path
            d={compositePath}
            fill="none"
            stroke="rgba(255, 255, 255, 0.45)"
            strokeWidth={1.25}
          />
        )}

        {/* Active Curve Fill & Stroke */}
        {mainPaths.fillPath && (
          <path
            d={mainPaths.fillPath}
            fill={`url(#${gradientId})`}
          />
        )}
        <path
          d={mainPaths.linePath}
          fill="none"
          stroke={strokeColor}
          strokeWidth={2}
          strokeLinejoin="round"
        />

        {/* Time Selection Highlight */}
        {timeSelection && timeSelection.endBeat > timeSelection.startBeat && (
          <g>
            <rect
              x={beatToX(timeSelection.startBeat)}
              y={0}
              width={(timeSelection.endBeat - timeSelection.startBeat) * pixelsPerBeat}
              height={height}
              fill="rgba(34, 211, 238, 0.14)"
              stroke="rgba(34, 211, 238, 0.7)"
              strokeWidth={1}
            />
          </g>
        )}
      </svg>

      {/* Isolated GPU-composited Playhead Line */}
      <AutomationPlayheadLine
        pixelsPerBeat={pixelsPerBeat}
        scrollX={scrollX}
        playheadBeatOverride={playheadBeat}
        clipWindow={clipWindow}
      />

      {/* Time Selection Resizable Edge Handles (Alt+Drag = Scale enclosed points!) */}
      {timeSelection && timeSelection.endBeat > timeSelection.startBeat && (
        <>
          <div
            onMouseDown={(e) => startTimeSelectionEdgeDrag(e, 'left')}
            title="Drag selection edge (Alt+Drag: time-scale enclosed automation)"
            className="absolute top-0 bottom-0 w-2 -ml-1 cursor-ew-resize z-10 hover:bg-cyan-400/50"
            style={{ left: beatToX(timeSelection.startBeat) }}
          />
          <div
            onMouseDown={(e) => startTimeSelectionEdgeDrag(e, 'right')}
            title="Drag selection edge (Alt+Drag: time-scale enclosed automation)"
            className="absolute top-0 bottom-0 w-2 -ml-1 cursor-ew-resize z-10 hover:bg-cyan-400/50"
            style={{ left: beatToX(timeSelection.endBeat) }}
          />
        </>
      )}

      {/* Segment Curve Handles */}
      {sortedPoints.map((pt, idx) => {
        if (idx >= sortedPoints.length - 1) return null;
        const nextPt = sortedPoints[idx + 1];
        const midBeat = (pt.time + nextPt.time) * 0.5;
        const midVal = evaluateAutomationPoints([pt, nextPt], midBeat, pt.value);
        const cx = beatToX(midBeat);
        const cy = valToY(midVal);
        const isHovered = hoveredSegIndex === idx;
        if (!isHovered && Math.abs(pt.curve ?? 0) < 0.01) return null;
        return (
          <div
            key={`seg_h_${idx}`}
            onMouseDown={(e) => startSegmentInteraction(e, idx)}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (e.altKey) {
                const reset = sortedPoints.map((p, i) => (i === idx ? { ...p, curve: 0 } : p));
                onChange(reset, true);
              }
            }}
            title="Alt+Drag: Bend curve | Ctrl+Drag: Shift segment vertically | Alt+DblClick: Linear"
            className="absolute w-2.5 h-2.5 -ml-[5px] -mt-[5px] rotate-45 border border-white/80 bg-[#0b0d14] hover:scale-125 transition-transform z-20 cursor-ns-resize"
            style={{
              left: cx,
              top: cy,
              borderColor: strokeColor,
            }}
          />
        );
      })}

      {/* Interactive Automation Points */}
      {sortedPoints.map((pt, idx) => {
        const px = beatToX(pt.time);
        const py = valToY(pt.value);
        const isSelected = selectedPointIndex === idx;
        return (
          <div
            key={pt.id || `pt_${idx}`}
            onMouseDown={(e) => startPointDrag(e, idx)}
            onDoubleClick={(e) => {
              e.stopPropagation();
              const next = sortedPoints.filter((_, i) => i !== idx);
              setSelectedPointIndex(null);
              onChange(next, true);
            }}
            title={`${formatBeatPosition(pt.time, 4, oneBasedRuler)} • ${formatAutomationValue(pt.value, operator, parameterDescriptor)} (DblClick: delete | Alt+Drag: symmetric S-curve)`}
            className={`absolute w-3 h-3 -ml-1.5 -mt-1.5 rounded-full border-2 z-30 cursor-grab active:cursor-grabbing transition-transform ${
              isSelected ? 'scale-125 ring-2 ring-white/50' : 'hover:scale-125'
            }`}
            style={{
              left: px,
              top: py,
              backgroundColor: isSelected ? '#ffffff' : '#0b0d14',
              borderColor: strokeColor,
            }}
          />
        );
      })}

      {/* Cursor Evaluation Readout (Direct DOM update — 0 React re-renders) */}
      <div
        ref={hoverReadoutRef}
        style={{ display: 'none' }}
        className="pointer-events-none absolute top-1 right-1.5 px-1.5 py-0.5 rounded bg-black/75 border border-white/10 text-[9px] font-mono text-gray-200 z-40"
      >
        <span ref={hoverBeatRef} />
        <span ref={hoverValRef} style={{ color: strokeColor }} />
      </div>
    </div>
  );
};
