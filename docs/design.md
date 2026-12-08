# WebGL 블록 퍼즐과 기록 공유 시스템 상세 설계 (`docs/design.md`)

> 본 문서는 로컬 제안서(`테트리스_프로젝트_제안서.pdf`), `docs/project-plan.md`, `docs/qa-matrix.md`를 바탕으로 구현 워커와 QA 워커가 동일한 계약 아래 작업할 수 있도록 확정한 상세 설계서다.
> 개인정보 보호 규칙에 따라 제안서 원본의 학번·성명은 포함하지 않으며, 모든 예시와 테스트 시드에는 예시 닉네임만 사용한다.

---

## 1. 문서 원칙: 명시된 요구사항 vs 설계 결정

본 문서에서는 제안서와 `docs/project-plan.md`에 명시된 **요구사항(`[요구사항]`)**과 구현 일관성·검증 가능성을 위해 기획 단계에서 확정한 **설계 결정(`[설계 결정]`)**을 구분한다.

| 영역 | `[요구사항]` (제안서 · `project-plan.md`) | `[설계 결정]` (본 설계서 확정) |
| --- | --- | --- |
| 기술 스택 | HTML/CSS, JavaScript, WebGL/GLSL, Java 21, Spring Boot + Spring Web, Spring Data JPA, H2 파일 모드, Maven Wrapper(Windows/Unix) | Spring Boot `3.5.16` (managed H2 `2.3.232`, Hibernate `6.6.53.Final`), Apache Maven Wrapper `3.3.4` (`distributionType=only-script`, Apache Maven `3.9.16`), 순수 ES Modules(번들러 없음), Node 20 `node --test` 기반 규칙·투영 단위 테스트 |
| 보드·회전·낙하 | 10×20 가시 영역, 7종 테트로미노, 방향키 좌우/회전, 아래 소프트 드롭, 스페이스 하드 드롭, 벽·바닥·기존 블록 충돌, 생성 충돌 시 게임 오버, 경과 시간 기반 자동 낙하 | 가시 보드 10×20 단일 좌표계(`x: 0..9, y: 0..19`), 90° 시계방향 제자리 회전(**벽 차기 미적용**), 7-Bag 공정 생성기(테스트용 큐/PRNG 주입 가능), 프레임 `dt` 상한 `100ms`, 자동 낙하 간격 `max(100, 800 - (level - 1) * 70)` ms |
| 점수·레벨 | 1~4줄 동시 제거 시 기본 점수 `100·300·500·800 × 현재 레벨`, 누적 10줄마다 레벨 상승 및 낙하 간격 단축 | 레벨 `1` 시작, **제거 직전 레벨** 배수 적용, 소프트/하드 드롭 추가 점수 `0`(줄 제거 규칙 단일화), `level = floor(linesCleared / 10) + 1` |
| 렌더링 | 정사각형 1칸 = 삼각형 2개, VBO, GLSL 정점·단편 셰이더, 직교 투영, 창 크기 변화 시 정사각형 유지 | 단일 WebGL 1.0 컨텍스트(메인 보드) + 4×4 DOM 격자(다음 블록 프리뷰), 단위 사각형 VBO 6정점(`gl.TRIANGLES`), DPR 반영 + 캔버스 종횡비 보정 4×4 열 우선(column-major) 직교 투영 행렬, `v_uv` 기반 미세 베벨 셰이딩 |
| 서버·API·검증 | 시작 ID/시각 서버 발급, 종료-시작 시각 차로 플레이 시간 산출(일시정지 포함), 필수/자료형/음수/중복 검증, 통신 실패 안내 및 동일 ID 재시도 중복 방지 | REST 엔드포인트 6종(`POST /api/games`, `PUT /api/games/{gameId}/result`, `GET /api/leaderboard`, `GET /api/records`, `GET /api/records?nickname=...`, `GET /api/health`), Jackson 엄격 정수 역직렬화, 최초 등록 `201 Created` / 동일 값 재시도 `200 OK` / 값 상이 `409 Conflict` / 미발급 ID `404 Not Found` |
| DB·트랜잭션·랭킹 | H2 파일 모드 영구 저장, 닉네임별 최고 기록 1건, 정렬: 점수↓ → 줄 수↓ → 플레이 시간↑ → 등록 시각↑ | 2테이블 정규화(`game_sessions`, `game_records` with `UNIQUE(game_id)`), `@Transactional` + `PESSIMISTIC_WRITE`(`SELECT ... FOR UPDATE`), 닉네임 `trim()` 기준 대소문자 구분 일치(`1~20`자), `play_time_ms` 밀리초 저장, **5차 결정적 타이브레이커 `record_id ASC`** |
| 보안·범위 한계 | 로컬 데모 바인딩, 테스트는 별도 포트·임시 DB, 플레이 입력 전체 검증은 범위 밖 | 기본 `127.0.0.1:8080`, H2 콘솔 비활성, 서버는 요약 필드 무결성과 세션 시각·멱등성만 검증(클라이언트 리플레이 치트 방지는 범위 외로 보고서에 명시) |

---

## 2. 기능별 수용 기준 매핑

제안서 §2.1~§2.4, §4 및 `docs/project-plan.md`, `docs/qa-matrix.md`의 8개 기준(`G1~G3`, `R1`, `S1~S3`, `Q1`)에 대한 수용 기준은 다음과 같다.

| 기준 ID | 제안서 출처 | 수용 기준 (Acceptance Criteria) | 주요 검증 수단 |
| --- | --- | --- | --- |
| **G1** | §2.1, §4 기본 게임 | 1. 10×20 보드에서 7종 테트로미노(`I, O, T, S, Z, J, L`)가 모두 생성·표시된다.<br>2. 좌/우 이동, 90° 시계방향 회전, 자동 낙하, 소프트 드롭, 하드 드롭이 정의된 규칙대로 동작한다.<br>3. 좌/우 벽(`x < 0`, `x >= 10`), 바닥(`y >= 20`), 천장(`y < 0`), 기존 고정 블록과 충돌하는 이동·회전은 거부되며 위치·회전·보드 상태가 변하지 않는다. | Node 단위 테스트(`engine.test.mjs`), 브라우저 수동/자동 조작 검증 |
| **G2** | §2.1, §4 규칙 처리 | 1. 1, 2, 3, 4줄 동시 완성 시 해당 행만 제거되고 상단 행이 빈칸 없이 하강한다.<br>2. 점수는 `기본점수(100/300/500/800) × 제거 직전 레벨`로 정확히 가산된다.<br>3. `linesCleared`가 10의 배수 경계(예: `9 -> 10`, `9 -> 11`)를 넘을 때 레벨이 `floor(linesCleared / 10) + 1`로 상승하고 자동 낙하 간격이 단축된다.<br>4. 새 블록 생성 위치에 기존 블록이 1칸 이상 겹치면 즉시 `GAME_OVER`로 전이한다. | 사전 구성 보드(`B2-1`~`B2-6`) 단위 테스트 및 UI 확인 |
| **G3** | §2.1, §2.3 | 1. HUD에 현재 점수, 레벨, 제거한 줄 수, 다음 블록, 현재 상태가 실시간으로 정확히 표시된다.<br>2. 시작, 일시정지, 재개, 재시작이 버튼과 키보드로 동작한다.<br>3. 일시정지 중에는 자동 낙하와 블록 조작이 중단되고 보드가 보존된다. 재개 시 동일 위치에서 이어진다.<br>4. 재시작 시 보드·점수·레벨·줄 수가 초기화되고 새 `gameId`가 발급되며 다음 블록 프리뷰가 실제 다음 생성 블록과 일치한다.<br>5. 닉네임 입력창 포커스 중에는 게임 단축키(`Arrow*`, `Space`, `P`, `R`)가 입력을 방해하지 않는다. | 브라우저 UI/키보드 포커스 테스트 |
| **R1** | §2.2, §4 그래픽 구현 | 1. 실제 브라우저에서 `webgl` 컨텍스트가 생성되고 보드와 모든 블록이 WebGL로 렌더링된다.<br>2. 정점 버퍼(VBO)에 단위 사각형을 두 삼각형(6정점)으로 적재하고 `gl.drawArrays(gl.TRIANGLES, 0, 6)`으로 그린다.<br>3. GLSL 정점 셰이더가 위치·크기·직교 투영을 적용하고, 단편 셰이더가 블록 종류별 색상을 출력한다.<br>4. 넓은 화면(예: `1280×800`)과 좁은 화면(예: `420×844`) 리사이즈 시 각 셀의 픽셀 가로:세로 비율이 `1:1`(허용 오차 `<= 1px` 반올림 수준)을 유지한다. | 코드 점검, `projection.test.mjs`, 실제 브라우저 리사이즈·스크린샷·콘솔 확인 |
| **S1** | §2.3, §4 기록 유지와 공유 | 1. 게임 시작 시 서버가 고유 `gameId`(UUID)와 UTC `startedAt`을 발급·저장한다.<br>2. 게임 종료 시 서버가 `registeredAt - startedAt`으로 `playTimeMs`를 계산하며 일시정지 구간도 포함된다.<br>3. 브라우저 A에서 등록한 기록을 독립 세션 브라우저 B에서 즉시 조회할 수 있다.<br>4. 서버 중지 후 동일 H2 파일 경로로 재기동해도 기존 기록과 랭킹이 그대로 조회된다. | Spring 통합 테스트, JAR 중지/재기동 테스트, 두 독립 브라우저 세션 검증 |
| **S2** | §2.4, §4 랭킹 정확성 | 1. 전체 랭킹은 닉네임당 최고 기록 1건만 포함한다.<br>2. 닉네임 내 최고 기록 선정과 전체 랭킹 정렬이 모두 `점수↓ → 줄 수↓ → 플레이 시간↑ → 등록 시각↑ → recordId↑` 순서를 따른다.<br>3. 상위 랭킹, 특정 닉네임의 최고 기록·현재 순위·플레이 이력, 전체 기록 목록을 조회할 수 있다.<br>4. 게임 종료 후 기록 등록이 완료되면 UI의 랭킹·개인 기록·전체 기록이 자동 갱신된다.<br>5. 기록 목록에 닉네임, 점수, 레벨, 제거한 줄 수, 등록 시각(및 플레이 시간)이 표시된다. | 시드 데이터(`R1`~`R8` + `R9`) API·DB 테스트 및 UI 검증 |
| **S3** | §2.3, §4 오류 처리 | 1. 필수 항목 누락, 문자열/실수/불리언 등 비정수 자료형, 음수 점수·음수 줄 수·0 이하 레벨, 공백/초과 닉네임은 `400 Bad Request`로 거부된다.<br>2. 미발급 `gameId` 결과 등록은 `404 Not Found`로 거부된다.<br>3. 동일 `gameId` + 동일 값 재시도는 `200 OK`로 기존 저장 레코드(원래 `registeredAt`, `playTimeMs`)를 반환하며 DB 행은 1건을 유지한다.<br>4. 동일 `gameId` + 다른 값 재등록은 `409 Conflict`로 거부되며 기존 레코드가 변경되지 않는다.<br>5. 동시 `PUT` 요청에서도 DB 트랜잭션·행 잠금으로 1건만 저장된다.<br>6. 서버 단절/통신 실패 시 UI에 오류 안내와 재시도 버튼이 표시되고, 서버 복구 후 재시도 시 동일 `gameId`로 정상 등록된다. | Spring MockMvc + 동시성 테스트(`ExecutorService`), 브라우저 네트워크 차단/복구 UI 테스트 |
| **Q1** | §4 동작 안정성 | 1. 실제 시간 기준 10분 이상 플레이하며 조작·일시정지·게임 오버·기록 등록을 수행할 때 처리되지 않은 브라우저 오류(`pageerror`, 콘솔 `error`)와 서버 미처리 예외가 0건이다.<br>2. 별도의 반복 재시작 시나리오(최소 10회 연속 재시작)에서도 매 회차 보드·점수·타이머·`gameId`·WebGL 렌더링이 정상 초기화되고 오류가 0건이다. | 타임스탬프 기록 10분 실제 플레이 + 반복 재시작 로그·콘솔·스크린샷 증거 |

