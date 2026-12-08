package com.grapics.tetris.game;

import java.time.Instant;
import java.util.List;
import java.util.Map;

import com.fasterxml.jackson.annotation.JsonUnwrapped;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
class GameApi {
    record StartInput(String nickname) {}

    record ResultInput(
            @NotNull @Min(0) @Max(100_000_000) Integer score,
            @NotNull @Min(1) @Max(1000) Integer level,
            @NotNull @Min(0) @Max(100_000) Integer linesCleared
    ) {}

    record SessionView(String gameId, String nickname, Instant startedAt, GameSession.Status status) {}

    record ResultView(long recordId, String gameId, String nickname, int score, int level,
                      int linesCleared, long playTimeMs, Instant startedAt, Instant registeredAt,
                      boolean idempotentReplay) {
        ResultView(GameRecord record, boolean replay) {
            this(record.id(), record.gameId(), record.nickname(), record.score(), record.level(),
                    record.linesCleared(), record.playTimeMs(), record.startedAt(), record.registeredAt(), replay);
        }
    }

    record RecordView(long recordId, String gameId, String nickname, int score, int level,
                      int linesCleared, long playTimeMs, Instant registeredAt) {
        RecordView(GameRecord record) {
            this(record.id(), record.gameId(), record.nickname(), record.score(), record.level(),
                    record.linesCleared(), record.playTimeMs(), record.registeredAt());
        }
    }

    record RankedView(int rank, @JsonUnwrapped RecordView record) {}
    record LeaderboardView(int totalPlayers, int limit, List<RankedView> entries) {}
    record HistoryView(String nickname, long totalCount, int limit, Integer currentRank,
                       RecordView bestRecord, List<RecordView> records) {}

    private final GameService games;

    GameApi(GameService games) {
        this.games = games;
    }

    @PostMapping("/games")
    ResponseEntity<SessionView> start(@RequestBody StartInput input) {
        return ResponseEntity.status(HttpStatus.CREATED).body(games.start(input.nickname()));
    }

    @PutMapping("/games/{gameId}/result")
    ResponseEntity<ResultView> register(@PathVariable String gameId, @Valid @RequestBody ResultInput input) {
        ResultView result = games.register(gameId, input);
        return ResponseEntity.status(result.idempotentReplay() ? HttpStatus.OK : HttpStatus.CREATED).body(result);
    }

    @GetMapping("/leaderboard")
    LeaderboardView leaderboard(@RequestParam(required = false) String limit) {
        return games.leaderboard(parseLimit(limit, 10, 100));
    }

    @GetMapping("/records")
    HistoryView records(@RequestParam(required = false) String nickname,
                        @RequestParam(required = false) String limit,
                        @RequestParam(required = false) String sort) {
        String name = nickname == null ? null : nickname.trim();
        if (name != null && name.isEmpty()) throw ApiFailure.query("nickname", "닉네임을 입력해 주세요.");
        if (sort != null && !sort.equals("recent") && !sort.equals("rank")) {
            throw ApiFailure.query("sort", "정렬 기준은 recent 또는 rank여야 합니다.");
        }
        return games.history(name, parseLimit(limit, 50, 200), "rank".equals(sort));
    }

    @GetMapping("/health")
    Map<String, String> health() {
        return Map.of("status", "UP");
    }

    private int parseLimit(String value, int fallback, int max) {
        if (value == null) return fallback;
        try {
            if (value.matches("[0-9]+")) {
                int limit = Integer.parseInt(value);
                if (limit >= 1 && limit <= max) return limit;
            }
        } catch (NumberFormatException ignored) {
            // Oversized digit strings are handled as out-of-range limits.
        }
        throw ApiFailure.query("limit", "조회 제한은 1부터 " + max + " 사이의 정수여야 합니다.");
    }
}
