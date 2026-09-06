/** Network discovery and folder browsing for the DLNA source editor. */

import { useEffect, useRef, useState } from 'react';
import { Button, Option, Spinner } from './ui';
import { DlnaAdapter, type DlnaFolder } from '../sources/dlna';
import { discoverServers, type DiscoveredServer, type DiscoveryProgress } from '../sources/dlnaDiscovery';
import type { DlnaConfig, DlnaFolderRef } from '../sources/types';

function progressLabel(progress?: DiscoveryProgress): string {
  if (!progress) return 'Listening for announcements…';
  if (progress.phase === 'ssdp') return `Reading ${progress.total} announcement(s)…`;
  if (progress.total === 0) return `Scanning ${progress.current ?? 'the network'}…`;
  const percent = Math.round((progress.done / progress.total) * 100);
  return `Knocking on ${progress.current ?? 'the network'} — ${percent}%`;
}

export function DlnaDiscovery({
  onPick,
  onClose,
}: {
  onPick: (server: DiscoveredServer) => void;
  onClose: () => void;
}) {
  const [servers, setServers] = useState<DiscoveredServer[]>([]);
  const [progress, setProgress] = useState<DiscoveryProgress>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(true);
  const [run, setRun] = useState(0);
  const abort = useRef<AbortController>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    abort.current = controller;
    setServers([]);
    setProgress(undefined);
    setError(undefined);
    setBusy(true);

    void discoverServers({
      signal: controller.signal,
      onFound: (server) =>
        setServers((previous) =>
          previous.some((s) => s.descriptionUrl === server.descriptionUrl) ? previous : [...previous, server],
        ),
      onProgress: setProgress,
    })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError((reason as Error).message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });

    return () => controller.abort();
  }, [run]);

  return (
    <div className="card">
      <div className="card__head">
        <span className="card__title">Servers on this network</span>
        {busy && <Spinner />}
      </div>
      <p className="card__meta" style={{ marginBottom: 16 }}>
        {busy ? progressLabel(progress) : `${servers.length} media server(s) found`}
      </p>

      {servers.map((server) => (
        <Option
          key={server.descriptionUrl}
          label={server.name}
          detail={server.host}
          onPress={() => {
            abort.current?.abort();
            onPick(server);
          }}
        />
      ))}

      {!busy && servers.length === 0 && !error && (
        <p className="card__meta">
          Nothing answered. Check that the media server is switched on, then type its address in by hand.
        </p>
      )}
      {error && <p className="status status--error">✕ {error}</p>}

      <div className="row" style={{ marginTop: 16 }}>
        {busy ? (
          <Button
            onPress={() => {
              abort.current?.abort();
              setBusy(false);
            }}
          >
            Stop
          </Button>
        ) : (
          <Button onPress={() => setRun((value) => value + 1)}>Search again</Button>
        )}
        <Button onPress={onClose}>Close</Button>
      </div>
    </div>
  );
}

interface Crumb {
  id: string;
  title: string;
}

export function DlnaFolderPicker({
  source,
  onChange,
  onClose,
}: {
  source: DlnaConfig;
  onChange: (next: DlnaConfig) => void;
  onClose: () => void;
}) {
  const [stack, setStack] = useState<Crumb[]>([{ id: source.rootObjectId ?? '0', title: 'Server root' }]);
  const [folders, setFolders] = useState<DlnaFolder[]>([]);
  const [videoCount, setVideoCount] = useState(0);
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);

  // Kept across renders so the resolved control URL survives navigation.
  const adapter = useRef<DlnaAdapter>(undefined);
  if (!adapter.current) adapter.current = new DlnaAdapter(source);

  const current = stack[stack.length - 1];
  const path = stack
    .slice(1)
    .map((crumb) => crumb.title)
    .join('/');
  const selected = source.folders ?? [];
  const isSelected = selected.some((folder) => folder.id === current.id);

  useEffect(() => {
    let stale = false;
    setLoading(true);
    setError(undefined);

    void adapter
      .current!.listFolder(current.id)
      .then((listing) => {
        if (stale) return;
        setFolders(listing.folders);
        setVideoCount(listing.videoCount);
      })
      .catch((reason: unknown) => {
        if (!stale) setError((reason as Error).message);
      })
      .finally(() => {
        if (!stale) setLoading(false);
      });

    return () => {
      stale = true;
    };
  }, [current.id]);

  const toggleCurrent = () => {
    const remaining = selected.filter((folder) => folder.id !== current.id);
    if (isSelected) {
      onChange({ ...source, folders: remaining });
      return;
    }
    const added: DlnaFolderRef = { id: current.id, path: path || current.title };
    onChange({ ...source, folders: [...remaining, added] });
  };

  return (
    <div className="card">
      <div className="card__head">
        <span className="card__title">{path || 'Server root'}</span>
        {loading && <Spinner />}
      </div>
      <p className="card__meta" style={{ marginBottom: 16 }}>
        {loading
          ? 'Loading…'
          : `${folders.length} folder(s), ${videoCount} video(s) here` +
            (selected.length > 0 ? ` · ${selected.length} selected` : '')}
      </p>

      {folders.map((folder) => (
        <Option
          key={folder.id}
          label={folder.title}
          detail={folder.childCount === undefined ? 'Open' : `${folder.childCount} item(s) · Open`}
          active={selected.some((picked) => picked.id === folder.id)}
          onPress={() => setStack((previous) => [...previous, { id: folder.id, title: folder.title }])}
        />
      ))}

      {!loading && folders.length === 0 && !error && (
        <p className="card__meta">No sub-folders here — add this folder to index its videos.</p>
      )}
      {error && <p className="status status--error">✕ {error}</p>}

      <div className="row" style={{ marginTop: 16 }}>
        {stack.length > 1 && (
          <Button onPress={() => setStack((previous) => previous.slice(0, -1))}>Up one level</Button>
        )}
        <Button variant={isSelected ? 'danger' : 'primary'} onPress={toggleCurrent}>
          {isSelected ? 'Stop indexing this folder' : 'Index this folder'}
        </Button>
        <Button onPress={onClose}>Done</Button>
      </div>
    </div>
  );
}