---

## 3. 게임 규칙 및 상태 모델

### 3.1 보드 좌표계 및 자료구조

- `[요구사항]` 보이는 게임 영역은 **가로 10칸 × 세로 20칸**이며 2차원 배열로 관리한다.
- `[설계 결정]`
  - 좌표계: `x ∈ [0, 9]` (왼쪽 → 오른쪽), `y ∈ [0, 19]` (위쪽 → 아래쪽).
  - 보드 배열: `board[row][col]` (`20 × 10`), 빈 칸은 `null`, 고정된 블록은 테트로미노 종류 문자열(`'I' | 'O' | 'T' | 'S' | 'Z' | 'J' | 'L'`).
  - 보이지 않는 상단 버퍼 행은 두지 않는다. 모든 블록은 생성 시 최상단 채워진 셀이 `y = 0`에 놓이도록 배치한다.
  - 현재 블록 구조: `{ type: 'I'|'O'|'T'|'S'|'Z'|'J'|'L', x: number, y: number, rotation: 0|1|2|3 }`.

### 3.2 테트로미노 7종 좌표·회전·색상 명세

`[설계 결정]` 모든 회전 상태(`0, 1, 2, 3`)는 각 도형의 로컬 경계 상자(`I`: 4×4, `O`: 2×2, `T/S/Z/J/L`: 3×3) 내에서 90° 시계방향 변환 `(lx, ly) -> (size - 1 - ly, lx)`으로 정확히 정의한다. 월드 좌표는 `(piece.x + lx, piece.y + ly)`다.

| 종류 | 상자 크기 | 생성 원점 `(x, y)` | 상태 `0` 로컬 셀 `(lx, ly)` | 상태 `1` (90° CW) | 상태 `2` (180°) | 상태 `3` (270° CW) | 색상 HEX (WebGL RGBA) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `I` | 4×4 | `(3, -1)` | `(0,1),(1,1),(2,1),(3,1)` | `(2,0),(2,1),(2,2),(2,3)` | `(0,2),(1,2),(2,2),(3,2)` | `(1,0),(1,1),(1,2),(1,3)` | `#22D3EE` `(0.133, 0.827, 0.933, 1.0)` |
| `O` | 2×2 | `(4, 0)` | `(0,0),(1,0),(0,1),(1,1)` | `(0,0),(1,0),(0,1),(1,1)` | `(0,0),(1,0),(0,1),(1,1)` | `(0,0),(1,0),(0,1),(1,1)` | `#FACC15` `(0.980, 0.800, 0.082, 1.0)` |
| `T` | 3×3 | `(3, 0)` | `(1,0),(0,1),(1,1),(2,1)` | `(1,0),(1,1),(2,1),(1,2)` | `(0,1),(1,1),(2,1),(1,2)` | `(1,0),(0,1),(1,1),(1,2)` | `#C084FC` `(0.753, 0.518, 0.988, 1.0)` |
| `S` | 3×3 | `(3, 0)` | `(1,0),(2,0),(0,1),(1,1)` | `(1,0),(1,1),(2,1),(2,2)` | `(1,1),(2,1),(0,2),(1,2)` | `(0,0),(0,1),(1,1),(1,2)` | `#4ADE80` `(0.290, 0.871, 0.502, 1.0)` |
| `Z` | 3×3 | `(3, 0)` | `(0,0),(1,0),(1,1),(2,1)` | `(2,0),(1,1),(2,1),(1,2)` | `(0,1),(1,1),(1,2),(2,2)` | `(1,0),(0,1),(1,1),(0,2)` | `#FB7185` `(0.984, 0.443, 0.522, 1.0)` |
| `J` | 3×3 | `(3, 0)` | `(0,0),(0,1),(1,1),(2,1)` | `(1,0),(2,0),(1,1),(1,2)` | `(0,1),(1,1),(2,1),(2,2)` | `(1,0),(1,1),(0,2),(1,2)` | `#60A5FA` `(0.376, 0.647, 0.980, 1.0)` |
| `L` | 3×3 | `(3, 0)` | `(2,0),(0,1),(1,1),(2,1)` | `(1,0),(1,1),(1,2),(2,2)` | `(0,1),(1,1),(2,1),(0,2)` | `(0,0),(1,0),(1,1),(1,2)` | `#FB923C` `(0.984, 0.573, 0.235, 1.0)` |

- 생성 월드 셀 확인:
  - `I`: `(3,0),(4,0),(5,0),(6,0)` (최상단 `y = 0`, 4칸 모두 가시 영역 내)
  - `O`: `(4,0),(5,0),(4,1),(5,1)`
  - `T`: `(4,0),(3,1),(4,1),(5,1)`
  - `S`: `(4,0),(5,0),(3,1),(4,1)`
  - `Z`: `(3,0),(4,0),(4,1),(5,1)`
  - `J`: `(3,0),(3,1),(4,1),(5,1)`
  - `L`: `(5,0),(3,1),(4,1),(5,1)`
- **블록 생성기 (`[설계 결정]`)**:
  - **7-Bag 셔플**을 사용한다. `['I', 'O', 'T', 'S', 'Z', 'J', 'L']`을 Fisher-Yates 알고리즘으로 섞어 큐에 채우고, 큐가 비면 새 7-Bag을 보충한다. 이로써 7종 블록이 장시간 편중 없이 모두 등장한다(G1·Q1 안정성 보장).
  - 단위 테스트 재현을 위해 엔진 생성자에 고정 시퀀스 `pieceQueue` 또는 시드 기반 `rng` 함수를 주입할 수 있게 설계한다.

### 3.3 충돌·이동·회전·낙하·고정·종료 규칙

1. **유효 위치 판정 `canPlace(board, piece)`**:
   - 현재 블록의 4개 월드 셀 `(wx, wy)`에 대해 모두 다음 조건을 만족해야 유효(`true`)다.
     - `0 <= wx && wx < 10`
     - `0 <= wy && wy < 20`
     - `board[wy][wx] === null`
2. **좌우 이동 (`moveLeft`, `moveRight`)**:
   - `PLAYING` 상태에서만 유효. 후보 `{ ...piece, x: piece.x + dx }` (`dx = -1` 또는 `+1`)가 `canPlace`를 통과하면 적용하고, 실패하면 상태를 유지한다.
3. **회전 (`rotateCW`) (`[설계 결정]`)**:
   - `PLAYING` 상태에서만 유효. 후보 `{ ...piece, rotation: (piece.rotation + 1) % 4 }`를 검사한다.
   - **벽 차기(Wall Kick)는 적용하지 않는다(`offset = (0, 0)`만 검사).** 후보가 좌/우 벽, 바닥, 천장(`wy < 0`, 예: `I`가 `y = -1`에 생성된 직후), 또는 기존 블록과 충돌하면 회전을 취소하고 위치·회전을 그대로 유지한다.
   - 이유: 제안서 §2.1과 `qa-matrix.md` G1의 "벽·바닥·기존 블록과 충돌한 조작의 상태 유지"를 예외 없이 직관적으로 검증할 수 있다.
4. **자동 낙하 (경과 시간 기반)**:
   - `[요구사항]` 프레임률에 무관하게 경과 시간으로 자동 낙하를 계산한다.
   - `[설계 결정]` `requestAnimationFrame` 콜백에서 `rawDt = now - lastTimestamp`, 프레임 드롭·탭 전환으로 인한 급격한 점프를 방지하기 위해 `dt = Math.min(Math.max(rawDt, 0), 100)` ms로 클램프한다.
   - `PLAYING` 상태에서만 `dropAccumulator += dt`를 누적한다. `PAUSED`, `READY`, `GAME_OVER`에서는 누적하지 않는다.
   - `dropAccumulator >= getDropIntervalMs(level)`이면 `while (dropAccumulator >= interval && status === 'PLAYING')`:
     - `dropAccumulator -= interval` 후 `stepDown()` 1회 실행.
     - 레벨이 상승하면 다음 루프 반복에 갱신된 `interval`을 사용한다.
5. **소프트 드롭 (`softDrop`, `ArrowDown`)**:
   - `PLAYING` 상태에서 `dropAccumulator = 0`으로 초기화하고 `stepDown()`을 1회 수행한다.
   - 아래로 1칸 이동 가능하면 `piece.y += 1`, 불가능하면 즉시 `lockAndAdvance()`를 수행한다.
   - 소프트 드롭 추가 점수는 `0`이다(`[설계 결정]`).
