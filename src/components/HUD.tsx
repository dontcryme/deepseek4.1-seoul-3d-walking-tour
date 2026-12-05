import { useEffect, useState } from 'react';
import { useStore, PALETTE, SHAPES, type WeatherType } from '../store';
import { playerState } from '../lib/playerState';
import { MiniMap } from './MiniMap';
import { StreetRefPanel } from './StreetRefPanel';

const WEATHER_OPTIONS: { id: WeatherType; label: string; emoji: string }[] = [
  { id: 'sunny', label: '맑음', emoji: '☀️' },
  { id: 'day', label: '낮', emoji: '🌤️' },
  { id: 'cloudy', label: '흐림', emoji: '☁️' },
  { id: 'rain', label: '비', emoji: '🌧️' },
  { id: 'snow', label: '눈', emoji: '🌨️' },
  { id: 'night', label: '밤', emoji: '🌙' },
];

export function HUD() {
  const phase = useStore((s) => s.phase);
  const start = useStore((s) => s.start);
  const colors = useStore((s) => s.colors);
  const setColor = useStore((s) => s.setColor);
  const shape = useStore((s) => s.shape);
  const setShape = useStore((s) => s.setShape);
  const destination = useStore((s) => s.destination);
  const visited = useStore((s) => s.visited);
  const weather = useStore((s) => s.weather);
  const setWeather = useStore((s) => s.setWeather);

  // start button unlocks once the gaussian-splat layer SETTLES — true (splats in)
  // or false (failed/timeout). Unlocking on false is the soft-lock guard: the user
  // can always start the tour; splats that arrive later just pop into the world.
  const [gsReady, setGsReady] = useState(false);
  useEffect(() => {
    const sig = (window as unknown as Record<string, unknown>).__GS_READY as
      | Promise<boolean>
      | undefined;
    (sig ?? Promise.resolve(true)).then(() => setGsReady(true));
  }, []);

  const handleStart = () => {
    start();
    // pointer lock must be requested inside a user gesture
    const canvas = document.querySelector('canvas');
    canvas?.requestPointerLock();
  };

  return (
    <>
      <WeatherPanel weather={weather} setWeather={setWeather} />
      {phase === 'start' && (
        <div className="start-overlay">
          <div className="start-card">
            <div className="start-kicker">서울 도심 여행</div>
            <h1 className="start-title">서울 도심 여행하기</h1>
            <p className="start-sub">
              나만의 캐릭터를 꾸미고,<br />
              서울 도심 한복판의 골목과 빌딩 사이를 걸어보세요.
            </p>
            <button
              className="start-btn"
              onClick={handleStart}
              disabled={!gsReady}
              title={gsReady ? '' : '실사 거리 로드를 기다리는 중'}
            >
              {gsReady ? '여행 시작' : '실사 거리 로드 중…'}
            </button>
            <div className="start-controls">
              <span><b>W A S D</b> 이동</span>
              <span><b>마우스</b> 시점</span>
              <span><b>Esc</b> 마우스 해제</span>
            </div>
          </div>
        </div>
      )}

      {phase === 'playing' && (
        <div className="hud">
          {/* tour course */}
          <div className="objective">
            <div className="objective-title">📍 서울 도심 여행</div>
            {destination ? (
              <>
                <div className="objective-body">
                  <span className="objective-label">{destination.label}</span>
                  <ObjectiveArrow />
                </div>
                <div className="objective-hint">노란 표식 지점으로 걸어가세요</div>
              </>
            ) : (
              <div className="objective-body">다음 여행지를 찾는 중…</div>
            )}
            <div className="objective-count">방문 {visited}곳</div>
          </div>

          {/* customization */}
          <div className="panel">
            <div className="panel-title">🎨 캐릭터 꾸미기</div>
            <ColorRow label="머리" options={PALETTE.hair} value={colors.hair} onPick={(v) => setColor('hair', v)} />
            <ColorRow label="옷" options={PALETTE.shirt} value={colors.shirt} onPick={(v) => setColor('shirt', v)} />
            <ColorRow label="바지" options={PALETTE.pants} value={colors.pants} onPick={(v) => setColor('pants', v)} />
            <ColorRow label="액세서리" options={PALETTE.accessory} value={colors.accessory} onPick={(v) => setColor('accessory', v)} />
            <div className="shape-row">
              <span className="color-label">모양</span>
              <div className="shape-btns">
                {SHAPES.map((s) => (
                  <button
                    key={s.id}
                    className={'shape-btn' + (s.id === shape ? ' selected' : '')}
                    onClick={() => setShape(s.id)}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* controls hint */}
          <div className="hint">W A S D 이동 · 마우스 시점 · Esc 해제</div>

          {/* bottom navigation mini-map */}
          <MiniMap />

          {/* SWM-style real street-photo reference cards (CC credits) */}
          <StreetRefPanel />
        </div>
      )}
    </>
  );
}

function WeatherPanel({
  weather,
  setWeather,
}: {
  weather: WeatherType;
  setWeather: (w: WeatherType) => void;
}) {
  return (
    <div className="weather-panel">
      <div className="weather-title">🌦️ 날씨</div>
      <div className="weather-btns">
        {WEATHER_OPTIONS.map((o) => (
          <button
            key={o.id}
            className={'weather-btn' + (o.id === weather ? ' selected' : '')}
            onClick={() => setWeather(o.id)}
            title={o.label}
          >
            <span className="weather-emoji">{o.emoji}</span>
            <span className="weather-label">{o.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function ColorRow({
  label,
  options,
  value,
  onPick,
}: {
  label: string;
  options: string[];
  value: string;
  onPick: (v: string) => void;
}) {
  return (
    <div className="color-row">
      <span className="color-label">{label}</span>
      <div className="swatches">
        {options.map((c) => (
          <button
            key={c}
            className={'swatch' + (c === value ? ' selected' : '')}
            style={{ background: c }}
            onClick={() => onPick(c)}
            aria-label={`${label} ${c}`}
          />
        ))}
      </div>
    </div>
  );
}

function ObjectiveArrow() {
  const [rot, setRot] = useState(0);
  const [dist, setDist] = useState(0);
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const d = useStore.getState().destination;
      if (d) {
        const dx = d.targetX - playerState.x;
        const dz = d.targetZ - playerState.z;
        setDist(Math.round(Math.hypot(dx, dz)));
        const yaw = playerState.yaw;
        // camera forward (W direction) is (-sin yaw, -cos yaw)
        const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
        const tl = Math.hypot(dx, dz) || 1;
        const tx = dx / tl, tz = dz / tl;
        const cross = fx * tz - fz * tx;
        const dot = fx * tx + fz * tz;
        const ang = Math.atan2(cross, dot);
        setRot((ang * 180) / Math.PI);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="arrow-wrap">
      <span className="arrow" style={{ transform: `rotate(${rot}deg)` }}>➤</span>
      <span className="arrow-dist">{dist}m</span>
    </div>
  );
}
