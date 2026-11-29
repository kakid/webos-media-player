import { FocusContext, setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { useFocusable } from '../platform/focus';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, Chip, Field, Spinner, Toggle, scrollIntoView } from '../components/ui';
import { DlnaDiscovery, DlnaFolderPicker } from '../components/DlnaSetup';
import { newSourceId, hasBuiltinTmdbKey, useSettings } from '../library/settings';
import { useIndexer } from '../library/indexer';
import { useLibrary } from '../library/store';
import { createAdapter, SOURCE_LABELS } from '../sources/registry';
import type { DlnaConfig, JellyfinConfig, SourceConfig, SourceKind, UsbConfig } from '../sources/types';
import { getDeviceInfo, isWebOS } from '../platform/webos';
import { isKeyboardOpen } from '../platform/keyboard';
import { useBackHandler } from '../platform/back';
import { APP_INFO, COPYRIGHT, LICENSE_TEXT } from '../about';

const PANE_KEY = 'SETTINGS_PANE';
const NAV_KEY = 'SETTINGS_NAV';
const KEEP_KEY = 'SETTINGS_KEEP_SOURCE';

/** Stroked glyphs rather than emoji: these sit on the white focus fill and must invert with it. */
const SOURCE_PATHS: Record<SourceKind, string> = {
  jellyfin:
    'M12 3.4c3.9 0 7 1 7 2.2s-3.1 2.2-7 2.2-7-1-7-2.2 3.1-2.2 7-2.2M5 5.6v12.8c0 1.2 3.1 2.2 7 2.2s7-1 7-2.2V5.6M5 12c0 1.2 3.1 2.2 7 2.2s7-1 7-2.2',
  dlna: 'M12 17.6h0M9.1 14.6a4.1 4.1 0 0 1 5.8 0M6.2 11.4a8.2 8.2 0 0 1 11.6 0M3.3 8.2a12.3 12.3 0 0 1 17.4 0',
  usb: 'M9 3v4M15 3v4M7 7h10v6.5a5 5 0 0 1-10 0zM12 18.5V21',
};

const FOLDER_PATH = 'M3 6.2h5.6L10.6 8.8H21v9.6H3z';

function SourceIcon({ kind, size }: { kind: SourceKind; size?: number }) {
  return <Glyph d={SOURCE_PATHS[kind]} size={size} />;
}

type CategoryId = 'sources' | 'library' | 'metadata' | 'appearance' | 'playback' | 'about';

interface Category {
  id: CategoryId;
  icon: ReactNode;
  label: string;
}

/** Same stroked glyph language as the nav rail, so icons invert on the focused pill. */
function Glyph({ d, size = 26 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Palette: needs a second, heavier stroke for the paint dots, so it isn't a plain Glyph. */
function PaletteGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
      <path
        d="M12 3.5a8.5 8.5 0 0 0 0 17c1 0 1.6-.8 1.2-1.7-.5-1.1.3-2.3 1.5-2.3H17a4.5 4.5 0 0 0 4.5-4.5c0-4.7-4.3-8.5-9.5-8.5z"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.7}
        strokeLinejoin="round"
      />
      <path
        d="M8.2 8.4h0M6.7 12.6h0M9.9 16.4h0M13.4 7.3h0"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.6}
        strokeLinecap="round"
      />
    </svg>
  );
}

const CATEGORIES: Category[] = [
  { id: 'sources', icon: <Glyph d="M4 4.5h16v6H4zM4 13.5h16v6H4zM7.5 7.5h0M7.5 16.5h0" />, label: 'Media sources' },
  { id: 'library', icon: <Glyph d="M20.5 12a8.5 8.5 0 1 1-2.6-6.1M20 3.5V8h-4.5" />, label: 'Library & scanning' },
  { id: 'metadata', icon: <Glyph d="M3.5 5h17v14h-17zM8 5v14M16 5v14M3.5 9.5H8M3.5 14.5H8M16 9.5h4.5M16 14.5h4.5" />, label: 'Metadata' },
  { id: 'appearance', icon: <PaletteGlyph />, label: 'Appearance' },
  { id: 'playback', icon: <Glyph d="M12 3.2a8.8 8.8 0 1 0 0 17.6 8.8 8.8 0 0 0 0-17.6M10.4 8.4 15.6 12l-5.2 3.6z" />, label: 'Playback' },
  { id: 'about', icon: <Glyph d="M12 3.2a8.8 8.8 0 1 0 0 17.6 8.8 8.8 0 0 0 0-17.6M12 11v6M12 7.4h0" />, label: 'About & reset' },
];

const LANGUAGES = [
  { code: 'en-US', label: 'English' },
  { code: 'fr-FR', label: 'Français' },
  { code: 'de-DE', label: 'Deutsch' },
  { code: 'es-ES', label: 'Español' },
  { code: 'it-IT', label: 'Italiano' },
  { code: 'nl-NL', label: 'Nederlands' },
  { code: 'pt-BR', label: 'Português' },
];

function blankSource(kind: SourceKind): SourceConfig {
  const base = { id: newSourceId(), enabled: true };
  switch (kind) {
    case 'jellyfin':
      return { ...base, kind, label: 'Jellyfin', baseUrl: '', username: '', password: '' } as JellyfinConfig;
    case 'dlna':
      return { ...base, kind, label: 'DLNA server', descriptionUrl: '' } as DlnaConfig;
    case 'usb':
      return { ...base, kind, label: 'USB drive' } as UsbConfig;
  }
}