6. **하드 드롭 (`hardDrop`, `Space`)**:
   - `PLAYING` 상태에서 `canPlace(board, { ...piece, y: piece.y + 1 })`가 `true`인 동안 `piece.y += 1`을 반복해 최하단 유효 행으로 즉시 이동한 뒤 `dropAccumulator = 0`, `lockAndAdvance()`를 수행한다.
   - 하드 드롭 추가 점수는 `0`이다(`[설계 결정]`).
7. **고정 → 줄 제거 → 점수·레벨 → 다음 블록 생성 (`lockAndAdvance`)**:
   - 다음 순서를 정확히 따른다.
     1. **고정(Lock)**: 현재 블록의 4개 셀을 `board[wy][wx] = piece.type`으로 기록한다.
     2. **완성 행 탐색**: `row = 0..19` 중 10칸 모두 `!== null`인 행 인덱스를 수집한다 (`clearedCount ∈ {0, 1, 2, 3, 4}`).
     3. **행 제거 및 하강**: `clearedCount > 0`이면 완성되지 않은 행만 순서를 유지해 남기고, 상단에 빈 행(`Array(10).fill(null)`) `clearedCount`개를 추가하여 `board.length === 20`을 유지한다.
     4. **점수 계산 (`[요구사항]` + `[설계 결정]`)**:
        - 제거 직전 레벨 `preLevel = state.level`을 사용한다.
        - `BASE_LINE_SCORES = { 0: 0, 1: 100, 2: 300, 3: 500, 4: 800 }`.
        - `state.score += BASE_LINE_SCORES[clearedCount] * preLevel`.
     5. **누적 줄 수 및 레벨 갱신 (`[요구사항]`)**:
        - `state.linesCleared += clearedCount`.
        - `state.level = Math.floor(state.linesCleared / 10) + 1`.
     6. **다음 블록 승격 및 큐 보충**:
        - 새 현재 블록 `candidate = createSpawnPiece(state.nextPiece)`.
        - `state.nextPiece = popFromBag()`.
     7. **생성 충돌 검사 (`[요구사항]`)**:
        - `canPlace(state.board, candidate)`가 `true`이면 `state.activePiece = candidate`, `state.dropAccumulator = 0`으로 게임을 계속한다.
        - `false`이면 `state.activePiece = null`, `state.status = 'GAME_OVER'`로 전이하고 게임 종료 이벤트(`onGameOver`)를 발생시킨다. (기존 보드 셀을 덮어쓰지 않는다.)

### 3.4 레벨별 자동 낙하 간격표 (`[설계 결정]`)

공식: `dropIntervalMs(level) = Math.max(100, 800 - (level - 1) * 70)`

| 누적 제거 줄 수 | 레벨 | 자동 낙하 간격 (ms) | 비고 |
| --- | --- | --- | --- |
| `0 ~ 9` | `1` | `800` | 초기 시작 레벨 |
| `10 ~ 19` | `2` | `730` | 10줄 경계 첫 단축 |
| `20 ~ 29` | `3` | `660` | |
| `30 ~ 39` | `4` | `590` | |
| `40 ~ 49` | `5` | `520` | |
| `50 ~ 59` | `6` | `450` | |
| `60 ~ 69` | `7` | `380` | |
| `70 ~ 79` | `8` | `310` | |
| `80 ~ 89` | `9` | `240` | |
| `90 ~ 99` | `10` | `170` | |
| `100+` | `11+` | `100` | 최소 하한 유지 |

### 3.5 게임 및 결과 전송 상태 전이

```mermaid
stateDiagram-v2
    [*] --> READY
    READY --> STARTING : "시작 요청 (POST /api/games)"
    STARTING --> PLAYING : "201 Created (gameId 발급)"
    STARTING --> READY : "시작 API 실패 (오류 안내)"
    PLAYING --> PAUSED : "일시정지 (P / Esc / 버튼)"
    PAUSED --> PLAYING : "재개 (P / Esc / 버튼)"
    PLAYING --> STARTING : "재시작 (R / 버튼 -> 새 gameId 발급)"
    PAUSED --> STARTING : "재시작 (R / 버튼 -> 새 gameId 발급)"
    PLAYING --> GAME_OVER : "생성 충돌 발생"
    GAME_OVER --> STARTING : "재시작 (R / 버튼 -> 새 gameId 발급)"
```

`GAME_OVER` 내부의 결과 등록 하위 상태(`submissionState`):

```mermaid
stateDiagram-v2
    [*] --> IDLE
    IDLE --> SUBMITTING : "게임 종료 즉시 PUT /api/games/{gameId}/result"
    SUBMITTING --> SUBMITTED : "201 Created 또는 200 OK -> 랭킹/기록 자동 갱신"
    SUBMITTING --> SUBMIT_FAILED : "네트워크 오류 / 5xx / 타임아웃 -> 안내 + 재시도 버튼 활성화"
    SUBMIT_FAILED --> SUBMITTING : "사용자 재시도 클릭 (동일 gameId·동일 값)"
    SUBMITTED --> IDLE : "새 게임 시작 / 재시작"
    SUBMIT_FAILED --> IDLE : "새 게임 시작 / 재시작"
```

#### 상태별 허용·무시 이벤트 표

| 현재 상태 | 시작 버튼 / `Enter` | 좌/우/회전/소프트/하드 드롭 | 일시정지/재개 (`P`/`Esc`) | 재시작 (`R`/버튼) | 기록 재시도 버튼 | 닉네임 입력창 편집 |
| --- | --- | --- | --- | --- | --- | --- |
| `READY` | 시작 (`STARTING`) | 무시 | 무시 | 무시 | 숨김/비활성 | 허용 |
| `STARTING` | 무시 (중복 방지) | 무시 | 무시 | 무시 | 숨김/비활성 | 잠금 |
| `PLAYING` | 무시 | 허용 | `PAUSED` 전이 | `STARTING` 전이 | 숨김/비활성 | 잠금 |
| `PAUSED` | 무시 | 무시 (보드 보존) | `PLAYING` 전이 | `STARTING` 전이 | 숨김/비활성 | 잠금 |
| `GAME_OVER` | 무시 (재시작 사용) | 무시 | 무시 | `STARTING` 전이 | `SUBMIT_FAILED`일 때만 활성 | 허용 (다음 게임용) |

### 3.6 키보드 조작 및 포커스 규칙 (`G1`, `G3`)

| 키 (`KeyboardEvent.code`) | 동작 | `preventDefault()` | `e.repeat` 허용 | 비고 |
| --- | --- | --- | --- | --- |
| `ArrowLeft` | 좌측 1칸 이동 | 예 (`PLAYING`) | 예 | |
| `ArrowRight` | 우측 1칸 이동 | 예 (`PLAYING`) | 예 | |
| `ArrowUp` | 90° 시계방향 회전 | 예 (`PLAYING`) | **아니오** | 꾹 누름 연속 회전 방지 |
| `ArrowDown` | 소프트 드롭 (1칸) | 예 (`PLAYING`) | 예 | |
| `Space` | 하드 드롭 | 예 (`PLAYING`) | **아니오** | 연속 오작동 방지 |
| `KeyP` / `Escape` | 일시정지 ↔ 재개 토글 | 예 (`PLAYING`/`PAUSED`) | **아니오** | |
| `KeyR` | 재시작 (새 게임 세션) | 예 (`PLAYING`/`PAUSED`/`GAME_OVER`) | **아니오** | |
| `Enter` | `READY` 상태에서 게임 시작 | 예 (`READY`) | **아니오** | 닉네임 입력창 내 `Enter`도 시작 트리거 |

**포커스 안전 규칙 (`[설계 결정]`)**:
1. `document.activeElement`가 `<input>`, `<textarea>`, `<select>`, `[contenteditable="true"]`인 경우, `Enter`(닉네임 입력 폼 제출 용도)를 제외한 **모든 게임 단축키를 무시**하여 닉네임 입력(`player_r`, `pro_p` 등)과 커서 이동(`ArrowLeft`/`ArrowRight`)이 정상 동작하게 한다.
2. 게임이 `PLAYING`으로 전이하거나 HUD 버튼(시작/일시정지/재개/재시작)을 클릭한 직후에는 `button.blur()` 후 게임 스테이지 컨테이너(`#game-stage`, `tabindex="-1"`)로 포커스를 이동한다. 이로써 직전에 클릭한 버튼이 `Space` 키로 다시 눌리는 브라우저 기본 동작을 원천 차단한다.
3. `window.blur` 시 자동 일시정지를 걸지 않는다(브라우저 전환/자동화 검증 방해 방지). 대신 `dt <= 100ms` 클램프로 프레임 튐을 방지한다.

---

## 4. 클라이언트 모듈 및 화면 구조

### 4.1 디렉터리 및 모듈 분리 (`AGENTS.md` 계층 분리 준수)

번들러 없이 Spring Boot 정적 리소스(`src/main/resources/static/`)에서 표준 ES Modules로 직접 서빙한다.

```text
src/main/resources/static/
├── index.html                  # 단일 페이지 구조 (고유 디자인, 안정적 DOM ID)
├── css/
│   └── styles.css              # 반응형 2컬럼/좁은 화면 레이아웃, 다크 스튜디오 테마
└── js/
    ├── app.js                  # 애플리케이션 진입점, 상태 오케스트레이션, rAF 루프
    ├── game/                   # [순수 규칙 계층 - DOM/WebGL/fetch 의존 금지]
    │   ├── constants.js        # BOARD_COLS=10, BOARD_ROWS=20, 점수표, 낙하 간격 공식
    │   ├── pieces.js           # 7종 테트로미노 4회전 좌표표, 스폰 오프셋, 색상 RGBA/HEX
    │   ├── random.js           # 7-Bag 생성기, 고정 큐/PRNG 주입 인터페이스
    │   └── engine.js           # 순수 상태 생성/전이, 충돌·회전·줄 제거·점수·레벨·고스트 계산
    ├── render/                 # [WebGL 렌더링 계층 - 게임 규칙/API 의존 금지]
    │   ├── shaders.js          # GLSL ES 1.00 정점·단편 셰이더 소스 및 컴파일/링크 유틸
    │   ├── projection.js       # 4×4 직교 투영 행렬 및 종횡비 보정 경계 계산 (순수 함수)
    │   └── webglRenderer.js    # WebGL 1.0 컨텍스트, 단위 사각형 VBO, DPR 리사이즈, 프레임 렌더
    ├── api/                    # [REST 통신 계층]
    │   └── client.js           # fetch 래퍼, 타임아웃(8000ms), 오류 파싱, 6개 엔드포인트 함수
    └── ui/                     # [화면·입력 계층]
        ├── dom.js              # HUD, 오버레이, 알림 배너, 랭킹/개인/전체 기록 테이블 렌더링
        ├── nextPreview.js      # 다음 블록 4×4 DOM 격자 프리뷰 렌더러
        └── input.js            # 키보드 이벤트 바인딩 및 포커스 가드
```

