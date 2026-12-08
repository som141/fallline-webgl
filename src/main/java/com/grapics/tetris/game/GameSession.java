package com.grapics.tetris.game;

import java.time.Instant;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "game_sessions")
class GameSession {
    enum Status { IN_PROGRESS, COMPLETED }

    @Id
    @Column(length = 36)
    private String id;

    @Column(nullable = false, length = 20)
    private String nickname;

    @Column(nullable = false)
    private Instant startedAt;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private Status status;

    protected GameSession() {}

    GameSession(String id, String nickname, Instant startedAt) {
        this.id = id;
        this.nickname = nickname;
        this.startedAt = startedAt;
        this.status = Status.IN_PROGRESS;
    }

    public String getId() { return id; }
    public String getNickname() { return nickname; }
    public Instant getStartedAt() { return startedAt; }
    public Status getStatus() { return status; }

    void markCompleted() {
        status = Status.COMPLETED;
    }
}
