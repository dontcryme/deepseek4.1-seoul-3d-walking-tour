// StreetRefPanel — HUD panel showing the nearest real street photos
// (SWM "World Model RAG" reference cards) with mandatory CC credits.
import { useEffect, useState } from 'react';
import { useStore } from '../store';
import { playerState } from '../lib/playerState';
import { nearestPhotos, type GeoPhoto } from '../lib/geophotos';

export function StreetRefPanel() {
  const enabled = useStore((s) => s.refPhotos);
  const toggle = useStore((s) => s.toggleRefPhotos);
  const worldDecals = useStore((s) => s.worldDecals);
  const toggleWorld = useStore((s) => s.toggleWorldDecals);
  const [items, setItems] = useState<GeoPhoto[]>([]);

  useEffect(() => {
    if (!enabled) { setItems([]); return; }
    const tick = () => setItems(nearestPhotos(playerState.x, playerState.z, 3, 140));
    tick();
    const h = setInterval(tick, 1200);
    return () => clearInterval(h);
  }, [enabled]);

  return (
    <div className="streetref-panel">
      <div className="streetref-head">
        <span className="streetref-title">실사 거리 참조 · Street RAG</span>
        <button
          className="streetref-toggle"
          onClick={(e) => { e.stopPropagation(); toggleWorld(); }}
          title="건물면 사진 데칼 켜기/끄기 (기본 OFF — 스트리트 사진 스티커 룩, 2026-12-06)"
        >
          데칼 {worldDecals ? 'ON' : 'OFF'}
        </button>
        <button
          className="streetref-toggle"
          onClick={(e) => { e.stopPropagation(); toggle(); }}
          title="실사 사진 패널 켜기/끄기"
        >
          패널 {enabled ? 'ON' : 'OFF'}
        </button>
      </div>
      {enabled && (
        items.length === 0 ? (
          <div className="streetref-empty">주변 참조 사진 없음</div>
        ) : (
          items.map((p) => (
            <a key={p.id} className="streetref-card" href={p.source_url} target="_blank" rel="noreferrer noopener">
              <img src={p.file} alt={p.title} loading="lazy" />
              <div className="streetref-meta">
                <div className="streetref-name">{p.title || '제목 없음'}</div>
                <div className="streetref-credit">
                  {p.creator} · CC {p.license} · {p.provider}
                </div>
              </div>
            </a>
          ))
        )
      )}
    </div>
  );
}
