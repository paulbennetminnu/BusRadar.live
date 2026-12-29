import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Moon,
  Pause,
  Play,
  Sun,
  Sunset,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { BusState, LiveRouteInfoResponse } from '../types/bus';
import { buildBusModel, type BusRig } from '../scene3d/buildBusModel';
import {
  buildHighwayEnvironment,
  type HighwayEnvironmentRig,
  type HighwayMood,
} from '../scene3d/buildHighwayEnvironment';
import { getBusEndpoints, getNextStop } from '../utils/simulation';
import { SourceBadge } from './SourceBadge';

type CameraPreset = 'chase' | 'front' | 'side' | 'aerial';

interface Bus3DViewProps {
  bus: BusState;
  onClose: () => void;
}

const DESKTOP_PRESETS: Record<
  CameraPreset,
  { label: string; pos: [number, number, number]; target: [number, number, number] }
> = {
  chase: {
    label: 'Chase',
    pos: [7.8, 4.9, 13.8],
    target: [-0.2, 2.0, -4.5],
  },
  front: {
    label: 'Front',
    pos: [6.8, 3.4, -14.2],
    target: [0, 1.9, -0.4],
  },
  side: {
    label: 'Side',
    pos: [13.2, 3.2, 0.2],
    target: [0, 2.0, 0.1],
  },
  aerial: {
    label: 'Aerial',
    pos: [16.5, 19.5, 25.0],
    target: [0, 1.4, -10.0],
  },
};

const MOOD_OPTIONS: { id: HighwayMood; label: string; Icon: typeof Sun }[] = [
  { id: 'day', label: 'Day', Icon: Sun },
  { id: 'dusk', label: 'Dusk', Icon: Sunset },
  { id: 'night', label: 'Night', Icon: Moon },
];

const _desiredPos = new THREE.Vector3();
const _desiredTarget = new THREE.Vector3();
const liveRouteCache = new Map<string, LiveRouteInfoResponse>();

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

/** Pulls camera back gracefully on narrow portrait mobile screens so the full bus stays uncropped. */
function getScaledPreset(preset: CameraPreset, aspect: number): {
  pos: [number, number, number];
  target: [number, number, number];
} {
  const base = DESKTOP_PRESETS[preset];
  const isPortrait = aspect < 0.7;
  const pullBack = isPortrait ? 2.35 : aspect < 1.0 ? 1.3 : 1.0;
  return {
    pos: [
      base.pos[0] * pullBack,
      base.pos[1] * (isPortrait ? 1.32 : pullBack > 1 ? 1.15 : 1),
      base.pos[2] * pullBack,
    ],
    target: isPortrait ? [0, 1.55, -1.0] : [...base.target],
  };
}

