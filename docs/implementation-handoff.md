# 구현 인계

평가 대상은 `9f71e3a324ac8a0a66a7221bb61b8ccb9449d94e`입니다. 구현 커밋의 앱, 빌드 설정, 테스트 및 README 변경은 모두 기록했습니다. 공유 작업 트리에는 구현 작업 전에 있던 미추적 `.gitignore`, `.orca/`, `AGENTS.md` 및 기획 자료가 있으므로 전체 트리는 깨끗하지 않습니다.

## 실행과 검증

Windows의 JDK 21.0.5와 Node 20.10.0을 사용했습니다. Spring Boot 3.5.16, Hibernate 6.6.53.Final과 H2 2.3.232는 빌드 및 실행 로그에서 확인했습니다. Maven Wrapper 3.3.4는 Maven 3.9.16을 사용합니다. [Spring Boot 시스템 요구 사항](https://docs.spring.io/spring-boot/3.5/system-requirements.html), [Apache Maven Wrapper](https://maven.apache.org/tools/wrapper/index.html)

| 실제 실행 | 종료 코드 | 확인 결과 |
| --- | ---: | --- |
| `.\mvnw.cmd --version` | 0 | Maven 3.9.16과 JDK 21.0.5 |
| Git Bash의 `sh -n ./mvnw && ./mvnw --version` | 0 | Unix 셸 래퍼 문법 및 Maven 실행 |
| `npm test` | 0 | Node 테스트 12개 통과 |
| `.\mvnw.cmd -B -ntp test` | 0 | Spring 통합 테스트 4개 통과 |
| `.\mvnw.cmd -B -ntp package` | 0 | 변경 후 통합 테스트 4개 통과, 실행 가능 JAR 생성 |

테스트 상세는 `target/surefire-reports/com.grapics.tetris.game.GameApiTest.txt`와 Node TAP 출력에서 확인할 수 있습니다. 최초 서버 중지 시 Windows Java 런처만 종료되어 서버가 포트를 유지하고 JAR 재패키징을 막았습니다. 정확한 서버 프로세스를 확인해 종료한 뒤 패키징과 서버 재기동을 다시 수행했습니다.

### QA 격리 실행

```powershell
npm test
.\mvnw.cmd -B -ntp package
$env:SERVER_PORT = "18080"
$env:TETRIS_DB_PATH = "./target/qa-data/tetris-qa"
java -jar target/tetris-ranking-0.0.1-SNAPSHOT.jar
```

- 기본값은 `127.0.0.1:8080`과 `./data/tetris-db`입니다. `TETRIS_DB_PATH`는 확장자를 제외한 파일 경로입니다. H2는 `.mv.db` 파일을 만듭니다.
- `GET http://127.0.0.1:18080/api/health`가 `{"status":"UP"}`를 반환하면 시작할 수 있습니다. 재기동 전후 기록을 비교할 때는 같은 DB 경로를 쓰세요.
- Maven 통합 테스트는 `target/api-test-db-*` 아래 독립적인 H2 파일 DB와 제어 가능한 서버 시계를 사용합니다.

## 요구사항 검증

| 기준 | 구현 및 검증 근거 |
| --- | --- |
| G1 | 일곱 블록과 7-Bag, 좌우 이동, 회전, 낙하를 `engine.test.mjs`로 검증했습니다. B1에서 벽·천장·바닥·고정 블록 충돌을 확인했습니다. |
| G2 | B2-1~B2-6으로 1~4줄 제거, 레벨 배수, 9→10·9→11 경계, 생성 충돌로 인한 종료를 확인했습니다. |
| G3 | Orca 브라우저에서 시작, 일시정지, 재개, 재시작 후 새 게임 ID와 스코어·레벨·줄 수 초기화를 확인했습니다. 최종 JAR에서 닉네임 입력 후 Enter로 시작, P로 일시정지, Esc로 재개했습니다. 다음 블록 승격과 일시정지 시 동작 차단은 엔진 테스트에서도 검증했습니다. |
| R1 | `projection.test.mjs`가 NDC와 픽셀 비율을 검증합니다. Orca에서 WebGL 컨텍스트, 1280×800에서 CSS 셀 22×22px, 420×844·DPR 2에서 CSS 셀 23×23px 및 백킹 셀 46×46px를 확인했습니다. 최종 JAR의 1280×800 화면에서 활성 블록·고스트·다음 블록 렌더링과 콘솔 오류 0건을 확인했습니다. |
| S1 | 통합 테스트가 서버 발급 ID와 시작·등록 시각 차를 검증합니다. 같은 H2 파일로 새 JAR를 기동한 뒤 기존 두 기록을 조회했습니다. 최초 기록 ID 1과 7,543ms가 그대로 반환됐습니다. |
| S2 | 통합 테스트에 설계 시드 R1~R9를 적용해 닉네임별 최고 기록, 5단계 정렬, 순위 갱신, 최근순과 개인 이력을 검증했습니다. 브라우저에서 자동 갱신된 랭킹을 확인했고, 같은 Orca 브라우저의 새 탭에서도 조회했습니다. |
| S3 | 통합 테스트가 엄격한 입력 검증, 미발급 ID, 동일·상이한 동시 PUT, 최초 등록과 재전송 응답을 검증합니다. 브라우저에서 서버 중지 후 연결 오류와 재등록 버튼을 확인했습니다. 서버 재기동 후 동일 게임 ID를 버튼으로 재전송해 기록 한 건이 저장됐고, 같은 결과를 HTTP로 다시 보내 `200`과 `idempotentReplay: true`를 확인했습니다. |
| Q1 | 구현 스모크에는 단일 재시작과 종료·등록 흐름이 포함됩니다. 10분 실제 플레이, 10회 연속 재시작, 독립 브라우저 프로필 간 공유의 최종 증거는 QA에서 수집해야 합니다. |

서버는 결과 요약의 자료형과 범위, 세션 및 서버 시각, 중복 여부를 검증합니다. 닉네임 인증 및 게임 조작 리플레이 검증은 과제 범위 밖입니다.
