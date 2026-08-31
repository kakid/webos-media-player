import { FocusContext, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { useState } from 'react';
import { Button, Chip, Field, Option } from '../components/ui';
import { newSourceId, useSettings } from '../library/settings';
import { useIndexer } from '../library/indexer';
import { useLibrary } from '../library/store';
import { createAdapter, SOURCE_LABELS } from '../sources/registry';
import type { DlnaConfig, JellyfinConfig, SourceConfig, SourceKind, UsbConfig } from '../sources/types';
import { getDeviceInfo, isWebOS } from '../platform/webos';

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
    <div className="card">
      <div className="card__head">
        <span className="card__title">{SOURCE_LABELS[source.kind]}</span>
      </div>

      <Field label="Name" value={source.label} onChange={(label) => onChange({ ...source, label })} />

      {source.kind === 'jellyfin' && (
        <>
          <Field
            label="Server URL"
            type="url"
            placeholder="http://192.168.1.10:8096"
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
          <Option
            label="Force transcoding (HLS)"
            detail={source.forceTranscode ? 'On' : 'Off'}
            active={!!source.forceTranscode}
            onPress={() => onChange({ ...source, forceTranscode: !source.forceTranscode })}
          />
        </>
      )}

      {source.kind === 'dlna' && (
        <Field
          label="Device description URL"
          type="url"
          placeholder="http://192.168.1.20:8200/rootDesc.xml"
          value={source.descriptionUrl}
          onChange={(descriptionUrl) => onChange({ ...source, descriptionUrl, controlUrl: undefined })}
        />
      )}

      {source.kind === 'usb' && (
        <p className="card__meta" style={{ marginBottom: 18 }}>
          Reads the video index the TV already built for attached drives. Retail firmware often blocks this
          for third-party apps — if the test fails, share the drive over DLNA or Jellyfin instead.
        </p>
      )}

      {status && (
        <p className={`status ${status.ok ? 'status--ok' : 'status--error'}`}>
          {status.ok ? '✓ ' : '✕ '}
          {status.message}
        </p>
      )}

      <div className="row" style={{ marginTop: 16 }}>
        <Button onPress={() => void test()}>{testing ? 'Testing…' : '⚡ Test connection'}</Button>
        <Button variant="primary" onPress={onDone}>
          ✓ Done
        </Button>
        <Button variant="danger" onPress={onDelete}>
          🗑 Remove
        </Button>
      </div>
    </div>
  );
}

