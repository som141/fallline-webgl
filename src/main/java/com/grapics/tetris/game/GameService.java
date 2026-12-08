package com.grapics.tetris.game;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import static org.springframework.data.domain.Sort.Order.asc;
import static org.springframework.data.domain.Sort.Order.desc;

@Service
class GameService {
    private static final Sort RANK_ORDER = Sort.by(desc("score"), desc("linesCleared"),
            asc("playTimeMs"), asc("registeredAt"), asc("id"));
    private static final Sort RECENT_ORDER = Sort.by(desc("registeredAt"), desc("id"));
    private static final Pattern CONTROL_CHAR = Pattern.compile("[\\x00-\\x1f\\x7f]");

    private final GameSessionRepository sessions;
    private final GameRecordRepository records;
    private final Clock clock;

    GameService(GameSessionRepository sessions, GameRecordRepository records, Clock clock) {
        this.sessions = sessions;
        this.records = records;
        this.clock = clock;
    }

    @Transactional
    public GameApi.SessionView start(String nickname) {
        String normalized = nickname == null ? "" : nickname.trim();
        if (normalized.isEmpty() || normalized.length() > 20
                || CONTROL_CHAR.matcher(nickname).find()) {
            throw ApiFailure.validation("nickname", "닉네임은 제어 문자 없이 1~20자여야 합니다.");
        }
        String gameId = UUID.randomUUID().toString();
        GameSession session = sessions.save(new GameSession(gameId, normalized, now()));
        return new GameApi.SessionView(gameId, session.getNickname(), session.getStartedAt(), session.getStatus());
    }

    @Transactional
    public GameApi.ResultView register(String gameId, GameApi.ResultInput input) {
        GameSession session = sessions.findByIdForUpdate(gameId)
                .orElseThrow(() -> new ApiFailure(HttpStatus.NOT_FOUND, "GAME_NOT_FOUND",
                        "발급되지 않은 게임 식별자입니다.", List.of()));
        var previous = records.findBySession_Id(gameId);
        if (previous.isPresent()) {
            GameRecord record = previous.get();
            if (!record.matches(input)) {
                throw new ApiFailure(HttpStatus.CONFLICT, "GAME_RESULT_CONFLICT",
                        "이미 다른 결과로 등록된 게임 식별자입니다.", List.of());
            }
            return new GameApi.ResultView(record, true);
        }
        Instant registeredAt = now();
        long elapsed = Math.max(0, Duration.between(session.getStartedAt(), registeredAt).toMillis());
        GameRecord record = records.saveAndFlush(new GameRecord(session, input, elapsed, registeredAt));
        session.markCompleted();
        return new GameApi.ResultView(record, false);
    }

    @Transactional(readOnly = true)
    public GameApi.LeaderboardView leaderboard(int limit) {
        List<GameRecord> ranked = records.findRankedBests();
        List<GameApi.RankedView> entries = new ArrayList<>();
        for (int i = 0; i < Math.min(ranked.size(), limit); i++) {
            entries.add(new GameApi.RankedView(i + 1, new GameApi.RecordView(ranked.get(i))));
        }
        return new GameApi.LeaderboardView(ranked.size(), limit, entries);
    }

    @Transactional(readOnly = true, isolation = Isolation.SERIALIZABLE)
    public GameApi.HistoryView history(String nickname, int limit, boolean rankOrder) {
        var page = PageRequest.of(0, limit, rankOrder ? RANK_ORDER : RECENT_ORDER);
        if (nickname == null) {
            return new GameApi.HistoryView(null, records.count(), limit, null, null,
                    views(records.findAllBy(page)));
        }
        long count = records.countByNickname(nickname);
        if (count == 0) return new GameApi.HistoryView(nickname, 0, limit, null, null, List.of());
        List<GameRecord> ranked = records.findRankedBests();
        for (int i = 0; i < ranked.size(); i++) {
            GameRecord best = ranked.get(i);
            if (best.nickname().equals(nickname)) {
                return new GameApi.HistoryView(nickname, count, limit, i + 1, new GameApi.RecordView(best),
                        views(records.findByNickname(nickname, page)));
            }
        }
        throw new IllegalStateException("No ranked record for a nickname with completed games");
    }

    private static List<GameApi.RecordView> views(List<GameRecord> items) {
        return items.stream().map(GameApi.RecordView::new).toList();
    }

    private Instant now() {
        return clock.instant().truncatedTo(ChronoUnit.MILLIS);
    }
}
