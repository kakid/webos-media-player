import {
  FocusContext,
  pause as pauseNavigation,
  resume as resumeNavigation,
  setFocus,
} from '@noriginmedia/norigin-spatial-navigation';
import { useFocusable } from '../platform/focus';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button, Option } from '../components/ui';
import { useLibrary } from '../library/store';
import { useSettings } from '../library/settings';
import { episodesOf, pad } from '../library/grouping';
import { adapterFor } from '../sources/registry';
import { keepScreenOn } from '../platform/webos';
import { RemoteKey } from '../platform/keys';
import { formatClock } from '../utils/format';
import type { VideoRecord } from '../types';

/** webOS exposes the WebKit audio/text track lists that lib.dom omits. */
interface MediaTrack {
  id?: string;
  label?: string;
  language?: string;
  kind?: string;
  enabled?: boolean;
  mode?: string;
}
interface TrackList {
  length: number;
  [index: number]: MediaTrack;
}

const OSD_TIMEOUT = 4500;
const SAVE_INTERVAL = 5000;

export function Player() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();

  const videoRef = useRef<HTMLVideoElement>(null);
  const data = useLibrary();
  const recordProgress = useLibrary((state) => state.recordProgress);
  const seekStep = useSettings((state) => state.seekStepSec);

  const videoId = decodeURIComponent(id);
  const record = useMemo(() => data.videos.find((v) => v.id === videoId), [data.videos, videoId]);

  const [src, setSrc] = useState<string>();
  const [error, setError] = useState<string>();
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [osdVisible, setOsdVisible] = useState(true);
  const [panel, setPanel] = useState<'none' | 'tracks'>('none');
  const [pendingSeek, setPendingSeek] = useState<number | null>(null);

  const hideTimer = useRef<number | undefined>(undefined);
  const seekTimer = useRef<number | undefined>(undefined);
  const lastSave = useRef(0);

  const upNext = useMemo(() => {
    if (!record || record.kind !== 'episode' || !record.seriesId) return undefined;
    const list = episodesOf(data, record.seriesId);
    const index = list.findIndex((e) => e.id === record.id);
    return index >= 0 ? list[index + 1] : undefined;
  }, [data, record]);

  const title = useMemo(() => describe(record, data), [record, data]);

  // --- Source resolution -------------------------------------------------

  useEffect(() => {
    if (!record) return;
    let cancelled = false;
    const adapter = adapterFor(record.sourceId);

    (adapter
      ? adapter.resolvePlaybackUrl({ sourceItemId: record.sourceItemId, url: record.url })
      : Promise.resolve(record.url)
    )
      .then((url) => !cancelled && setSrc(url))
      .catch((e: Error) => !cancelled && setError(e.message));

    return () => {
      cancelled = true;
    };
  }, [record]);

  // --- Screensaver + spatial navigation ownership ------------------------

  useEffect(() => {
    void keepScreenOn(true);
    pauseNavigation();
    return () => {
      void keepScreenOn(false);
      resumeNavigation();
    };
  }, []);

  useEffect(() => {
    if (panel === 'tracks') {
      resumeNavigation();
      setFocus('TRACK_PANEL');
    } else {
      pauseNavigation();
    }
  }, [panel]);

  // --- OSD auto-hide -----------------------------------------------------

  const bumpOsd = useCallback(() => {
    setOsdVisible(true);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setOsdVisible(false), OSD_TIMEOUT);
  }, []);

  useEffect(() => {
    bumpOsd();
    return () => window.clearTimeout(hideTimer.current);
  }, [bumpOsd]);

  // --- Progress persistence ---------------------------------------------

  const persist = useCallback(() => {
    const element = videoRef.current;
    if (!record || !element || !element.duration) return;
    void recordProgress(record, element.currentTime * 1000, element.duration * 1000);
  }, [record, recordProgress]);

  useEffect(() => () => persist(), [persist]);

  // --- Playback controls -------------------------------------------------

  const togglePlay = useCallback(() => {
    const element = videoRef.current;
    if (!element) return;
    if (element.paused) void element.play();
    else element.pause();
    bumpOsd();
  }, [bumpOsd]);

  const commitSeek = useCallback(() => {
    const element = videoRef.current;
    setPendingSeek((offset) => {
      if (element && offset !== null && element.duration) {
        element.currentTime = clamp(element.currentTime + offset, 0, element.duration - 1);
      }
      return null;
    });
  }, []);

  const nudge = useCallback(
    (seconds: number) => {
      setPendingSeek((offset) => (offset ?? 0) + seconds);
      bumpOsd();
      window.clearTimeout(seekTimer.current);
      seekTimer.current = window.setTimeout(commitSeek, 600);
    },
    [bumpOsd, commitSeek],
  );

  const leave = useCallback(() => {
    persist();
    navigate(-1);
  }, [navigate, persist]);

  /** Pointer seek: jump straight to the clicked spot on the progress bar. */
  const seekTo = useCallback(
    (ratio: number) => {
      const element = videoRef.current;
      if (!element?.duration) return;
      window.clearTimeout(seekTimer.current);
      setPendingSeek(null);
      element.currentTime = clamp(ratio, 0, 1) * element.duration;
      bumpOsd();
    },
    [bumpOsd],
  );

  // --- Remote key handling ----------------------------------------------

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (panel !== 'none') {
        if (event.keyCode === RemoteKey.Back || event.key === 'Backspace' || event.key === 'Escape') {
          event.preventDefault();
          setPanel('none');
        }
        return;
      }

      switch (event.keyCode) {
        case RemoteKey.Back:
        case RemoteKey.Escape:
          event.preventDefault();
          if (osdVisible) leave();
          else setOsdVisible(false), leave();
          break;
        case RemoteKey.Enter:
        case RemoteKey.PlayPause:
          event.preventDefault();
          togglePlay();
          break;
        case RemoteKey.Play:
          void videoRef.current?.play();
          bumpOsd();
          break;
        case RemoteKey.Pause:
          videoRef.current?.pause();
          bumpOsd();
          break;
        case RemoteKey.Stop:
          leave();
          break;
        case RemoteKey.Left:
        case RemoteKey.Rewind:
          event.preventDefault();
          nudge(-seekStep);
          break;
        case RemoteKey.Right:
        case RemoteKey.FastForward:
          event.preventDefault();
          nudge(seekStep);
          break;
        case RemoteKey.Up:
        case RemoteKey.Down:
          event.preventDefault();
          bumpOsd();
          break;
        case RemoteKey.Yellow:
          event.preventDefault();
          setPanel('tracks');
          break;
        default:
          if (event.key === ' ') {
            event.preventDefault();
            togglePlay();
          }
      }
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [bumpOsd, leave, nudge, osdVisible, panel, seekStep, togglePlay]);

  if (!record) return <div className="empty">This file is no longer in the library.</div>;

  const resumeMs = params.get('resume') === '1' ? (data.progress.get(record.id)?.positionMs ?? 0) : 0;
  const displayPosition = position + (pendingSeek ?? 0) * 1000;
  const percent = duration ? clamp((displayPosition / duration) * 100, 0, 100) : 0;

  return (
    <div className="player" onMouseMove={bumpOsd}>
      <video
        ref={videoRef}
        className="player__video"
        src={src}
        autoPlay
        playsInline
        preload="auto"
        onClick={togglePlay}
        onLoadedMetadata={(event) => {
          const element = event.currentTarget;
          setDuration(element.duration * 1000);
          if (resumeMs > 5000 && resumeMs < element.duration * 1000 - 10_000) {
            element.currentTime = resumeMs / 1000;
          }
        }}
        onTimeUpdate={(event) => {
          const element = event.currentTarget;
          setPosition(element.currentTime * 1000);
          if (element.buffered.length > 0) {
            setBuffered(element.buffered.end(element.buffered.length - 1) * 1000);
          }
          if (Date.now() - lastSave.current > SAVE_INTERVAL) {
            lastSave.current = Date.now();
            persist();
          }
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          persist();
          if (upNext) navigate(`/play/${encodeURIComponent(upNext.id)}`, { replace: true });
          else navigate(-1);
        }}
        onError={() =>
          setError(
            'The TV could not play this file. Its container or codec may be unsupported — ' +
              'enable transcoding on the source, or try a different version.',
          )
        }
      >
        {record.kind === 'episode' && null}
      </video>

      {pendingSeek !== null && (
        <div className="player__center">
          <div className="player__seek-hint">
            {pendingSeek > 0 ? '⏩' : '⏪'} {pendingSeek > 0 ? '+' : ''}
            {pendingSeek}s → {formatClock(displayPosition)}
          </div>
        </div>
      )}

      {error && (
        <div className="player__error">
          <div>
            <h2 className="player__title">Playback failed</h2>
            <p className="screen__subtitle" style={{ maxWidth: 900, margin: '18px auto 28px' }}>
              {error}
            </p>
            <p className="card__meta" style={{ marginBottom: 28 }}>{record.fileName}</p>
            <Button variant="primary" onPress={leave}>
              ← Back
            </Button>
          </div>
        </div>
      )}

      <div className={['player__osd', osdVisible ? '' : 'player__osd--hidden'].filter(Boolean).join(' ')}>
        <div className="player__title">{title.primary}</div>
        {title.secondary && <div className="player__subtitle">{title.secondary}</div>}

        <div
          className="player__bar"
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            seekTo((event.clientX - rect.left) / rect.width);
          }}
        >
          <div className="player__buffered" style={{ width: `${duration ? (buffered / duration) * 100 : 0}%` }} />
          <div className="player__played" style={{ width: `${percent}%` }} />
          <div className="player__knob" style={{ left: `${percent}%` }} />
        </div>

        <div className="player__times">
          <span>{formatClock(displayPosition)}</span>
          <span>-{formatClock(Math.max(0, duration - displayPosition))}</span>
        </div>

        <div className="player__controls">
          <button className="chip" onClick={togglePlay}>
            {playing ? '⏸ OK to pause' : '▶ OK to play'}
          </button>
          <button className="chip" onClick={() => nudge(-seekStep)}>
            ◀ -{seekStep}s
          </button>
          <button className="chip" onClick={() => nudge(seekStep)}>
            ▶ +{seekStep}s
          </button>
          <button className="chip" onClick={() => setPanel('tracks')}>
            🟡 Audio &amp; subtitles
          </button>
          {upNext && (
            <span className="chip">
              Up next: S{pad(upNext.seasonNumber)}E{pad(upNext.episodeNumber)}
            </span>
          )}
        </div>
      </div>

      {panel === 'tracks' && <TrackPanel videoRef={videoRef} onClose={() => setPanel('none')} />}
    </div>
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function describe(
  record: VideoRecord | undefined,
  data: ReturnType<typeof useLibrary.getState>,
): { primary: string; secondary?: string } {
  if (!record) return { primary: '' };
  if (record.kind === 'episode' && record.seriesId) {
    const show = data.series.get(record.seriesId);
    return {
      primary: record.episodeTitle ?? record.fileName,
      secondary: `${show?.title ?? ''} · S${pad(record.seasonNumber)}E${pad(record.episodeNumber)}`,
    };
  }
  const movie = record.movieId ? data.movies.get(record.movieId) : undefined;
  return {
    primary: movie?.title ?? record.guessedTitle ?? record.fileName,
    secondary: movie?.year ? String(movie.year) : undefined,
  };
}

