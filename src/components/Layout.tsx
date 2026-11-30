import { EyeOff, PanelsTopLeft, RotateCcw } from 'lucide-react';
import { Children, isValidElement, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactElement, type ReactNode } from 'react';
import { Group, Panel, Separator, useDefaultLayout } from 'react-resizable-panels';
import { layoutStorage, mobileHeightKey, PAGE_TITLES, PANELS, useHiddenCount, useLayout, usePage } from '../lib/layout';
import { useIsMobile } from '../lib/useMedia';

import { Empty, Switch } from './ui';

interface PaneProps {
  /** Unique within its Split; also the key used to save sizes. */
  id: string;
  children: ReactNode;
  /** Sizes: numbers are pixels, strings like "30%" are percentages of the split. */
  defaultSize?: number | string;
  minSize?: number | string;
  maxSize?: number | string;
  /** Phones: starting height of a drag-resizable pane. Omit to let the pane size to its content. */
  mobileHeight?: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * A resizable row or column of panes. Drag the gap between two panes to resize them; double-click
 * it to restore the default split. Sizes are remembered per page. On phones the panes stack and
 * scroll, and panes with a `mobileHeight` get a drag handle at the bottom instead.
 */
export function Split({
  id,
  orientation = 'horizontal',
  inner,
  children,
  className,
}: {
  id: string;
  orientation?: 'horizontal' | 'vertical';
  /** Split inside one panel: a hairline divider instead of a gap. */ inner?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const route = usePage();
  const mobile = useIsMobile();
  const version = useLayout((s) => s.version);
  const panes = Children.toArray(children).filter(isValidElement) as ReactElement<PaneProps>[];
  const groupId = `sx-${route}-${id}`;
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({ id: groupId, panelIds: panes.map((p) => p.props.id), storage: layoutStorage });

  if (!panes.length) return null;
  if (mobile) return <div className={`split-stack ${className ?? ''}`}>{panes}</div>;
  return (
    <div className={`split-host ${className ?? ''}`}>
      <Group key={version} id={groupId} orientation={orientation} defaultLayout={defaultLayout} onLayoutChanged={onLayoutChanged} className="split">
        {panes.flatMap((p, i) => (i ? [<Separator key={`sep-${p.props.id}`} className={`sep sep-${orientation} ${inner ? 'sep-inner' : ''}`} />, p] : [p]))}
      </Group>
    </div>
  );
}

export function Pane({ id, children, defaultSize, minSize, maxSize, mobileHeight, className, style }: PaneProps) {
  const mobile = useIsMobile();
  if (mobile)
    return (
      <MobilePane id={id} height={mobileHeight} className={className} style={style}>
        {children}
      </MobilePane>
    );
  return (
    <Panel id={id} defaultSize={defaultSize} minSize={minSize} maxSize={maxSize} className={`pane ${className ?? ''}`} style={style}>
      {children}
    </Panel>
  );
}

function MobilePane({ id, height, className, style, children }: { id: string; height?: string; className?: string; style?: CSSProperties; children: ReactNode }) {
  const route = usePage();
  const version = useLayout((s) => s.version);
  const key = mobileHeightKey(route, id);
  const read = () => Number(localStorage.getItem(key)) || null;
  const [h, setH] = useState<number | null>(read);
  const latest = useRef(h);
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => setH(read()), [version, key]);

  if (!height)
    return (
      <div className={`pane ${className ?? ''}`} style={style}>
        {children}
      </div>
    );

  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const handle = e.currentTarget;
    const startY = e.clientY;
    const startH = el.current!.getBoundingClientRect().height;
    handle.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      latest.current = Math.max(140, Math.round(startH + ev.clientY - startY));
      setH(latest.current);
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      if (latest.current) localStorage.setItem(key, String(latest.current));
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  };

  return (
    <div ref={el} className={`pane m-resizable ${className ?? ''}`} style={{ ...style, height: h ? `${h}px` : height }}>
      {children}
      <div className="m-grip" role="separator" aria-orientation="horizontal" aria-label="Drag to resize" onPointerDown={onDown} onDoubleClick={() => (localStorage.removeItem(key), setH(null))}>
        <span />
      </div>
    </div>
  );
}

/** The small "hide" icon in a panel header. Hidden panels come back from the Layout menu. */
export function HideButton({ id, className }: { id: string; className?: string }) {
  const route = usePage();
  const setHidden = useLayout((s) => s.setHidden);
  const label = (PANELS[route] ?? []).find((p) => p.id === id)?.label ?? 'panel';
  return (
    <button className={`icon-btn sm hide-btn ${className ?? ''}`} onClick={() => setHidden(route, id, true)} aria-label={`Hide ${label}`} data-tip="Hide panel" data-tip-pos="bottom">
      <EyeOff size={14} />
    </button>
  );
}

/** Top-bar menu: show or hide each section of the current page, or reset the page layout. */
export function LayoutMenu() {
  const route = usePage();
  const mobile = useIsMobile();
  const hidden = useLayout((s) => s.hidden);
  const setHidden = useLayout((s) => s.setHidden);
  const reset = useLayout((s) => s.reset);
  const count = useHiddenCount(route);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);
  useEffect(() => setOpen(false), [route]);

  if (!PANELS[route] || (mobile && route === 'charts')) return null;
  return (
    <div className="layout-menu" ref={root}>
      <button className={`icon-btn ${open ? 'on' : ''}`} onClick={() => setOpen(!open)} aria-label="Page layout" aria-expanded={open} aria-haspopup="dialog" data-tip={open ? undefined : 'Layout'} data-tip-pos="bottom">
        <PanelsTopLeft size={17} />
        {count > 0 && <span className="badge num">{count}</span>}
      </button>
      {open && (
        <div className="popover" role="dialog" aria-label={`${PAGE_TITLES[route] ?? ''} layout`}>
          <div className="popover-head">
            <b>{PAGE_TITLES[route]} panels</b>
            <span className="faint">{route === 'settings' ? 'Show or hide sections' : 'Drag the gaps between panels to resize'}</span>
          </div>
          <ul className="popover-list">
            {(PANELS[route] ?? []).map((p) => {
              const on = !hidden[`${route}.${p.id}`];
              return (
                <li key={p.id}>
                  <span className={on ? '' : 'faint'}>{p.label}</span>
                  <Switch on={on} onChange={(v) => setHidden(route, p.id, !v)} label={`Show ${p.label}`} />
                </li>
              );
            })}
          </ul>
          <div className="popover-foot">
            <button className="btn sm ghost block" onClick={() => reset(route)}>
              <RotateCcw size={13} /> Reset layout
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Shown when every section of a page is hidden. */
export function AllHidden() {
  const route = usePage();
  const reset = useLayout((s) => s.reset);
  return (
    <div className="panel" style={{ flex: 1, minHeight: 260 }}>
      <Empty icon={<EyeOff size={18} />} title="Every panel on this page is hidden">
        Bring them back from the Layout menu in the top bar, or restore the default layout.
        <div style={{ marginTop: 12 }}>
          <button className="btn primary" onClick={() => reset(route)}>
            <RotateCcw size={14} /> Show all panels
          </button>
        </div>
      </Empty>
    </div>
  );
}