- **모듈 의존 방향**: `app.js` → `{ game/*, render/*, api/*, ui/* }`. `game/*`와 `render/projection.js`는 브라우저 전역(`window`, `document`)에 의존하지 않으므로 Node 20 `node --test`로 직접 import하여 검증한다.

### 4.2 화면 구성 및 고유 UI 디자인

- **시각 방향 (`[설계 결정]`)**: 외부 게임 브랜드·스프라이트를 모방하지 않는 독자적인 다크 슬레이트(`#0F172A` / `#1E293B`) + 시안/앰버 포인트의 기하학 스튜디오 테마. 모든 블록은 WebGL 셰이더로만 그리며 외부 이미지 에셋을 사용하지 않는다.
- **반응형 배치**:
  - **넓은 화면 (`>= 960px`)**: 좌측 `게임 영역 (닉네임/제어 바 + WebGL 캔버스 + 사이드 HUD)` / 우측 `기록 및 랭킹 패널 (탭 전환: 전체 랭킹 · 개인 기록 · 전체 목록)`.
  - **좁은 화면 (`< 960px`)**: 상단 `게임 영역(캔버스 + 컴팩트 HUD)` → 하단 `기록 및 랭킹 패널` 세로 스택 배치. 창 크기 변화 시 `ResizeObserver`와 `window.resize`가 캔버스 크기를 재계산해 정사각형 셀을 유지한다.
- **표시 항목 (`[요구사항]` §2.1, §2.4)**:
  - HUD: 현재 닉네임, 게임 상태 배지(`대기`/`진행 중`/`일시정지`/`게임 종료`), 점수(`score`), 레벨(`level`), 제거한 줄 수(`linesCleared`), 경과 시간(클라이언트 참고 표시, 최종 저장은 서버 기준 안내), 다음 블록 프리뷰(`4×4`).
  - 제어 영역: 닉네임 입력창(`1~20`자), `시작`, `일시정지` / `재개`, `재시작` 버튼, 키보드 조작 안내 범례.
  - 게임 종료 오버레이/패널: 최종 점수·레벨·제거한 줄 수·서버 확정 플레이 시간, 등록 상태 메시지(`등록 중…`, `기록 저장 완료`, `통신 실패` + **`기록 다시 등록`** 재시도 버튼).
  - 랭킹/기록 테이블 컬럼:
    - **전체 랭킹 탭**: 순위, 닉네임, 점수, 레벨, 제거한 줄 수, 플레이 시간, 등록 시각.
    - **개인 기록 탭**: 닉네임 검색 입력창 + 조회 버튼(기본값 현재 플레이어 닉네임), 요약 카드(`현재 순위`, `최고 점수`, `최고 기록 줄 수/시간`, `총 플레이 횟수`), 개인 플레이 이력 테이블(점수, 레벨, 제거한 줄 수, 플레이 시간, 등록 시각).
    - **전체 기록 탭**: 닉네임, 점수, 레벨, 제거한 줄 수, 플레이 시간, 등록 시각(최신 등록순).
  - 시각 표시 형식: API는 ISO-8601 UTC 문자열(`registeredAt`)과 정수 밀리초(`playTimeMs`)를 반환하고, UI는 브라우저 로컬(`ko-KR`, `Asia/Seoul` 환경에서 `YYYY-MM-DD HH:mm:ss`) 및 `mm:ss.S`로 포맷해 출력한다.

### 4.3 테스트용 안정 DOM 식별자 계약 (`[설계 결정]`)

구현과 QA 자동화가 동일한 선택자를 쓰도록 아래 ID와 `data-*` 속성을 고정한다.

| 요소 | ID / 속성 | 용도 |
| --- | --- | --- |
| 게임 스테이지 래퍼 | `#game-stage` (`tabindex="-1"`, `data-game-status`) | 키보드 포커스 대상 및 상태 확인 |
| WebGL 캔버스 | `#game-canvas` (`data-cell-px`, `data-dpr`) | 보드·블록 렌더링 및 셀 비율 검증 |
| 다음 블록 프리뷰 | `#next-piece-preview` (`data-piece-type`) | 다음 블록 일치 검증(G3) |
| 닉네임 입력창 | `#nickname-input` | 시작 전 닉네임 입력 및 포커스 가드 검증 |
| HUD 카운터 | `#hud-score`, `#hud-level`, `#hud-lines`, `#hud-status` | 실시간 수치 검증(G2, G3) |
| 제어 버튼 | `#btn-start`, `#btn-pause`, `#btn-restart`, `#btn-retry-submit` | 상태 전이 및 오류 재시도 제어 |
| 상태·오류 알림 | `#status-banner` (`role="status"`), `#error-banner` (`role="alert"`) | 시작 실패/등록 실패/재시도 결과 안내(S3) |
| 랭킹·기록 탭 | `#tab-leaderboard`, `#tab-personal`, `#tab-all-records` | 3종 조회 전환(S2) |
| 테이블 본문 | `#leaderboard-body`, `#personal-history-body`, `#all-records-body` | 순위·이력·전체 목록 행 검증 |
| 개인 기록 검색/요약 | `#personal-search-input`, `#btn-personal-search`, `#personal-best-summary` | 타 닉네임·본인 최고 기록 조회 |

---

## 5. WebGL 렌더링 경로 (`R1`)

### 5.1 그래픽 파이프라인 흐름

```mermaid
flowchart LR
    A["게임 상태 스냅샷<br/>(10x20 보드, 고스트, 현재 블록)"] --> B["단위 사각형 VBO<br/>(삼각형 2개 = 정점 6개)"]
    B --> C["정점 셰이더 (GLSL)<br/>world = u_offset + a_position * u_size<br/>gl_Position = u_projection * vec4(world, 0, 1)"]
    C --> D["래스터화<br/>(viewport = canvas.width x height)"]
    D --> E["단편 셰이더 (GLSL)<br/>블록별 u_color + v_uv 미세 베벨"]
    E --> F["프레임버퍼 출력<br/>(정사각형 비율 유지)"]
```

### 5.2 정점 버퍼 (VBO) 구성

- `[요구사항]` 정사각형 1칸은 삼각형 2개로 구성하고 정점 버퍼로 GPU에 전달한다.
- 단일 공유 VBO에 `[0, 1] × [0, 1]` 단위 정사각형의 정점 6개(`Float32Array`, 12개 실수)를 `gl.STATIC_DRAW`로 1회 적재한다.

```javascript
const UNIT_QUAD_VERTICES = new Float32Array([
  // 삼각형 1 (좌상 -> 우상 -> 좌하)
  0.0, 0.0,
  1.0, 0.0,
  0.0, 1.0,
  // 삼각형 2 (우상 -> 우하 -> 좌하)
  1.0, 0.0,
  1.0, 1.0,
  0.0, 1.0,
]);
```

- 렌더링 시 사각형 1개를 그릴 때마다 `u_offset`, `u_size`, `u_color`, `u_bevel` 유니폼을 설정하고 `gl.drawArrays(gl.TRIANGLES, 0, 6)`을 호출한다. (최대 동시 사각형 수: 배경 1 + 빈 격자 200 + 고정 블록 ≤200 + 고스트 4 + 현재 블록 4 ≈ 409회 미만으로 60fps에서 여유롭게 동작한다.)

### 5.3 GLSL ES 1.00 셰이더 명세

**정점 셰이더 (`VERTEX_SHADER_SOURCE`)**:
```glsl
attribute vec2 a_position;

uniform mat4 u_projection;
uniform vec2 u_offset;
uniform vec2 u_size;

varying vec2 v_uv;

void main() {
  v_uv = a_position;
  vec2 worldPos = u_offset + a_position * u_size;
  gl_Position = u_projection * vec4(worldPos, 0.0, 1.0);
}
```

**단편 셰이더 (`FRAGMENT_SHADER_SOURCE`)**:
```glsl
precision mediump float;

uniform vec4 u_color;
uniform float u_bevel;

varying vec2 v_uv;

void main() {
  vec3 rgb = u_color.rgb;
  if (u_bevel > 0.5) {
    float edge = min(min(v_uv.x, 1.0 - v_uv.x), min(v_uv.y, 1.0 - v_uv.y));
    if (edge < 0.09) {
      rgb *= 0.72;
    } else if (v_uv.y < 0.18 || v_uv.x < 0.14) {
      rgb = min(rgb * 1.15, vec3(1.0));
    }
  }
  gl_FragColor = vec4(rgb, u_color.a);
}
```

- 알파 블렌딩(`gl.enable(gl.BLEND)`, `gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)`)을 활성화해 고스트 블록(`alpha = 0.24`)과 일시정지/종료 딤 오버레이를 깔끔하게 합성한다.

### 5.4 직교 투영 행렬 및 리사이즈 정사각형 유지 수학

1. **직교 투영 행렬 `createOrthoMatrix(left, right, bottom, top, near = -1, far = 1)`** (WebGL 열 우선 `Float32Array(16)`):
   - 보드 좌상단 `(0, 0)`이 NDC `(-1, +1)`에, 우하단 `(10, 20)`이 NDC `(+1, -1)`에 매핑되도록 `top < bottom` 방향을 사용한다.
   ```text
   m[0]  =  2 / (right - left)
   m[5]  =  2 / (top - bottom)
   m[10] = -2 / (far - near)
   m[12] = -(right + left) / (right - left)
   m[13] = -(top + bottom) / (top - bottom)
   m[14] = -(far + near) / (far - near)
   m[15] =  1
   (나머지 원소는 0)
   ```
