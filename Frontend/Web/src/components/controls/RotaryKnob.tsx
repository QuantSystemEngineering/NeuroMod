import React, { useRef } from 'react';
import { KnobConfig, dragNorm, normToValue, valueToNorm } from './knobMath';
import { JuceBridge } from '../../services/JuceBridge';
import { MidiLearnable } from './MidiLearnable';

interface Props extends KnobConfig {
  value: number;
  label?: string;
  paramId?: string;
  size?: number;
  accentColor?: string;
  formatValue?: (v: number) => string;
  onChange: (v: number) => void;
  onGestureStart?: () => void;
  onGestureEnd?: () => void;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number): { x: number; y: number } {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number): string {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = Math.abs(endAngle - startAngle) <= 180 ? '0' : '1';
  const sweep = endAngle >= startAngle ? '0' : '1';
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} ${sweep} ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

export const RotaryKnob: React.FC<Props> = ({
  value,
  label,
  paramId,
  size = 48,
  accentColor = '#38bdf8',
  formatValue,
  onChange,
  onGestureStart,
  onGestureEnd,
  mode,
  min,
  max,
}) => {
  const cfg = { mode, min, max };
  const drag = useRef<{ y: number; n: number } | null>(null);
  const gestureActive = useRef(false);
  const norm = valueToNorm(value, cfg);
  const angle = -135 + norm * 270;

  const endGesture = () => {
    drag.current = null;
    if (gestureActive.current) {
      gestureActive.current = false;
      if (paramId) {
        void JuceBridge.getInstance().endParameterGesture(paramId);
      }
      onGestureEnd?.();
    }
  };

  const cx = 24;
  const cy = 24;
  const r = 18;
  const trackArc = describeArc(cx, cy, r, -135, 135);
  const valueStart = mode === 'bipolar' ? 0 : -135;
  const hasArc = Math.abs(angle - valueStart) > 0.5;
  const valueArc = hasArc
    ? describeArc(cx, cy, r, Math.min(valueStart, angle), Math.max(valueStart, angle))
    : '';
  const displayValue = formatValue ? formatValue(value) : value.toFixed(1);
  const learnId = paramId || (label ? `knob_${label.toLowerCase().replace(/[^a-z0-9]+/g, '_')}` : 'knob_param');

  return (
    <MidiLearnable
      targetId={learnId}
      label={label || paramId || 'Rotary Knob'}
      module="Controls"
      onMidiValue={(norm01) => onChange(normToValue(norm01, cfg))}
    >
    <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: 2, userSelect: 'none' }}>
      <div
        role="slider"
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        data-testid="rotary-knob"
        title={label ? `${label}: ${displayValue} (Drag to adjust, Shift+Drag fine, Double-click reset)` : `${displayValue} (Shift+Drag fine, Double-click reset)`}
        style={{ width: size, height: size, touchAction: 'none', position: 'relative', cursor: 'ns-resize' }}
        onPointerDown={(e) => {
          try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch (_) { /* noop */ }
          drag.current = { y: e.clientY, n: norm };
          if (!gestureActive.current) {
            gestureActive.current = true;
            if (paramId) {
              void JuceBridge.getInstance().beginParameterGesture(paramId);
            }
            onGestureStart?.();
          }
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          onChange(normToValue(dragNorm(drag.current.n, drag.current.y - e.clientY, e.shiftKey), cfg));
        }}
        onPointerUp={endGesture}
        onPointerCancel={endGesture}
        onDoubleClick={() => {
          if (paramId) void JuceBridge.getInstance().beginParameterGesture(paramId);
          onChange(normToValue(mode === 'bipolar' ? 0.5 : 0, cfg));
          if (paramId) void JuceBridge.getInstance().endParameterGesture(paramId);
        }}
      >
        <svg viewBox="0 0 48 48" width={size} height={size} style={{ display: 'block' }}>
          {/* Outer Track Arc */}
          <path d={trackArc} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="3.2" strokeLinecap="round" />
          {/* Active Value Arc */}
          {hasArc && (
            <path d={valueArc} fill="none" stroke={accentColor} strokeWidth="3.2" strokeLinecap="round" />
          )}
          {/* Inner Cap */}
          <circle cx={cx} cy={cy} r="13.5" fill="#121622" stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
          {/* Pointer Needle */}
          <g transform={`rotate(${angle} ${cx} ${cy})`}>
            <line x1={cx} y1={cy - 11} x2={cx} y2={cy - 3} stroke="#f8fafc" strokeWidth="2.2" strokeLinecap="round" />
          </g>
        </svg>
      </div>
      {label && <span style={{ fontSize: 9, color: '#94a3b8', fontFamily: 'monospace', textTransform: 'uppercase' }}>{label}</span>}
      {formatValue && <span style={{ fontSize: 9, color: '#e2e8f0', fontFamily: 'monospace', fontWeight: 700 }}>{displayValue}</span>}
    </div>
    </MidiLearnable>
  );
};
export default RotaryKnob;
