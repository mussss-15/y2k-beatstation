import { useEffect, useMemo, useState } from 'react';
import { Button } from '@y2k/ui-kit';

export interface PaletteCommand {
  readonly id: string;
  readonly titleTh: string;
  readonly shortcut?: string;
  readonly run: () => void;
}

export interface CommandPaletteProps {
  readonly open: boolean;
  readonly commands: readonly PaletteCommand[];
  readonly onClose: () => void;
}

/**
 * TOOL-12: Searchable Command Palette (Cmd/Ctrl+K) for desktop & quick power actions.
 */
export function CommandPalette({ open, commands, onClose }: CommandPaletteProps) {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) =>
        c.titleTh.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q) ||
        (c.shortcut?.toLowerCase().includes(q) ?? false),
    );
  }, [commands, query]);

  if (!open) return null;

  return (
    <>
      <div className="yk-sheet-backdrop" onClick={onClose} aria-hidden="true" />
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Command Palette"
        style={{
          position: 'fixed',
          top: '12dvh',
          left: '50%',
          transform: 'translateX(-50%)',
          width: 'min(92vw, 520px)',
          maxHeight: '72dvh',
          zIndex: 70,
          backgroundColor: 'var(--kati-0)',
          border: '1.5px solid var(--kati-200)',
          borderRadius: 'var(--radius-md)',
          boxShadow: '0 4px 0 var(--kati-200)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div style={{ padding: 10, borderBottom: '1.5px solid var(--kati-200)', display: 'flex', gap: 8 }}>
          <input
            autoFocus
            type="text"
            placeholder="พิมพ์คำสั่ง... (เช่น เล่น, Undo, สุ่มบีท, ส่งออก)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ flex: 1 }}
          />
          <Button onClick={onClose}>ปิด</Button>
        </div>
        <div style={{ overflowY: 'auto', padding: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {filtered.map((cmd) => (
            <Button
              key={cmd.id}
              onClick={() => {
                cmd.run();
                onClose();
              }}
              style={{ justifyContent: 'space-between', width: '100%' }}
            >
              <span>{cmd.titleTh}</span>
              {cmd.shortcut && <span className="mono" style={{ fontSize: 11, opacity: 0.75 }}>{cmd.shortcut}</span>}
            </Button>
          ))}
          {filtered.length === 0 && (
            <div style={{ padding: 12, textAlign: 'center', fontSize: 13, color: 'var(--ink-700)' }}>
              ไม่พบคำสั่งที่ตรงกับ &quot;{query}&quot;
            </div>
          )}
        </div>
      </section>
    </>
  );
}