2. **종횡비 보정 경계 계산 `computeOrthoBounds(canvasWidth, canvasHeight, cols = 10, rows = 20)`**:
   - `canvasAspect = canvasWidth / canvasHeight`, `boardAspect = cols / rows` (`0.5`).
   - `canvasAspect >= boardAspect` (가로가 더 넓은 경우, 좌우 필러박스):
     - `worldWidth = rows * canvasAspect`, `padX = (worldWidth - cols) / 2`
     - `left = -padX`, `right = cols + padX`, `top = 0`, `bottom = rows`
     - 셀 픽셀 크기: `pxX = canvasWidth / (right - left) = canvasHeight / rows`, `pxY = canvasHeight / rows` → **`pxX === pxY`**.
   - `canvasAspect < boardAspect` (세로가 더 긴 경우, 상하 레터박스):
     - `worldHeight = cols / canvasAspect`, `padY = (worldHeight - rows) / 2`
     - `left = 0`, `right = cols`, `top = -padY`, `bottom = rows + padY`
     - 셀 픽셀 크기: `pxX = canvasWidth / cols`, `pxY = canvasHeight / (bottom - top) = canvasWidth / cols` → **`pxX === pxY`**.
3. **DPR 및 반응형 캔버스 리사이즈 (`resizeCanvas()`)**:
   - 컨테이너 가용 영역 `(availW, availH)`에서 `cellCssPx = Math.max(14, Math.floor(Math.min(availW / 10, availH / 20)))` 계산.
   - CSS 크기: `cssW = cellCssPx * 10`, `cssH = cellCssPx * 20` (정확한 `1:2` 비율).
   - 백킹 버퍼 크기: `dpr = window.devicePixelRatio || 1`, `canvas.width = Math.round(cssW * dpr)`, `canvas.height = Math.round(cssH * dpr)`.
   - `gl.viewport(0, 0, canvas.width, canvas.height)` 호출 후 `computeOrthoBounds(canvas.width, canvas.height)`로 `u_projection`을 갱신한다.
   - 검증 수치 예시:
     - 넓은 화면 컨테이너 `480×680`, `dpr=1`: `cellCssPx = floor(min(48, 34)) = 34` → 캔버스 `340×680`, `padX = padY = 0`, 셀 크기 `34×34px`.
     - 좁은 화면 컨테이너 `320×440`, `dpr=2`: `cellCssPx = floor(min(32, 22)) = 22` → CSS `220×440`, 백킹 `440×880`, 셀 크기 `44×44` 물리 px (`22×22` CSS px).
     - 비정형 캔버스 `600×600` 테스트: `left=-5, right=15, top=0, bottom=20` → 셀 크기 `30×30px` (정사각형 유지).

### 5.5 프레임 렌더 레이어 순서 및 컨텍스트 예외 처리

1. `gl.clearColor(0.059, 0.090, 0.165, 1.0)` + `gl.clear(gl.COLOR_BUFFER_BIT)`
2. **보드 외곽 배경**: `offset=(0, 0)`, `size=(10, 20)`, `color=(0.075, 0.114, 0.196, 1.0)`, `bevel=0`
3. **10×20 격자 셀 배경**: 각 `(col, row)`에 `offset=(col + 0.04, row + 0.04)`, `size=(0.92, 0.92)`, `color=(0.118, 0.161, 0.231, 1.0)`, `bevel=0`
4. **고정 블록**: `board[row][col] !== null`인 셀에 `offset=(col + 0.04, row + 0.04)`, `size=(0.92, 0.92)`, 블록별 색상, `bevel=1`
5. **고스트 낙하 미리보기** (`PLAYING` 상태): 현재 블록의 하드 드롭 착지 위치에 `offset=(wx + 0.08, wy + 0.08)`, `size=(0.84, 0.84)`, 동일 색 `alpha=0.24`, `bevel=0`
6. **현재 낙하 블록**: 현재 블록 4셀에 `offset=(wx + 0.04, wy + 0.04)`, `size=(0.92, 0.92)`, 블록별 색상, `bevel=1`
7. **컨텍스트 예외 처리**: `canvas.getContext('webgl')`가 `null`이면 `#error-banner`에 "이 브라우저는 WebGL을 지원하지 않습니다"를 표시하고 시작 버튼을 비활성화한다. `webglcontextlost` 수신 시 `e.preventDefault()` 후 게임을 `PAUSED`로 전환하고, `webglcontextrestored` 수신 시 VBO·셰이더를 재초기화한다.

---

## 6. REST API 계약 (`S1`, `S2`, `S3`)

### 6.1 공통 규약

- Base URL: 동일 오리진(`/api/...`), `Content-Type: application/json; charset=UTF-8`.
- 시각 표현: ISO-8601 UTC 문자열 (예: `"2026-12-08T14:30:00.123Z"`, Jackson `WRITE_DATES_AS_TIMESTAMPS=false`).
- 공통 오류 응답 본문:
  ```json
  {
    "timestamp": "2026-12-08T14:32:10.450Z",
    "status": 400,
    "error": "Bad Request",
    "code": "VALIDATION_ERROR",
    "message": "점수는 0 이상의 정수여야 합니다.",
    "path": "/api/games/550e8400-e29b-41d4-a716-446655440000/result",
    "details": [
      { "field": "score", "reason": "must be >= 0" }
    ]
  }
  ```

### 6.2 엔드포인트 목록 및 상세 예시

| 메서드 및 경로 | 역할 | 정상 상태 코드 | 주요 오류 코드 |
| --- | --- | --- | --- |
| `POST /api/games` | 게임 세션 생성, `gameId`·`startedAt` 발급 | `201 Created` | `400` |
| `PUT /api/games/{gameId}/result` | 종료 결과 등록 (멱등 재시도 지원) | `201 Created` (신규) / `200 OK` (동일 재시도) | `400`, `404`, `409` |
| `GET /api/leaderboard` | 닉네임별 최고 기록 기반 전체 상위 랭킹 | `200 OK` | `400` |
| `GET /api/records` | 전체 완료 기록 목록 (최신순) | `200 OK` | `400` |
| `GET /api/records?nickname={name}` | 특정 닉네임의 최고 기록·현재 순위·플레이 이력 | `200 OK` | `400` |
| `GET /api/health` | 서버 기동 준비 확인 (`[설계 결정]`) | `200 OK` | - |

#### 1) `POST /api/games` — 게임 시작
- 요청:
  ```json
  {
    "nickname": "player_alpha"
  }
  ```
- 응답 (`201 Created`):
  ```json
  {
    "gameId": "550e8400-e29b-41d4-a716-446655440000",
    "nickname": "player_alpha",
    "startedAt": "2026-12-08T14:30:00.000Z",
    "status": "IN_PROGRESS"
  }
  ```

#### 2) `PUT /api/games/{gameId}/result` — 게임 결과 등록 및 멱등 재시도
- 요청:
  ```json
  {
    "score": 1800,
    "level": 2,
    "linesCleared": 14
  }
  ```
- 최초 성공 응답 (`201 Created`):
  ```json
  {
    "recordId": 4,
    "gameId": "550e8400-e29b-41d4-a716-446655440000",
    "nickname": "player_alpha",
    "score": 1800,
    "level": 2,
    "linesCleared": 14,
    "playTimeMs": 65000,
    "startedAt": "2026-12-08T14:30:00.000Z",
    "registeredAt": "2026-12-08T14:31:05.000Z",
    "idempotentReplay": false
  }
  ```
- 동일 `gameId` + 동일 `(score, level, linesCleared)` 재시도 응답 (`200 OK`):
  - DB 신규 행을 생성하지 않고 기존 레코드의 `recordId`, `playTimeMs`, `registeredAt`을 **그대로** 반환하며 `"idempotentReplay": true`로 표시한다.
- 동일 `gameId` + 다른 `(score, level, linesCleared)` 충돌 응답 (`409 Conflict`):
  ```json
  {
    "timestamp": "2026-12-08T14:31:20.000Z",
    "status": 409,
    "error": "Conflict",
    "code": "GAME_RESULT_CONFLICT",
    "message": "이미 다른 결과로 등록된 게임 식별자입니다.",
    "path": "/api/games/550e8400-e29b-41d4-a716-446655440000/result",
    "details": []
  }
  ```
- 미발급 `gameId` 응답 (`404 Not Found`):
  ```json
  {
    "timestamp": "2026-12-08T14:31:25.000Z",
    "status": 404,
    "error": "Not Found",
    "code": "GAME_NOT_FOUND",
    "message": "발급되지 않은 게임 식별자입니다.",
    "path": "/api/games/unknown-game-id/result",
    "details": []
  }
  ```

#### 3) `GET /api/leaderboard?limit=10` — 전체 상위 랭킹
- 쿼리 파라미터: `limit` (선택, 기본값 `10`, 허용 정수 범위 `1..100`).
- 응답 (`200 OK`):
  ```json
  {
    "totalPlayers": 6,
    "limit": 10,
    "entries": [
      {
        "rank": 1,
        "recordId": 1,
        "gameId": "11111111-1111-4111-8111-111111111111",
        "nickname": "player_bravo",
        "score": 2400,
        "level": 3,
        "linesCleared": 20,
        "playTimeMs": 90000,
        "registeredAt": "2026-12-08T10:01:00.000Z"
      }
    ]
  }
  ```

#### 4) `GET /api/records` 및 `GET /api/records?nickname={name}` — 전체/개인 기록 조회
- 쿼리 파라미터:
  - `nickname` (선택): 미지정 시 전체 완료 기록 조회, 지정 시 `trim()` 결과가 비어 있으면 `400 Bad Request` (`INVALID_QUERY_PARAM`).
  - `limit` (선택, 기본값 `50`, 허용 정수 범위 `1..200`).
  - `sort` (선택, 기본값 `recent`: `registeredAt DESC, recordId DESC`, 또는 `rank`: 5단계 랭킹 순).