export function Settings() {
  const settings = useSettings();
  const indexer = useIndexer();
  const wipe = useLibrary((state) => state.wipe);
  const reload = useLibrary((state) => state.reload);

  const [editing, setEditing] = useState<SourceConfig | undefined>();
  const [adding, setAdding] = useState(false);

  const { ref, focusKey } = useFocusable({ focusKey: 'SCREEN', trackChildren: true, saveLastFocusedChild: true });
  const device = getDeviceInfo();

  const scan = async (rescrape = false) => {
    await indexer.run({ rescrape });
    await reload();
  };

  return (
    <FocusContext.Provider value={focusKey}>
      <div className="screen">
        <div className="screen__scroll settings" ref={ref as never}>
          <h1 className="screen__title">Settings</h1>
          <p className="screen__subtitle">
            {isWebOS() ? `${device.modelName ?? 'webOS TV'} · SDK ${device.sdkVersion ?? '?'}` : 'Running in a browser'}
          </p>

          {/* ---- Sources ---- */}
          <h2 className="details__section-title">Media sources</h2>

          {settings.sources.map((source) =>
            editing?.id === source.id ? (
              <SourceEditor
                key={source.id}
                source={editing}
                onChange={setEditing}
                onDone={() => {
                  settings.upsertSource(editing);
                  setEditing(undefined);
                }}
                onDelete={() => {
                  settings.removeSource(source.id);
                  setEditing(undefined);
                }}
              />
            ) : (
              <div className="card" key={source.id}>
                <div className="card__head">
                  <span className="card__title">
                    {source.enabled ? '● ' : '○ '}
                    {source.label}
                  </span>
                  <span className="card__meta">{SOURCE_LABELS[source.kind]}</span>
                </div>
                <p className="card__meta">
                  {source.kind === 'jellyfin'
                    ? source.baseUrl
                    : source.kind === 'dlna'
                      ? source.descriptionUrl
                      : 'Attached USB storage'}
                </p>
                <div className="row" style={{ marginTop: 16 }}>
                  <Button onPress={() => setEditing(source)}>✎ Edit</Button>
                  <Button onPress={() => settings.upsertSource({ ...source, enabled: !source.enabled })}>
                    {source.enabled ? '⏸ Disable' : '▶ Enable'}
                  </Button>
                </div>
              </div>
            ),
          )}

          {adding ? (
            <div className="card">
              <div className="card__title" style={{ marginBottom: 16 }}>
                Choose a source type
              </div>
              <div className="row">
                {(Object.keys(SOURCE_LABELS) as SourceKind[]).map((kind) => (
                  <Chip
                    key={kind}
                    label={SOURCE_LABELS[kind]}
                    onPress={() => {
                      const source = blankSource(kind);
                      settings.upsertSource(source);
                      setEditing(source);
                      setAdding(false);
                    }}
                  />
                ))}
                <Chip label="Cancel" onPress={() => setAdding(false)} />
              </div>
            </div>
          ) : (
            <div className="row" style={{ marginBottom: 34 }}>
              <Button variant="primary" onPress={() => setAdding(true)}>
                + Add source
              </Button>
              <Button onPress={() => void scan()}>
                {indexer.phase === 'scanning' || indexer.phase === 'scraping' ? '⏹ Cancel scan' : '⟳ Scan library'}
              </Button>
              <Button onPress={() => void scan(true)}>⟳ Rescan &amp; refresh metadata</Button>
            </div>
          )}

          {(indexer.phase === 'scanning' || indexer.phase === 'scraping') && (
            <p className="status">
              {indexer.phase === 'scanning'
                ? `Scanning… ${indexer.discovered} files found`
                : `Metadata ${indexer.scraped}/${indexer.scrapeTotal}`}{' '}
              — {indexer.currentLabel}
            </p>
          )}
          {indexer.errors.map((message) => (
            <p className="status status--error" key={message}>
              ✕ {message}
            </p>
          ))}

          {/* ---- Metadata ---- */}
          <h2 className="details__section-title" style={{ marginTop: 40 }}>
            Metadata (TMDB)
          </h2>
          <div className="card">
            <Field
              label="TMDB API key (v3 auth)"
              type="password"
              placeholder="Paste your key from themoviedb.org"
              value={settings.tmdbApiKey}
              onChange={(tmdbApiKey) => settings.update({ tmdbApiKey })}
            />
            <div className="panel__label">Language</div>
            <div className="row" style={{ marginBottom: 18 }}>
              {['en-US', 'fr-FR', 'de-DE', 'es-ES', 'it-IT', 'nl-NL', 'pt-BR'].map((language) => (
                <Chip
                  key={language}
                  label={language}
                  active={settings.tmdbLanguage === language}
                  onPress={() => settings.update({ tmdbLanguage: language })}
                />
              ))}
            </div>
            <Option
              label="Scrape metadata automatically after a scan"
              detail={settings.scrapeEnabled ? 'On' : 'Off'}
              active={settings.scrapeEnabled}
              onPress={() => settings.update({ scrapeEnabled: !settings.scrapeEnabled })}
            />
          </div>

          {/* ---- Appearance & playback ---- */}
          <h2 className="details__section-title" style={{ marginTop: 40 }}>
            Appearance &amp; playback
          </h2>
          <div className="card">
            <div className="panel__label">Poster size</div>
            <div className="row" style={{ marginBottom: 20 }}>
              {(['small', 'medium', 'large'] as const).map((size) => (
                <Chip
                  key={size}
                  label={size}
                  active={settings.posterSize === size}
                  onPress={() => settings.update({ posterSize: size })}
                />
              ))}
            </div>

            <div className="panel__label">Seek step</div>
            <div className="row" style={{ marginBottom: 20 }}>
              {[5, 10, 30, 60].map((step) => (
                <Chip
                  key={step}
                  label={`${step}s`}
                  active={settings.seekStepSec === step}
                  onPress={() => settings.update({ seekStepSec: step })}
                />
              ))}
            </div>

            <Option
              label="Show backdrops behind the poster wall"
              detail={settings.showBackdrops ? 'On' : 'Off'}
              active={settings.showBackdrops}
              onPress={() => settings.update({ showBackdrops: !settings.showBackdrops })}
            />
          </div>

          {/* ---- Maintenance ---- */}
          <h2 className="details__section-title" style={{ marginTop: 40 }}>
            Maintenance
          </h2>
          <div className="card">
            <p className="card__meta" style={{ marginBottom: 18 }}>
              Clearing the library removes the local index only — nothing is deleted from your servers or drives.
            </p>
            <Button variant="danger" onPress={() => void wipe()}>
              🗑 Clear local library
            </Button>
          </div>
        </div>
      </div>
    </FocusContext.Provider>
  );
}