export function Bus3DView({ bus, onClose }: Bus3DViewProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);

  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('chase');
  const [lightingMood, setLightingMood] = useState<HighwayMood>('dusk');
  const [hudCollapsed, setHudCollapsed] = useState(false);
  const [videoMuted, setVideoMuted] = useState(true);
  const [videoPaused, setVideoPaused] = useState(false);
  const [envReady, setEnvReady] = useState(false);
  const [liveRoute, setLiveRoute] = useState<LiveRouteInfoResponse | null>(null);

  const busRef = useRef<BusState>(bus);
  busRef.current = bus;

  const moodRef = useRef<HighwayMood>(lightingMood);
  moodRef.current = lightingMood;
  const applyMoodHookRef = useRef<((mood: HighwayMood) => void) | null>(null);
  const aspectRef = useRef(
    typeof window !== 'undefined' ? window.innerWidth / Math.max(1, window.innerHeight) : 16 / 9
  );
  const transitionRef = useRef<{ active: boolean; preset: CameraPreset }>({
    active: false,
    preset: 'chase',
  });

  const baseEndpoints = useMemo(() => getBusEndpoints(bus), [bus]);
  const originName =
    liveRoute?.available && liveRoute.originName ? liveRoute.originName : baseEndpoints.originName;
  const destinationName =
    liveRoute?.available && liveRoute.destinationName
      ? liveRoute.destinationName
      : baseEndpoints.destinationName;
  const nextStop = useMemo(() => getNextStop(bus), [bus]);

  // Fetch real route start/end info for live GTFS-RT buses
  useEffect(() => {
    const isLiveBus = bus.id.startsWith('live-');
    const routeKey = bus.rawRouteId || bus.routeNumber;
    if (!isLiveBus || !bus.sourceFeed || !routeKey) {
      setLiveRoute(null);
      return;
    }
    const cacheKey = `${bus.sourceFeed}:${routeKey.toLowerCase()}`;
    const cached = liveRouteCache.get(cacheKey);
    if (cached) {
      setLiveRoute(cached);
      return;
    }
    let cancelled = false;
    const params = new URLSearchParams({
      feed: bus.sourceFeed,
      route: routeKey,
      lat: String(bus.position.lat),
      lng: String(bus.position.lng),
    });
    fetch(`/api/live/route-info?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: LiveRouteInfoResponse | null) => {
        if (cancelled || !data) return;
        liveRouteCache.set(cacheKey, data);
        setLiveRoute(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [bus.id, bus.sourceFeed, bus.rawRouteId, bus.routeNumber]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    applyMoodHookRef.current?.(lightingMood);
  }, [lightingMood]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'h' || e.key === 'H') setHudCollapsed((v) => !v);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const selectPreset = (preset: CameraPreset) => {
    setCameraPreset(preset);
    transitionRef.current = { active: true, preset };
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const aspect = width / Math.max(1, height);
    aspectRef.current = aspect;
    const pixelRatio = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2);

    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(45, aspect, 0.25, 520);
    const initialPreset = getScaledPreset('chase', aspect);
    camera.position.set(...initialPreset.pos);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.98;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height);
    container.appendChild(renderer.domElement);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.3;
    pmremGenerator.dispose();

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
    const currentBus = busRef.current;
    const { destinationName: initDest } = getBusEndpoints(currentBus);

    // Looping VideoTexture playing directly on the bus's side windows
    const adVideoUrl = currentBus.sponsor?.adVideoUrl;
    let videoEl: HTMLVideoElement | null = null;
    let videoTexture: THREE.VideoTexture | null = null;
    let videoFailed = false;
    if (adVideoUrl) {
      try {
        videoEl = document.createElement('video');
        videoEl.src = adVideoUrl;
        videoEl.crossOrigin = 'anonymous';
        videoEl.muted = true;
        videoEl.defaultMuted = true;
        videoEl.loop = true;
        videoEl.playsInline = true;
        videoEl.preload = 'auto';
        videoEl.setAttribute('aria-hidden', 'true');
        videoEl.style.cssText =
          'position:fixed;width:2px;height:2px;opacity:0.001;pointer-events:none;left:-10px;top:-10px;';
        videoEl.addEventListener('error', () => {
          videoFailed = true;
        });
        document.body.appendChild(videoEl);
        videoElRef.current = videoEl;
        setVideoMuted(true);
        setVideoPaused(false);
        videoEl.play().catch(() => {});

        videoTexture = new THREE.VideoTexture(videoEl);
        videoTexture.colorSpace = THREE.SRGBColorSpace;
        videoTexture.minFilter = THREE.LinearFilter;
        videoTexture.magFilter = THREE.LinearFilter;
        videoTexture.generateMipmaps = false;
        videoTexture.anisotropy = Math.min(8, maxAnisotropy);
      } catch {
        videoFailed = true;
        videoTexture = null;
      }
    }

    const busRig: BusRig = buildBusModel(currentBus, initDest, maxAnisotropy, videoTexture);
    scene.add(busRig.group);

    const highwayLabel = currentBus.highway && currentBus.highway !== 'AP Highways & City'
      ? currentBus.highway.split('&')[0].trim()
      : 'Highway';

    const envRig: HighwayEnvironmentRig = buildHighwayEnvironment(
      scene,
      highwayLabel,
      destinationName || initDest,
      maxAnisotropy
    );

    const applyMood = (mood: HighwayMood) => {
      envRig.setMood(mood);
      busRig.setMood(mood);
    };
    applyMoodHookRef.current = applyMood;
    applyMood(moodRef.current);
    setEnvReady(true);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...initialPreset.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 7;
    controls.maxDistance = 85;
    controls.maxPolarAngle = Math.PI * 0.482;
    controls.update();

    const cancelTransition = () => {
      transitionRef.current.active = false;
    };
    controls.addEventListener('start', cancelTransition);

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      aspectRef.current = w / Math.max(1, h);
      camera.aspect = aspectRef.current;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    let disposed = false;
    let frameId = 0;
    let lastTime = performance.now();
    let elapsed = 0;
    let roadDistanceM = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.08, (now - lastTime) / 1000);
      lastTime = now;
      elapsed += dt;

      const speedKmh = Math.max(0, busRef.current.speedKmh);
      const speedMps = (speedKmh * 1000) / 3600;

      if (speedKmh > 0.5) {
        const effMps = Math.max(6, speedMps);
        roadDistanceM += effMps * dt;
        envRig.setRoadScroll(roadDistanceM);
        const wheelAngularDelta = (effMps * dt) / busRig.wheelRadius;
        for (let i = 0; i < busRig.wheels.length; i++) {
          busRig.wheels[i].rotation.x -= wheelAngularDelta;
        }
      }

      if (videoEl && videoTexture && !videoFailed && busRig.videoScreenMeshes.length > 0) {
        if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
          for (let i = 0; i < busRig.videoScreenMeshes.length; i++) {
            if (!busRig.videoScreenMeshes[i].visible) {
              busRig.videoScreenMeshes[i].visible = true;
            }
          }
          videoTexture.needsUpdate = true;
        }
      }

      const bobScale = speedKmh > 2 ? 1.0 : 0.25;
      busRig.bodyGroup.position.y =
        (Math.sin(elapsed * 5.2) * 0.015 + Math.sin(elapsed * 11.4) * 0.006) * bobScale;
      busRig.bodyGroup.rotation.z = Math.sin(elapsed * 2.1) * 0.005 * bobScale;

      if (transitionRef.current.active) {
        const target = getScaledPreset(transitionRef.current.preset, aspectRef.current);
        _desiredPos.set(...target.pos);
        _desiredTarget.set(...target.target);
        const lambda = isSoftwareGl ? 18 : 6.5;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _desiredPos.x, lambda, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _desiredPos.y, lambda, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _desiredPos.z, lambda, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _desiredTarget.x, lambda, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _desiredTarget.y, lambda, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _desiredTarget.z, lambda, dt);

        if (
          camera.position.distanceToSquared(_desiredPos) < 0.04 &&
          controls.target.distanceToSquared(_desiredTarget) < 0.02
        ) {
          transitionRef.current.active = false;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      controls.removeEventListener('start', cancelTransition);
      controls.dispose();
      applyMoodHookRef.current = null;
      busRig.dispose();
      if (videoTexture) videoTexture.dispose();
      if (videoEl) {
        videoEl.pause();
        videoEl.removeAttribute('src');
        videoEl.load();
        if (videoEl.parentNode) videoEl.parentNode.removeChild(videoEl);
        if (videoElRef.current === videoEl) videoElRef.current = null;
      }
      envRig.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    bus.id,
    bus.sponsor?.color,
    bus.sponsor?.brandName,
    bus.sponsor?.tagline,
    bus.sponsor?.adVideoUrl,
    destinationName,
  ]);

  const isCity = bus.serviceKind === 'city';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Live 3D view of ${bus.serviceNumber}`}
      className="fixed inset-0 z-[700] bg-[#0b1322] overflow-hidden select-none"
    >
      <div
        ref={mountRef}
        data-testid="bus-3d-canvas"
        data-env-ready={envReady ? 'true' : 'false'}
        data-preset={cameraPreset}
        className="absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing"
      />

      {/* Top-Left Clean Bus Telemetry & Window Video Controls */}
      <div
        className="pointer-events-auto absolute top-3 left-3 sm:top-4 sm:left-4 max-w-[min(420px,calc(100vw-72px))] rounded-2xl px-3.5 py-2.5 border border-white/15 text-slate-100 shadow-2xl"
        style={{ backgroundColor: 'rgba(11, 17, 28, 0.86)' }}
      >
        <div className="flex items-center gap-2 flex-wrap">
          <span
            className={`font-mono-num text-base font-bold leading-none ${
              isCity ? 'text-cyan-300' : 'text-white'
            }`}
          >
            {bus.serviceNumber}
          </span>
          <SourceBadge source={bus.dataSource} compact />
          {bus.sponsor && (
            <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-200">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: bus.sponsor.color }}
                aria-hidden="true"
              />
              <span className="font-semibold">{bus.sponsor.brandName}</span>
              {bus.sponsor.domain && (
                <a
                  href={bus.sponsor.websiteUrl ?? `https://${bus.sponsor.domain}`}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="text-sky-300 hover:text-sky-200 underline decoration-sky-400/50"
                >
                  {bus.sponsor.domain}
                </a>
              )}
            </span>
          )}
        </div>

        {bus.sponsor?.adVideoUrl && (
          <div className="mt-1.5 flex items-center gap-2 flex-wrap">
            <span className="text-[10px] font-semibold tracking-wider uppercase text-amber-300">
              {videoPaused ? 'Window Video Paused' : 'Window Video Playing'}
            </span>
            <button
              type="button"
              onClick={() => {
                const v = videoElRef.current;
                if (!v) return;
                if (v.paused) {
                  v.play().catch(() => {});
                  setVideoPaused(false);
                } else {
                  v.pause();
                  setVideoPaused(true);
                }
              }}
              aria-label={videoPaused ? 'Play bus window video' : 'Pause bus window video'}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600/80 text-[10px] font-medium text-slate-100"
            >
              {videoPaused ? (
                <>
                  <Play className="w-2.5 h-2.5" aria-hidden="true" />
                  Play
                </>
              ) : (
                <>
                  <Pause className="w-2.5 h-2.5" aria-hidden="true" />
                  Pause
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                const v = videoElRef.current;
                if (!v) return;
                const next = !v.muted;
                v.muted = next;
                setVideoMuted(next);
              }}
              aria-label={videoMuted ? 'Unmute bus window video' : 'Mute bus window video'}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600/80 text-[10px] font-medium text-slate-100"
            >
              {videoMuted ? (
                <>
                  <VolumeX className="w-2.5 h-2.5" aria-hidden="true" />
                  Muted
                </>
              ) : (
                <>
                  <Volume2 className="w-2.5 h-2.5" aria-hidden="true" />
                  Sound
                </>
              )}
            </button>
          </div>
        )}

        <div className="text-xs text-slate-200 mt-1.5 truncate font-medium">
          {originName} → {destinationName}
        </div>

        <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-300 flex-wrap">
          <span className="inline-flex items-center gap-1">
            <span>Speed</span>
            <strong className="font-mono-num text-white">{bus.speedKmh} km/h</strong>
          </span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1 truncate">
            <span>Next:</span>
            <strong className="text-sky-300">{nextStop?.stop.name ?? destinationName}</strong>
            {nextStop ? <span>({nextStop.etaLabel})</span> : null}
          </span>
        </div>
      </div>

      {/* Top-Right Close Button */}
      <button
        type="button"
        onClick={onClose}
        aria-label="Close 3D view"
        className="absolute top-3 right-3 sm:top-4 sm:right-4 w-10 h-10 sm:w-auto sm:px-3.5 sm:py-2 rounded-full sm:rounded-xl border border-white/15 text-xs font-semibold text-white hover:bg-slate-800/95 flex items-center justify-center gap-1.5 transition-colors shadow-xl"
        style={{ backgroundColor: 'rgba(11, 17, 28, 0.86)' }}
      >
        <X className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">Back to Map</span>
      </button>

      {/* Collapsible Bottom Control Dock */}
      <div
        className={`fixed left-1/2 -translate-x-1/2 bottom-4 z-[710] max-w-[min(860px,94vw)] flex flex-col items-center transition-transform duration-300 ${
          hudCollapsed ? 'translate-y-[calc(100%-34px)]' : 'translate-y-0'
        }`}
      >
        <button
          type="button"
          onClick={() => setHudCollapsed((v) => !v)}
          aria-expanded={!hudCollapsed}
          className="mb-1 px-3 py-1 rounded-t-lg rounded-b-sm border border-b-0 border-white/15 text-[11px] font-medium text-slate-300 hover:text-white flex items-center gap-1"
          style={{ backgroundColor: 'rgba(11, 17, 28, 0.86)' }}
        >
          {hudCollapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Show Controls</span>
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Hide Controls</span>
            </>
          )}
        </button>

        <div
          className="rounded-2xl border border-white/15 px-2.5 py-2 flex flex-wrap items-center justify-center gap-2 sm:gap-3 shadow-2xl"
          style={{ backgroundColor: 'rgba(11, 17, 28, 0.88)' }}
        >
          <div className="flex items-center gap-1" role="group" aria-label="3D camera angles">
            <Camera
              className="w-3.5 h-3.5 text-slate-400 mr-1 hidden sm:inline shrink-0"
              aria-hidden="true"
            />
            {(Object.keys(DESKTOP_PRESETS) as CameraPreset[]).map((key) => {
              const active = cameraPreset === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => selectPreset(key)}
                  aria-pressed={active}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors min-h-[34px] ${
                    active
                      ? 'bg-sky-400 text-slate-950 font-semibold'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {DESKTOP_PRESETS[key].label}
                </button>
              );
            })}
          </div>

          <span className="hidden sm:block w-px h-5 bg-white/15" aria-hidden="true" />

          <div className="flex items-center gap-1" role="group" aria-label="Time of day lighting">
            {MOOD_OPTIONS.map(({ id, label, Icon }) => {
              const active = lightingMood === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setLightingMood(id)}
                  aria-pressed={active}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 whitespace-nowrap transition-colors min-h-[34px] ${
                    active
                      ? 'bg-white text-slate-950 font-semibold'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          <span className="hidden md:block text-[11px] text-slate-400 pl-1">
            Drag to orbit · Scroll to zoom
          </span>
        </div>
      </div>
    </div>
  );
}