- 응답 (`GET /api/records?nickname=player_alpha`, `200 OK`):
  ```json
  {
    "nickname": "player_alpha",
    "totalCount": 3,
    "limit": 50,
    "currentRank": 3,
    "bestRecord": {
      "recordId": 4,
      "gameId": "44444444-4444-4444-8444-444444444444",
      "nickname": "player_alpha",
      "score": 1800,
      "level": 2,
      "linesCleared": 14,
      "playTimeMs": 65000,
      "registeredAt": "2026-12-08T10:06:00.000Z"
    },
    "records": [
      {
        "recordId": 4,
        "gameId": "44444444-4444-4444-8444-444444444444",
        "nickname": "player_alpha",
        "score": 1800,
        "level": 2,
        "linesCleared": 14,
        "playTimeMs": 65000,
        "registeredAt": "2026-12-08T10:06:00.000Z"
      }
    ]
  }
  ```
  - 기록이 없는 닉네임으로 조회하면 `200 OK`와 함께 `totalCount: 0`, `currentRank: null`, `bestRecord: null`, `records: []`를 반환한다.
  - `nickname` 미지정 전체 조회 시 `nickname: null`, `currentRank: null`, `bestRecord: null`, `records: [...]`를 반환한다.

#### 5) `GET /api/health`
- 응답 (`200 OK`): `{ "status": "UP" }`

### 6.3 엄격 입력 검증 규칙 (`S3`)

| 대상 | 규칙 | 위반 시 상태 / 코드 |
| --- | --- | --- |
| JSON 문법 / 본문 누락 | 유효한 JSON 객체여야 함 | `400` / `INVALID_JSON` |
| `nickname` (`POST /api/games`) | JSON 문자열 타입(숫자/불리언 강제 변환 금지), `trim()` 후 길이 `1..20`, 제어 문자(`\u0000-\u001F`, `\u007F`) 금지 | `400` / `INVALID_TYPE` 또는 `VALIDATION_ERROR` |
| `score` (`PUT .../result`) | 필수(`non-null`), 엄격 정수(`"100"`, `100.5`, `true` 거부), `0 <= score <= 100000000` | `400` / `INVALID_TYPE` 또는 `VALIDATION_ERROR` |
| `level` (`PUT .../result`) | 필수(`non-null`), 엄격 정수, `1 <= level <= 1000` | `400` / `INVALID_TYPE` 또는 `VALIDATION_ERROR` |
| `linesCleared` (`PUT .../result`) | 필수(`non-null`), 엄격 정수, `0 <= linesCleared <= 100000` | `400` / `INVALID_TYPE` 또는 `VALIDATION_ERROR` |
| `limit` 쿼리 | 정수 `1..100`(leaderboard) / `1..200`(records) | `400` / `INVALID_QUERY_PARAM` |
| `sort` 쿼리 | `recent` 또는 `rank` | `400` / `INVALID_QUERY_PARAM` |
| `nickname` 쿼리 | 파라미터 존재 시 `trim()` 결과 비어있지 않아야 함 | `400` / `INVALID_QUERY_PARAM` |

**Spring Boot / Jackson 필수 설정 (`[설계 결정]`)**:
- 기본 Jackson은 `"100"`(문자열), `100.5`(실수), `true`(불리언)를 `Integer`로 암묵 변환하거나 숫자 `123`을 `String`으로 변환할 수 있다.
- 이를 방지하기 위해 `Jackson2ObjectMapperBuilderCustomizer`로 아래 설정을 강제한다.
  - `DeserializationFeature.ACCEPT_FLOAT_AS_INT = false`
  - `MapperFeature.ALLOW_COERCION_OF_SCALARS = false`
  - `CoercionConfig`에서 `LogicalType.Integer` 대상 `CoercionInputShape.{String, Float, Boolean, EmptyString}` → `CoercionAction.Fail`, `LogicalType.Textual` 대상 `CoercionInputShape.{Integer, Float, Boolean}` → `CoercionAction.Fail`.
- `HttpMessageNotReadableException` 핸들러에서 `InvalidFormatException` / `MismatchedInputException`을 `400 Bad Request` + `INVALID_TYPE` 또는 `INVALID_JSON`으로 일관 매핑한다.

### 6.4 통신 실패 안내 및 멱등 재시도 흐름 (`S3`)

```mermaid
sequenceDiagram
    participant U as 사용자
    participant C as 브라우저 클라이언트
    participant S as Spring 서버
    participant DB as H2 파일 DB

    U->>C: 게임 종료 (GAME_OVER)
    C->>S: PUT /api/games/{gameId}/result (score, level, linesCleared)
    alt 네트워크 단절 또는 응답 유실
        S--xC: 연결 실패 / 타임아웃 (8s)
        C->>U: 오류 배너 표시 + "기록 다시 등록" 버튼 활성화
        U->>C: "기록 다시 등록" 클릭
        C->>S: PUT /api/games/{gameId}/result (동일 gameId, 동일 페이로드)
        S->>DB: BEGIN TX + SELECT game_sessions FOR UPDATE
        alt 첫 요청이 DB에 미도달했던 경우
            S->>DB: INSERT game_records + UPDATE game_sessions=COMPLETED
            S-->>C: 201 Created (idempotentReplay=false)
        else 첫 요청은 이미 커밋되고 응답만 유실됐던 경우
            S->>DB: SELECT game_records WHERE game_id=? (값 일치 확인)
            S-->>C: 200 OK (기존 registeredAt·playTimeMs 유지, idempotentReplay=true)
        end
        C->>S: GET /api/leaderboard & GET /api/records?nickname=... & GET /api/records
        C->>U: 저장 완료 안내 및 갱신된 랭킹·기록 표시
    end
```

- **클라이언트 타임아웃**: `AbortController` 기반 `8000ms`. 요청 진행 중에는 재시도 버튼을 비활성화(`disabled`)해 불필요한 중복 클릭을 막되, 서버 역시 동시 요청을 트랜잭션으로 보호한다.
- **시각 주의사항**: 첫 요청이 서버에 전혀 도달하지 못해 5초 뒤 재시도한 경우, 서버는 최초 도달 시점의 서버 시각을 `registeredAt`으로 기록한다(클라이언트 시각 미신뢰 정책). 반면 첫 요청이 이미 커밋된 뒤 응답만 유실된 경우 재시도는 원래의 `registeredAt`과 `playTimeMs`를 보존한다.

---

## 7. 데이터베이스 스키마 · 트랜잭션 · 랭킹 정렬

### 7.1 테이블 설계 (H2 2.3 파일 모드 + Spring Data JPA)

2개 테이블로 게임 세션과 완료 기록을 분리한다(`[설계 결정]`). 중단·재시작된 미완료 세션이 `game_records` 조회와 인덱스를 오염시키지 않으며, `game_records`의 모든 핵심 컬럼을 `NOT NULL`로 강제할 수 있다.

```mermaid
erDiagram
    GAME_SESSIONS ||--o| GAME_RECORDS : "has_result (0..1)"
    GAME_SESSIONS {
        varchar36 id PK "UUID 문자열"
        varchar20 nickname "trim된 닉네임"
        timestamp_tz started_at "서버 시작 시각 (UTC)"
        varchar16 status "IN_PROGRESS | COMPLETED"
    }
    GAME_RECORDS {
        bigint id PK "AUTO_INCREMENT (5차 정렬 키)"
        varchar36 game_id UK,FK "GAME_SESSIONS.id 참조 (1:1 유일)"
        varchar20 nickname "세션 닉네임 스냅샷"
        integer score ">= 0"
        integer level ">= 1"
        integer lines_cleared ">= 0"
        bigint play_time_ms ">= 0 (서버 시각 차 ms)"
        timestamp_tz registered_at "서버 확정 등록 시각 (UTC)"
    }
```

#### 인덱스 및 제약 조건

| 테이블 | 제약 / 인덱스 | 컬럼 | 목적 |
| --- | --- | --- | --- |
| `game_sessions` | `PK` | `id` | `gameId` 조회 및 `FOR UPDATE` 행 잠금 |
| `game_records` | `PK` | `id` | 5차 결정적 타이브레이커 및 고유 식별 |
| `game_records` | `UNIQUE (uk_game_records_game_id)` | `game_id` | 동일 게임 중복 등록 DB 수준 차단 |
| `game_records` | `FK (fk_game_records_session)` | `game_id -> game_sessions(id)` | 미발급 세션 참조 차단 |
| `game_records` | `IDX (idx_game_records_nickname_rank)` | `(nickname, score DESC, lines_cleared DESC, play_time_ms ASC, registered_at ASC, id ASC)` | 닉네임별 최고 기록 및 이력 조회 가속 |
| `game_records` | `IDX (idx_game_records_registered_at)` | `(registered_at DESC, id DESC)` | 전체 기록 최신순 조회 가속 |

- **JPA DDL 전략 (`[설계 결정]`)**: `spring.jpa.hibernate.ddl-auto=update`를 사용한다. Hibernate 6 + H2 2.3의 `Instant` → `TIMESTAMP(6) WITH TIME ZONE` 매핑 불일치 없이 첫 기동 시 테이블·유니크 제약·인덱스를 자동 생성하고, 서버 재기동 시 기존 H2 파일 데이터를 그대로 보존한다.

### 7.2 트랜잭션 및 동시성 제어 (`S1`, `S3`)

`GameService.registerResult(String gameId, RegisterResultRequest req)`는 `@Transactional`로 실행한다.

1. `gameSessionRepository.findByIdForUpdate(gameId)` (`@Lock(LockModeType.PESSIMISTIC_WRITE)` → H2 `SELECT ... FROM game_sessions WHERE id = ? FOR UPDATE`)로 세션 행에 배타 잠금을 획득한다.
   - 존재하지 않으면 `GameNotFoundException` (`404 Not Found`).