/** Strips scheme, port-path and trailing path so long device URLs read as "192.168.1.68". */
function hostOf(address: string): string {
  const bare = address.trim().replace(/^[a-z]+:\/\//i, '');
  return bare.split('/')[0] ?? '';
}

/** The one thing standing between this source and a working scan, if any. */
function sourceProblem(source: SourceConfig): string | undefined {
  if (!source.label.trim()) return 'Give this source a name so you can tell it apart in the list.';
  switch (source.kind) {
    case 'jellyfin':
      if (!hostOf(source.baseUrl)) return 'Enter the server address, for example 192.168.1.10:8096.';
      if (!source.username.trim()) return 'Enter the user name you sign in to Jellyfin with.';
      return undefined;
    case 'dlna':
      if (!hostOf(source.descriptionUrl)) return 'Find the server on your network, or type its address in.';
      return undefined;
    case 'usb':
      return undefined;
  }
}

interface Health {
  tone: 'ok' | 'error' | 'idle';
  label: string;
  detail?: string;
}

function sourceHealth(source: SourceConfig): Health {
  if (!source.lastTestAt) return { tone: 'idle', label: 'Not checked yet', detail: 'Run a check to confirm it works.' };
  if (source.lastTestOk) return { tone: 'ok', label: 'Reachable', detail: `Checked ${timeAgo(source.lastTestAt)}` };
  return { tone: 'error', label: 'Cannot connect', detail: source.lastTestMessage };
}

function sourceSummary(source: SourceConfig): string {
  switch (source.kind) {
    case 'jellyfin':
      return hostOf(source.baseUrl) || 'No address yet';
    case 'dlna': {
      const host = hostOf(source.descriptionUrl) || 'No address yet';
      const folders = source.folders?.length ?? 0;
      return folders > 0 ? `${host} · ${folders} folder${folders === 1 ? '' : 's'}` : `${host} · whole server`;
    }
    case 'usb':
      return 'Attached USB storage';
  }
}

function timeAgo(timestamp?: number): string {
  if (!timestamp) return 'never';
  const minutes = Math.round((Date.now() - timestamp) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

/* ---------------- Layout primitives ---------------- */

function Group({ title, hint, children }: { title: string; hint?: ReactNode; children?: ReactNode }) {
  return (
    <section className="group">
      <h3 className="group__title">{title}</h3>
      {hint !== undefined && <p className="group__hint">{hint}</p>}
      {children}
    </section>
  );
}

function ChipRow<T extends string | number>({
  values,
  current,
  onPick,
  render,
}: {
  values: readonly T[];
  current: T;
  onPick: (value: T) => void;
  render?: (value: T) => string;
}) {
  return (
    <div className="row">
      {values.map((value) => (
        <Chip
          key={value}
          label={render ? render(value) : String(value)}
          active={current === value}
          onPress={() => onPick(value)}
        />
      ))}
    </div>
  );
}

function CategoryItem({
  category,
  hint,
  active,
  locked,
  onSelect,
}: {
  category: Category;
  hint: string;
  active: boolean;
  locked: boolean;
  onSelect: () => void;
}) {
  const { ref, focused } = useFocusable({
    focusable: !locked,
    onEnterPress: () => setFocus(PANE_KEY),
    // The rail is a vertical list, so "right" always means "enter the pane".
    onArrowPress: (direction) => {
      if (direction !== 'right') return true;
      setFocus(PANE_KEY);
      return false;
    },
    onFocus: ({ node }) => {
      scrollIntoView(node as HTMLElement);
      onSelect();
    },
  });

  return (
    <div
      ref={ref as never}
      className={['catitem', active ? 'catitem--active' : '', focused ? 'catitem--focused' : '']
        .filter(Boolean)
        .join(' ')}
      onClick={locked ? undefined : onSelect}
    >
      <span className="catitem__icon">{category.icon}</span>
      <span className="catitem__text">
        <span className="catitem__label">{category.label}</span>
        <span className="catitem__hint">{hint}</span>
      </span>
    </div>
  );
}

/* ---------------- Source editor (sub-view) ---------------- */

function FolderRow({ path, onRemove }: { path: string; onRemove: () => void }) {
  const { ref, focused } = useFocusable({
    onEnterPress: onRemove,
    onFocus: ({ node }) => scrollIntoView(node as HTMLElement),
  });

  return (
    <div
      ref={ref as never}
      role="button"
      aria-label={`Stop indexing ${path}`}
      className={['folderrow', focused ? 'folderrow--focused' : ''].filter(Boolean).join(' ')}
      onClick={onRemove}
    >
      <Glyph d={FOLDER_PATH} size={22} />
      <span className="folderrow__path">{path}</span>
      <span className="folderrow__action">{focused ? 'Press OK to remove' : ''}</span>
      <span className="folderrow__x" aria-hidden="true">
        ✕
      </span>
    </div>
  );
}

function SourceEditor({
  source,
  isNew,
  onChange,
  onDelete,
}: {
  source: SourceConfig;
  isNew: boolean;
  onChange: (next: SourceConfig) => void;
  onDelete: () => void;
}) {
  const [testing, setTesting] = useState(false);
  const [pane, setPane] = useState<'none' | 'discover' | 'browse'>(
    // Typing a URL with a D-pad keyboard is the worst path, so offer discovery first.
    isNew && source.kind === 'dlna' ? 'discover' : 'none',
  );
  const [confirmDelete, setConfirmDelete] = useState(false);

  const problem = sourceProblem(source);
  const health = sourceHealth(source);

  useEffect(() => {
    if (confirmDelete) window.setTimeout(() => setFocus(KEEP_KEY), 0);
  }, [confirmDelete]);

  const test = async () => {
    setTesting(true);
    // The adapter caches tokens/control URLs as it goes; fold those into the draft
    // instead of letting the draft overwrite them afterwards.
    let resolved = source;
    const adapter = createAdapter(source, (next) => {
      resolved = next;
    });
    try {
      const message = await adapter.test();
      onChange({ ...resolved, lastTestAt: Date.now(), lastTestOk: true, lastTestMessage: message });
    } catch (error) {
      onChange({ ...resolved, lastTestAt: Date.now(), lastTestOk: false, lastTestMessage: (error as Error).message });
    } finally {
      setTesting(false);
    }
  };

  const folders = source.kind === 'dlna' ? (source.folders ?? []) : [];

  return (
    <>
      <header className="srcedit__head">
        <span className="srcedit__icon">
          <SourceIcon kind={source.kind} size={28} />
        </span>
        <span className="srcedit__id">
          <h2 className="srcedit__name">{source.label || SOURCE_LABELS[source.kind]}</h2>
          <p className="srcedit__kind">{SOURCE_LABELS[source.kind]}</p>
        </span>
        <span className={`healthpill healthpill--${health.tone}`}>
          <i />
          {health.label}
        </span>
      </header>

      <p className="srcedit__keys">
        <kbd>OK</kbd> change a value <span>·</span> <kbd>Back</kbd> done — changes are saved as you make them
      </p>

      <div className="srcedit">
        <div className="srcedit__main">
          <Group title="Server">
            {source.kind === 'dlna' && (
              <>
                <div className="row" style={{ marginBottom: 20 }}>
                  <Button
                    variant={hostOf(source.descriptionUrl) ? 'default' : 'primary'}
                    onPress={() => setPane(pane === 'discover' ? 'none' : 'discover')}
                  >
                    Find servers on my network
                  </Button>
                </div>

                {pane === 'discover' && (
                  <DlnaDiscovery
                    onClose={() => setPane('none')}
                    onPick={(server) => {
                      onChange({
                        ...source,
                        label: source.label === 'DLNA server' ? server.name : source.label,
                        descriptionUrl: server.descriptionUrl,
                        controlUrl: server.controlUrl,
                        // Object IDs belong to whichever server issued them.
                        folders: [],
                        lastTestAt: undefined,
                        lastTestOk: undefined,
                        lastTestMessage: undefined,
                      });
                      setPane('browse');
                    }}
                  />
                )}

                <Field
                  label="Address"
                  type="url"
                  placeholder="192.168.1.68"
                  hint={
                    source.controlUrl
                      ? 'Confirmed — this server answered on this address.'
                      : 'An IP address or hostname is enough; the usual DLNA locations are probed automatically.'
                  }
                  value={source.descriptionUrl}
                  onChange={(descriptionUrl) => onChange({ ...source, descriptionUrl, controlUrl: undefined })}
                />
              </>
            )}

            {source.kind === 'jellyfin' && (
              <>
                <Field
                  label="Address"
                  type="url"
                  placeholder="192.168.1.10:8096"
                  hint="Include the port — Jellyfin usually listens on 8096."
                  value={source.baseUrl}
                  onChange={(baseUrl) => onChange({ ...source, baseUrl, accessToken: undefined })}
                />
                <Field
                  label="User name"
                  value={source.username}
                  onChange={(username) => onChange({ ...source, username, accessToken: undefined })}
                />
                <Field
                  label="Password"
                  type="password"
                  value={source.password}
                  onChange={(password) => onChange({ ...source, password, accessToken: undefined })}
                />
              </>
            )}

            {source.kind === 'usb' && (
              <p className="group__hint">
                Reads the video index the TV already built for attached drives. Retail firmware often blocks this for
                other apps — if the check fails, share the drive over DLNA or Jellyfin instead.
              </p>
            )}

            <Field label="Name" value={source.label} onChange={(label) => onChange({ ...source, label })} />
          </Group>

          {source.kind === 'dlna' && (
            <Group
              title="Folders to index"
              hint={
                folders.length === 0
                  ? 'The whole server is indexed. Pick folders to narrow it down and speed up scans.'
                  : undefined
              }
            >
              {folders.map((folder) => (
                <FolderRow
                  key={folder.id}
                  path={folder.path}
                  onRemove={() =>
                    onChange({ ...source, folders: folders.filter((other) => other.id !== folder.id) })
                  }
                />
              ))}

              <div className="row" style={{ marginTop: folders.length > 0 ? 14 : 0 }}>
                <Button
                  disabled={!hostOf(source.descriptionUrl)}
                  onPress={() => setPane(pane === 'browse' ? 'none' : 'browse')}
                >
                  + Add folder
                </Button>
              </div>

              {pane === 'browse' && (
                <DlnaFolderPicker
                  key={source.controlUrl ?? source.descriptionUrl}
                  source={source}
                  onChange={onChange}
                  onClose={() => setPane('none')}
                />
              )}
            </Group>
          )}

          {source.kind === 'jellyfin' && (
            <Group title="Playback">
              <Toggle
                label="Force transcoding (HLS)"
                hint="Turn on only if direct play stutters or the TV refuses the codec."
                value={!!source.forceTranscode}
                onChange={(forceTranscode) => onChange({ ...source, forceTranscode })}
              />
            </Group>
          )}
        </div>

        <aside className="srcedit__aside">
          <div className={`srcstate srcstate--${health.tone}`}>
            <span className="srcstate__label">{health.label}</span>
            {health.detail !== undefined && <span className="srcstate__detail">{health.detail}</span>}
          </div>

          <Button block disabled={testing || problem !== undefined} onPress={() => void test()}>
            {testing ? (
              <>
                <Spinner /> Checking…
              </>
            ) : (
              'Check connection'
            )}
          </Button>
          {problem !== undefined && <p className="srcedit__problem">{problem}</p>}

          <div className="srcedit__facts">
            <div className="kv">
              <span>Type</span>
              <span>{SOURCE_LABELS[source.kind]}</span>
            </div>
            {source.kind !== 'usb' && (
              <div className="kv">
                <span>Address</span>
                <span>{hostOf(source.kind === 'jellyfin' ? source.baseUrl : source.descriptionUrl) || '—'}</span>
              </div>
            )}
            {source.kind === 'dlna' && (
              <div className="kv">
                <span>Indexing</span>
                <span>{folders.length === 0 ? 'Whole server' : `${folders.length} folder(s)`}</span>
              </div>
            )}
            <div className="kv">
              <span>Scanning</span>
              <span>{source.enabled ? 'Included' : 'Paused'}</span>
            </div>
          </div>

          {confirmDelete ? (
            <div className="srcedit__confirm">
              <p className="srcedit__problem">Remove “{source.label}” and everything it added to the library?</p>
              <Button block focusKey={KEEP_KEY} onPress={() => setConfirmDelete(false)}>
                Keep it
              </Button>
              <Button block variant="danger" onPress={onDelete}>
                Remove
              </Button>
            </div>
          ) : (
            <Button block variant="danger" onPress={() => setConfirmDelete(true)}>
              Remove source
            </Button>
          )}
        </aside>
      </div>
    </>
  );
}

/* ---------------- Category panes ---------------- */

function SourcesPane({ onEdit }: { onEdit: (source: SourceConfig, isNew: boolean) => void }) {
  const settings = useSettings();
  const [adding, setAdding] = useState(false);

  return (
    <>
      <div className="pane__head">
        <h2 className="pane__title">Media sources</h2>
        <p className="pane__hint">Where your videos come from. Add one for every server or drive you want to watch.</p>
      </div>

      {settings.sources.length === 0 && !adding && (
        <p className="group__hint">
          Nothing connected yet. Add a Jellyfin server, a DLNA/NAS share, or an attached USB drive to get started.
        </p>
      )}

      {settings.sources.map((source) => {
        const health = sourceHealth(source);
        return (
          <div className={['card', source.enabled ? '' : 'card--off'].filter(Boolean).join(' ')} key={source.id}>
            <div className="card__head">
              <span className="card__title">
                <span className="card__icon">
                  <SourceIcon kind={source.kind} size={24} />
                </span>
                {source.label}
              </span>
              <span className={`healthpill healthpill--${health.tone}`}>
                <i />
                {health.label}
              </span>
            </div>
            <p className="card__meta">
              {sourceSummary(source)} · {source.enabled ? 'included in scans' : 'paused'}
            </p>
            <div className="row" style={{ marginTop: 16 }}>
              <Button onPress={() => onEdit(source, false)}>Edit</Button>
              <Button onPress={() => settings.upsertSource({ ...source, enabled: !source.enabled })}>
                {source.enabled ? 'Pause' : 'Include in scans'}
              </Button>
            </div>
          </div>
        );
      })}

      {adding ? (
        <div className="card">
          <div className="card__title" style={{ marginBottom: 6 }}>
            What are you connecting to?
          </div>
          <p className="card__meta" style={{ marginBottom: 16 }}>
            Jellyfin gives the best results. DLNA works with most NAS boxes.
          </p>
          <div className="row">
            {(Object.keys(SOURCE_LABELS) as SourceKind[]).map((kind) => (
              <Chip
                key={kind}
                label={
                  <>
                    <SourceIcon kind={kind} size={22} />
                    {SOURCE_LABELS[kind]}
                  </>
                }
                onPress={() => {
                  setAdding(false);
                  onEdit(blankSource(kind), true);
                }}
              />
            ))}
            <Chip label="Cancel" onPress={() => setAdding(false)} />
          </div>
        </div>
      ) : (
        <Button variant="primary" onPress={() => setAdding(true)}>
          + Add a source
        </Button>
      )}
    </>
  );
}

function LibraryPane() {
  const indexer = useIndexer();
  const videos = useLibrary((state) => state.videos.length);
  const movies = useLibrary((state) => state.movies.size);
  const series = useLibrary((state) => state.series.size);
  const enabled = useSettings((state) => state.sources.filter((source) => source.enabled).length);

  const busy = indexer.phase === 'scanning' || indexer.phase === 'scraping';
  const percent =
    indexer.phase === 'scraping' && indexer.scrapeTotal > 0
      ? Math.round((indexer.scraped / indexer.scrapeTotal) * 100)
      : undefined;

  // The indexer refreshes the library itself as results come in.
  const scan = (rescrape = false) => indexer.run({ rescrape });

  return (
    <>
      <div className="pane__head">
        <h2 className="pane__title">Library &amp; scanning</h2>
        <p className="pane__hint">
          Scanning reads your sources and builds the index on this TV. Nothing is copied or moved.
        </p>
      </div>

      <div className="stats">
        <div className="stat">
          <span className="stat__value">{movies}</span>
          <span className="stat__label">Movies</span>
        </div>
        <div className="stat">
          <span className="stat__value">{series}</span>
          <span className="stat__label">Series</span>
        </div>
        <div className="stat">
          <span className="stat__value">{videos}</span>
          <span className="stat__label">Video files</span>
        </div>
        <div className="stat">
          <span className="stat__value stat__value--small">{timeAgo(indexer.lastRunAt)}</span>
          <span className="stat__label">Last scan</span>
        </div>
      </div>

      {busy && (
        <div className="card">
          <div className="card__head">
            <span className="card__title">
              {indexer.phase === 'scanning'
                ? `Scanning — ${indexer.discovered} file(s) found`
                : `Fetching metadata — ${indexer.scraped}/${indexer.scrapeTotal}`}
            </span>
            {percent !== undefined && <span className="card__meta">{percent}%</span>}
          </div>
          <p className="card__meta">{indexer.currentLabel || 'Working…'}</p>
          <div className="meter" style={{ marginTop: 14 }}>
            <i
              className={['meter__fill', percent === undefined ? 'meter__fill--pulse' : ''].filter(Boolean).join(' ')}
              style={{ width: `${percent ?? 100}%` }}
            />
          </div>
        </div>
      )}

      <Group
        title="Scan"
        hint={enabled === 0 ? 'No source is active — add or enable one first.' : `${enabled} source(s) will be read.`}
      >
        <div className="row">
          {busy ? (
            <Button variant="danger" onPress={() => indexer.cancel()}>
              ⏹ Stop scan
            </Button>
          ) : (
            <>
              <Button variant="primary" onPress={() => void scan()}>
                ⟳ Scan for new media
              </Button>
              <Button onPress={() => void scan(true)}>♻ Full rescan &amp; refresh metadata</Button>
            </>
          )}
        </div>
      </Group>

      {indexer.errors.length > 0 && (
        <Group title="Problems from the last scan">
          {indexer.errors.map((message) => (
            <p className="status status--error" key={message}>
              ✕ {message}
            </p>
          ))}
        </Group>
      )}
    </>
  );
}

function MetadataPane() {
  const settings = useSettings();
  const builtin = hasBuiltinTmdbKey();
  const [useOwnKey, setUseOwnKey] = useState(settings.tmdbApiKey.length > 0);

  return (
    <>
      <div className="pane__head">
        <h2 className="pane__title">Metadata</h2>
        <p className="pane__hint">
          {builtin
            ? 'Posters, summaries and episode art download automatically from TMDB. Nothing to set up.'
            : 'Posters, summaries and episode art are pulled from TMDB.'}
        </p>
      </div>

      <Group title="Language" hint="Titles and summaries are requested in this language first.">
        <div className="row">
          {LANGUAGES.map((language) => (
            <Chip
              key={language.code}
              label={language.label}
              active={settings.tmdbLanguage === language.code}
              onPress={() => settings.update({ tmdbLanguage: language.code })}
            />
          ))}
        </div>
      </Group>

      <Group title="Behaviour">
        <Toggle
          label="Fetch metadata automatically after a scan"
          hint="Turn off to keep scans quick and match titles later."
          value={settings.scrapeEnabled}
          onChange={(scrapeEnabled) => settings.update({ scrapeEnabled })}
        />
      </Group>

      <Group title="Advanced">
        {builtin && (
          <Toggle
            label="Use my own TMDB account"
            hint="Only needed if you would rather artwork was fetched with your own themoviedb.org key."
            value={useOwnKey}
            onChange={(next) => {
              setUseOwnKey(next);
              if (!next) settings.update({ tmdbApiKey: '' });
            }}
          />
        )}
        {(useOwnKey || !builtin) && (
          <Field
            label="API key (v3 auth)"
            type="password"
            placeholder="Paste your key from themoviedb.org"
            hint={
              settings.tmdbApiKey
                ? '✓ Saved — artwork will be fetched with this key.'
                : builtin
                  ? 'Free from themoviedb.org → Settings → API. Leave empty to keep using the built-in access.'
                  : 'Free from themoviedb.org → Settings → API. Without a key the library shows file names only.'
            }
            value={settings.tmdbApiKey}
            onChange={(tmdbApiKey) => settings.update({ tmdbApiKey })}
          />
        )}
      </Group>
    </>
  );
}

function AppearancePane() {
  const settings = useSettings();

  return (
    <>
      <div className="pane__head">
        <h2 className="pane__title">Appearance</h2>
        <p className="pane__hint">How the library looks from the sofa.</p>
      </div>

      <Group
        title="Interface size"
        hint="Text, buttons and posters together. Standard fits the screen; Compact shows more at once."
      >
        <ChipRow
          values={['compact', 'standard', 'large'] as const}
          current={settings.uiScale}
          onPick={(uiScale) => settings.update({ uiScale })}
          render={(scale) => scale[0].toUpperCase() + scale.slice(1)}
        />
      </Group>

      <Group
        title="Poster size"
        hint="Bigger posters read better from a distance; smaller ones fit more on screen."
      >
        <ChipRow
          values={['small', 'medium', 'large'] as const}
          current={settings.posterSize}
          onPick={(posterSize) => settings.update({ posterSize })}
          render={(size) => size[0].toUpperCase() + size.slice(1)}
        />
      </Group>

      <Group
        title="Titles"
        hint="Off, a poster is labelled only while it has focus — the artwork does the talking."
      >
        <Toggle
          label="Always show title and year under posters"
          hint="Handy when posters look alike or carry no readable title."
          value={settings.alwaysShowTitles}
          onChange={(alwaysShowTitles) => settings.update({ alwaysShowTitles })}
        />
      </Group>

      <Group title="Background">
        <Toggle
          label="Show backdrops behind the poster wall"
          hint="Cinematic, but slightly heavier on older TVs."
          value={settings.showBackdrops}
          onChange={(showBackdrops) => settings.update({ showBackdrops })}
        />
      </Group>

      <Group
        title="File names"
        hint="A title that looks wrong is always flagged on its details screen, file name included — turn this on to see the file name for every title."
      >
        <Toggle
          label="Show file names on details screens"
          hint="Prints the source file under the synopsis and on each episode, so you can tell which file a poster belongs to."
          value={settings.showFileNames}
          onChange={(showFileNames) => settings.update({ showFileNames })}
        />
      </Group>
    </>
  );
}

function PlaybackPane() {
  const settings = useSettings();

  return (
    <>
      <div className="pane__head">
        <h2 className="pane__title">Playback</h2>
        <p className="pane__hint">How the player responds while you watch.</p>
      </div>

      <Group title="Seek step" hint="How far the left/right arrows jump during playback.">
        <ChipRow
          values={[5, 10, 30, 60]}
          current={settings.seekStepSec}
          onPick={(seekStepSec) => settings.update({ seekStepSec })}
          render={(step) => `${step}s`}
        />
      </Group>

      <Group
        title="Mark as watched at"
        hint="Past this point a title counts as finished and leaves Continue watching."
      >
        <ChipRow
          values={[0.85, 0.9, 0.92, 0.95]}
          current={settings.finishedThreshold}
          onPick={(finishedThreshold) => settings.update({ finishedThreshold })}
          render={(value) => `${Math.round(value * 100)}%`}
        />
      </Group>
    </>
  );
}

/* ---------------- About ---------------- */

type AboutDoc = 'license' | 'notices';

const READER_KEY = 'ABOUT_READER';
const DOC_BUTTON_KEYS: Record<AboutDoc, string> = { license: 'ABOUT_LICENSE', notices: 'ABOUT_NOTICES' };

/**
 * Full-height viewer for license texts. A wall of text has nothing to focus,
 * so the body itself takes focus and Up/Down scroll it a screenful at a time;
 * Up from the top hands focus to the Back button.
 */
function Reader({
  title,
  meta,
  onClose,
  children,
}: {
  title: string;
  meta: string;
  onClose: () => void;
  children: ReactNode;
}) {
  // Smooth scrolls restart from wherever the last one has got to, so quick or
  // held presses would collapse into a single step; chain them off the target.
  const pending = useRef({ top: 0, at: 0 });

  const { ref, focused } = useFocusable<object, HTMLDivElement>({
    focusKey: READER_KEY,
    onArrowPress: (direction) => {
      const body = ref.current;
      if (!body || direction === 'left') return true;
      if (direction === 'right') return false;
      const now = Date.now();
      const from = now - pending.current.at < 600 ? pending.current.top : body.scrollTop;
      if (direction === 'up' && from <= 0) return true;
      const step = Math.round(body.clientHeight * 0.6);
      const top = Math.max(0, Math.min(body.scrollHeight - body.clientHeight, from + (direction === 'up' ? -step : step)));
      pending.current = { top, at: now };
      body.scrollTo({ top, behavior: 'smooth' });
      return false;
    },
  });

  return (
    <div className="reader">
      <div className="reader__head">
        <Button onPress={onClose}>‹ Back</Button>
        <div>
          <h2 className="pane__title">{title}</h2>
          <p className="pane__hint">{meta}</p>
        </div>
      </div>
      <div ref={ref} className={['reader__body', focused ? 'reader__body--focused' : ''].filter(Boolean).join(' ')}>
        {children}
      </div>
    </div>
  );
}

function AboutPane() {
  const device = getDeviceInfo();
  const wipe = useLibrary((state) => state.wipe);
  const videos = useLibrary((state) => state.videos.length);
  const [confirm, setConfirm] = useState(false);
  const [reading, setReading] = useState<AboutDoc | undefined>();
  const lastRead = useRef<AboutDoc | undefined>(undefined);

  const notices = APP_INFO.notices;
  const licenses = [...new Set(notices.map((notice) => notice.license))].sort();

  useBackHandler(() => setReading(undefined), reading !== undefined);

  // The reader replaces the pane's content, so focus has to follow it in and
  // come back to the button that opened it.
  useEffect(() => {
    const target = reading ? READER_KEY : lastRead.current && DOC_BUTTON_KEYS[lastRead.current];
    if (reading) lastRead.current = reading;
    if (!target) return;
    const timer = window.setTimeout(() => setFocus(target), 60);
    return () => window.clearTimeout(timer);
  }, [reading]);

  if (reading === 'license') {
    return (
      <Reader title="Deck license" meta={`${APP_INFO.license} · ${COPYRIGHT}`} onClose={() => setReading(undefined)}>
        <pre className="reader__text">{LICENSE_TEXT}</pre>
      </Reader>
    );
  }

  if (reading === 'notices') {
    return (
      <Reader
        title="Open-source notices"
        meta={`${notices.length} packages · ${licenses.join(', ')}`}
        onClose={() => setReading(undefined)}
      >
        <p className="reader__lead">
          Deck includes the open-source software below. Each package is listed with its version and license,
          followed by the notice its authors publish with it.
        </p>
        {notices.map((notice) => (
          <section key={`${notice.name}@${notice.version}`} className="notice">
            <h3 className="notice__name">
              {notice.name} <span className="notice__version">{notice.version}</span>
            </h3>
            <p className="notice__meta">
              {notice.license}
              {notice.source && ` · ${notice.source}`}
            </p>
            {notice.text ? (
              <pre className="reader__text">{notice.text}</pre>
            ) : (
              <p className="notice__missing">
                This package ships no license file. Its {notice.license} terms are published
                {notice.source ? ` at ${notice.source}` : ' by its authors'}.
              </p>
            )}
          </section>
        ))}
      </Reader>
    );
  }

  return (
    <>
      <div className="pane__head about__hero">
        <img className="about__icon" src="./largeIcon.png" alt="" width={104} height={104} />
        <div>
          <h2 className="pane__title">Deck</h2>
          <p className="about__tagline">Your media, on display</p>
          <p className="pane__hint">Movies and shows from Jellyfin, DLNA or USB, on a remote-friendly poster wall.</p>
        </div>
      </div>

      <Group title="Software">
        <div className="kv">
          <span>Version</span>
          <span>{APP_INFO.version}</span>
        </div>
        <div className="kv">
          <span>License</span>
          <span>{APP_INFO.license === 'MIT' ? 'MIT License' : APP_INFO.license}</span>
        </div>
        <div className="kv">
          <span>Copyright</span>
          <span>{COPYRIGHT}</span>
        </div>
        {APP_INFO.source && (
          <div className="kv">
            <span>Source code</span>
            <span>{APP_INFO.source}</span>
          </div>
        )}
      </Group>

      <Group
        title="License"
        hint="Deck is free, open-source software. You may use, copy, modify and share it, as long as the copyright and license notice come along. It is provided as is, without warranty of any kind."
      >
        <Button focusKey={DOC_BUTTON_KEYS.license} onPress={() => setReading('license')}>
          Read the license
        </Button>
      </Group>

      <Group
        title="Open-source components"
        hint={`Deck is built on ${notices.length} open-source packages, all under ${licenses.join(' or ')} licenses. Their notices ship with the app.`}
      >
        <Button focusKey={DOC_BUTTON_KEYS.notices} onPress={() => setReading('notices')}>
          View open-source notices
        </Button>
      </Group>

      <Group title="Privacy">
        <p className="about__text">
          No account, no analytics, no tracking. Your library index and settings stay on this TV. Deck only talks to
          the media servers you add and to TMDB for posters and details.
        </p>
      </Group>

      <Group title="Credits">
        <p className="about__text">
          Movie and TV metadata and artwork are provided by TMDB. Deck uses TMDB and the TMDB APIs but is not
          endorsed, certified, or otherwise approved by TMDB.
        </p>
        <p className="about__text">
          LG and webOS are trademarks of LG Electronics Inc. Jellyfin, Emby and DLNA are trademarks of their
          respective owners. Deck is an independent project, not affiliated with or endorsed by any of them.
        </p>
      </Group>

      <Group title="This device">
        <div className="kv">
          <span>Platform</span>
          <span>{isWebOS() ? 'LG webOS' : 'Web browser'}</span>
        </div>
        <div className="kv">
          <span>Model</span>
          <span>{device.modelName ?? '—'}</span>
        </div>
        <div className="kv">
          <span>webOS SDK</span>
          <span>{device.sdkVersion ?? '—'}</span>
        </div>
        <div className="kv">
          <span>Indexed videos</span>
          <span>{videos}</span>
        </div>
      </Group>

      <Group
        title="Reset"
        hint="Clearing removes the local index only — nothing is deleted from your servers or drives, and your sources and preferences are kept."
      >
        {confirm ? (
          <div className="row">
            <span className="group__hint" style={{ margin: 0 }}>
              Clear {videos} indexed video(s)?
            </span>
            <Button
              variant="danger"
              onPress={() => {
                setConfirm(false);
                void wipe();
              }}
            >
              Yes, clear it
            </Button>
            <Button onPress={() => setConfirm(false)}>Cancel</Button>
          </div>
        ) : (
          <Button variant="danger" onPress={() => setConfirm(true)}>
            🗑 Clear local library
          </Button>
        )}
      </Group>
    </>
  );
}

/* ---------------- Screen ---------------- */

function Pane({ children }: { children: ReactNode }) {
  const { ref, focusKey } = useFocusable({ focusKey: PANE_KEY, trackChildren: true });

  return (
    <FocusContext.Provider value={focusKey}>
      <div className="settings__pane" ref={ref as never}>
        {children}
      </div>
    </FocusContext.Provider>
  );
}

function CategoryNav({
  current,
  hints,
  locked,
  onSelect,
}: {
  current: CategoryId;
  hints: Record<CategoryId, string>;
  locked: boolean;
  onSelect: (id: CategoryId) => void;
}) {
  const { ref, focusKey } = useFocusable({ focusKey: NAV_KEY, trackChildren: true, saveLastFocusedChild: true });

  return (
    <FocusContext.Provider value={focusKey}>
      <div className={['settings__nav', locked ? 'settings__nav--locked' : ''].filter(Boolean).join(' ')} ref={ref as never}>
        <h1 className="settings__title">Settings</h1>
        {CATEGORIES.map((entry) => (
          <CategoryItem
            key={entry.id}
            category={entry}
            hint={hints[entry.id]}
            active={current === entry.id}
            locked={locked}
            onSelect={() => onSelect(entry.id)}
          />
        ))}
      </div>
    </FocusContext.Provider>
  );
}

export function Settings() {
  const settings = useSettings();
  const indexer = useIndexer();
  const videos = useLibrary((state) => state.videos.length);
  const purgeSource = useLibrary((state) => state.purgeSource);

  const [category, setCategory] = useState<CategoryId>('sources');
  const [editing, setEditing] = useState<SourceConfig | undefined>();
  // A source the user started but has not made usable yet is not worth keeping.
  const [isDraft, setIsDraft] = useState(false);

  const { ref, focusKey } = useFocusable({ focusKey: 'SCREEN', trackChildren: true, saveLastFocusedChild: true });

  // Editing a source rewrites the draft on every keystroke, so effects key off
  // the editor session (is one open, and on which source) rather than the draft
  // object; re-running them mid-edit would pull focus out of the field.
  const editingId = editing?.id;

  // Back closes the source editor before it leaves the screen. The virtual
  // keyboard still owns Back while it is open (see platform/back).
  useBackHandler(() => {
    setEditing(undefined);
    setIsDraft(false);
  }, editingId !== undefined);

  // Swapping views rebuilds the pane, so focus has to be re-seated by hand.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      // The virtual keyboard holds DOM focus on the input it is attached to;
      // moving spatial focus now would blur it and end the editing session.
      if (isKeyboardOpen()) return;
      setFocus(editingId === undefined ? NAV_KEY : PANE_KEY);
    }, 60);
    return () => window.clearTimeout(timer);
  }, [editingId]);

  const hints = useMemo<Record<CategoryId, string>>(() => {
    const active = settings.sources.filter((source) => source.enabled).length;
    return {
      sources:
        settings.sources.length === 0
          ? 'None yet — start here'
          : `${settings.sources.length} configured · ${active} active`,
      library:
        indexer.phase === 'scanning' || indexer.phase === 'scraping'
          ? 'Scan in progress…'
          : `${videos} videos · scanned ${timeAgo(indexer.lastRunAt)}`,
      metadata: settings.tmdbApiKey
        ? `Your TMDB key · ${settings.tmdbLanguage}`
        : hasBuiltinTmdbKey()
          ? `Automatic · ${settings.tmdbLanguage}`
          : 'Unavailable — no TMDB access',
      appearance: `${settings.posterSize} posters`,
      playback: `${settings.seekStepSec}s seek step`,
      about: `Deck ${APP_INFO.version} · ${APP_INFO.license} license`,
    };
  }, [settings, indexer.phase, indexer.lastRunAt, videos]);

  // Edits land in settings as they are made, so Back can never lose work.
  // A brand-new source is held back until it is complete enough to be useful.
  const editSource = (next: SourceConfig) => {
    setEditing(next);
    if (!isDraft || sourceProblem(next) === undefined) {
      settings.upsertSource(next);
      setIsDraft(false);
    }
  };

  return (
    <FocusContext.Provider value={focusKey}>
      <div className="screen settings" ref={ref as never}>
        <CategoryNav current={category} hints={hints} locked={editing !== undefined} onSelect={setCategory} />

        <Pane key={editing ? `edit-${editing.id}` : category}>
          {editing ? (
            <SourceEditor
              source={editing}
              isNew={isDraft}
              onChange={editSource}
              onDelete={() => {
                settings.removeSource(editing.id);
                void purgeSource(editing.id);
                setEditing(undefined);
                setIsDraft(false);
              }}
            />
          ) : category === 'sources' ? (
            <SourcesPane
              onEdit={(source, isNew) => {
                setEditing(source);
                setIsDraft(isNew);
              }}
            />
          ) : category === 'library' ? (
            <LibraryPane />
          ) : category === 'metadata' ? (
            <MetadataPane />
          ) : category === 'appearance' ? (
            <AppearancePane />
          ) : category === 'playback' ? (
            <PlaybackPane />
          ) : (
            <AboutPane />
          )}
        </Pane>
      </div>
    </FocusContext.Provider>
  );
}
