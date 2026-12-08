package com.grapics.tetris.game;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
class GameApiTest {
    private static final Instant BASE = Instant.parse("2026-12-08T10:00:00Z");
    private static final String SIMPLE_RESULT = "{\"score\":100,\"level\":1,\"linesCleared\":1}";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired TestClock clock;
    @Autowired GameRecordRepository records;
    @Autowired GameSessionRepository sessions;

    @DynamicPropertySource
    static void testDatabase(DynamicPropertyRegistry registry) throws IOException {
        Path directory = Files.createTempDirectory(Files.createDirectories(Path.of("target")), "api-test-db-");
        registry.add("app.db-path", () -> directory.resolve("records").toAbsolutePath().toString().replace('\\', '/'));
    }

    @BeforeEach
    void reset() {
        records.deleteAllInBatch();
        sessions.deleteAllInBatch();
        clock.current = BASE;
    }

    @Test
    void startsAndRegistersUsingServerTimeAndKeepsOriginalResultOnReplay() throws Exception {
        mvc.perform(get("/api/health")).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("UP"));
        JsonNode session = body(start(" player_alpha ").andExpect(status().isCreated())
                .andExpect(jsonPath("$.nickname").value("player_alpha"))
                .andExpect(jsonPath("$.status").value("IN_PROGRESS")).andReturn());
        String id = session.path("gameId").asText();
        assertThat(java.util.UUID.fromString(id)).isNotNull();
        assertThat(Instant.parse(session.path("startedAt").asText())).isEqualTo(BASE);
        clock.current = BASE.plusMillis(65_432);
        JsonNode initial = body(result(id, SIMPLE_RESULT).andExpect(status().isCreated())
                .andExpect(jsonPath("$.playTimeMs").value(65432))
                .andExpect(jsonPath("$.idempotentReplay").value(false)).andReturn());
        clock.current = BASE.plusSeconds(100);
        JsonNode replay = body(result(id, SIMPLE_RESULT).andExpect(status().isOk())
                .andExpect(jsonPath("$.idempotentReplay").value(true)).andReturn());
        for (String field : List.of("recordId", "startedAt", "registeredAt", "playTimeMs")) {
            assertThat(replay.path(field)).isEqualTo(initial.path(field));
        }
        assertThat(sessions.findById(id).orElseThrow().getStatus()).isEqualTo(GameSession.Status.COMPLETED);
        result(id, resultJson(200, 1, 2)).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("GAME_RESULT_CONFLICT"));
        assertThat(records.count()).isEqualTo(1);
        assertThat(records.findBySession_Id(id).orElseThrow().score()).isEqualTo(100);
    }

    @Test
    void rejectsInvalidObjectsFieldsQueriesAndUnknownGameIds() throws Exception {
        for (String wrongType : List.of("{\"nickname\":10}", "{\"nickname\":true}", "{\"nickname\":[]}")) {
            postJson(wrongType).andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("INVALID_TYPE"));
        }
        for (String invalid : List.of("", "  ", "123456789012345678901", "name\t", "\u007f")) {
            start(invalid).andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
        }
        postJson("{").andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("INVALID_JSON"));
        postJson("").andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("INVALID_JSON"));
        postJson("[]").andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("INVALID_JSON"));
        postJson("{\"nickname\":\"valid\"} {}").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_JSON"));
        String id = startId("player_check");
        for (String field : List.of("score", "level", "linesCleared")) {
            for (String wrongType : List.of("\"100\"", "10.0", "true", "[]", "{}")) {
                var input = json.createObjectNode().put("score", 0).put("level", 1).put("linesCleared", 0);
                input.set(field, json.readTree(wrongType));
                result(id, input.toString()).andExpect(status().isBadRequest())
                        .andExpect(jsonPath("$.code").value("INVALID_TYPE"))
                        .andExpect(jsonPath("$.details[0].field").value(field));
            }
            var missing = json.createObjectNode().put("score", 0).put("level", 1).put("linesCleared", 0);
            missing.remove(field);
            result(id, missing.toString()).andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
        }
        for (String outOfRange : List.of(resultJson(-1, 1, 0), resultJson(0, 0, 0), resultJson(0, 1, -1),
                resultJson(100_000_001, 1, 0), resultJson(0, 1001, 0), resultJson(0, 1, 100_001))) {
            result(id, outOfRange).andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"));
        }
        result(id, "{\"score\":2147483648,\"level\":1,\"linesCleared\":0}").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_TYPE"));
        result("unknown-game-id", SIMPLE_RESULT).andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("GAME_NOT_FOUND"));
        mvc.perform(get("/api/leaderboard").param("limit", "101")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_QUERY_PARAM"));
        mvc.perform(get("/api/records").param("limit", "1.0")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/records").param("sort", "old")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/records").param("nickname", "  ")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/records").param("nickname", "missing")).andExpect(status().isOk())
                .andExpect(jsonPath("$.totalCount").value(0)).andExpect(jsonPath("$.records").isEmpty());
        assertThat(records.count()).isZero();
    }

    @Test
    void ranksExactSeedWithAllTieBreakersAndRefreshesAfterANewBest() throws Exception {
        long r1 = seed("player_bravo", 2400, 3, 20, 90, 1);
        long r2 = seed("player_charlie", 1800, 2, 16, 95, 9);
        long r3 = seed("player_alpha", 1200, 2, 10, 50, 0);
        long r4 = seed("player_alpha", 1800, 2, 14, 65, 6);
        long r5 = seed("player_alpha", 1800, 2, 14, 70, 2);
        long r6 = seed("player_delta", 1800, 2, 14, 70, 4);
        long r7 = seed("player_echo", 1800, 2, 14, 70, 8);
        long r8 = seed("player_foxtrot", 1800, 2, 14, 70, 8);

        JsonNode leaderboard = body(mvc.perform(get("/api/leaderboard")).andExpect(status().isOk())
                .andExpect(jsonPath("$.totalPlayers").value(6))
                .andExpect(jsonPath("$.entries[0].nickname").value("player_bravo"))
                .andExpect(jsonPath("$.entries[0].rank").value(1)).andReturn());
        assertIds(leaderboard.path("entries"), r1, r2, r4, r6, r7, r8);
        JsonNode alpha = body(mvc.perform(get("/api/records").param("nickname", " player_alpha ")).andExpect(status().isOk())
                .andExpect(jsonPath("$.currentRank").value(3)).andExpect(jsonPath("$.totalCount").value(3)).andReturn());
        assertThat(alpha.path("bestRecord").path("recordId").asLong()).isEqualTo(r4);
        assertIds(alpha.path("records"), r4, r5, r3);
        JsonNode recent = body(mvc.perform(get("/api/records")).andExpect(status().isOk())
                .andExpect(jsonPath("$.totalCount").value(8)).andReturn());
        assertIds(recent.path("records"), r2, r8, r7, r4, r6, r5, r1, r3);
        JsonNode sorted = body(mvc.perform(get("/api/records").param("sort", "rank").param("limit", "3"))
                .andExpect(status().isOk()).andReturn());
        assertIds(sorted.path("records"), r1, r2, r4);

        long r9 = seed("player_delta", 2600, 3, 25, 110, 15);
        JsonNode updated = body(mvc.perform(get("/api/leaderboard").param("limit", "3")).andExpect(status().isOk())
                .andExpect(jsonPath("$.totalPlayers").value(6)).andReturn());
        assertIds(updated.path("entries"), r9, r1, r2);
        JsonNode delta = body(mvc.perform(get("/api/records").param("nickname", "player_delta")).andExpect(status().isOk())
                .andExpect(jsonPath("$.currentRank").value(1)).andExpect(jsonPath("$.totalCount").value(2)).andReturn());
        assertIds(delta.path("records"), r9, r6);
        mvc.perform(get("/api/records").param("nickname", "Player_Delta")).andExpect(status().isOk())
                .andExpect(jsonPath("$.totalCount").value(0));
    }

    @Test
    void serializesEqualAndConflictingConcurrentSubmissions() throws Exception {
        String equalGame = startId("player_equal");
        List<MvcResult> equal = race(equalGame, SIMPLE_RESULT);
        assertThat(equal.stream().map(reply -> reply.getResponse().getStatus()).toList())
                .containsExactlyInAnyOrder(200, 201);
        assertThat(body(equal.get(0)).path("recordId")).isEqualTo(body(equal.get(1)).path("recordId"));
        String differentGame = startId("player_conflict");
        List<MvcResult> different = race(differentGame, resultJson(200, 1, 2));
        assertThat(different.stream().map(reply -> reply.getResponse().getStatus()).toList())
                .containsExactlyInAnyOrder(201, 409);
        MvcResult winner = different.stream().filter(reply -> reply.getResponse().getStatus() == 201).findFirst().orElseThrow();
        assertThat(records.findBySession_Id(differentGame).orElseThrow().score())
                .isEqualTo(body(winner).path("score").asInt());
        assertThat(records.count()).isEqualTo(2);
    }

    private List<MvcResult> race(String id, String secondBody) throws Exception {
        var ready = new CountDownLatch(2);
        var release = new CountDownLatch(1);
        try (var executor = Executors.newFixedThreadPool(2)) {
            var first = executor.submit(delayedResult(id, SIMPLE_RESULT, ready, release));
            var second = executor.submit(delayedResult(id, secondBody, ready, release));
            boolean bothReady = ready.await(5, TimeUnit.SECONDS);
            release.countDown();
            assertThat(bothReady).isTrue();
            return List.of(first.get(10, TimeUnit.SECONDS), second.get(10, TimeUnit.SECONDS));
        }
    }

    private Callable<MvcResult> delayedResult(String id, String payload, CountDownLatch ready, CountDownLatch release) {
        return () -> {
            ready.countDown();
            if (!release.await(5, TimeUnit.SECONDS)) throw new IllegalStateException("No concurrent release");
            return result(id, payload).andReturn();
        };
    }

    private long seed(String name, int score, int level, int lines, int seconds, int minute) throws Exception {
        Instant finished = BASE.plusSeconds(minute * 60L);
        clock.current = finished.minusSeconds(seconds);
        String id = startId(name);
        clock.current = finished;
        return body(result(id, resultJson(score, level, lines)).andExpect(status().isCreated())
                .andReturn()).path("recordId").asLong();
    }

    private void assertIds(JsonNode array, Long... expected) {
        assertThat(array).hasSize(expected.length);
        for (int i = 0; i < expected.length; i++) {
            assertThat(array.get(i).path("recordId").asLong()).isEqualTo(expected[i]);
        }
    }

    private JsonNode body(MvcResult response) throws IOException {
        return json.readTree(response.getResponse().getContentAsByteArray());
    }

    private ResultActions start(String nickname) throws Exception {
        return postJson(json.createObjectNode().put("nickname", nickname).toString());
    }

    private ResultActions postJson(String payload) throws Exception {
        return mvc.perform(post("/api/games").contentType(MediaType.APPLICATION_JSON).content(payload));
    }

    private String startId(String nickname) throws Exception {
        return body(start(nickname).andExpect(status().isCreated()).andReturn()).path("gameId").asText();
    }

    private ResultActions result(String id, String payload) throws Exception {
        return mvc.perform(put("/api/games/{id}/result", id).contentType(MediaType.APPLICATION_JSON).content(payload));
    }

    private static String resultJson(int score, int level, int lines) {
        return "{\"score\":%d,\"level\":%d,\"linesCleared\":%d}".formatted(score, level, lines);
    }

    @TestConfiguration
    static class ClockConfig {
        @Bean
        @Primary
        TestClock testClock() {
            return new TestClock();
        }
    }

    static final class TestClock extends Clock {
        volatile Instant current = BASE;

        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return Clock.fixed(current, zone); }
        @Override public Instant instant() { return current; }
    }
}