2. `gameRecordRepository.findByGameId(gameId)`로 이미 저장된 결과가 있는지 확인한다.
   - **존재하는 경우**:
     - `(existing.score == req.score && existing.level == req.level && existing.linesCleared == req.linesCleared)`이면 기존 엔티티로 `200 OK` (`idempotentReplay = true`) 반환.
     - 하나라도 다르면 `GameResultConflictException` (`409 Conflict`) 발생.
   - **존재하지 않는 경우**:
     - `Instant registeredAt = clock.instant()` (주입 가능한 `Clock` 빈 사용).
     - `long playTimeMs = Math.max(0L, Duration.between(session.getStartedAt(), registeredAt).toMillis())`.
     - `GameRecord` 저장(`saveAndFlush`), `session.markCompleted()`, `201 Created` (`idempotentReplay = false`) 반환.
3. **동시 요청 동작**:
   - 동일 `gameId`에 대해 스레드 A, B가 동시에 `PUT`을 보내면 A가 `game_sessions` 행 잠금을 잡고 B는 대기한다.
   - A가 커밋한 뒤 B가 잠금을 획득해 `READ COMMITTED` 격리 수준에서 A의 `game_records` 행을 조회한다.
   - 결과: 동일 페이로드면 A=`201`, B=`200`(동일 `recordId`, `playTimeMs`, `registeredAt`), 상이 페이로드면 A=`201`, B=`409`. 어떤 경우에도 DB 행은 정확히 1건만 유지된다.

### 7.3 닉네임 그룹핑 및 5단계 랭킹 정렬 규칙 (`S2`)

- **닉네임 정규화 (`[설계 결정]`)**: 앞뒤 공백 `trim()`만 수행하며 대소문자를 구분한다(예: `player_alpha`와 `Player_Alpha`는 서로 다른 닉네임).
- **통일된 5단계 총순서 (Total Order)**:
  1. `score DESC` (점수 높은 순)
  2. `lines_cleared DESC` (제거한 줄 수 많은 순)
  3. `play_time_ms ASC` (플레이 시간 짧은 순)
  4. `registered_at ASC` (등록 시각 빠른 순)
  5. `id ASC` (`recordId` 작은 순 — 먼저 DB에 확정된 기록 우선, `[설계 결정]`)
- **적용 일관성**:
  - **1단계 (닉네임별 최고 기록 선정)**: 각 `nickname` 그룹 내에서 위 5단계 순서의 최상위 1건을 선정한다.
  - **2단계 (전체 랭킹 정렬)**: 선정된 닉네임별 최고 기록들을 동일한 5단계 순서로 정렬하고 `1`부터 연속 순위(`rank`)를 부여한다.
- **H2 네이티브 윈도우 쿼리 기준 (참조 구현)**:
  ```sql
  SELECT id, game_id, nickname, score, level, lines_cleared, play_time_ms, registered_at
  FROM (
    SELECT r.*,
           ROW_NUMBER() OVER (
             PARTITION BY r.nickname
             ORDER BY r.score DESC, r.lines_cleared DESC, r.play_time_ms ASC, r.registered_at ASC, r.id ASC
           ) AS rn
    FROM game_records r
  ) ranked
  WHERE ranked.rn = 1
  ORDER BY score DESC, lines_cleared DESC, play_time_ms ASC, registered_at ASC, id ASC
  ```
  - `GET /api/records?nickname={name}`의 `bestRecord`와 `currentRank`도 동일한 정렬 기준을 공유하여 랭킹 화면과 개인 기록 화면 사이에 불일치가 발생하지 않게 한다.

---

## 8. 재현 가능한 테스트 보드 및 랭킹 시드 예상값

구현 워커의 자동 테스트와 QA 워커의 독립 검증이 **동일한 입력과 정확한 예상값**을 사용하도록 아래 픽스처를 확정한다.

### 8.1 규칙 검증용 사전 구성 보드 픽스처 (`G1`, `G2`)

#### 픽스처 `B1` — 경계 및 충돌 검증 (`G1`)
- 초기 상태: `status = 'PLAYING'`, 빈 보드에서 `(4, 10)` 1칸만 `'T'`로 채움.
- 테스트 케이스 및 예상 결과:

| 케이스 | 시작 블록 `(type, x, y, rot)` | 조작 | 예상 결과 `(x, y, rot)` 및 상태 |
| --- | --- | --- | --- |
| `B1-L` | `O` at `(0, 5, 0)` | `moveLeft` | 거부 → `(0, 5, 0)` 유지 (좌벽 `x < 0`) |
| `B1-R` | `O` at `(8, 5, 0)` | `moveRight` | 거부 → `(8, 5, 0)` 유지 (우벽 `x >= 10`) |
| `B1-F` | `O` at `(4, 18, 0)` | `softDrop` | 바닥 충돌 → `(4,18),(5,18),(4,19),(5,19)` 고정 후 다음 블록 생성 |
| `B1-B` | `O` at `(2, 9, 0)` (셀 `(2,9)..(3,10)`) | `moveRight` | 거부 → `(2, 9, 0)` 유지 (기존 셀 `(4,10)` 충돌) |
| `B1-ROT-W` | `I` at `(-2, 5, 1)` (셀 `(0,5)..(0,8)` 좌벽 밀착) | `rotateCW` | 거부 → `(-2, 5, 1)` 유지 (상태 2 셀 `(-2,7),(-1,7)`이 `x < 0` 충돌) |
| `B1-ROT-T` | `T` at `(3, 8, 0)` (셀 `(4,8),(3,9),(4,9),(5,9)`) | `rotateCW` | 거부 → `(3, 8, 0)` 유지 (상태 1 하단 셀 `(4,10)`이 기존 블록 충돌) |
| `B1-ROT-OK` | `T` at `(3, 5, 0)` | `rotateCW` | 성공 → `(3, 5, 1)` (셀 `(4,5),(4,6),(5,6),(4,7)`) |

#### 픽스처 `B2-1` ~ `B2-6` — 줄 제거 · 점수 · 10줄 경계 · 생성 충돌 (`G2`)

모든 케이스는 `hardDrop()` 1회 실행 후의 예상값이다. (채워진 행 표기 `0..8`은 해당 행의 `col = 0..8`이 `'J'` 등으로 채워지고 `col = 9`만 비어 있음을 뜻한다.)

| 픽스처 | 사전 보드 구성 | 사전 상태 `(score, level, lines)` | 현재 블록 `(type, x, y, rot)` | 다음 블록 | 실행 후 예상 `(cleared, score, level, lines, intervalMs, status)` | 보드 잔여 셀 검증 |
| --- | --- | --- | --- | --- | --- | --- |
| **`B2-1`** (1줄, L1) | Row 19: `x=0..8` 채움 | `(0, 1, 0)` | `I` at `(7, 0, 1)` (열 `9` 수직) | `O` | `(1, 100, 1, 1, 800, PLAYING)` | `(9,17),(9,18),(9,19)` 3칸만 `'I'` 잔여 |
| **`B2-2`** (2줄, L1) | Row 18, 19: `x=0..7` 채움 | `(0, 1, 0)` | `O` at `(8, 0, 0)` | `T` | `(2, 300, 1, 2, 800, PLAYING)` | 보드 전체 0칸(완전 비어 있음) |
| **`B2-3`** (3줄, L2) | Row 17, 18, 19: `x=0..8` 채움 | `(1200, 2, 12)` | `I` at `(7, 0, 1)` (열 `9` 수직) | `L` | `(3, 2200, 2, 15, 730, PLAYING)` | `(9,19)` 1칸만 `'I'` 잔여 (`+500×2`) |
| **`B2-4`** (4줄, L3) | Row 16~19: `x=0..8` 채움 | `(3000, 3, 20)` | `I` at `(7, 0, 1)` (열 `9` 수직) | `S` | `(4, 5400, 3, 24, 660, PLAYING)` | 보드 전체 0칸 (`+800×3`) |
| **`B2-5a`** (9→10 경계) | Row 19: `x=0..8` 채움 | `(900, 1, 9)` | `I` at `(7, 0, 1)` | `Z` | `(1, 1000, 2, 10, 730, PLAYING)` | 제거 직전 레벨 `1` 적용 (`900+100×1`), 레벨 `1→2`, 간격 `800→730` |
| **`B2-5b`** (9→11 경계) | Row 18, 19: `x=0..7` 채움 | `(900, 1, 9)` | `O` at `(8, 0, 0)` | `J` | `(2, 1200, 2, 11, 730, PLAYING)` | 제거 직전 레벨 `1` 적용 (`900+300×1`, `1500`이 아님), 레벨 `1→2`, 간격 `800→730` |
| **`B2-6`** (생성 충돌) | `(4, 0)` 채움 (Row 0~19 미완성) | `(500, 1, 5)` | `O` at `(0, 18, 0)` | `T` | `(0, 500, 1, 5, 800, GAME_OVER)` | `O`는 `(0,18)..(1,19)` 고정, 다음 `T` 생성 셀 `(4,0)` 충돌로 즉시 `GAME_OVER`, `activePiece=null` |

### 8.2 랭킹 및 개인 이력 시드 데이터와 예상값 (`S2`)

예시 닉네임 6명, 총 8건(`R1`~`R8`)을 순차 등록한 뒤(`recordId` `1`~`8`), 9번째 갱신 기록(`R9`)을 추가하는 시나리오다.

#### 초기 시드 입력 (`R1` ~ `R8`)

| ID | 닉네임 | `score` | `level` | `linesCleared` | `playTimeMs` | `registeredAt` (UTC) | 검증 포인트 |
| --- | --- | ---: | ---: | ---: | ---: | --- | --- |
| `R1` | `player_bravo` | `2400` | `3` | `20` | `90000` | `2026-12-08T10:01:00.000Z` | 1차 키(`score DESC`) 최고점 |
| `R2` | `player_charlie` | `1800` | `2` | `16` | `95000` | `2026-12-08T10:09:00.000Z` | 동점(`1800`) 중 2차 키(`linesCleared DESC`) 우위 |
| `R3` | `player_alpha` | `1200` | `2` | `10` | `50000` | `2026-12-08T10:00:00.000Z` | 동일 닉네임 하위 기록 (랭킹 제외) |
| `R4` | `player_alpha` | `1800` | `2` | `14` | `65000` | `2026-12-08T10:06:00.000Z` | `player_alpha` 최고 기록 선정(R5 대비 `playTimeMs` 우위) 및 3차 키 우위 |
| `R5` | `player_alpha` | `1800` | `2` | `14` | `70000` | `2026-12-08T10:02:00.000Z` | 동일 닉네임 동점·동일 줄 수, 더 빠른 시각이지만 느린 `playTimeMs`로 탈락 |
| `R6` | `player_delta` | `1800` | `2` | `14` | `70000` | `2026-12-08T10:04:00.000Z` | `R7`/`R8`과 1~3차 동률, 4차 키(`registeredAt ASC`) 우위 |
| `R7` | `player_echo` | `1800` | `2` | `14` | `70000` | `2026-12-08T10:08:00.000Z` | `R8`과 1~4차 완전 동률, 5차 키(`recordId ASC`: `7 < 8`) 우위 |
| `R8` | `player_foxtrot` | `1800` | `2` | `14` | `70000` | `2026-12-08T10:08:00.000Z` | 5차 키 비교 대상 |

