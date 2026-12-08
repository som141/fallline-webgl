package com.grapics.tetris.game;

import java.time.Instant;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.ForeignKey;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

@Entity
@Table(name = "game_records",
        uniqueConstraints = @UniqueConstraint(name = "uk_game_records_game_id", columnNames = "game_id"),
        indexes = {
                @Index(name = "idx_game_records_nickname_rank",
                        columnList = "nickname, score DESC, lines_cleared DESC, play_time_ms ASC, registered_at ASC, id ASC"),
                @Index(name = "idx_game_records_registered_at", columnList = "registered_at DESC, id DESC")
        })
class GameRecord {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "game_id", nullable = false, foreignKey = @ForeignKey(name = "fk_game_records_session"))
    private GameSession session;

    @Column(nullable = false, length = 20)
    private String nickname;

    @Column(nullable = false)
    private int score;

    @Column(nullable = false)
    private int level;

    @Column(nullable = false)
    private int linesCleared;

    @Column(nullable = false)
    private long playTimeMs;

    @Column(nullable = false)
    private Instant registeredAt;

    protected GameRecord() {}

    GameRecord(GameSession session, GameApi.ResultInput input, long playTimeMs, Instant registeredAt) {
        this.session = session;
        this.nickname = session.getNickname();
        this.score = input.score();
        this.level = input.level();
        this.linesCleared = input.linesCleared();
        this.playTimeMs = playTimeMs;
        this.registeredAt = registeredAt;
    }

    long id() { return id; }
    String gameId() { return session.getId(); }
    Instant startedAt() { return session.getStartedAt(); }
    String nickname() { return nickname; }
    int score() { return score; }
    int level() { return level; }
    int linesCleared() { return linesCleared; }
    long playTimeMs() { return playTimeMs; }
    Instant registeredAt() { return registeredAt; }

    boolean matches(GameApi.ResultInput input) {
        return score == input.score() && level == input.level() && linesCleared == input.linesCleared();
    }
}
