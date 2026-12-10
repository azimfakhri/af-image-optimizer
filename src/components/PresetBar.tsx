import { PRESETS, type Preset } from '../lib/presets';

export function PresetBar({ value, onChange, saved = [] }: { value: string; onChange: (id: string) => void; saved?: Preset[] }) {
  return (
    <div role="radiogroup" aria-label="Preset" className="flex flex-wrap gap-2">
      {[...PRESETS, ...saved].map((p) => (
        <button
          key={p.id}
          type="button"
          role="radio"
          aria-checked={value === p.id}
          title={p.hint}
          onClick={() => onChange(p.id)}
          className={`chip ${value === p.id ? 'chip-on' : ''}`}
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}