#### 초기 시드 예상 조회 결과

1. **`GET /api/leaderboard?limit=10`** (`totalPlayers = 6`, `entries.length = 6`):
   - **1위**: `player_bravo` (`R1`, `score=2400`) — 1차 키 `score`
   - **2위**: `player_charlie` (`R2`, `score=1800, lines=16`) — 2차 키 `linesCleared`
   - **3위**: `player_alpha` (`R4`, `score=1800, lines=14, playTimeMs=65000`) — 3차 키 `playTimeMs`
   - **4위**: `player_delta` (`R6`, `score=1800, lines=14, playTimeMs=70000, reg=10:04:00Z`) — 4차 키 `registeredAt`
   - **5위**: `player_echo` (`R7`, `score=1800, lines=14, playTimeMs=70000, reg=10:08:00Z, id=7`) — 5차 키 `recordId`
   - **6위**: `player_foxtrot` (`R8`, `score=1800, lines=14, playTimeMs=70000, reg=10:08:00Z, id=8`)
2. **`GET /api/records?nickname=player_alpha`**:
   - `totalCount = 3`, `currentRank = 3`, `bestRecord = R4`
   - `records` (기본 `sort=recent`): `[R4 (10:06Z), R5 (10:02Z), R3 (10:00Z)]`
3. **`GET /api/records`**:
   - `totalCount = 8`, `records` (기본 `sort=recent`): `[R2, R8, R7, R4, R6, R5, R1, R3]` (`R8`과 `R7`은 동일 `10:08Z`이므로 `id DESC`로 `R8` 우선).

#### 추가 제출 갱신 검증 (`R9`)
- 입력: `player_delta`가 `score=2600, level=3, linesCleared=25, playTimeMs=110000, registeredAt=2026-12-08T10:15:00.000Z` 등록.
- 예상 결과:
  - `GET /api/leaderboard`: `totalPlayers = 6` 유지, 순위가 **`[player_delta(R9), player_bravo(R1), player_charlie(R2), player_alpha(R4), player_echo(R7), player_foxtrot(R8)]`**로 즉시 갱신된다.
  - `GET /api/records?nickname=player_delta`: `totalCount = 2`, `currentRank = 1`, `bestRecord = R9`, `records = [R9, R6]`.

---

## 9. 빌드 설정 · Windows 실행 및 검증 계획

### 9.1 고정 기술 버전 및 설정 프로퍼티

- **Java**: `21` (로컬 확인: `21.0.5 LTS`)
- **Maven 좌표 (`[설계 결정]`)**: `groupId=com.grapics`, `artifactId=tetris-ranking`, `version=0.0.1-SNAPSHOT` (산출 JAR: `target/tetris-ranking-0.0.1-SNAPSHOT.jar`)
- **Spring Boot Parent**: `org.springframework.boot:spring-boot-starter-parent:3.5.16`
  - 의존성: `spring-boot-starter-web`, `spring-boot-starter-data-jpa`, `spring-boot-starter-validation`, `com.h2database:h2` (managed `2.3.232`), `spring-boot-starter-test`
- **Apache Maven Wrapper**: `3.3.4` (`distributionType=only-script`, `distributionUrl=https://repo.maven.apache.org/maven2/org/apache/maven/apache-maven/3.9.16/apache-maven-3.9.16-bin.zip`), 저장소에 `mvnw`, `mvnw.cmd`, `.mvn/wrapper/maven-wrapper.properties` 모두 포함.
- **Node.js (테스트 도구)**: `v20.10.0` (내장 `node --test`만 사용, `node_modules` 설치 불필요).

#### `src/main/resources/application.properties` 계약

```properties
server.address=127.0.0.1
server.port=${SERVER_PORT:8080}

app.db-path=${TETRIS_DB_PATH:./data/tetris-db}
spring.datasource.url=jdbc:h2:file:${app.db-path};DB_CLOSE_ON_EXIT=TRUE
spring.datasource.driverClassName=org.h2.Driver
spring.datasource.username=sa
spring.datasource.password=

spring.jpa.open-in-view=false
spring.jpa.hibernate.ddl-auto=update
spring.h2.console.enabled=false
spring.jackson.serialization.write-dates-as-timestamps=false
```

### 9.2 Windows PowerShell 5.1 실행 명령

> Windows PowerShell 5.1에서는 `&&` 체이닝 대신 `;`와 `$LASTEXITCODE` 확인을 사용하며, Maven `-D` 인자는 따옴표로 감싼다.

1. **자동 테스트 전체 실행 (순수 JS + Spring/JPA/H2 통합)**:
   ```powershell
   node --test src/test/js/*.test.mjs
   if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
   .\mvnw.cmd test
   ```
2. **패키징 및 기본 데모 서버 실행 (`http://127.0.0.1:8080`)**:
   ```powershell
   .\mvnw.cmd clean package -DskipTests
   java -jar target\tetris-ranking-0.0.1-SNAPSHOT.jar
   ```
3. **QA 격리 실행 (별도 포트 `18080` + 임시 H2 파일 경로)**:
   ```powershell
   $env:SERVER_PORT = "18080"
   $env:TETRIS_DB_PATH = ".\target\qa-data\tetris-qa"
   java -jar target\tetris-ranking-0.0.1-SNAPSHOT.jar
   ```
   - 준비 확인: `Invoke-RestMethod http://127.0.0.1:18080/api/health` → `status : UP`.

### 9.3 단계별 검증 계획 (구현 → QA 연계)

| 단계 | 대상 기준 | 실행 방법 | 통과 조건 및 산출 증거 |
| --- | --- | --- | --- |
| **1. 순수 JS 단위 테스트** | `G1`, `G2`, `R1(수학)` | `node --test src/test/js/*.test.mjs` | 7종 블록 이동·회전·충돌(`B1`), 1~4줄·레벨 배수·9→10/9→11 경계·생성 충돌(`B2-1`~`B2-6`), `createOrthoMatrix`·`computeOrthoBounds` 1:1 비율 수치 일치 |
| **2. Spring API·DB·동시성 테스트** | `S1`, `S2`, `S3` | `.\mvnw.cmd test` (임시 디렉터리 H2 파일 DB + 고정 `Clock`) | 필수 누락·문자열/실수/불리언·음수·미발급 ID(`400`/`404`), 동일 재시도 `200`, 상이 값 `409`, `ExecutorService` 동시 `PUT` 1건 유지, 시드 `R1~R8+R9` 5단계 정렬 100% 일치 |
| **3. H2 파일 영속성 재기동 검증** | `S1` | 격리 포트(`18080`) JAR 기동 → 게임 시작/등록 → 프로세스 종료 → 동일 `TETRIS_DB_PATH`로 재기동 → 조회 | 재기동 후에도 등록 기록·플레이 시간(일시정지 포함)·랭킹 동일 유지 |
| **4. 브라우저 WebGL·UI·공유 검증** | `G3`, `R1`, `S1`, `S2`, `S3` | Orca 내장 브라우저(세션 A) + 별도 격리 컨텍스트(세션 B). 넓은 화면(`1280×800`)·좁은 화면(`420×844`) 리사이즈, 서버 중지 후 `GAME_OVER` 재시도 복구 | WebGL 컨텍스트 활성, 두 해상도 정사각형 셀 유지, 세션 A 등록 → 세션 B 즉시 조회, 통신 실패 배너·재시도 성공, 콘솔 오류 0건, 선별 스크린샷 `docs/evidence/` 저장 (소프트웨어 WebGL 사용 시 환경 설정과 별도 화면 확인 함께 기재) |
| **5. 10분 안정성 및 반복 재시작** | `Q1` | 시작·종료 타임스탬프 기록하며 10분 이상 실제 플레이 + 별도 10회 연속 재시작 루프 | 미처리 브라우저 오류 0건, 서버 예외 0건, 매 재시작 후 상태 초기화·새 `gameId` 확인, 타임스탬프·콘솔·스크린샷 `docs/qa-results.md` 기록 |

---

## 10. 범위 경계 및 미결정·후속 인계 항목

- **제안 범위 외 명시 항목 (최종 보고서 한계 절에 반영)**:
  1. 서버는 최종 결과 요약(`score`, `level`, `linesCleared`)의 자료형·범위·세션 유효성·중복 여부와 서버 기준 플레이 시간을 검증하며, 클라이언트의 전체 입력 리플레이 기반 부정행위 방지는 제안 범위 밖이다.
  2. 별도 회원가입·비밀번호 인증 없이 닉네임 기반 기록 공유로 동작하며, 데모 환경에서는 `127.0.0.1` 로컬 바인딩을 기본으로 한다.
- **미결정 항목 (없음 — 즉시 구현 착수 가능)**:
  - 제안서 요구사항을 변경하거나 모호함이 남아 코디네이터 결정을 기다려야 하는 미결 항목은 없다.
  - 구현 워커는 본 설계서의 모듈 경로, API 계약, DB 스키마, 픽스처(`B1`, `B2-1`~`B2-6`, `R1`~`R8`+`R9`)를 기준으로 구현하고, `docs/implementation-handoff.md`에 실제 커밋 ID·빌드/테스트 실행 명령·결과를 인계한다.
  - 최종 보고서 제출 전, 로컬 저장소의 원격 GitHub 저장소 연결 및 공개 소스 링크 검증은 코디네이터가 마무리 단계에서 수행한다(`docs/project-plan.md` 참조).
