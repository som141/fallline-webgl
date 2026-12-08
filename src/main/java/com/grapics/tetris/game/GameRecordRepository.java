package com.grapics.tetris.game;

import java.util.List;
import java.util.Optional;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

interface GameRecordRepository extends JpaRepository<GameRecord, Long> {
    String RANK_SQL = "score desc, lines_cleared desc, play_time_ms asc, registered_at asc, id asc";

    Optional<GameRecord> findBySession_Id(String gameId);
    List<GameRecord> findAllBy(Pageable page);
    List<GameRecord> findByNickname(String nickname, Pageable page);
    long countByNickname(String nickname);

    @Query(value = """
            select id, game_id, nickname, score, level, lines_cleared, play_time_ms, registered_at
            from (
                select r.*, row_number() over (partition by nickname order by
            """ + RANK_SQL + """
                ) as nickname_rank
                from game_records r
            ) ranked
            where nickname_rank = 1
            order by
            """ + RANK_SQL, nativeQuery = true)
    List<GameRecord> findRankedBests();
}
