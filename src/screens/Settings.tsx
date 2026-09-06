import { FocusContext, setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { useFocusable } from '../platform/focus';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button, Chip, Field, Option, Toggle, scrollIntoView } from '../components/ui';
import { DlnaDiscovery, DlnaFolderPicker } from '../components/DlnaSetup';
import { newSourceId, hasBuiltinTmdbKey, useSettings } from '../library/settings';
import { useIndexer } from '../library/indexer';
import { useLibrary } from '../library/store';
import { createAdapter, SOURCE_LABELS } from '../sources/registry';
import type { DlnaConfig, JellyfinConfig, SourceConfig, SourceKind, UsbConfig } from '../sources/types';
import { getDeviceInfo, isWebOS } from '../platform/webos';
import { RemoteKey } from '../platform/keys';

const PANE_KEY = 'SETTINGS_PANE';
const NAV_KEY = 'SETTINGS_NAV';

const SOURCE_ICONS: Record<SourceKind, string> = { jellyfin: '🧩', dlna: '📡', usb: '🔌' };

type CategoryId = 'sources' | 'library' | 'metadata' | 'appearance' | 'playback' | 'about';

interface Category {
  id: CategoryId;
  icon: string;
  label: string;
}

const CATEGORIES: Category[] = [
  { id: 'sources', icon: '🗄', label: 'Media sources' },
  { id: 'library', icon: '⟳', label: 'Library & scanning' },
  { id: 'metadata', icon: '🎞', label: 'Metadata' },
  { id: 'appearance', icon: '🎨', label: 'Appearance' },
  { id: 'playback', icon: '▶', label: 'Playback' },
  { id: 'about', icon: 'ℹ', label: 'About & reset' },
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
      return { ...base, kind, label: 'Jellyfin', baseUrl: 'http://', username: '', password: '' } as JellyfinConfig;
    case 'dlna':
      return { ...base, kind, label: 'DLNA server', descriptionUrl: 'http://' } as DlnaConfig;
    case 'usb':
      return { ...base, kind, label: 'USB drive' } as UsbConfig;
  }
}

