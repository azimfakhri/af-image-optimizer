import { useState } from 'react';
import { MIN_SRCSET_WIDTH, parseWidths, SRCSET_WIDTHS } from '../lib/srcset';
import type { SrcsetConfig } from '../store';

interface Props {
  config: SrcsetConfig | null;
  onChange: (c: SrcsetConfig | null) => void;
  sizes: string;
  onSizes: (s: string) => void;
}

/** Responsive export: extra widths, JPEG fallback, and the `sizes` used in the HTML snippet. */
export function SrcsetPanel({ config, onChange, sizes, onSizes }: Props) {
  const [widthsText, setWidthsText] = useState((config?.widths ?? SRCSET_WIDTHS).join(', '));
  const parsed = parseWidths(widthsText);
  const apply = () => {
    if (config && parsed && parsed.join() !== config.widths.join()) onChange({ ...config, widths: parsed });
  };

  return (
    <fieldset className="mt-3 space-y-2 rounded-2xl border border-line bg-surface p-4">
      <legend className="sr-only">Responsive sizes</legend>
      <label className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
        <input
          type="checkbox"
          checked={!!config}
          onChange={(e) => onChange(e.target.checked ? { widths: parsed ?? SRCSET_WIDTHS, fallback: false } : null)}
        />
        Responsive sizes (srcset)
        <span className="font-normal text-muted">Also export smaller widths, plus HTML to copy.</span>
      </label>
      {config && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <label className="flex items-center gap-2">
            Widths
            <input
              aria-label="Srcset widths"
              aria-invalid={!parsed}
              className="input w-44"
              value={widthsText}
              // Applied on blur or Enter, not per keystroke: typing 1200 would otherwise encode at 1, 12 and 120 px.
              onChange={(e) => setWidthsText(e.target.value)}
              onBlur={apply}
              onKeyDown={(e) => e.key === 'Enter' && apply()}
            />
            px
          </label>
          <label className="flex items-center gap-2">
            sizes
            <input aria-label="Sizes attribute" className="input w-44" value={sizes} onChange={(e) => onSizes(e.target.value)} />
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={config.fallback} onChange={(e) => onChange({ ...config, fallback: e.target.checked })} />
            JPEG fallback (&lt;picture&gt;)
          </label>
          <p className="basis-full text-xs text-muted">
            The preset size is the largest; widths at, above or just below it are skipped. {!parsed && <span className="text-danger">{`Enter widths like 600, 1200 (at least ${MIN_SRCSET_WIDTH}).`}</span>}
          </p>
        </div>
      )}
    </fieldset>
  );
}
