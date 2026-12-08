# 낙하선

10×20 보드에서 일곱 종류의 블록을 쌓고 줄을 지우는 WebGL 퍼즐입니다. 닉네임을 입력하면 게임을 시작할 수 있습니다. 종료된 게임은 서버에 저장되며 전체 랭킹, 닉네임별 최고 기록과 이력, 최근 기록을 조회할 수 있습니다.

## 실행

JDK 21과 WebGL을 지원하는 브라우저가 필요합니다. Maven Wrapper는 첫 실행 시 Maven과 빌드 의존성을 내려받습니다. 기본 주소는 `http://127.0.0.1:8080`입니다.

Windows PowerShell

```powershell
.\mvnw.cmd spring-boot:run
```

macOS 및 Linux

```sh
./mvnw spring-boot:run
```

실행 가능한 JAR를 만들려면 `.\mvnw.cmd package` 또는 `./mvnw package`를 실행합니다. 실행 명령은 `java -jar target/tetris-ranking-0.0.1-SNAPSHOT.jar`입니다.

| 환경 변수 | 기본값 | 설명 |
| --- | --- | --- |
| `SERVER_PORT` | `8080` | HTTP 포트 |
| `TETRIS_DB_PATH` | `./data/tetris-db` | H2 파일 경로의 접두사. H2가 `.mv.db` 확장자를 추가합니다. |

개발용 기록과 분리하려면 다른 포트와 DB 경로로 실행합니다.

```powershell
$env:SERVER_PORT = "18080"
$env:TETRIS_DB_PATH = "./target/qa-data/tetris-qa"
java -jar target/tetris-ranking-0.0.1-SNAPSHOT.jar
```

준비 상태는 `GET /api/health`의 `{"status":"UP"}` 응답으로 확인할 수 있습니다.

## 조작

| 키 | 동작 |
| --- | --- |
| ← / → | 좌우 이동 |
| ↑ | 시계방향 90도 회전 |
| ↓ | 한 칸 내리기 |
| Space | 바닥까지 바로 내리고 고정 |
| P / Esc | 일시정지·재개 |
| R | 새 게임으로 재시작 |

게임을 종료하면 결과가 자동 저장됩니다. 연결이 끊겼다면 서버 연결을 복구한 뒤 **기록 다시 등록**을 누르세요. 서버가 이미 저장한 결과는 같은 게임 ID로 재요청해도 한 건으로 유지됩니다.

## 테스트

Node.js 20 이상에서 `npm test`를 실행하면 게임 규칙과 직교 투영을 검증합니다. 별도 npm 패키지 설치는 필요 없습니다.

`.\mvnw.cmd test` 또는 `./mvnw test`는 Spring MVC, JPA와 H2 파일 모드로 요청 검증, 서버 시각, 순위, 동시 제출과 재시도를 검증합니다. 테스트는 `target/api-test-db-*`의 독립 DB를 사용합니다.

| 계층 | 경로 |
| --- | --- |
| 순수 게임 규칙 | `src/main/resources/static/js/game/` |
| WebGL 및 직교 투영 | `src/main/resources/static/js/render/` |
| 애플리케이션·UI·HTTP 클라이언트 | `src/main/resources/static/js/app.js`, `ui/`, `api/` |
| REST API와 영속화 | `src/main/java/com/grapics/tetris/game/` |

게임 규칙과 렌더링, API 계약, 검증 시나리오는 [상세 설계서](docs/design.md)와 [QA 검증표](docs/qa-matrix.md)에 정리했습니다.