function sourceSummary(source: SourceConfig): string {
  switch (source.kind) {
    case 'jellyfin':
      return source.baseUrl;
    case 'dlna':
      return `${source.descriptionUrl}${
        source.folders?.length ? ` · ${source.folders.length} folder(s)` : ' · whole server'
      }`;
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
  onSelect,
}: {
  category: Category;
  hint: string;
  active: boolean;
  onSelect: () => void;
}) {
  const { ref, focused } = useFocusable({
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
      onClick={onSelect}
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

function SourceEditor({
  source,
  onChange,
  onDone,
  onDelete,
}: {
  source: SourceConfig;
  onChange: (next: SourceConfig) => void;
  onDone: () => void;
  onDelete: () => void;
}) {
  const [status, setStatus] = useState<{ ok: boolean; message: string }>();
  const [testing, setTesting] = useState(false);
  const [pane, setPane] = useState<'none' | 'discover' | 'browse'>('none');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const test = async () => {
    setTesting(true);
    setStatus(undefined);
    try {
      const message = await createAdapter(source).test();
      setStatus({ ok: true, message });
    } catch (error) {
      setStatus({ ok: false, message: (error as Error).message });
    } finally {
      setTesting(false);
    }
  };

  return (
    <>
      <div className="pane__head">
        <h2 className="pane__title">
          {SOURCE_ICONS[source.kind]} {source.label || SOURCE_LABELS[source.kind]}
        </h2>
        <p className="pane__hint">{SOURCE_LABELS[source.kind]} · press Back to return to the list</p>
      </div>

      <Group title="Basics">
        <Field label="Name" value={source.label} onChange={(label) => onChange({ ...source, label })} />

        {source.kind === 'jellyfin' && (
          <>
            <Field
              label="Server address"
              type="url"
              placeholder="http://192.168.1.10:8096"
              hint="Include the port — Jellyfin usually listens on 8096."
              value={source.baseUrl}
              onChange={(baseUrl) => onChange({ ...source, baseUrl, accessToken: undefined })}
            />
            <Field
              label="Username"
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

        {source.kind === 'dlna' && (
          <Field
            label="Server address"
            type="url"
            placeholder="192.168.1.68"
            hint={
              source.controlUrl
                ? `Resolved to ${source.controlUrl}`
                : 'An IP or hostname is enough — the usual DLNA locations are probed automatically.'
            }
            value={source.descriptionUrl}
            onChange={(descriptionUrl) => onChange({ ...source, descriptionUrl, controlUrl: undefined })}
          />
        )}

        {source.kind === 'usb' && (
          <p className="group__hint">
            Reads the video index the TV already built for attached drives. Retail firmware often blocks this for
            third-party apps — if the test fails, share the drive over DLNA or Jellyfin instead.
          </p>
        )}
      </Group>

      {source.kind === 'dlna' && (
        <Group
          title="Folders to index"
          hint={
            (source.folders ?? []).length === 0
              ? 'The whole server is indexed. Pick folders to narrow it down and speed up scans.'
              : undefined
          }
        >
          {source.folders?.map((folder) => (
            <Option
              key={folder.id}
              label={`📁 ${folder.path}`}
              detail="✕ Remove"
              active
              onPress={() =>
                onChange({ ...source, folders: source.folders!.filter((other) => other.id !== folder.id) })
              }
            />
          ))}

          <div className="row" style={{ marginTop: 14 }}>
            <Button onPress={() => setPane(pane === 'discover' ? 'none' : 'discover')}>🔍 Find servers</Button>
            <Button onPress={() => setPane(pane === 'browse' ? 'none' : 'browse')}>📁 Browse folders</Button>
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
                });
                setPane('browse');
              }}
            />
          )}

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

      <Group title="Connection">
        {status && (
          <p className={`status ${status.ok ? 'status--ok' : 'status--error'}`}>
            {status.ok ? '✓ ' : '✕ '}
            {status.message}
          </p>
        )}
        <div className="row">
          <Button onPress={() => void test()}>{testing ? 'Testing…' : '⚡ Test connection'}</Button>
          <Button variant="primary" onPress={onDone}>
            ✓ Save &amp; close
          </Button>
        </div>
      </Group>

      <Group title="Danger zone">
        {confirmDelete ? (
          <div className="row">
            <span className="group__hint" style={{ margin: 0 }}>
              Remove “{source.label}” and its indexed titles?
            </span>
            <Button variant="danger" onPress={onDelete}>
              Yes, remove
            </Button>
            <Button onPress={() => setConfirmDelete(false)}>Keep it</Button>
          </div>
        ) : (
          <Button variant="danger" onPress={() => setConfirmDelete(true)}>
            🗑 Remove this source
          </Button>
        )}
      </Group>
    </>
  );
}

/* ---------------- Category panes ---------------- */

function SourcesPane({ onEdit }: { onEdit: (source: SourceConfig) => void }) {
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

      {settings.sources.map((source) => (
        <div className={['card', source.enabled ? '' : 'card--off'].filter(Boolean).join(' ')} key={source.id}>
          <div className="card__head">
            <span className="card__title">
              {SOURCE_ICONS[source.kind]} {source.label}
            </span>
            <span className={['badge', source.enabled ? 'badge--on' : ''].filter(Boolean).join(' ')}>
              {source.enabled ? 'Active' : 'Paused'}
            </span>
          </div>
          <p className="card__meta">{sourceSummary(source)}</p>
          <div className="row" style={{ marginTop: 16 }}>
            <Button onPress={() => onEdit(source)}>✎ Edit</Button>
            <Button onPress={() => settings.upsertSource({ ...source, enabled: !source.enabled })}>
              {source.enabled ? '⏸ Pause' : '▶ Enable'}
            </Button>
          </div>
        </div>
      ))}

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
                label={`${SOURCE_ICONS[kind]} ${SOURCE_LABELS[kind]}`}
                onPress={() => {
                  const source = blankSource(kind);
                  settings.upsertSource(source);
                  setAdding(false);
                  onEdit(source);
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
  const reload = useLibrary((state) => state.reload);
  const enabled = useSettings((state) => state.sources.filter((source) => source.enabled).length);

  const busy = indexer.phase === 'scanning' || indexer.phase === 'scraping';
  const percent =
    indexer.phase === 'scraping' && indexer.scrapeTotal > 0
      ? Math.round((indexer.scraped / indexer.scrapeTotal) * 100)
      : undefined;

  const scan = async (rescrape = false) => {
    await indexer.run({ rescrape });
    await reload();
  };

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

function AboutPane() {
  const device = getDeviceInfo();
  const wipe = useLibrary((state) => state.wipe);
  const videos = useLibrary((state) => state.videos.length);
  const [confirm, setConfirm] = useState(false);

  return (
    <>
      <div className="pane__head">
        <h2 className="pane__title">About &amp; reset</h2>
        <p className="pane__hint">NovaOS Player</p>
      </div>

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
  onSelect,
}: {
  current: CategoryId;
  hints: Record<CategoryId, string>;
  onSelect: (id: CategoryId) => void;
}) {
  const { ref, focusKey } = useFocusable({ focusKey: NAV_KEY, trackChildren: true, saveLastFocusedChild: true });

  return (
    <FocusContext.Provider value={focusKey}>
      <div className="settings__nav" ref={ref as never}>
        <h1 className="settings__title">Settings</h1>
        {CATEGORIES.map((entry) => (
          <CategoryItem
            key={entry.id}
            category={entry}
            hint={hints[entry.id]}
            active={current === entry.id}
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

  const [category, setCategory] = useState<CategoryId>('sources');
  const [editing, setEditing] = useState<SourceConfig | undefined>();

  const { ref, focusKey } = useFocusable({ focusKey: 'SCREEN', trackChildren: true, saveLastFocusedChild: true });

  // Back closes the source editor before it leaves the screen.
  useEffect(() => {
    if (!editing) return;
    const onKey = (event: KeyboardEvent) => {
      const isBack = event.keyCode === RemoteKey.Back || event.key === 'Backspace' || event.key === 'Escape';
      if (!isBack) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setEditing(undefined);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [editing]);

  // Swapping views rebuilds the pane, so focus has to be re-seated by hand.
  useEffect(() => {
    const timer = window.setTimeout(() => setFocus(editing ? PANE_KEY : NAV_KEY), 60);
    return () => window.clearTimeout(timer);
  }, [editing]);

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
      about: isWebOS() ? (getDeviceInfo().modelName ?? 'webOS TV') : 'Running in a browser',
    };
  }, [settings, indexer.phase, indexer.lastRunAt, videos]);

  return (
    <FocusContext.Provider value={focusKey}>
      <div className="screen settings" ref={ref as never}>
        <CategoryNav current={category} hints={hints} onSelect={setCategory} />

        <Pane key={editing ? `edit-${editing.id}` : category}>
          {editing ? (
            <SourceEditor
              source={editing}
              onChange={setEditing}
              onDone={() => {
                settings.upsertSource(editing);
                setEditing(undefined);
              }}
              onDelete={() => {
                settings.removeSource(editing.id);
                setEditing(undefined);
              }}
            />
          ) : category === 'sources' ? (
            <SourcesPane onEdit={setEditing} />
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
