# 06 · 게이팅 soft-lock 수정 + 40k/SAB 실측 검증 (2026-12-06)

## 배경
§10에서引入한 `__GS_READY` 게이팅에 soft-lock 버그가 있음을 확인: 30초 fallback 타이머가
**모듈 평가 시점**에 걸려 있었고, City geometry 생성(~230s, headless 실측) 때문에
Gaussians 컴포넌트가 그보다 늦게 마운트되면 시그널이 `false`로 확정 →
"여행 시작" 버튼 영구 disabled + 로딩 바 '실사 거리 로드 중… 100%' 고착.
splats가 나중에 성공해도 promise는 1회성이라 resolve(true)가 no-op.

## 수정 (3개 파일)
1. **Gaussians.tsx**
   - 모듈 레벨 `setTimeout` 제거 → 컴포넌트 **mount effect** 이관(30s, unmount 시 clear).
   - 시그널에 `settled` 플래그added: 첫 resolve만 반영(이중 resolve 무해화).
2. **HUD.tsx**
   - `setGsReady(ok !== false)` → `.then(() => setGsReady(true))`:
     **settled(true/무관) =解锁**. false면 버튼은 열리고 splats는 백그라운드 로딩 후 pop-in.
3. **LoadingOverlay.tsx**
   - 동일 semantics: `gsSettled`(any settle) → 도시 done과 함께 바 숨김.
   - 라벨: `done && !gsSettled` → '실사 거리 로드 중… 100%'.

## 검증
- **빌드**: `npm run build` 통과 (6.78s, TS clean).
- **하네스 검증** (임시 gate-test.html + src/gate-test.tsx, 실제 HUD/LoadingOverlay/Gaussians 모듈 마운트,用完 후 삭제):
  - pending → `btn=DISABLED:실사 거리 로드 중…`, bar visible
  - `__GS_READY_RESOLVE(false)` → `btn=ENABLED:여행 시작` ← **soft-lock 수정 확인**
  - `__GS_READY_RESOLVE(true)` → `btn=ENABLED:여행 시작`
- **전체 사이클 실측** (수정 전 페이지, Windows node vite + headless chromium/swiftshader):
  - DataCloneError **재발 없음** (`sharedMemoryForWorkers:false` 유효), CONTEXT_LOST **없음**.
  - `[gaussians] splat scene ready` 발화 — meta fetch → ply 54,945,549B 다운로드(~55s) → 파싱 → viewer addChild 완료.
  - 콘솔은 THREE.Clock deprecated 경고만 (무해).
- **배치 사실**: splat 영역은 스폰에서 **~591m** (cx=+536.7m 동, cz=-248.2m 남 —
  sequence lon0/lat0 127.033077/37.49452 vs world center 127.027/37.49675).
  스폰 화면에 splats가 안 보이는 것은 버그 아님 — 투어가 그 거리로 이동하는 구조. fog 끝 1300m 이내.

## 환경 노트 (재검증 시 참고)
- WSL linux node + drvfs 폴링 watch는 vite 기동/응답이畸形(CPU 44%, 응답 34s) →
  **Windows node.exe interop** (`subprocess.Popen`, start_new_session) 채택: ready 148ms, 프로브 0.17s.
- headless swiftshader 브라우저는 도시 생성 ~230s 메인스레드 블록 구간에서
  CDP websocket이 끊기고('no close frame') 탭이 about:blank로 리셋되는 불안정 있음 —
  블록 중 폴링하지 말고 terminal sleep 후 단일 읽기 권장. 최종 육안 확인은 사용자 네이티브 브라우저.

## 미결
- 사용자 네이티브 브라우저 최종 확인 (버튼解锁 → 시작 → 강남 스플랫 거리 육안).
- CONTEXT_LOST 재발 시 10k 모델(9.3MB, gs/NdVtaSQGuOWCZcUe8H79Ts/export/splat.ply)로 교체 — 이번엔 미발생.