/** Audio / subtitle switcher backed by the element's native track lists. */
function TrackPanel({
  videoRef,
  onClose,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  onClose: () => void;
}) {
  const { ref, focusKey } = useFocusable({ focusKey: 'TRACK_PANEL', trackChildren: true, focusable: false });
  const [, force] = useState(0);
  const rerender = () => force((n) => n + 1);

  const element = videoRef.current as (HTMLVideoElement & { audioTracks?: TrackList }) | null;
  const audioTracks = toArray(element?.audioTracks);
  const textTracks = toArray(element?.textTracks as unknown as TrackList | undefined);

  useEffect(() => {
    setFocus('TRACK_PANEL_FIRST');
  }, []);

  const selectAudio = (index: number) => {
    if (!element?.audioTracks) return;
    for (let i = 0; i < element.audioTracks.length; i += 1) {
      element.audioTracks[i].enabled = i === index;
    }
    rerender();
  };

  const selectText = (index: number) => {
    const tracks = element?.textTracks as unknown as TrackList | undefined;
    if (!tracks) return;
    for (let i = 0; i < tracks.length; i += 1) {
      tracks[i].mode = i === index ? 'showing' : 'disabled';
    }
    rerender();
  };

  return (
    <FocusContext.Provider value={focusKey}>
      <aside className="panel" ref={ref as never}>
        <h2 className="panel__title">Audio &amp; subtitles</h2>

        <div className="panel__group">
          <div className="panel__label">Audio track</div>
          {audioTracks.length === 0 ? (
            <p className="card__meta">
              The TV does not expose the audio tracks of this stream. Use the TV&apos;s own audio menu, or
              enable transcoding on the source.
            </p>
          ) : (
            audioTracks.map((track, index) => (
              <Option
                key={track.id ?? index}
                focusKey={index === 0 ? 'TRACK_PANEL_FIRST' : undefined}
                label={track.label || track.language || `Track ${index + 1}`}
                detail={track.language}
                active={track.enabled}
                onPress={() => selectAudio(index)}
              />
            ))
          )}
        </div>

        <div className="panel__group">
          <div className="panel__label">Subtitles</div>
          <Option
            focusKey={audioTracks.length === 0 ? 'TRACK_PANEL_FIRST' : undefined}
            label="Off"
            active={textTracks.every((track) => track.mode !== 'showing')}
            onPress={() => selectText(-1)}
          />
          {textTracks.map((track, index) => (
            <Option
              key={track.id ?? index}
              label={track.label || track.language || `Subtitle ${index + 1}`}
              detail={track.language}
              active={track.mode === 'showing'}
              onPress={() => selectText(index)}
            />
          ))}
        </div>

        <Button block onPress={onClose}>
          ← Close
        </Button>
      </aside>
    </FocusContext.Provider>
  );
}

function toArray(list?: TrackList): MediaTrack[] {
  if (!list) return [];
  const result: MediaTrack[] = [];
  for (let i = 0; i < list.length; i += 1) result.push(list[i]);
  return result;
}
