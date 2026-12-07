// On touch, picked words wait for one press of the mode's verb, because the handles are still moving when the selection lands.
export interface PickConfirmProps {
  at: { x: number; y: number };
  verb: string;
  onPress(): void;
}

// act from touchend: a tap collapses the selection before the click arrives
export default function PickConfirm({ at, verb, onPress }: PickConfirmProps) {
  return (
    <div className="pickconfirm" style={{ left: at.x, top: at.y }}
      onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }}>
      <button onClick={onPress} onTouchEnd={(e) => { e.preventDefault(); onPress(); }}>{verb}</button>
    </div>
  );
}
